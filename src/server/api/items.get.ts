import { supplierItems } from '../services/submissions.ts'

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ['supplier'])
  return supplierItems(useDb(), user.supplierCode!)
})
