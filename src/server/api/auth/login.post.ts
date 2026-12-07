import { loginSchema } from '../../../shared/schemas.ts'
import { attemptLogin } from '../../services/accounts.ts'

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: false }) ?? 'unknown'
  const verdict = allow(`login:${ip}`, 20, 15 * 60_000)
  if (!verdict.ok) {
    setResponseHeader(event, 'Retry-After', verdict.retryAfter)
    throw createError({ statusCode: 429, statusMessage: 'Too many sign-in attempts from this computer. Try again later.' })
  }
  const { email, password } = await readValid(event, loginSchema)
  const result = await attemptLogin(useDb(), email, password, requestIdOf(event))
  if (!result.ok) throw createError({ statusCode: 401, statusMessage: result.message })
  await setUserSession(event, { user: result.user, loggedInAt: new Date().toISOString() })
  return { user: result.user }
})
