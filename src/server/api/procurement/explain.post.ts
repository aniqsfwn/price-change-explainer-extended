import { z } from 'zod'
import { explainProduct, KeyRejected } from '../../ai/explain.ts'
import { compareProduct } from '../../costing/compare.ts'

const bodySchema = z.object({ product: z.string().regex(/^\d{1,18}$/), at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  pending: z.boolean().optional() })

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ['procurement', 'admin'])
  const body = await readValid(event, bodySchema)
  const config = useRuntimeConfig()
  const db = useDb()
  let cmp
  try {
    cmp = compareProduct(db, body.product, { at: body.at, includePending: Boolean(body.pending) })
  }
  catch (error) {
    throw createError({ statusCode: 404, statusMessage: (error as Error).message })
  }
  try {
    const answer = await explainProduct(db, user.id, cmp, { apiKey: String(config.llmApiKey), model: String(config.llmModel),
      baseUrl: String(config.llmBaseUrl), dailyCapUsd: String(config.dailyCostCapUsd), perUserPerHour: 10, promptDir: String(config.promptDir) })
    return toPlain(answer)
  }
  catch (error) {
    if (error instanceof KeyRejected) throw createError({ statusCode: 503, statusMessage: 'The AI key was rejected (wrong, revoked or out of credit). An administrator can set a new one under Administration → AI settings. The comparison above is still correct.' })
    throw error
  }
})
