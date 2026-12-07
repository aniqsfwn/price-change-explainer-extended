import { updateUserSchema } from '../../../../shared/schemas.ts'
import { updateUser } from '../../../services/accounts.ts'

export default defineEventHandler(async (event) => {
  const admin = await requireRole(event, ['admin'])
  const id = idParam(event)
  const change = await readValid(event, updateUserSchema)
  if (id === admin.id && change.active === false) throw createError({ statusCode: 400, statusMessage: 'You cannot disable your own account.' })
  try {
    await updateUser(useDb(), admin.id, id, change, requestIdOf(event))
  }
  catch {
    throw createError({ statusCode: 404, statusMessage: 'No such account.' })
  }
  return { ok: true }
})
