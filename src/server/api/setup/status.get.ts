export default defineEventHandler((event) => {
  const config = useRuntimeConfig()
  const hasAdmin = Boolean(useDb().prepare("SELECT 1 FROM users WHERE role = 'admin'").get())
  return { setup: String(config.setupMode) === 'true' && !hasAdmin, model: String(config.llmModel) }
})
