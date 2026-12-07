import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { describe, expect, it } from '../src/test-kit.ts'
import { openDb } from '../src/server/db/db.ts'
import { one, tempDir } from './helpers.ts'

const script = (name: string) => resolve(import.meta.dirname, '../src/scripts', name)
const insert = (path: string, key: string) => {
  const db = openDb(path)
  db.prepare(`INSERT INTO submissions (supplier_code, material, price, currency, per, effective_date, reason, status, idempotency_key, submitted_at)
    VALUES ('100003', '100018', '12.00', 'MYR', '1', ?, 'steel coil up', 'pending', ?, 'now')`).run(key === 'after-backup' ? '2027-02-01' : '2027-01-01', key)
  db.close()
}
const count = (path: string, key: string) => {
  const db = openDb(path)
  const n = one<{ n: number }>(db, 'SELECT count(*) n FROM submissions WHERE idempotency_key = ?', key).n
  db.close()
  return n
}

describe('backup and restore (PR-5)', () => {
  it('brings back a submission made before the backup and drops one made after', () => {
    const dir = tempDir()
    const db = join(dir, 'app.sqlite')
    insert(db, 'before-backup')
    const out = execFileSync(process.execPath, [script('backup.ts'), db, join(dir, 'backups')], { encoding: 'utf8' })
    const file = /Backup written: (.+\.sqlite)/.exec(out)![1]!
    insert(db, 'after-backup')
    expect(count(db, 'after-backup')).toBe(1)
    execFileSync(process.execPath, [script('restore.ts'), file, db, '--yes'], { encoding: 'utf8' })
    expect(count(db, 'before-backup')).toBe(1)
    expect(count(db, 'after-backup')).toBe(0)
  })
})
