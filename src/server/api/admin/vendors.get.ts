export default defineEventHandler(async (event) => {
  await requireRole(event, ['admin'])
  return useDb().prepare('SELECT code, name, currency FROM vendors ORDER BY name').all()
})
