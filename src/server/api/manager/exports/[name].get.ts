import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export default defineEventHandler(async (event) => {
  await requireRole(event, ['item_manager'])
  const name = getRouterParam(event, 'name') ?? ''
  if (!/^approved_prices_\d{8}T\d{6}\.csv$/.test(name)) throw createError({ statusCode: 400, statusMessage: 'Invalid file name.' })
  try {
    const text = readFileSync(join(useRuntimeConfig().sapExportDir, name), 'utf8')
    setResponseHeaders(event, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` })
    return text
  }
  catch {
    throw createError({ statusCode: 404, statusMessage: 'Export not found.' })
  }
})
