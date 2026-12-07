import Decimal from 'decimal.js'
import type { DatabaseSync } from 'node:sqlite'
import { roundUnit, roundValue } from '../utils/money.ts'
import { direction, gradeRemark, type Direction, type Quality } from './reasons.ts'
import { average, type ConditionRow, type ExcelRow, type Override, type RateRow, validPrices } from './rule.ts'

type Raw = Record<string, string | number | null>
const D = (v: unknown) => new Decimal(String(v))
const ZERO = new Decimal(0)

export interface ReasonRef {
  submissionId: number, supplier: string, supplierCode: string, effectiveDate: string, oldPrice: string | null,
  newPrice: string, currency: string, per: string, reason: string, imported: boolean, status: string,
  direction: Direction, quality: Quality, source: { file: string, sheet: string, row: number } | null
}
export interface Flag { kind: string, message: string, material: string | null }
export interface ItemComparison {
  material: string, description: string, status: 'changed' | 'unchanged' | 'added' | 'removed',
  oldValue: Decimal | null, currentValue: Decimal | null, recostedValue: Decimal | null, change: Decimal,
  share: Decimal | null, priceEffect: Decimal, fxEffect: Decimal, mixEffect: Decimal, otherEffect: Decimal,
  unexplained: Decimal, reasons: ReasonRef[], flags: Flag[]
}
export interface Comparison {
  product: string, name: string, oldDate: string | null, costingDate: string, at: string,
  oldTotal: Decimal | null, currentTotal: Decimal, recostedTotal: Decimal, change: Decimal | null,
  items: ItemComparison[], flags: Flag[], notes: string[], includePending: boolean
}

const rows = (db: DatabaseSync, sql: string, ...args: (string | number)[]) => db.prepare(sql).all(...args) as Raw[]

function loadInputs(db: DatabaseSync, material: string, includePending: boolean, costingDate: string) {
  const rates: RateRow[] = rows(db, 'SELECT * FROM rates').map(r => ({ currency: String(r.currency), validFrom: String(r.valid_from), myr: D(r.myr) }))
  const conditions: ConditionRow[] = rows(db, 'SELECT * FROM conditions WHERE material = ?', material).map(r => ({
    vendor: String(r.vendor), material, price: D(r.price), currency: String(r.currency), per: D(r.per),
    validFrom: String(r.valid_from), validTo: String(r.valid_to) }))
  // Excel rows after SAP's costing date are quotes, not prices: they count only once submitted and approved.
  const excel: ExcelRow[] = rows(db, 'SELECT * FROM price_rows WHERE material = ? AND effective <= ?', material, costingDate).map(r => ({
    vendor: r.vendor === null ? null : String(r.vendor), price: r.price === null ? null : D(r.price),
    per: r.per === null ? null : D(r.per), effective: String(r.effective), pending: r.pending === 1,
    source: { file: String(r.file), sheet: String(r.sheet), row: Number(r.row) } }))
  const statuses = includePending ? "('approved', 'pending')" : "('approved')"
  const overrides: Override[] = rows(db, `SELECT * FROM submissions WHERE material = ? AND imported = 0 AND status IN ${statuses}
    ORDER BY effective_date, id`, material).map(r => ({ vendor: String(r.supplier_code), price: D(r.price),
    currency: String(r.currency), per: D(r.per), effective: String(r.effective_date), submissionId: Number(r.id) }))
  return { rates, conditions, excel, overrides }
}

export function listProducts(db: DatabaseSync): { code: string, name: string }[] {
  return rows(db, 'SELECT product, max(product_name) AS name FROM costed_lines GROUP BY product ORDER BY product')
    .map(r => ({ code: String(r.product), name: String(r.name) }))
}

export function checkReproduction(db: DatabaseSync) {
  const lines = rows(db, 'SELECT product, material, unit_cost, costing_date FROM costed_lines')
  const differences: { product: string, material: string, sap: string, ours: string | null }[] = []
  const cache = new Map<string, Decimal | null>()
  for (const l of lines) {
    const key = String(l.material)
    if (!cache.has(key)) {
      const inputs = loadInputs(db, key, false, String(l.costing_date))
      const avg = average(validPrices(key, String(l.costing_date), { ...inputs, overrides: [] }))
      cache.set(key, avg ? roundUnit(avg) : null)
    }
    const ours = cache.get(key)
    if (!ours || !ours.equals(D(l.unit_cost))) differences.push({ product: String(l.product), material: key, sap: String(l.unit_cost), ours: ours?.toString() ?? null })
  }
  return { total: lines.length, matching: lines.length - differences.length, differences }
}

