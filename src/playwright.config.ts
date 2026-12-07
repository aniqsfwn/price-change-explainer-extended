import { defineConfig } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const data = mkdtempSync(join(tmpdir(), 'pcx-e2e-'))

export default defineConfig({
  testDir: '../tests/e2e',
  timeout: 60_000,
  // Shared CI runners can be slow while both tests run; the default 5 s wait made sign-in flaky once.
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://127.0.0.1:3400', trace: 'retain-on-failure' },
  webServer: {
    command: 'node .output/server/index.mjs',
    url: 'http://127.0.0.1:3400/api/health',
    timeout: 120_000,
    env: { PORT: '3400', HOST: '127.0.0.1', NUXT_DB_PATH: join(data, 'app.sqlite'), NUXT_SAP_EXPORT_DIR: join(data, 'sap'),
      NUXT_APP_SECRET: 'e2e-app-secret-0123456789abcdefghijklmnop', NUXT_USE_SAMPLE: 'true', NUXT_SAMPLE_DIR: resolve('../sample_data'),
      NUXT_ADMIN_EMAIL: 'admin@e2e.test', NUXT_ADMIN_PASSWORD: 'e2e-admin-password', NUXT_PROMPT_DIR: resolve('../prompts'), NUXT_LLM_API_KEY: '' },
  },
})
