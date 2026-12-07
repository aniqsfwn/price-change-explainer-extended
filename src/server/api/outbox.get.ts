import { ROLES } from '../../shared/schemas.ts'

// Simulated email: notifications for this user, and the item managers' shared box.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ROLES)
  const shared = user.role === 'item_manager' ? 'OR to_user IS NULL' : ''
  return useDb().prepare(`SELECT id, at, subject, body FROM outbox WHERE to_user = ? ${shared} ORDER BY id DESC LIMIT 30`).all(user.id)
})
