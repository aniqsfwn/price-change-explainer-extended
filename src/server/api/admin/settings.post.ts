import { readFileSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { audit } from '../../db/audit.ts'

const body = z.object({ key: z.string().trim().min(10).max(300), model: z.string().trim().min(1).max(100) })

// Installed program only, from this computer: replace the AI key (the launcher restarts the server with it).
export default defineEventHandler(async (event) => {
  const admin = await requireRole(event, ['admin'])
  const file = String(useRuntimeConfig().settingsFile)
  const ip = getRequestIP(event, { xForwardedFor: false }) ?? ''
  if (!file || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) {
    throw createError({ statusCode: 404, statusMessage: 'Settings are changed in the server environment (see the runbook).' })
  }
  const input = await readValid(event, body)
  const { default: OpenAI } = await import('openai')
  try {
    await new OpenAI({ apiKey: input.key, timeout: 15_000, maxRetries: 0 }).models.retrieve(input.model)
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'The AI service did not accept this key and model.' })
  }
  const current = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...current, apiKey: input.key, model: input.model }, null, 2))
  audit(useDb(), { actorId: admin.id, action: 'settings_changed', entity: 'settings', entityId: 'ai', requestId: requestIdOf(event),
    newValue: { model: input.model, key: `••••${input.key.slice(-4)}` } })
  return { ok: true, message: 'Saved. The program restarts in a few seconds with the new key.' }
})
