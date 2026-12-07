import { z } from 'zod'

const body = z.object({ key: z.string().trim().min(10).max(300), model: z.string().trim().min(1).max(100) })

/** One small request that checks the key and the model without spending tokens. */
export default defineEventHandler(async (event) => {
  requireSetup(event)
  const { key, model } = await readValid(event, body)
  const { default: OpenAI, AuthenticationError, PermissionDeniedError, NotFoundError, APIConnectionError } = await import('openai')
  try {
    await new OpenAI({ apiKey: key, timeout: 15_000, maxRetries: 0 }).models.retrieve(model)
    return { ok: true, message: 'Key accepted.' }
  }
  catch (error) {
    if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) return { ok: false, message: 'The AI service rejected this key.' }
    if (error instanceof NotFoundError) return { ok: false, message: `The key works, but the model '${model}' is not available to it.` }
    if (error instanceof APIConnectionError) return { ok: false, message: 'Could not reach the AI service. Check the internet connection.' }
    return { ok: false, message: 'The key could not be checked.' }
  }
})
