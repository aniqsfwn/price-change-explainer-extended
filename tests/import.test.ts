import { describe, expect, it } from '../src/test-kit.ts'
import { runImport } from '../src/server/legacy/import.ts'
import { all, importedDb, one, SAMPLE_COMPANY, SAMPLE_EXPORTS } from './helpers.ts'

describe('legacy import', () => {
  it('loads the sample files', async () => {
    const db = await importedDb()
    expect(all<{ product: string }>(db, 'SELECT DISTINCT product FROM costed_lines ORDER BY 1').map(r => r.product))
      .toEqual(['200004', '200005', '200006'])
    expect(one<{ n: number }>(db, 'SELECT count(DISTINCT material) AS n FROM price_rows').n).toBeGreaterThanOrEqual(30)
    expect(one<{ n: number }>(db, 'SELECT count(*) AS n FROM old_bom_totals').n).toBe(3)
    expect(one<{ d: string }>(db, 'SELECT costing_date AS d FROM import_runs').d).toBe('2026-12-01')
  })

  it('reads 3-decimal rates and text prices exactly', async () => {
    const db = await importedDb()
    expect(one<{ myr: string }>(db, "SELECT myr FROM rates WHERE currency = 'CNY' AND valid_from = '2024-04-01'").myr).toBe('0.655')
    const prices = all<{ price: string }>(db, "SELECT price FROM price_rows WHERE price LIKE '%.%'").map(r => Number(r.price))
    expect(Math.max(...prices)).toBeLessThan(1000)
  })

  it('flags suppliers SAP does not know and Excel/SAP conflicts', async () => {
    const db = await importedDb()
    const kinds = new Set(all<{ kind: string }>(db, 'SELECT kind FROM import_issues').map(r => r.kind))
    expect(kinds.has('not_in_sap')).toBe(true)
    expect(kinds.has('excel_sap_conflict')).toBe(true)
  })

  it('turns 2026 price moves into imported, approved reasons with their source', async () => {
    const db = await importedDb()
    const row = one<{ n: number, nosrc: number }>(db, `SELECT count(*) AS n, sum(source_file IS NULL) AS nosrc
      FROM submissions WHERE imported = 1 AND status = 'approved'`)
    expect(row.n).toBeGreaterThan(50)
    expect(row.nosrc).toBe(0)
    expect(one<{ n: number }>(db, "SELECT count(*) AS n FROM submissions WHERE effective_date > '2026-12-01'").n).toBe(0)
  })

  it('a re-run keeps real submissions and replaces imported ones', async () => {
    const db = await importedDb()
    db.prepare(`INSERT INTO submissions (supplier_code, material, price, currency, per, effective_date, reason, status,
      idempotency_key, submitted_at) VALUES ('100003', '100018', '11.90', 'MYR', '1', '2027-01-01', 'steel coil up 5%', 'pending', 'real-1', 'now')`).run()
    const before = one<{ n: number }>(db, 'SELECT count(*) AS n FROM submissions WHERE imported = 1').n
    await runImport(db, SAMPLE_EXPORTS, SAMPLE_COMPANY)
    expect(one<{ n: number }>(db, 'SELECT count(*) AS n FROM submissions WHERE imported = 1').n).toBe(before)
    expect(one<{ n: number }>(db, "SELECT count(*) AS n FROM submissions WHERE idempotency_key = 'real-1'").n).toBe(1)
    expect(one<{ n: number }>(db, "SELECT count(*) AS n FROM audit_log WHERE action = 'import'").n).toBe(2)
  })
})
