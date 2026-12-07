import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from '../src/test-kit.ts'
import type { DatabaseSync } from 'node:sqlite'
import { activeUser, attemptLogin, createUser, deleteUser, updateUser } from '../src/server/services/accounts.ts'
import { compareProduct } from '../src/server/costing/compare.ts'
import { createSubmission, decide, exportApproved, listForSupplier, managerQueue, supplierItems, WorkflowError } from '../src/server/services/submissions.ts'
import { all, asSupplier, importedDb, one, tempDir } from './helpers.ts'
import type { SubmissionInput } from '../src/shared/schemas.ts'

let db: DatabaseSync
let supplier: { id: number, supplierCode: string }
let other: { id: number, supplierCode: string }
let manager: { id: number }

const input = (over: Partial<SubmissionInput> = {}): SubmissionInput => ({ material: '100018', price: '12.40', currency: 'MYR', per: '1',
  effectiveDate: '2027-01-01', reason: 'Stainless steel coil price up again', idempotencyKey: randomUUID(), ...over })

beforeEach(async () => {
  db = await importedDb()
  supplier = asSupplier(await createUser(db, null, { email: 'bintang@demo.test', name: 'Bintang', role: 'supplier', supplierCode: '100003', password: 'correct horse 1' }))
  other = asSupplier(await createUser(db, null, { email: 'sinar@demo.test', name: 'Sinar', role: 'supplier', supplierCode: '100004', password: 'correct horse 2' }))
  manager = await createUser(db, null, { email: 'im@demo.test', name: 'Item Manager', role: 'item_manager', password: 'correct horse 3' })
})

describe('accounts', () => {
  it('locks an account after 5 wrong passwords', async () => {
    for (let i = 0; i < 5; i++) expect((await attemptLogin(db, 'bintang@demo.test', 'wrong', 'r')).ok).toBe(false)
    const locked = await attemptLogin(db, 'bintang@demo.test', 'correct horse 1', 'r')
    expect(locked.ok).toBe(false)
    expect(!locked.ok && locked.message).toMatch(/locked/i)
    expect(all(db, "SELECT * FROM audit_log WHERE action = 'login_failed'").length).toBe(6)
  })

  it('stores argon2 hashes and never returns them', async () => {
    const row = one<{ password_hash: string }>(db, 'SELECT password_hash FROM users WHERE id = ?', supplier.id)
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true)
    const ok = await attemptLogin(db, 'BINTANG@demo.test', 'correct horse 1', 'r')
    expect(ok.ok && JSON.stringify(ok.user)).not.toMatch(/argon2/)
  })

  it('refuses a disabled account with the same message as a wrong password', async () => {
    await updateUser(db, manager.id, supplier.id, { active: false }, 'r')
    const disabled = await attemptLogin(db, 'bintang@demo.test', 'correct horse 1', 'r')
    const unknown = await attemptLogin(db, 'nobody@demo.test', 'correct horse 1', 'r')
    expect(disabled.ok).toBe(false)
    expect(!disabled.ok && disabled.message).toBe(!unknown.ok && unknown.message)
  })

  it('ends sessions that began before a password reset', async () => {
    const before = new Date(Date.now() - 1000).toISOString()
    expect(activeUser(db, supplier.id, before)).not.toBeNull()
    await updateUser(db, manager.id, supplier.id, { password: 'a new horse 123' }, 'r')
    expect(activeUser(db, supplier.id, before)).toBeNull()
    expect(activeUser(db, supplier.id, undefined)).toBeNull()
    expect(activeUser(db, supplier.id, new Date(Date.now() + 1000).toISOString())).not.toBeNull()
  })

  it('deletes only a disabled account, removing its name and email but keeping its records', async () => {
    createSubmission(db, supplier, input(), 'r')
    expect(() => deleteUser(db, manager.id, supplier.id, 'r')).toThrow(WorkflowError)
    await updateUser(db, manager.id, supplier.id, { active: false }, 'r')
    deleteUser(db, manager.id, supplier.id, 'r')
    const row = one<{ email: string, name: string, active: number }>(db, 'SELECT email, name, active FROM users WHERE id = ?', supplier.id)
    expect(row).toEqual({ email: `deleted-${supplier.id}@deleted.invalid`, name: 'Deleted account', active: 0 })
    expect((await attemptLogin(db, 'bintang@demo.test', 'correct horse 1', 'r')).ok).toBe(false)
    expect(all(db, 'SELECT id FROM submissions WHERE submitted_by = ?', supplier.id).length).toBe(1)
    const log = one<{ new_value: string | null }>(db, "SELECT new_value FROM audit_log WHERE action = 'account_deleted'")
    expect(String(log.new_value)).not.toMatch(/bintang/i)
  })
})

