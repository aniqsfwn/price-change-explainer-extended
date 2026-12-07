import { randomBytes } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import type { DatabaseSync } from 'node:sqlite'
import { audit } from '../db/audit.ts'
import type { NewUser } from '../../shared/schemas.ts'
import { WorkflowError } from './submissions.ts'

export const MAX_FAILURES = 5
export const LOCK_MINUTES = 15

export interface SessionUser { id: number, email: string, name: string, role: string, supplierCode: string | null }
interface UserRow { id: number, email: string, name: string, role: string, supplier_code: string | null, password_hash: string,
  active: number, failed_logins: number, locked_until: string | null, demo: number, created_at: string,
  password_changed_at: string | null }

// A fixed dummy hash keeps the timing of "no such user" close to "wrong password".
const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$4v0iSeFhTZxN+4VxuX9eYb0dLx2XxV6eQh6n2bE3y0M'

export const hashPassword = (password: string) => hash(password)

export function toSessionUser(row: UserRow): SessionUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role, supplierCode: row.supplier_code }
}

export function publicUser(row: UserRow) {
  return { ...toSessionUser(row), active: row.active === 1, locked: Boolean(row.locked_until && row.locked_until > new Date().toISOString()),
    demo: row.demo === 1, createdAt: row.created_at }
}

export async function createUser(db: DatabaseSync, actorId: number | null, user: NewUser & { demo?: boolean },
  requestId: string | null = null): Promise<SessionUser> {
  const result = db.prepare(`INSERT INTO users (email, name, role, supplier_code, password_hash, demo) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(user.email.toLowerCase(), user.name, user.role, user.role === 'supplier' ? (user.supplierCode ?? null) : null,
      await hashPassword(user.password), user.demo ? 1 : 0)
  const id = Number(result.lastInsertRowid)
  audit(db, { actorId, action: 'account_created', entity: 'user', entityId: String(id), requestId,
    newValue: { email: user.email, role: user.role, supplierCode: user.supplierCode ?? null } })
  return toSessionUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow)
}

export function listUsers(db: DatabaseSync) {
  return (db.prepare('SELECT * FROM users ORDER BY role, email').all() as unknown as UserRow[]).map(publicUser)
}

/** The account behind a session, or null if it is disabled or its password changed after the session began. */
export function activeUser(db: DatabaseSync, id: number, loggedInAt: string | undefined): SessionUser | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(id) as unknown as UserRow | undefined
  if (!row) return null
  if (row.password_changed_at && !(loggedInAt && loggedInAt > row.password_changed_at)) return null
  return toSessionUser(row)
}

/** Removes the name and email of a disabled account; its submissions and audit rows keep the account number. */
export function deleteUser(db: DatabaseSync, actorId: number, id: number, requestId: string | null): void {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow | undefined
  if (!row) throw new WorkflowError('No such account.', 404)
  if (row.active === 1) throw new WorkflowError('Disable the account before deleting it.', 409)
  db.prepare(`UPDATE users SET email = ?, name = 'Deleted account', password_hash = ?, failed_logins = 0, locked_until = NULL,
    password_changed_at = ? WHERE id = ?`)
    .run(`deleted-${id}@deleted.invalid`, `deleted:${randomBytes(16).toString('hex')}`, new Date().toISOString(), id)
  audit(db, { actorId, action: 'account_deleted', entity: 'user', entityId: String(id), requestId, newValue: { role: row.role } })
}

export async function updateUser(db: DatabaseSync, actorId: number, id: number, change: { active?: boolean, password?: string },
  requestId: string | null): Promise<void> {
  const before = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow | undefined
  if (!before) throw new Error('No such account')
  if (change.active !== undefined) {
    db.prepare('UPDATE users SET active = ?, failed_logins = 0, locked_until = NULL WHERE id = ?').run(change.active ? 1 : 0, id)
    audit(db, { actorId, action: change.active ? 'account_enabled' : 'account_disabled', entity: 'user', entityId: String(id),
      oldValue: { active: before.active === 1 }, newValue: { active: change.active }, requestId })
  }
  if (change.password) {
    db.prepare('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, password_changed_at = ? WHERE id = ?')
      .run(await hashPassword(change.password), new Date().toISOString(), id)
    audit(db, { actorId, action: 'password_reset', entity: 'user', entityId: String(id), requestId })
  }
}

export type LoginResult = { ok: true, user: SessionUser } | { ok: false, message: string }

export async function attemptLogin(db: DatabaseSync, email: string, password: string, requestId: string): Promise<LoginResult> {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase()) as unknown as UserRow | undefined
  const fail = (message: string, userId: number | null): LoginResult => {
    audit(db, { actorId: userId, action: 'login_failed', entity: 'user', entityId: userId ? String(userId) : null, requestId,
      newValue: { email: email.trim().toLowerCase() } })
    return { ok: false, message }
  }
  const now = new Date()
  if (!row) {
    await verify(DUMMY_HASH, password).catch(() => false)
    return fail('Wrong email or password.', null)
  }
  if (row.locked_until && row.locked_until > now.toISOString()) {
    return fail(`This account is locked after too many wrong passwords. Try again after ${row.locked_until.slice(11, 16)} UTC or ask the administrator.`, row.id)
  }
  const good = row.active === 1 && await verify(row.password_hash, password).catch(() => false)
  if (!good) {
    const failures = row.failed_logins + 1
    const lock = failures >= MAX_FAILURES ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() : null
    db.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').run(lock ? 0 : failures, lock, row.id)
    // A disabled account gets the same answer as a wrong password, so the message never confirms an email exists.
    return fail('Wrong email or password.', row.id)
  }
  db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(row.id)
  audit(db, { actorId: row.id, action: 'login', entity: 'user', entityId: String(row.id), requestId })
  return { ok: true, user: toSessionUser(row) }
}
