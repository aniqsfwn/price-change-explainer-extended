import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Decimal from 'decimal.js'
import { code, parseDate, parseNumber } from '../utils/money.ts'
import { readText } from './files.ts'
import type { BomLine, Condition, CostedLine, Issue, Material, Rate, Vendor } from './types.ts'

export const SAP_FILES = {
  bom: 'SAP_EXPORT_BOM.csv', costed: 'SAP_EXPORT_COSTED_BOM.csv', conditions: 'SAP_EXPORT_PRICE_CONDITIONS.csv',
  mara: 'SE16_MARA.txt', lfa1: 'SE16_LFA1.txt', tcurr: 'SE16_TCURR.txt',
}
type Row = Record<string, string> & { _line: string }

function find(folder: string, name: string, issues: Issue[]): string | null {
  const match = existsSync(folder) ? readdirSync(folder).find(n => n.toLowerCase() === name.toLowerCase()) : undefined
  if (!match) issues.push({ kind: 'missing_file', message: `${name} not found in the SAP export folder` })
  return match ? join(folder, match) : null
}

const german = (text: string | undefined) => parseNumber(text, { german: true })

/** Rows of an SAP list download, with the '*' group and '**' total lines checked. */
export function readReport(folder: string, name: string, issues: Issue[]): { banner: string[], rows: Row[] } {
  const path = find(folder, name, issues)
  const text = path ? readText(path, issues) : null
  if (text === null) return { banner: [], rows: [] }
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex(line => ['Product', 'Vendor'].includes(line.split(';')[0] ?? ''))
  if (start < 0) {
    issues.push({ kind: 'layout_unknown', message: `${name}: header line not found` })
    return { banner: lines, rows: [] }
  }
  const header = lines[start]!.split(';').map(h => h.trim())
  const rows: Row[] = []
  let group: Row[] = []
  lines.slice(start + 1).forEach((line, i) => {
    const fields = line.split(';').map(f => f.trim())
    const first = fields[0] ?? ''
    if (first.startsWith('-') || !fields.some(Boolean)) return
    if (first === '**') checkCount(name, fields, rows.length, 'total', issues)
    else if (first === '*') {
      checkGroup(name, fields, group, issues)
      group = []
    }
    else if (/^\d+$/.test(first)) {
      const row = Object.fromEntries(header.map((h, j) => [h, fields[j] ?? ''])) as Row
      row._line = String(start + i + 2)
      rows.push(row)
      group.push(row)
    }
  })
  return { banner: lines.slice(0, start), rows }
}

function checkCount(name: string, fields: string[], counted: number, what: string, issues: Issue[]) {
  const stated = fields.slice(1).find(f => /^\d+$/.test(f))
  if (stated !== undefined && Number(stated) !== counted) {
    issues.push({ kind: 'count_mismatch', message: `${name}: ${what} line says ${stated} rows, ${counted} found` })
  }
}

function checkGroup(name: string, fields: string[], group: Row[], issues: Issue[]) {
  const money = fields.slice(1).find(f => f.includes(','))
  if (money && group[0]?.Value !== undefined) {
    const stated = german(money)
    const counted = group.reduce((sum, r) => sum.plus(german(r.Value) ?? 0), new Decimal(0))
    if (!stated || !stated.equals(counted)) {
      issues.push({ kind: 'count_mismatch', message: `${name}: subtotal ${money} differs from the line sum ${counted}` })
    }
  }
  else checkCount(name, fields, group.length, 'group', issues)
}

function readTable(folder: string, name: string, issues: Issue[]): Record<string, string>[] {
  const path = find(folder, name, issues)
  const text = path ? readText(path, issues) : null
  if (text === null) return []
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex(line => line.includes('\t'))
  if (start < 0) return []
  const header = lines[start]!.split('\t')
  const rows = lines.slice(start + 1).filter(l => l.includes('\t'))
    .map(l => Object.fromEntries(header.map((h, j) => [h, l.split('\t')[j] ?? ''])))
  const stated = lines.slice(0, start).map(l => /Number of entries selected:\s*(\d+)/.exec(l)?.[1]).find(Boolean)
  if (stated && Number(stated) !== rows.length) {
    issues.push({ kind: 'count_mismatch', message: `${name}: says ${stated} entries, ${rows.length} found` })
  }
  return rows
}

