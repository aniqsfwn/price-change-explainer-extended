import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { SAP_FILES } from '../../legacy/sap-files.ts'

const body = z.object({ path: z.string().trim().min(1).max(400), kind: z.enum(['exports', 'company']) })

export function describeFolder(path: string, kind: 'exports' | 'company'): { ok: boolean, message: string } {
  if (!existsSync(path) || !statSync(path).isDirectory()) return { ok: false, message: 'That folder does not exist.' }
  const names = readdirSync(path)
  if (kind === 'exports') {
    const found = Object.values(SAP_FILES).filter(f => names.some(n => n.toLowerCase() === f.toLowerCase()))
    return found.length === 6 ? { ok: true, message: 'Found all 6 SAP export files.' }
      : { ok: false, message: `Found ${found.length} of the 6 SAP export files (SAP_EXPORT_*.csv and SE16_*.txt).` }
  }
  const sub = (word: string) => names.find(n => n.toLowerCase().includes(word) && statSync(join(path, n)).isDirectory())
  const prices = sub('price')
  const olds = sub('old')
  const count = (n?: string) => (n ? readdirSync(join(path, n)).filter(f => f.endsWith('.xlsx')).length : 0)
  return prices && olds && count(prices) && count(olds)
    ? { ok: true, message: `Found ${count(prices)} price lists and ${count(olds)} old BOM files.` }
    : { ok: false, message: "Expected a 'price_lists' and an 'Old Product Bom' folder with Excel files inside." }
}

export default defineEventHandler(async (event) => {
  requireSetup(event)
  const { path, kind } = await readValid(event, body)
  return describeFolder(path.replace(/^"|"$/g, ''), kind)
})
