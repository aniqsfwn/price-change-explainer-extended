import { readFileSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { PASSWORD_MIN } from '../../../shared/schemas.ts'
import { createUser } from '../../services/accounts.ts'
import { describeFolder } from './check-folder.post.ts'

const body = z.object({
  key: z.string().trim().min(10).max(300),
  model: z.string().trim().min(1).max(100),
  useSample: z.boolean(),
  exportDir: z.string().trim().max(400).optional(),
  companyDir: z.string().trim().max(400).optional(),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().toLowerCase().email(),
  adminPassword: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(200),
})

// Writes only settings.json; the administrator's password is hashed into the database, never stored in the file.
export default defineEventHandler(async (event) => {
  requireSetup(event)
  const input = await readValid(event, body)
  const { default: OpenAI } = await import('openai')
  try {
    await new OpenAI({ apiKey: input.key, timeout: 15_000, maxRetries: 0 }).models.retrieve(input.model)
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'The AI key did not pass the test. Test it again before saving.' })
  }
  if (!input.useSample) {
    for (const [path, kind] of [[input.exportDir ?? '', 'exports'], [input.companyDir ?? '', 'company']] as const) {
      const check = describeFolder(path, kind)
      if (!check.ok) throw createError({ statusCode: 400, statusMessage: check.message })
    }
  }
  const file = String(useRuntimeConfig().settingsFile)
  let current: Record<string, unknown> = {}
  try {
    current = JSON.parse(readFileSync(file, 'utf8'))
  }
  catch { /* first run */ }
  await createUser(useDb(), null, { email: input.adminEmail, name: input.adminName, role: 'admin', password: input.adminPassword }, requestIdOf(event))
  writeFileSync(file, JSON.stringify({ ...current, apiKey: input.key, model: input.model, useSample: input.useSample,
    exportDir: input.useSample ? '' : input.exportDir, companyDir: input.useSample ? '' : input.companyDir, setupDone: true }, null, 2))
  return { ok: true, message: 'Saved. The program restarts with your settings; sign in with the administrator account.' }
})