function reasonsFor(db: DatabaseSync, material: string, after: string, upto: string, includePending: boolean): ReasonRef[] {
  const statuses = includePending ? "('approved', 'pending')" : "('approved')"
  const list = rows(db, `SELECT s.*, v.name AS vendor_name FROM submissions s LEFT JOIN vendors v ON v.code = s.supplier_code
    WHERE s.material = ? AND s.status IN ${statuses} AND s.effective_date > ? AND s.effective_date <= ?
    ORDER BY s.effective_date, s.supplier_code, s.id`, material, after, upto)
  return list.map((r) => {
    const per = D(r.per)
    const oldUnit = r.previous_price === null ? null : D(r.previous_price).div(per).toNumber()
    const moved = direction(oldUnit, D(r.price).div(per).toNumber())
    return { submissionId: Number(r.id), supplier: String(r.vendor_name ?? r.supplier_code), supplierCode: String(r.supplier_code),
      effectiveDate: String(r.effective_date), oldPrice: r.previous_price === null ? null : String(r.previous_price),
      newPrice: String(r.price), currency: String(r.currency), per: String(r.per), reason: String(r.reason),
      imported: r.imported === 1, status: String(r.status), direction: moved,
      quality: gradeRemark(String(r.reason), moved, String(r.currency)).quality,
      source: r.source_file ? { file: String(r.source_file), sheet: String(r.source_sheet), row: Number(r.source_row) } : null }
  })
}

const mean = (xs: Decimal[]) => (xs.length ? xs.reduce((a, b) => a.plus(b), ZERO).div(xs.length) : ZERO)

/** Price, exchange-rate and supplier-mix effects of one item from last year's sheet to the re-costed date. */
function effects(db: DatabaseSync, product: string, material: string, qty: Decimal, at: string, inputs: ReturnType<typeof loadInputs>) {
  const old = rows(db, 'SELECT * FROM old_bom_suppliers WHERE product = ? AND material = ?', product, material)
  const oldUnits = new Map(old.filter(s => s.vendor).map(s => [String(s.vendor), { unit: D(s.price).div(D(s.per)), rate: D(s.rate ?? 0) }]))
  const oldAll = old.map(s => D(s.price).div(D(s.per)).times(D(s.rate ?? 0)))
  const now = new Map(validPrices(material, at, inputs).map(p => [p.vendor, p]))
  const common = [...oldUnits.keys()].filter(v => now.has(v))
  const n = Math.max(common.length, 1)
  let price = ZERO
  let fx = ZERO
  const perVendor = new Map<string, Decimal>()
  for (const v of common) {
    const o = oldUnits.get(v)!
    const p = now.get(v)!
    const effect = qty.times(p.price.div(p.per).minus(o.unit)).times(o.rate).div(n)
    perVendor.set(v, effect)
    price = price.plus(effect)
    fx = fx.plus(qty.times(p.price.div(p.per)).times(p.rate.minus(o.rate)).div(n))
  }
  const mix = qty.times(mean([...now.values()].map(p => p.myrPerUnit)).minus(mean(common.map(v => now.get(v)!.myrPerUnit))))
    .minus(qty.times(mean(oldAll).minus(mean(common.map(v => oldUnits.get(v)!.unit.times(oldUnits.get(v)!.rate))))))
  return { price, fx, mix, perVendor }
}

