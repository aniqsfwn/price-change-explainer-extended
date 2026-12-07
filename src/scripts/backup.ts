// Usage: node scripts/backup.ts [database file] [backup folder]
// Safe while the app runs: VACUUM INTO writes a consistent copy.
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = resolve(process.argv[2] ?? process.env.NUXT_DB_PATH ?? '.data/app.sqlite')
const dir = resolve(process.argv[3] ?? process.env.BACKUP_DIR ?? 'backups')
mkdirSync(dir, { recursive: true })
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
const target = join(dir, `app-${stamp}.sqlite`)
const source = new DatabaseSync(db)
source.prepare('VACUUM INTO ?').run(target)
source.close()
console.log(`Backup written: ${target}`)
