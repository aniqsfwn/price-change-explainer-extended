import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import Decimal from 'decimal.js'
import { audit } from '../db/audit.ts'
import { transaction } from '../db/db.ts'
import { conditionsOn, rateOn, type RateRow } from '../costing/rule.ts'
import type { SubmissionInput } from '../../shared/schemas.ts'

export class WorkflowError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

type Raw = Record<string, string | number | null>
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const realDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso && iso >= '2000-01-01' && iso <= '2100-12-31'
}
// Export cells: no separators, and no leading = + - @ that Excel would run as a formula.
const cell = (value: string) => {
  const flat = value.replace(/[;\t\r\n]+/g, ' ').trim()
  return /^[=+\-@]/.test(flat) ? `'${flat}` : flat
}

export function supplierItems(db: DatabaseSync, supplierCode: string) {
  return (db.prepare(`SELECT DISTINCT c.material, coalesce(m.description, '') AS description, c.currency
    FROM conditions c LEFT JOIN materials m ON m.code = c.material WHERE c.vendor = ? ORDER BY c.material`)
    .all(supplierCode) as Raw[]).map(r => ({ material: String(r.material), description: String(r.description), currency: String(r.currency) }))
}

/** The supplier's price on a date: its latest approved submission, else its SAP condition. */
export function latestPrice(db: DatabaseSync, supplierCode: string, material: string, on: string): { price: Decimal, per: Decimal, currency: string } | null {
  const approved = db.prepare(`SELECT price, per, currency FROM submissions WHERE supplier_code = ? AND material = ?
    AND status = 'approved' AND imported = 0 AND effective_date <= ? ORDER BY effective_date DESC, id DESC LIMIT 1`)
    .get(supplierCode, material, on) as Raw | undefined
  if (approved) return { price: new Decimal(String(approved.price)), per: new Decimal(String(approved.per)), currency: String(approved.currency) }
  const conditions = (db.prepare('SELECT * FROM conditions WHERE material = ? AND vendor = ?').all(material, supplierCode) as Raw[])
    .map(r => ({ vendor: String(r.vendor), material, price: new Decimal(String(r.price)), currency: String(r.currency),
      per: new Decimal(String(r.per)), validFrom: String(r.valid_from), validTo: String(r.valid_to) }))
  const live = conditionsOn(conditions, material, on).get(supplierCode)
    ?? conditions.reduce<typeof conditions[number] | null>((a, b) => (!a || b.validFrom > a.validFrom ? b : a), null)
  return live ? { price: live.price, per: live.per, currency: live.currency } : null
}

function notify(db: DatabaseSync, toUser: number | null, subject: string, body: string) {
  db.prepare('INSERT INTO outbox (to_user, subject, body) VALUES (?, ?, ?)').run(toUser, subject, body)
}

