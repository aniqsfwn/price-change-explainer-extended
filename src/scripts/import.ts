// Usage: node scripts/import.ts [SAP export folder] [company folder]   (defaults: NUXT_EXPORT_DIR, NUXT_COMPANY_DIR)
// Read-only on the legacy folders; safe to run again: real submissions are kept, imported data is replaced.
import { resolve } from 'node:path'
import { openDb } from '../server/db/db.ts'
import { runImport } from '../server/legacy/import.ts'

const exportDir = process.argv[2] ?? process.env.NUXT_EXPORT_DIR
const companyDir = process.argv[3] ?? process.env.NUXT_COMPANY_DIR
if (!exportDir || !companyDir) {
  console.error('Usage: node scripts/import.ts <SAP export folder> <company folder>')
  process.exit(1)
}
const db = openDb(resolve(process.env.NUXT_DB_PATH ?? '.data/app.sqlite'))
const summary = await runImport(db, resolve(exportDir), resolve(companyDir))
console.log(JSON.stringify(summary, null, 2))
