import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { audit } from '../db/audit.ts'
import { transaction } from '../db/db.ts'
import { conditionsOn, sameAsSap } from '../costing/rule.ts'
import { code } from '../utils/money.ts'
import { listInputs } from './files.ts'
import { readOldBom } from './old-bom.ts'
import { readPriceList } from './price-lists.ts'
import { loadBom, loadConditions, loadCosted, loadMaterials, loadRates, loadVendors } from './sap-files.ts'
import type { Issue, LegacyData, PriceRow } from './types.ts'

export interface ImportSummary { runId: number, counts: Record<string, number>, issues: number, costingDate: string | null }

function subfolder(company: string, ...words: string[]): string | null {
  try {
    const name = readdirSync(company).sort().find(n => statSync(join(company, n)).isDirectory()
      && words.every(w => n.toLowerCase().replace(/_/g, ' ').includes(w)))
    return name ? join(company, name) : null
  }
  catch {
    return null
  }
}

export async function readLegacy(exportDir: string, companyDir: string): Promise<LegacyData> {
  const issues: Issue[] = []
  const vendors = loadVendors(exportDir, issues)
  const conditions = loadConditions(exportDir, issues)
  const { lines: costed, costingDate } = loadCosted(exportDir, issues)
  const data: LegacyData = { materials: loadMaterials(exportDir, issues), vendors, rates: loadRates(exportDir, issues),
    bom: loadBom(exportDir, issues), costed, costingDate, conditions, priceRows: [], oldBoms: [], issues }
  const prices = subfolder(companyDir, 'price')
  const olds = subfolder(companyDir, 'old', 'bom')
  if (!prices || !olds) issues.push({ kind: 'missing_file', message: 'price_lists or Old Product Bom folder not found' })
  for (const path of prices ? listInputs(prices, issues) : []) {
    const start = issues.length
    data.priceRows.push(...await readPriceList(path, vendors, conditions, issues))
    const material = /PriceList_(\d+)_/i.exec(path)?.[1]
    issues.slice(start).forEach((i) => { i.material ??= material ? code(material) : null })
  }
  for (const path of olds ? listInputs(olds, issues) : []) {
    const start = issues.length
    const bom = await readOldBom(path, vendors, issues)
    if (bom) data.oldBoms.push(bom)
    const product = bom?.product ?? /OldBOM_FY\d+_(\d+)_/i.exec(path)?.[1] ?? null
    issues.slice(start).forEach((i) => { i.product ??= product })
  }
  issues.push(...crossCheck(data))
  return data
}

/** Excel rows that SAP does not know or disagrees with, up to SAP's costing date. */
export function crossCheck(data: LegacyData): Issue[] {
  const cutoff = data.costingDate ?? '9999-12-31'
  const issues: Issue[] = []
  const seen = new Set<string>()
  for (const row of data.priceRows) {
    const once = (key: string, issue: Issue) => {
      if (!seen.has(key)) {
        seen.add(key)
        issues.push(issue)
      }
    }
    if (!row.vendor) {
      once(`u:${row.material}:${row.supplierRaw}`, { kind: 'not_in_sap', material: row.material, source: row.source,
        message: `'${row.supplierRaw}' is not a vendor in SAP; its prices are listed but not used in costing${row.per ? '' : '; its price unit is unknown'}` })
      continue
    }
    if (!data.conditions.some(c => c.vendor === row.vendor && c.material === row.material)) {
      once(`n:${row.material}:${row.vendor}`, { kind: 'no_sap_condition', material: row.material, source: row.source,
        message: `'${row.supplierRaw}' has no SAP price for this item; its Excel prices are listed but not used in costing` })
      continue
    }
    if (row.pending || !row.price || row.effective > cutoff) continue
    const cond = conditionsOn(data.conditions, row.material, row.effective).get(row.vendor)
    if (!cond || sameAsSap(row.price, row.per, cond)) continue
    issues.push(cond.validFrom === row.effective
      ? { kind: 'excel_sap_conflict', material: row.material, source: row.source,
          message: `Excel price ${row.price} ${row.currency} differs from SAP price ${cond.price} for the same date; SAP's is used` }
      : { kind: 'sap_not_updated', material: row.material, source: row.source,
          message: `Excel price ${row.price} ${row.currency} from ${row.effective} is not in SAP (SAP still has ${cond.price}); SAP's is used` })
  }
  return issues
}

const unit = (r: PriceRow) => (r.price && r.per ? r.price.div(r.per) : r.price)

/** 2026 price moves of known suppliers become historical, already-approved submissions carrying the remark. */
export function historicalSubmissions(data: LegacyData, oldDate: string) {
  const cutoff = data.costingDate ?? '9999-12-31'
  const known = data.priceRows.filter(r => r.vendor && !r.pending && r.price)
  return known.filter(r => r.effective > oldDate && r.effective <= cutoff).flatMap((row) => {
    const before = known.filter(r => r.vendor === row.vendor && r.material === row.material && r.effective < row.effective)
      .reduce<PriceRow | null>((a, b) => (!a || b.effective > a.effective ? b : a), null)
    if (before && unit(before)!.equals(unit(row)!)) return []
    return [{ row, previous: before?.price ?? null }]
  })
}

