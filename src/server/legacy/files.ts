import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import ExcelJS from 'exceljs'
import type { Issue } from './types.ts'

export const ALLOWED = new Set(['.csv', '.txt', '.xlsx'])
export const MAX_BYTES = 20 * 1024 * 1024

/** Input files in a folder: no Excel lock files, no other types, nothing over the size limit. */
export function listInputs(folder: string, issues: Issue[]): string[] {
  let names: string[]
  try {
    names = readdirSync(folder).sort()
  }
  catch {
    issues.push({ kind: 'missing_file', message: `Folder not found: ${folder}` })
    return []
  }
  const found: string[] = []
  for (const name of names) {
    const path = join(folder, name)
    if (name.startsWith('~$') || !statSync(path).isFile()) continue
    const ext = name.slice(name.lastIndexOf('.')).toLowerCase()
    if (!ALLOWED.has(ext)) issues.push({ kind: 'unsupported_type', message: `${name}: only .csv, .txt and .xlsx files are read` })
    else if (statSync(path).size > MAX_BYTES) issues.push({ kind: 'too_large', message: `${name}: larger than 20 MB, skipped` })
    else found.push(path)
  }
  return found
}

export function readText(path: string, issues: Issue[]): string | null {
  try {
    const raw = readFileSync(path)
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw)
    return text.replace(/^﻿/, '')
  }
  catch (error) {
    if (error instanceof TypeError) return new TextDecoder('windows-1252').decode(readFileSync(path))
    issues.push({ kind: 'source_problem', message: `${basename(path)}: cannot be read` })
    return null
  }
}

export async function openWorkbook(path: string, issues: Issue[]): Promise<ExcelJS.Workbook | null> {
  try {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(path)
    return wb
  }
  catch (error) {
    issues.push({ kind: 'source_problem', message: `${basename(path)}: not a readable Excel file (${(error as Error).name})` })
    return null
  }
}

/** A cell's plain value. Merged cells other than the top-left one count as empty; formulas give their saved result. */
export function cellValue(cell: ExcelJS.Cell): unknown {
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) return null
  const value = cell.value as unknown
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const v = value as { richText?: { text: string }[], result?: unknown, text?: string }
    if (v.richText) return v.richText.map(part => part.text).join('')
    if ('result' in v) return v.result ?? null
    if (v.text !== undefined) return v.text
    return null
  }
  return value ?? null
}

export function cellText(cell: ExcelJS.Cell): string | null {
  const value = cellValue(cell)
  if (value === null || value === undefined) return null
  const text = (value instanceof Date ? value.toISOString() : String(value)).trim()
  return text || null
}

export function rowCells(row: ExcelJS.Row, width: number): ExcelJS.Cell[] {
  return Array.from({ length: width }, (_, i) => row.getCell(i + 1))
}
