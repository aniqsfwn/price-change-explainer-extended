import { basename } from 'node:path'
import Decimal from 'decimal.js'
import type ExcelJS from 'exceljs'
import { code, parseDate, parseNumber, roundValue } from '../utils/money.ts'
import { cellText, cellValue, openWorkbook, rowCells } from './files.ts'
import { matchVendor } from './suppliers.ts'
import type { Issue, OldBom, Vendor } from './types.ts'

const COLUMNS: Record<string, string> = { part: 'part no', description: 'part description', qty: 'qty', supplier: 'supplier',
  currency: 'cur', price: 'price', per: 'per', myr: 'myr / unit', unit: 'unit cost (avg)', value: 'ext. cost' }

function findSheet(wb: ExcelJS.Workbook) {
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
      const texts = rowCells(ws.getRow(r), ws.columnCount).map(c => (cellText(c) ?? '').toLowerCase())
      if (texts.includes('part no')) {
        const col: Record<string, number> = {}
        for (const [k, v] of Object.entries(COLUMNS)) if (texts.includes(v)) col[k] = texts.indexOf(v)
        return { ws, headerRow: r, col }
      }
    }
  }
  return null
}

/** The non-empty values to the right of a label in the header block. */
function besideLabel(ws: ExcelJS.Worksheet, label: string, before: number): unknown[] {
  for (let r = 1; r < before; r++) {
    const values = rowCells(ws.getRow(r), ws.columnCount).map(cellValue)
    const i = values.findIndex(v => String(v ?? '').trim().toLowerCase().replace(/:$/, '') === label)
    if (i >= 0) return values.slice(i + 1).filter(v => v !== null && v !== '')
  }
  return []
}

function readRates(wb: ExcelJS.Workbook): Record<string, Decimal> {
  const sheet = wb.getWorksheet('FX Rates')
  const rates: Record<string, Decimal> = {}
  sheet?.eachRow((row) => {
    const [name, value] = [cellValue(row.getCell(1)), cellValue(row.getCell(2))]
    if (typeof name === 'string' && name.trim().length === 3 && typeof value === 'number') rates[name.trim().toUpperCase()] = parseNumber(value)!
  })
  return rates
}

export async function readOldBom(path: string, vendors: Map<string, Vendor>, issues: Issue[]): Promise<OldBom | null> {
  const file = basename(path)
  const wb = await openWorkbook(path, issues)
  if (!wb) return null
  const found = findSheet(wb)
  if (!found) {
    issues.push({ kind: 'layout_unknown', message: `${file}: no 'Part No' header found` })
    return null
  }
  const { ws, headerRow, col } = found
  const product = besideLabel(ws, 'product', headerRow)
  const bom: OldBom = { product: code(product[0] ?? ''), name: String(product[1] ?? '').trim(),
    costingDate: parseDate(besideLabel(ws, 'costing date', headerRow)[0]), items: [], materialCost: new Decimal(0),
    rates: readRates(wb), file }
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const cells = rowCells(ws.getRow(r), Math.max(ws.columnCount, 14))
    const get = (k: string) => (k in col ? cellValue(cells[col[k]!]!) : null)
    if (String(cellValue(cells[0]!) ?? '').trim().toUpperCase().startsWith('TOTAL MATERIAL COST')) {
      bom.materialCost = parseNumber(get('value')) ?? new Decimal(0)
      break
    }
    const source = { file, sheet: ws.name, row: r }
    const part = String(get('part') ?? '').trim()
    if (/^\d+$/.test(part)) {
      bom.items.push({ material: code(part), description: String(get('description') ?? '').trim(),
        qty: parseNumber(get('qty')) ?? new Decimal(0), unitCost: parseNumber(get('unit')),
        value: parseNumber(get('value')) ?? new Decimal(0), suppliers: [], source })
    }
    const supplier = String(get('supplier') ?? '').trim()
    const price = parseNumber(get('price'))
    if (supplier && price && bom.items.length) {
      bom.items.at(-1)!.suppliers.push({ supplierRaw: supplier, vendor: matchVendor(supplier, vendors),
        currency: String(get('currency') ?? '').trim(), price, per: parseNumber(get('per')) ?? new Decimal(1),
        myrPerUnit: parseNumber(get('myr')) })
    }
  }
  const sum = bom.items.reduce((s, i) => s.plus(i.value), new Decimal(0))
  if (!roundValue(sum).equals(roundValue(bom.materialCost))) {
    issues.push({ kind: 'count_mismatch', message: `${file}: item values do not add up to the material total`, product: bom.product })
  }
  return bom
}
