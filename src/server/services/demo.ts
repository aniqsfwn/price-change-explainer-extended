import type { DatabaseSync } from 'node:sqlite'
import { createUser } from './accounts.ts'

// Demo mode only (NUXT_USE_SAMPLE=true): stated demo accounts and the 2027 quotes as pending submissions.
export const DEMO_PASSWORD = 'Demo-Only-2026!'
export const DEMO_USERS = [
  { email: 'bintang@demo.test', name: 'Bintang Supplies (demo)', role: 'supplier', supplierCode: '100003' },
  { email: 'dongguan@demo.test', name: 'Dongguan Hengtai (demo)', role: 'supplier', supplierCode: '100011' },
  { email: 'manager@demo.test', name: 'Item Manager (demo)', role: 'item_manager' },
  { email: 'buyer@demo.test', name: 'Procurement (demo)', role: 'procurement' },
] as const

export async function seedDemo(db: DatabaseSync): Promise<void> {
  if (db.prepare('SELECT 1 FROM users WHERE demo = 1').get()) return
  for (const u of DEMO_USERS) {
    await createUser(db, null, { ...u, supplierCode: 'supplierCode' in u ? u.supplierCode : null, password: DEMO_PASSWORD, demo: true })
  }
  const quotes = db.prepare(`SELECT p.* FROM price_rows p WHERE p.vendor IS NOT NULL AND p.pending = 0 AND p.price IS NOT NULL
    AND p.effective > (SELECT costing_date FROM import_runs ORDER BY id DESC LIMIT 1)
    AND p.vendor IN (SELECT DISTINCT vendor FROM conditions WHERE material = p.material)`).all() as Record<string, string | number | null>[]
  const insert = db.prepare(`INSERT OR IGNORE INTO submissions (supplier_code, material, price, currency, per, effective_date, reason,
    status, idempotency_key, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
  for (const q of quotes) {
    insert.run(String(q.vendor), String(q.material), String(q.price), String(q.currency), String(q.per ?? '1'), String(q.effective),
      String(q.remark ?? '').trim() || '(no reason given in the price list)', `demo:${q.file}:${q.row}`, `${q.effective}T00:00:00Z`)
  }
}
