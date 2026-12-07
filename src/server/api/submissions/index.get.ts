import { listForSupplier } from '../../services/submissions.ts'

// A supplier only ever reads its own rows: the filter comes from the session, never from the request.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ['supplier'])
  return listForSupplier(useDb(), user.supplierCode!)
})