export function compareProduct(db: DatabaseSync, product: string, opts: { at?: string, includePending: boolean }): Comparison {
  const costed = rows(db, 'SELECT * FROM costed_lines WHERE product = ?', product)
  if (!costed.length) throw new Error(`Product ${product} is not in the SAP costed BOM`)
  const costingDate = String(costed[0]!.costing_date)
  const at = opts.at && opts.at > costingDate ? opts.at : costingDate
  const oldTotalRow = db.prepare('SELECT * FROM old_bom_totals WHERE product = ?').get(product) as Raw | undefined
  const oldItems = new Map(rows(db, 'SELECT * FROM old_bom_items WHERE product = ?', product).map(r => [String(r.material), r]))
  const oldDate = oldTotalRow?.costing_date ? String(oldTotalRow.costing_date) : null
  const issues = rows(db, 'SELECT kind, message, material, product FROM import_issues')
  const items: ItemComparison[] = []
  const materials = [...costed.map(r => String(r.material)), ...[...oldItems.keys()].filter(m => !costed.some(c => c.material === m))]
  for (const material of materials) {
    const line = costed.find(r => r.material === material)
    const old = oldItems.get(material)
    const inputs = loadInputs(db, material, opts.includePending, costingDate)
    let recosted: Decimal | null = null
    if (line) {
      // SAP's own line value stays unless a submission is in effect; then only the price difference is added.
      const inEffect = inputs.overrides.some(o => o.effective <= at)
      const before = average(validPrices(material, costingDate, { ...inputs, overrides: [] }))
      const after = average(validPrices(material, at, inputs))
      recosted = inEffect && before && after ? roundValue(D(line.value).plus(D(line.qty).times(after.minus(before)))) : D(line.value)
    }
    const oldValue = old ? D(old.value) : null
    const change = (recosted ?? ZERO).minus(oldValue ?? ZERO)
    let price = ZERO, fx = ZERO, mix = ZERO
    let perVendor = new Map<string, Decimal>()
    if (line && old) ({ price, fx, mix, perVendor } = effects(db, product, material, D(line.qty), at, inputs))
    const reasons = reasonsFor(db, material, oldDate ?? '0000-00-00', at, opts.includePending)
    const usable = new Set(reasons.filter(r => r.quality === 'usable').map(r => r.supplierCode))
    const unexplained = [...perVendor].filter(([v, e]) => !e.isZero() && !usable.has(v)).reduce((s, [, e]) => s.plus(e), ZERO)
    const flags: Flag[] = issues.filter(i => i.material === material).map(i => ({ kind: String(i.kind), message: String(i.message), material }))
    for (const r of reasons) {
      for (const kind of gradeRemark(r.reason, r.direction, r.currency).kinds) {
        flags.push({ kind, message: `${r.supplier}, ${r.effectiveDate}: ${kind === 'blank' ? 'no reason recorded' : `"${r.reason}"`}`, material })
      }
    }
    if (!unexplained.isZero()) flags.push({ kind: 'unexplained', message: 'part of this change has no usable supplier reason', material })
    if (price.isZero() && !fx.isZero()) flags.push({ kind: 'fx_only', message: 'no supplier changed its price; exchange rates moved', material })
    items.push({ material, description: String(line?.description ?? old?.description ?? ''),
      status: !line ? 'removed' : !old ? 'added' : change.isZero() && D(line.qty).equals(D(old.qty)) ? 'unchanged' : 'changed',
      oldValue, currentValue: line ? D(line.value) : null, recostedValue: recosted, change, share: null,
      priceEffect: price, fxEffect: fx, mixEffect: mix, otherEffect: change.minus(price).minus(fx).minus(mix), unexplained, reasons, flags })
  }
  const currentTotal = costed.reduce((s, r) => s.plus(D(r.value)), ZERO)
  const recostedTotal = items.reduce((s, i) => s.plus(i.recostedValue ?? ZERO), ZERO)
  const oldTotal = oldTotalRow ? D(oldTotalRow.material_cost) : null
  const change = oldTotal ? recostedTotal.minus(oldTotal) : null
  for (const item of items) item.share = change && !change.isZero() ? item.change.div(change) : null
  items.sort((a, b) => b.change.abs().comparedTo(a.change.abs()))
  const productFlags = issues.filter(i => i.product === product || (i.material === null && i.product === null))
    .map(i => ({ kind: 'source_problem', message: String(i.message), material: null }))
  return { product, name: String(costed[0]!.product_name), oldDate, costingDate, at, oldTotal, currentTotal, recostedTotal,
    change, items, flags: productFlags, includePending: opts.includePending,
    notes: oldTotal ? [] : ['no FY2025 costing found for this product; every item is shown as added'] }
}
