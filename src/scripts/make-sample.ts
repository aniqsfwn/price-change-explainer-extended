// Cuts the legacy folders down to a few products, keeping every file's own layout.
// Usage: node scripts/make-sample.ts <SAP export folder> <company folder> [out folder]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { code } from '../server/utils/money.ts'
import { loadBom, loadConditions, SAP_FILES } from '../server/legacy/sap-files.ts'

const PRODUCTS = ['200004', '200005', '200006']

const linesOf = (path: string) => readFileSync(path, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
const write = (path: string, lines: string[]) => writeFileSync(path, lines.join('\r\n') + '\r\n')

function setCount(line: string, count: number): string {
  const fields = line.split(';')
  const i = fields.findIndex((f, j) => j > 0 && /^\d+$/.test(f.trim()))
  fields[i] = String(count)
  return fields.join(';')
}

function cutReport(path: string, keep: (fields: string[]) => boolean): string[] {
  const lines = linesOf(path).filter(l => l !== '')
  const start = lines.findIndex(l => l.startsWith('-'))
  const out = lines.slice(0, start + 1)
  let group: string[] = []
  let total = 0
  for (const line of lines.slice(start + 1)) {
    const fields = line.split(';')
    if (/^\d+$/.test(fields[0] ?? '')) {
      if (keep(fields)) group.push(line)
    }
    else if (fields[0] === '*') {
      if (group.length) {
        out.push(...group, fields.slice(1).some(f => f.includes(',')) ? line : setCount(line, group.length))
        total += group.length
      }
      group = []
    }
    else if (fields[0] === '**') out.push(setCount(line, total))
  }
  return out
}

function cutTable(path: string, keep: Set<string>, column: string): string[] {
  const lines = linesOf(path).filter(l => l !== '')
  const start = lines.findIndex(l => l.includes('\t'))
  const index = lines[start]!.split('\t').indexOf(column)
  const rows = lines.slice(start + 1).filter(l => l.includes('\t') && keep.has(code(l.split('\t')[index])))
  const head = lines.slice(0, start + 1).map(l => (l.startsWith('Number of entries') ? l.replace(/\d+$/, String(rows.length)) : l))
  return [...head.slice(0, 2), '', ...head.slice(2), ...rows]
}

export function makeSample(exports: string, company: string, out: string, products = PRODUCTS): void {
  const wanted = new Set(products)
  const materials = new Set(loadBom(exports, []).filter(l => wanted.has(l.product)).map(l => l.material))
  const vendors = new Set(loadConditions(exports, []).filter(c => materials.has(c.material)).map(c => c.vendor))
  for (const sub of ['exports', 'company_files']) rmSync(join(out, sub), { recursive: true, force: true })
  const target = join(out, 'exports')
  mkdirSync(target, { recursive: true })
  write(join(target, SAP_FILES.bom), cutReport(join(exports, SAP_FILES.bom), f => wanted.has(code(f[0]))))
  write(join(target, SAP_FILES.costed), cutReport(join(exports, SAP_FILES.costed), f => wanted.has(code(f[0]))))
  write(join(target, SAP_FILES.conditions), cutReport(join(exports, SAP_FILES.conditions), f => materials.has(code(f[2]))))
  write(join(target, SAP_FILES.mara), cutTable(join(exports, SAP_FILES.mara), new Set([...materials, ...wanted]), 'MATNR'))
  write(join(target, SAP_FILES.lfa1), cutTable(join(exports, SAP_FILES.lfa1), vendors, 'LIFNR'))
  copyFileSync(join(exports, SAP_FILES.tcurr), join(target, SAP_FILES.tcurr))
  for (const folder of readdirSync(company)) {
    const from = join(company, folder)
    if (!statSync(from).isDirectory()) continue
    for (const name of readdirSync(from).filter(n => n.endsWith('.xlsx'))) {
      const numbers = [...name.matchAll(/_(\d{6})_/g)].map(m => m[1]!)
      if (numbers.some(n => materials.has(n) || wanted.has(n))) {
        mkdirSync(join(out, 'company_files', folder), { recursive: true })
        copyFileSync(join(from, name), join(out, 'company_files', folder, name))
      }
    }
  }
}

if (process.argv[1]?.endsWith('make-sample.ts')) {
  const [exports, company, out = '../sample_data'] = process.argv.slice(2)
  if (!exports || !company || !existsSync(exports) || !existsSync(company)) {
    console.error('Usage: node scripts/make-sample.ts <SAP export folder> <company folder> [out folder]')
    process.exit(1)
  }
  makeSample(exports, company, out)
  console.log(`Sample written to ${out} for products ${PRODUCTS.join(', ')}`)
}
