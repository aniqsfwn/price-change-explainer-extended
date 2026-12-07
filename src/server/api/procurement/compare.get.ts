import { compareQuerySchema } from '../../../shared/schemas.ts'
import { compareProduct } from '../../costing/compare.ts'

export default defineEventHandler(async (event) => {
  await requireRole(event, ['procurement', 'admin'])
  const q = queryValid(event, compareQuerySchema)
  try {
    return toPlain(compareProduct(useDb(), q.product, { at: q.at, includePending: q.pending === '1' }))
  }
  catch (error) {
    throw createError({ statusCode: 404, statusMessage: (error as Error).message })
  }
})
