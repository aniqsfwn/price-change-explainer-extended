export const MAX_BODY_BYTES = 64 * 1024

export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname
  if (!path.startsWith('/api/')) return
  if (!startup.ready && path !== '/api/health') {
    setResponseHeader(event, 'Retry-After', 5)
    throw createError({ statusCode: 503, statusMessage: 'The system is starting. Try again in a few seconds.' })
  }
  if (Number(getRequestHeader(event, 'content-length') ?? 0) > MAX_BODY_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'The request is too large.' })
  }
  const ip = getRequestIP(event, { xForwardedFor: false }) ?? 'unknown'
  const verdict = allow(`api:${ip}`, Number(useRuntimeConfig().apiRatePerMinute) || 300, 60_000)
  if (!verdict.ok) {
    setResponseHeader(event, 'Retry-After', verdict.retryAfter)
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please wait a moment.' })
  }
})
