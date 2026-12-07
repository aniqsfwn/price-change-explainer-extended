import { submissionSchema } from '../../../shared/schemas.ts'
import { createSubmission } from '../../services/submissions.ts'

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, ['supplier'])
  const input = await readValid(event, submissionSchema)
  try {
    setResponseStatus(event, 201)
    return createSubmission(useDb(), user, input, requestIdOf(event), Number(useRuntimeConfig().largeChangePct) || 30)
  }
  catch (error) {
    asHttpError(error)
  }
})
