import { decisionSchema } from '../../../../shared/schemas.ts'
import { decide } from '../../../services/submissions.ts'

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ['item_manager'])
  const { reason } = await readValid(event, decisionSchema)
  try {
    decide(useDb(), user.id, idParam(event), { approve: true, reason }, requestIdOf(event))
    return { ok: true }
  }
  catch (error) {
    asHttpError(error)
  }
})