export function createSubmission(db: DatabaseSync, user: { id: number, supplierCode: string | null }, input: SubmissionInput,
  requestId: string, largePct = 30) {
  if (!user.supplierCode) throw new WorkflowError('Only a supplier account can submit prices.', 403)
  const item = supplierItems(db, user.supplierCode).find(i => i.material === input.material)
  if (!item) throw new WorkflowError('You can only submit prices for items you supply.', 403)
  if (db.prepare('SELECT 1 FROM submissions WHERE idempotency_key = ?').get(input.idempotencyKey)) {
    throw new WorkflowError('This submission was already received.', 409)
  }
  if (db.prepare(`SELECT 1 FROM submissions WHERE supplier_code = ? AND material = ? AND effective_date = ? AND status = 'pending'`)
    .get(user.supplierCode, input.material, input.effectiveDate)) {
    throw new WorkflowError('A pending submission for this item and date already exists. Wait for the decision or choose another date.', 409)
  }
  if (!realDate(input.effectiveDate)) throw new WorkflowError('That date does not exist. Enter it as YYYY-MM-DD.', 400)
  if (!/^\d+(\.\d{1,2})?$/.test(input.price)) {
    throw new WorkflowError('SAP keeps prices to 2 decimals. Enter the price per 100 or per 1000 units instead.', 400)
  }
  const previous = latestPrice(db, user.supplierCode, input.material, input.effectiveDate)
  // Both prices are compared per unit in MYR, so a different "per" or currency cannot hide or fake a change.
  const rates = (db.prepare('SELECT * FROM rates').all() as Raw[]).map(r => ({ currency: String(r.currency), validFrom: String(r.valid_from), myr: new Decimal(String(r.myr)) })) as RateRow[]
  const newRate = rateOn(rates, input.currency, input.effectiveDate)
  const oldRate = previous ? rateOn(rates, previous.currency, input.effectiveDate) : null
  let changePct: Decimal | null = null
  let previousInNewUnits: Decimal | null = null
  if (previous && newRate && oldRate) {
    const before = previous.price.div(previous.per).times(oldRate)
    const after = new Decimal(input.price).div(input.per).times(newRate)
    previousInNewUnits = before.div(newRate).times(input.per).toDecimalPlaces(4)
    if (!before.isZero()) changePct = after.minus(before).div(before).times(100).toDecimalPlaces(2)
  }
  const currencyChanged = Boolean(previous && previous.currency !== input.currency)
  const flagged = currencyChanged || (changePct !== null && changePct.abs().greaterThan(largePct))
  return transaction(db, () => {
    const result = db.prepare(`INSERT INTO submissions (supplier_code, material, price, currency, per, effective_date, reason, status,
      flagged_large, change_pct, previous_price, idempotency_key, submitted_by, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`)
      .run(user.supplierCode, input.material, new Decimal(input.price).toString(), input.currency, input.per, input.effectiveDate,
        input.reason, flagged ? 1 : 0, changePct?.toString() ?? null, previousInNewUnits?.toString() ?? null, input.idempotencyKey, user.id, nowIso())
    const id = Number(result.lastInsertRowid)
    audit(db, { actorId: user.id, action: 'submission_created', entity: 'submission', entityId: String(id), requestId,
      newValue: { material: input.material, price: input.price, currency: input.currency, per: input.per, effectiveDate: input.effectiveDate },
      reason: input.reason })
    notify(db, null, `New price submission ${id}${flagged ? ' (large change)' : ''}`, `Supplier ${user.supplierCode} submitted item ${input.material}.`)
    return { id, flaggedLarge: flagged, changePct: changePct?.toString() ?? null }
  })
}

const shape = (r: Raw) => ({ id: Number(r.id), supplierCode: String(r.supplier_code), supplier: String(r.vendor_name ?? r.supplier_code),
  material: String(r.material), description: String(r.description ?? ''), price: String(r.price), currency: String(r.currency),
  per: String(r.per), effectiveDate: String(r.effective_date), reason: String(r.reason), status: String(r.status),
  flaggedLarge: r.flagged_large === 1, changePct: r.change_pct === null ? null : String(r.change_pct),
  previousPrice: r.previous_price === null ? null : String(r.previous_price), submittedAt: String(r.submitted_at),
  decidedAt: r.decided_at === null ? null : String(r.decided_at), decisionReason: r.decision_reason === null ? null : String(r.decision_reason),
  exportedAt: r.exported_at === null ? null : String(r.exported_at), imported: r.imported === 1 })

const SELECT = `SELECT s.*, v.name AS vendor_name, m.description FROM submissions s
  LEFT JOIN vendors v ON v.code = s.supplier_code LEFT JOIN materials m ON m.code = s.material`

export function listForSupplier(db: DatabaseSync, supplierCode: string) {
  return (db.prepare(`${SELECT} WHERE s.supplier_code = ? ORDER BY s.submitted_at DESC, s.id DESC`).all(supplierCode) as Raw[]).map(shape)
}