const badRow = (name: string, row: Row): Issue =>
  ({ kind: 'bad_row', message: `${name} line ${row._line}: a number or date could not be read; the line is skipped` })

export function loadMaterials(folder: string, issues: Issue[]): Map<string, Material> {
  return new Map(readTable(folder, SAP_FILES.mara, issues).map(r => [code(r.MATNR), {
    code: code(r.MATNR), description: (r.MAKTX ?? '').trim(), kind: r.MTART ?? '', uom: r.MEINS ?? '' }]))
}

export function loadVendors(folder: string, issues: Issue[]): Map<string, Vendor> {
  return new Map(readTable(folder, SAP_FILES.lfa1, issues).map(r => [code(r.LIFNR), {
    code: code(r.LIFNR), name: (r.NAME1 ?? '').trim(), country: r.LAND1 ?? '', city: r.ORT01 ?? '', currency: r.WAERS ?? '' }]))
}

export function loadRates(folder: string, issues: Issue[]): Rate[] {
  const rates: Rate[] = []
  for (const r of readTable(folder, SAP_FILES.tcurr, issues)) {
    if (r.KURST !== 'M' || r.TCURR !== 'MYR') continue
    // SAP stores GDATU as 99999999 minus the date.
    const gdatu = (r.GDATU ?? '').trim()
    const validFrom = /^\d+$/.test(gdatu) ? parseDate(String(99999999 - Number(gdatu))) : null
    const rate = parseNumber(r.UKURS)
    if (!validFrom || !rate || rate.isZero()) {
      issues.push({ kind: 'bad_row', message: `${SAP_FILES.tcurr}: rate line for ${r.FCURR} could not be read; skipped` })
      continue
    }
    rates.push({ currency: r.FCURR ?? '', validFrom, myr: rate.div(parseNumber(r.FFACT || '1') ?? 1) })
  }
  return rates
}

export function loadBom(folder: string, issues: Issue[]): BomLine[] {
  return readReport(folder, SAP_FILES.bom, issues).rows.flatMap((r) => {
    const qty = german(r.Qty)
    if (!qty) {
      issues.push(badRow(SAP_FILES.bom, r))
      return []
    }
    return [{ product: code(r.Product), productName: (r['Product description'] ?? '').trim(), item: r.Item ?? '',
      material: code(r.Component), qty, uom: r.UoM ?? '' }]
  })
}

export function loadCosted(folder: string, issues: Issue[]): { lines: CostedLine[], costingDate: string | null } {
  const { banner, rows } = readReport(folder, SAP_FILES.costed, issues)
  const found = banner.map(l => /Costing date:\s*(\d{2}\.\d{2}\.\d{4})/.exec(l)?.[1]).find(Boolean)
  const costingDate = found ? parseDate(found) : null
  if (rows.length && !costingDate) {
    issues.push({ kind: 'layout_unknown', message: `${SAP_FILES.costed}: costing date not found, so no product can be compared` })
    return { lines: [], costingDate: null }
  }
  const lines = rows.flatMap((r) => {
    const [qty, unitCost, value] = [german(r.Qty), german(r['Unit cost']), german(r.Value)]
    if (!qty || !unitCost || !value) {
      issues.push(badRow(SAP_FILES.costed, r))
      return []
    }
    return [{ product: code(r.Product), productName: (r['Product description'] ?? '').trim(), material: code(r.Component),
      description: (r['Component description'] ?? '').trim(), qty, unitCost, value, costingDate: costingDate! }]
  })
  return { lines, costingDate }
}

export function loadConditions(folder: string, issues: Issue[]): Condition[] {
  return readReport(folder, SAP_FILES.conditions, issues).rows.flatMap((r) => {
    const price = german(r['Net price'])
    const [validFrom, validTo] = [parseDate(r['Valid from']), parseDate(r['Valid to'])]
    if (!price || !validFrom || !validTo) {
      issues.push(badRow(SAP_FILES.conditions, r))
      return []
    }
    return [{ vendor: code(r.Vendor), material: code(r.Material), price, currency: r.Crcy ?? '',
      per: german(r.Per) ?? new Decimal(1), validFrom, validTo }]
  })
}
