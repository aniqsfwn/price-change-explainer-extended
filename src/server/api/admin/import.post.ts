import { runImport } from '../../legacy/import.ts'

export default defineEventHandler(async (event) => {
  const admin = await requireRole(event, ['admin'])
  const { exportDir, companyDir } = dataFolders()
  if (!exportDir || !companyDir) throw createError({ statusCode: 400, statusMessage: 'The data folders are not configured.' })
  return runImport(useDb(), exportDir, companyDir, admin.id)
})
