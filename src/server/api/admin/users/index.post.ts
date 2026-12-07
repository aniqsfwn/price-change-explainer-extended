import { newUserSchema } from '../../../../shared/schemas.ts'
import { createUser } from '../../../services/accounts.ts'

export default defineEventHandler(async (event) => {
  const admin = await requireRole(event, ['admin'])
  const input = await readValid(event, newUserSchema)
  const db = useDb()
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(input.email)) {
    throw createError({ statusCode: 409, statusMessage: 'An account with this email already exists.' })
  }
  if (input.role === 'supplier' && !db.prepare('SELECT 1 FROM vendors WHERE code = ?').get(input.supplierCode ?? '')) {
    throw createError({ statusCode: 400, statusMessage: 'That supplier is not in the SAP vendor list.' })
  }
  setResponseStatus(event, 201)
  return createUser(db, admin.id, input, requestIdOf(event))
})
