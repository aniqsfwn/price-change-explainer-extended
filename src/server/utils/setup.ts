import type { H3Event } from 'h3'

const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** First-run setup only exists in the installed program, only from this computer, and only until an admin exists. */
export function requireSetup(event: H3Event): void {
  const config = useRuntimeConfig()
  const ip = getRequestIP(event, { xForwardedFor: false }) ?? ''
  const host = (getRequestHeader(event, 'host') ?? '').replace(/:\d+$/, '')
  const hasAdmin = useDb().prepare("SELECT 1 FROM users WHERE role = 'admin'").get()
  if (String(config.setupMode) !== 'true' || !config.settingsFile || hasAdmin || !LOCAL.has(ip) || !['127.0.0.1', 'localhost'].includes(host)) {
    throw createError({ statusCode: 404, statusMessage: 'Not found.' })
  }
}
