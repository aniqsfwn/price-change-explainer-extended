import { checkReproduction, listProducts } from '../../costing/compare.ts'

export default defineEventHandler(async (event) => {
  await requireRole(event, ['procurement', 'admin'])
  const db = useDb()
  const check = checkReproduction(db)
  return { products: listProducts(db), reproduction: { total: check.total, matching: check.matching, differences: check.differences.slice(0, 20) } }
})
