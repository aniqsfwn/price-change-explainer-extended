import { basename } from 'node:path'
import Decimal from 'decimal.js'
import type ExcelJS from 'exceljs'
import { code, currencyIn, parseDate, parseNumber } from '../utils/money.ts'
import { cellText, cellValue, openWorkbook, rowCells } from './files.ts'
import { matchVendor } from './suppliers.ts'
import type { Condition, Issue, PriceRow, Vendor } from './types.ts'

const HEADERS: Record<string, string[]> = {
  date: ['date', 'eff. date', 'effective'],
  supplier: ['supplier', 'vendor', 'supplier name'],
  currency: ['cur', 'curr', 'ccy'],
  price: ['price', 'after', 'unit price', 'new price'],
  per: ['uom qty', 'per'],
  remark: ['why', 'remarks', 'supplier remarks', 'reason (supplier)'],
}
const LAYOUTS: [string, string][] = [['why', 'A'], ['uom qty', 'B'], ['new price', 'C'], ['after', 'D']]
const REQUIRED = ['date', 'supplier', 'currency', 'price']
const PENDING_FILL = 'FFF2CC'

function findHeader(ws: ExcelJS.Worksheet) {
  for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
    const texts = rowCells(ws.getRow(r), ws.columnCount).map(c => (cellText(c) ?? '').toLowerCase())
    const columns: Record<string, number> = {}
    for (const [field, names] of Object.entries(HEADERS)) {
      const i = texts.findIndex(t => names.includes(t))
      if (i >= 0) columns[field] = i
    }
    if (REQUIRED.every(f => f in columns)) {
      return { row: r, columns, layout: LAYOUTS.find(([m]) => texts.includes(m))?.[1] ?? '?' }
    }
  }
  return null
}

function materialCode(ws: ExcelJS.Worksheet, headerRow: number, file: string, issues: Issue[]): string | null {
  let inSheet: string | null = null
  for (let r = 1; r < headerRow && !inSheet; r++) {
    for (const cell of rowCells(ws.getRow(r), ws.columnCount)) {
      const found = /\b(\d{6})\b/.exec(cellText(cell) ?? '')
      if (found) {
        inSheet = found[1]!
        break
      }
    }
  }
  const named = /PriceList_(\d+)_/i.exec(file)?.[1]
  const inName = named ? code(named) : null
  if (inSheet && inName && inSheet !== inName) {
    issues.push({ kind: 'material_mismatch', message: `${file}: sheet says material ${inSheet}, file name says ${inName}`, material: inSheet })
  }
  return inSheet ?? inName
}

const isPending = (cells: ExcelJS.Cell[]) => cells.some((c) => {
  const fill = c.fill as { fgColor?: { argb?: string } } | undefined
  return (fill?.fgColor?.argb ?? '').toUpperCase().endsWith(PENDING_FILL)
})

function sapPer(vendor: string | null, material: string, conditions: Condition[]): Decimal | null {
  const mine = conditions.filter(c => c.vendor === vendor && c.material === material)
  return mine.length ? mine.reduce((a, b) => (b.validFrom > a.validFrom ? b : a)).per : null
}

export async function readPriceList(path: string, vendors: Map<string, Vendor>, conditions: Condition[],
  issues: Issue[]): Promise<PriceRow[]> {
  const file = basename(path)
  const wb = await openWorkbook(path, issues)
  const ws = wb?.worksheets[0]
  if (!ws) return []
  const header = findHeader(ws)
  if (!header) {
    issues.push({ kind: 'layout_unknown', message: `${file}: no price-list header row recognised` })
    return []
  }
  const material = materialCode(ws, header.row, file, issues)
  if (!material) return []
  const rows: PriceRow[] = []
  let supplier: string | null = null
  for (let r = header.row + 1; r <= ws.rowCount; r++) {
    const cells = rowCells(ws.getRow(r), Math.max(ws.columnCount, 10))
    const get = (field: string) => (field in header.columns ? cellValue(cells[header.columns[field]!]!) : null)
    const written = get('supplier') !== null ? String(get('supplier')).trim() : ''
    // Layout C writes the supplier once (often merged) for the rows below it.
    if (written) supplier = written
    else if (header.layout !== 'C') supplier = null
    const effective = parseDate(get('date'))
    if (!effective || !supplier) continue
    const source = { file, sheet: ws.name, row: r }
    const currency = String(get('currency') ?? '').trim()
    const rawPrice = get('price')
    const named = typeof rawPrice === 'string' ? currencyIn(rawPrice) : null
    if (named && named !== currency) {
      issues.push({ kind: 'currency_mismatch', message: `price '${rawPrice}' is not in ${currency}`, material, source })
    }
    const vendor = matchVendor(supplier, vendors)
    const rawPer = get('per')
    let per = typeof rawPer === 'number' ? parseNumber(rawPer) : null
    if (!per && String(rawPer ?? '').trim().toLowerCase() === 'pc') per = new Decimal(1)
    const remark = get('remark')
    rows.push({ material, supplierRaw: supplier, vendor, currency, price: parseNumber(rawPrice),
      per: per ?? sapPer(vendor, material, conditions), effective,
      remark: remark === null ? null : (String(remark).trim() || null), pending: isPending(cells), layout: header.layout, source })
  }
  return rows
}
