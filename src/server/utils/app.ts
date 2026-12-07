import { join, resolve } from 'node:path'
import Decimal from 'decimal.js'
import type { H3Event } from 'h3'
import type { ZodType } from 'zod'
import { sharedDb } from '../db/db.ts'
import { activeUser, type SessionUser } from '../services/accounts.ts'
import { WorkflowError } from '../services/submissions.ts'

export const useDb = () => sharedDb(useRuntimeConfig().dbPath)

export const requestIdOf = (event: H3Event): string => String(event.context.requestId ?? '')

/** The client's address; behind a trusted reverse proxy (NUXT_TRUST_PROXY=true) the forwarded one. */
export const clientIp = (event: H3Event): string =>
  getRequestIP(event, { xForwardedFor: String(useRuntimeConfig().trustProxy) === 'true' }) ?? 'unknown'

/** The signed-in user, re-read from the database so a disabled account or a reset password stops it at once; 401/403 otherwise. */
export async function requireRole(event: H3Event, roles: readonly string[]): Promise<SessionUser> {
  const session = await getUserSession(event)
  const id = (session.user as { id?: number } | undefined)?.id
  const user = id ? activeUser(useDb(), id, (session as { loggedInAt?: string }).loggedInAt) : null
  if (!user) {
    await clearUserSession(event)
    throw createError({ statusCode: 401, statusMessage: 'Please sign in.' })
  }
  if (!roles.includes(user.role)) throw createError({ statusCode: 403, statusMessage: 'Your account cannot do this.' })
  event.context.userId = user.id
  return user
}

export async function readValid<T>(event: H3Event, schema: ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Please check the form.',
      data: { errors: parsed.error.issues.map(i => ({ field: i.path.join('.'), message: i.message })) } })
  }
  return parsed.data
}

export function queryValid<T>(event: H3Event, schema: ZodType<T>): T {
  const parsed = schema.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request.' })
  return parsed.data
}

export function asHttpError(error: unknown): never {
  if (error instanceof WorkflowError) throw createError({ statusCode: error.status, statusMessage: error.message })
  throw error
}

export function idParam(event: H3Event): number {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) throw createError({ statusCode: 400, statusMessage: 'Invalid id.' })
  return id
}

export function log(fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...fields }))
}

/** The two legacy folders: the configured ones, or the bundled sample in demo mode. */
export function dataFolders(): { exportDir: string, companyDir: string } {
  const config = useRuntimeConfig()
  if (String(config.useSample) === 'true') {
    const base = resolve(String(config.sampleDir))
    return { exportDir: join(base, 'exports'), companyDir: join(base, 'company_files') }
  }
  return { exportDir: String(config.exportDir), companyDir: String(config.companyDir) }
}

/** Decimals become strings so money never turns into a floating-point number on the way to the page. */
export function toPlain(value: unknown): unknown {
  if (value instanceof Decimal) return value.toString()
  if (Array.isArray(value)) return value.map(toPlain)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toPlain(v)]))
  return value
}