export function managerQueue(db: DatabaseSync) {
  return (db.prepare(`${SELECT} WHERE s.status = 'pending' ORDER BY s.flagged_large DESC, s.submitted_at`).all() as Raw[]).map(shape)
}

export function recentDecisions(db: DatabaseSync, limit = 50) {
  return (db.prepare(`${SELECT} WHERE s.imported = 0 AND s.status != 'pending' ORDER BY s.decided_at DESC LIMIT ?`).all(limit) as Raw[]).map(shape)
}

export function decide(db: DatabaseSync, managerId: number, id: number, decision: { approve: boolean, reason?: string }, requestId: string) {
  const row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Raw | undefined
  if (!row || row.imported === 1) throw new WorkflowError('No such submission.', 404)
  if (row.status !== 'pending') throw new WorkflowError(`This submission was already ${row.status}.`, 409)
  if (!decision.approve && !decision.reason?.trim()) throw new WorkflowError('Give a reason for rejecting.', 400)
  const status = decision.approve ? 'approved' : 'rejected'
  transaction(db, () => {
    db.prepare('UPDATE submissions SET status = ?, decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?')
      .run(status, managerId, nowIso(), decision.reason?.trim() || null, id)
    audit(db, { actorId: managerId, action: `submission_${status}`, entity: 'submission', entityId: String(id), requestId,
      oldValue: { status: 'pending' }, newValue: { status }, reason: decision.reason ?? null })
    if (decision.approve) {
      audit(db, { actorId: managerId, action: 'price_changed', entity: 'price', entityId: `${row.supplier_code}/${row.material}`, requestId,
        oldValue: row.previous_price === null ? null : { price: row.previous_price },
        newValue: { price: row.price, currency: row.currency, per: row.per, effectiveDate: row.effective_date }, reason: String(row.reason) })
    }
    notify(db, Number(row.submitted_by), `Your submission ${id} was ${status}`, decision.reason ? `Reason: ${decision.reason}` : 'No further remarks.')
  })
}

const sapNumber = (value: string, places: number) => {
  const [whole, frac = ''] = new Decimal(value).toFixed(places).split('.')
  return `${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac}`
}
const sapDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** Approved, not yet exported prices as a file in SAP's own condition layout, for entry in SAP. */
export function exportApproved(db: DatabaseSync, managerId: number, dir: string, requestId: string): { path: string, rows: number } {
  const rows = (db.prepare(`${SELECT} WHERE s.status = 'approved' AND s.imported = 0 AND s.exported_at IS NULL ORDER BY s.supplier_code, s.material`)
    .all() as Raw[]).map(shape)
  mkdirSync(dir, { recursive: true })
  const stamp = nowIso().replace(/[-:]/g, '').slice(0, 15)
  const path = join(dir, `approved_prices_${stamp}.csv`)
  const lines = ['Approved prices for SAP entry (ME12 / PB00) - from the supplier price submission system', '',
    'Vendor;Vendor name;Material;Material description;Net price;Crcy;Per;Valid from;Submission;Reason',
    ...rows.map(r => [r.supplierCode.padStart(10, '0'), cell(r.supplier), r.material.padStart(18, '0'), cell(r.description),
      sapNumber(r.price, 2), r.currency, r.per, sapDate(r.effectiveDate), String(r.id), cell(r.reason)].join(';'))]
  if (!rows.length) return { path: '', rows: 0 }
  transaction(db, () => {
    writeFileSync(path, lines.join('\r\n') + '\r\n', 'utf8')
    const mark = db.prepare('UPDATE submissions SET exported_at = ? WHERE id = ?')
    for (const r of rows) mark.run(nowIso(), r.id)
    audit(db, { actorId: managerId, action: 'sap_export', entity: 'export', entityId: path.split(/[\\/]/).at(-1)!, requestId,
      newValue: { rows: rows.map(r => r.id) } })
  })
  return { path, rows: rows.length }
}
