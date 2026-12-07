// Usage: node scripts/restore.ts <backup file> [database file] --yes
// Stop the app first. The current database is kept as <name>.before-restore.
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const [backup, dbArg] = process.argv.slice(2).filter(a => !a.startsWith('--'))
if (!backup || !existsSync(backup)) {
  console.error('Usage: node scripts/restore.ts <backup file> [database file] --yes')
  process.exit(1)
}
if (!process.argv.includes('--yes')) {
  console.error('This replaces the live database. Stop the app, then run again with --yes.')
  process.exit(1)
}
const check = new DatabaseSync(backup, { readOnly: true })
const ok = (check.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check
check.close()
if (ok !== 'ok') {
  console.error(`The backup failed its integrity check: ${ok}`)
  process.exit(1)
}
const db = resolve(dbArg ?? process.env.NUXT_DB_PATH ?? '.data/app.sqlite')
if (existsSync(db)) copyFileSync(db, `${db}.before-restore`)
for (const extra of ['-wal', '-shm']) rmSync(`${db}${extra}`, { force: true })
copyFileSync(backup, db)
console.log(`Restored ${backup} to ${db}`)
