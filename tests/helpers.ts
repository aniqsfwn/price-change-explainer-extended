import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { openDb } from '../src/server/db/db.ts'
import { runImport } from '../src/server/legacy/import.ts'

export const SAMPLE = resolve(import.meta.dirname, '../sample_data')
export const SAMPLE_EXPORTS = join(SAMPLE, 'exports')
export const SAMPLE_COMPANY = join(SAMPLE, 'company_files')

export const tempDir = () => mkdtempSync(join(tmpdir(), 'pcx-'))

let cached: string | null = null

/** A fresh database with the sample imported (the import runs once per test file, then the file is copied). */
export async function importedDb(): Promise<DatabaseSync> {
  const path = join(tempDir(), 'app.sqlite')
  if (!cached) {
    cached = join(tempDir(), 'seed.sqlite')
    const seed = openDb(cached)
    await runImport(seed, SAMPLE_EXPORTS, SAMPLE_COMPANY)
    seed.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    seed.close()
  }
  const { copyFileSync } = await import('node:fs')
  copyFileSync(cached, path)
  return openDb(path)
}

export const one = <T>(db: DatabaseSync, sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as T
export const all = <T>(db: DatabaseSync, sql: string, ...args: (string | number | null)[]) => db.prepare(sql).all(...args) as T[]

/** A supplier account as the tests use it: its SAP code is always set. */
export const asSupplier = (u: { id: number, supplierCode: string | null }) => ({ id: u.id, supplierCode: u.supplierCode ?? '' })