export async function runImport(db: DatabaseSync, exportDir: string, companyDir: string, actorId: number | null = null): Promise<ImportSummary> {
  const data = await readLegacy(exportDir, companyDir)
  const oldDate = data.oldBoms.map(b => b.costingDate).filter(Boolean).sort().at(-1) ?? '0000-00-00'
  const history = historicalSubmissions(data, oldDate)
  const counts = { materials: data.materials.size, vendors: data.vendors.size, rates: data.rates.length,
    bom_lines: data.bom.length, costed_lines: data.costed.length, conditions: data.conditions.length,
    price_rows: data.priceRows.length, old_boms: data.oldBoms.length, imported_reasons: history.length, issues: data.issues.length }
  const runId = transaction(db, () => {
    for (const table of ['materials', 'vendors', 'rates', 'bom_lines', 'costed_lines', 'conditions', 'price_rows',
      'old_bom_items', 'old_bom_suppliers', 'old_bom_totals', 'import_issues']) db.exec(`DELETE FROM ${table}`)
    db.exec('DELETE FROM submissions WHERE imported = 1')
    const run = db.prepare(`INSERT INTO import_runs (export_dir, company_dir, counts, costing_date, old_costing_date)
                            VALUES (?, ?, ?, ?, ?)`).run(exportDir, companyDir, JSON.stringify(counts), data.costingDate, oldDate)
    const id = Number(run.lastInsertRowid)
    writeLegacy(db, data, id)
    const insert = db.prepare(`INSERT INTO submissions (supplier_code, material, price, currency, per, effective_date, reason,
      status, previous_price, idempotency_key, submitted_at, decided_at, imported, source_file, source_sheet, source_row)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, 1, ?, ?, ?)`)
    for (const { row, previous } of history) {
      const at = `${row.effective}T00:00:00Z`
      insert.run(row.vendor!, row.material, row.price!.toString(), row.currency, (row.per ?? 1).toString(), row.effective,
        row.remark ?? '', previous?.toString() ?? null, `import:${row.source.file}:${row.source.row}`, at, at,
        row.source.file, row.source.sheet, row.source.row)
    }
    audit(db, { actorId, action: 'import', entity: 'import_run', entityId: String(id), newValue: counts })
    return id
  })
  return { runId, counts, issues: data.issues.length, costingDate: data.costingDate }
}

function writeLegacy(db: DatabaseSync, data: LegacyData, runId: number) {
  const s = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : v.toString())
  const add = (sql: string) => db.prepare(sql)
  const m = add('INSERT INTO materials VALUES (?, ?, ?, ?)')
  for (const x of data.materials.values()) m.run(x.code, x.description, x.kind, x.uom)
  const v = add('INSERT INTO vendors VALUES (?, ?, ?, ?, ?)')
  for (const x of data.vendors.values()) v.run(x.code, x.name, x.country, x.city, x.currency)
  const r = add('INSERT OR REPLACE INTO rates VALUES (?, ?, ?)')
  for (const x of data.rates) r.run(x.currency, x.validFrom, x.myr.toString())
  const b = add('INSERT INTO bom_lines VALUES (?, ?, ?, ?, ?, ?)')
  for (const x of data.bom) b.run(x.product, x.productName, x.item, x.material, x.qty.toString(), x.uom)
  const c = add('INSERT INTO costed_lines VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  for (const x of data.costed) c.run(x.product, x.productName, x.material, x.description, x.qty.toString(), x.unitCost.toString(), x.value.toString(), x.costingDate)
  const k = add('INSERT INTO conditions VALUES (?, ?, ?, ?, ?, ?, ?)')
  for (const x of data.conditions) k.run(x.vendor, x.material, x.price.toString(), x.currency, x.per.toString(), x.validFrom, x.validTo)
  const p = add(`INSERT INTO price_rows (material, vendor, supplier_raw, effective, price, currency, per, remark, pending, file, sheet, row)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  for (const x of data.priceRows) {
    p.run(x.material, x.vendor, x.supplierRaw, x.effective, s(x.price), x.currency, s(x.per), x.remark, x.pending ? 1 : 0,
      x.source.file, x.source.sheet, x.source.row)
  }
  const oi = add('INSERT INTO old_bom_items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const os = add('INSERT INTO old_bom_suppliers VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const ot = add('INSERT OR REPLACE INTO old_bom_totals VALUES (?, ?, ?, ?)')
  for (const bom of data.oldBoms) {
    ot.run(bom.product, bom.materialCost.toString(), bom.costingDate, bom.file)
    for (const item of bom.items) {
      oi.run(bom.product, bom.name, item.material, item.description, item.qty.toString(), s(item.unitCost),
        item.value.toString(), bom.costingDate, bom.file, item.source.row)
      for (const sup of item.suppliers) {
        const rate = sup.currency === 'MYR' ? '1' : s(bom.rates[sup.currency])
        os.run(bom.product, item.material, sup.supplierRaw, sup.vendor, sup.currency, sup.price.toString(), sup.per.toString(), rate)
      }
    }
  }
  const i = add('INSERT INTO import_issues (run_id, kind, message, material, product, file, sheet, row) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  for (const x of data.issues) {
    i.run(runId, x.kind, x.message, x.material ?? null, x.product ?? null, x.source?.file ?? null, x.source?.sheet ?? null, x.source?.row ?? null)
  }
}
