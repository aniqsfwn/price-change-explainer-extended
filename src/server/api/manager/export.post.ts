import { exportApproved } from '../../services/submissions.ts'

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ['item_manager'])
  const result = exportApproved(useDb(), user.id, useRuntimeConfig().sapExportDir, requestIdOf(event))
  return { rows: result.rows, file: result.path ? result.path.split(/[\\/]/).at(-1) : null }
})
