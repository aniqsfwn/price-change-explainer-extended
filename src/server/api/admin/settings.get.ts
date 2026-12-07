export default defineEventHandler(async (event) => {
  await requireRole(event, ['admin'])
  const config = useRuntimeConfig()
  const key = String(config.llmApiKey)
  return { installed: Boolean(config.settingsFile), keyMasked: key ? `••••${key.slice(-4)}` : '', model: String(config.llmModel) }
})