describe('submissions', () => {
  it('offers a supplier only the items SAP buys from it', () => {
    const mine = supplierItems(db, '100003').map(i => i.material)
    expect(mine).toContain('100018')
    expect(supplierItems(db, '100003').every(i => i.material.length === 6)).toBe(true)
  })

  it('refuses an item the supplier does not supply (focus 1)', () => {
    expect(() => createSubmission(db, other, input({ material: '100013' }), 'r')).toThrow(WorkflowError)
  })

  it('shows a supplier only its own submissions', () => {
    createSubmission(db, supplier, input(), 'r')
    expect(listForSupplier(db, other.supplierCode).filter(s => !s.imported)).toEqual([])
    expect(listForSupplier(db, supplier.supplierCode).filter(s => !s.imported).length).toBe(1)
  })

  it('stops double submissions (focus 2)', () => {
    const first = input()
    createSubmission(db, supplier, first, 'r')
    expect(() => createSubmission(db, supplier, first, 'r')).toThrow(/already/)
    expect(() => createSubmission(db, supplier, input(), 'r')).toThrow(/already/)
    expect(one<{ n: number }>(db, "SELECT count(*) n FROM submissions WHERE imported = 0").n).toBe(1)
  })

  it('flags a change above 30 percent', () => {
    const s = createSubmission(db, supplier, input({ price: '30.00' }), 'r')
    expect(s.flaggedLarge).toBe(true)
    expect(createSubmission(db, supplier, input({ price: '11.60', effectiveDate: '2027-02-01' }), 'r').flaggedLarge).toBe(false)
  })

  it('approves into the price from its date, rejects with a reason, and audits both', () => {
    const a = createSubmission(db, supplier, input({ price: '20.00' }), 'r')
    const b = createSubmission(db, supplier, input({ effectiveDate: '2027-03-01' }), 'r')
    expect(managerQueue(db).map(s => s.id)).toEqual(expect.arrayContaining([a.id, b.id]))
    expect(() => decide(db, manager.id, b.id, { approve: false }, 'r')).toThrow(/reason/)
    decide(db, manager.id, b.id, { approve: false, reason: 'Not agreed with buyer' }, 'r')
    decide(db, manager.id, a.id, { approve: true }, 'r')
    expect(() => decide(db, manager.id, a.id, { approve: true }, 'r')).toThrow(/already/)
    const cmp = compareProduct(db, '200004', { at: '2027-01-01', includePending: false })
    expect(cmp.items.find(i => i.material === '100018')!.reasons.some(r => r.submissionId === a.id)).toBe(true)
    const actions = all<{ action: string }>(db, 'SELECT action FROM audit_log').map(r => r.action)
    expect(actions).toEqual(expect.arrayContaining(['submission_created', 'submission_rejected', 'submission_approved', 'price_changed']))
    expect(one<{ n: number }>(db, 'SELECT count(*) n FROM outbox').n).toBeGreaterThanOrEqual(2)
  })

  it('exports approved prices for SAP once, in SAP layout', () => {
    const a = createSubmission(db, supplier, input({ price: '1234.5' }), 'r')
    decide(db, manager.id, a.id, { approve: true }, 'r')
    const out = exportApproved(db, manager.id, tempDir(), 'r')
    expect(out.rows).toBe(1)
    const text = readFileSync(out.path, 'utf8')
    expect(text).toMatch(/0000100003;[^;]*;000000000000100018;[^;]*;1\.234,50;MYR;1;01\.01\.2027/)
    expect(exportApproved(db, manager.id, tempDir(), 'r').rows).toBe(0)
  })
})
