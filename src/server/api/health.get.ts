import { migrationLevel } from '../db/db.ts'

export default defineEventHandler((event) => {
  if (!startup.ready) {
    setResponseStatus(event, 503)
    return { status: startup.error ? 'error' : 'starting', error: startup.error }
  }
  try {
    const db = useDb()
    db.prepare('SELECT 1').get()
    const run = db.prepare('SELECT at, costing_date FROM import_runs ORDER BY id DESC LIMIT 1').get() as { at: string, costing_date: string } | undefined
    return { status: 'ok', version: '1.0.1', database: { status: 'ok', migration: migrationLevel(db) },
      lastImport: run ?? null, time: new Date().toISOString() }
  }
  catch {
    setResponseStatus(event, 503)
    return { status: 'error', database: { status: 'unavailable' } }
  }
})
