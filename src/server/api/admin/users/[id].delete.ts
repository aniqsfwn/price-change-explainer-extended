import { deleteUser } from '../../../services/accounts.ts'

export default defineEventHandler(async (event) => {
  const admin = await requireRole(event, ['admin'])
  const id = idParam(event)
  if (id === admin.id) throw createError({ statusCode: 400, statusMessage: 'You cannot delete your own account.' })
  try {
    deleteUser(useDb(), admin.id, id, requestIdOf(event))
  }
  catch (error) {
    asHttpError(error)
  }
  return { ok: true }
})
