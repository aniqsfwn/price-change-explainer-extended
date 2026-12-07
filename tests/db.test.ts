import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from '../src/test-kit.ts'
import { audit } from '../src/server/db/audit.ts'
import { migrationLevel, openDb } from '../src/server/db/db.ts'

const tempDb = () => join(mkdtempSync(join(tmpdir(), 'pcx-')), 'test.sqlite')

describe('database', () => {
  it('runs migrations once and records the level', () => {
    const path = tempDb()
    const first = openDb(path)
    const level = migrationLevel(first)
    first.close()
    const again = openDb(path)
    expect(migrationLevel(again)).toBe(level)
    expect(level).toBeGreaterThanOrEqual(1)
  })

  it('never lets the application change or delete an audit record', () => {
    const db = openDb(tempDb())
    audit(db, { actorId: null, action: 'test', entity: 'demo', entityId: '1', newValue: { a: 1 } })
    expect(() => db.exec("UPDATE audit_log SET action = 'x'")).toThrow(/append-only/)
    expect(() => db.exec('DELETE FROM audit_log')).toThrow(/append-only/)
    expect(db.prepare('SELECT count(*) AS n FROM audit_log').get()).toEqual({ n: 1 })
  })

  it('keeps prices as exact text', () => {
    const db = openDb(tempDb())
    db.prepare("INSERT INTO users (email, name, role, password_hash) VALUES ('s@x.test', 'S', 'supplier', 'h')").run()
    db.prepare(`INSERT INTO submissions (supplier_code, material, price, currency, per, effective_date, reason,
                status, idempotency_key, submitted_by, submitted_at)
                VALUES ('100009', '100005', '0.1234', 'MYR', '1', '2027-01-01', 'x', 'pending', 'k1', 1, 'now')`).run()
    expect(db.prepare('SELECT price, typeof(price) AS t FROM submissions').get()).toEqual({ price: '0.1234', t: 'text' })
  })
})
