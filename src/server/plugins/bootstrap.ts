import { PASSWORD_MIN } from '../../shared/schemas.ts'
import { closeSharedDb } from '../db/db.ts'
import { runImport } from '../legacy/import.ts'
import { createUser } from '../services/accounts.ts'
import { seedDemo } from '../services/demo.ts'

// On start: open the database (migrations run), create the first administrator, import data once, seed demo mode.
export default defineNitroPlugin(async (nitro) => {
  nitro.hooks.hook('close', () => {
    closeSharedDb()
    log({ level: 'info', event: 'shutdown' })
  })
  try {
    await bootstrap()
    startup.ready = true
    log({ level: 'info', event: 'ready' })
  }
  catch (error) {
    startup.error = (error as Error).message
    log({ level: 'error', event: 'startup_failed', message: startup.error })
    throw error
  }
})

async function bootstrap() {
  const config = useRuntimeConfig()
  const db = useDb()
  const hasAdmin = db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()
  if (!hasAdmin && config.adminEmail) {
    if (String(config.adminPassword).length < PASSWORD_MIN) {
      throw new Error(`NUXT_ADMIN_PASSWORD must have at least ${PASSWORD_MIN} characters; refusing to start.`)
    }
    await createUser(db, null, { email: String(config.adminEmail), name: 'Administrator', role: 'admin', password: String(config.adminPassword) })
    log({ level: 'info', event: 'admin_created', email: config.adminEmail })
  }
  else if (!hasAdmin && !config.setupMode) {
    log({ level: 'warn', event: 'no_admin', message: 'No administrator exists. Set NUXT_ADMIN_EMAIL and NUXT_ADMIN_PASSWORD and restart.' })
  }
  const { exportDir, companyDir } = dataFolders()
  if (exportDir && companyDir && !db.prepare('SELECT 1 FROM import_runs').get()) {
    const summary = await runImport(db, exportDir, companyDir)
    log({ level: 'info', event: 'import', counts: summary.counts })
  }
  if (String(config.useSample) === 'true') await seedDemo(db)
}
