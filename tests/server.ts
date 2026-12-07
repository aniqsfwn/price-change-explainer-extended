import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { SAMPLE, tempDir } from './helpers.ts'

export const ADMIN = { email: 'admin@test.local', password: 'admin-password-123' }
export const DEMO_PASSWORD = 'Demo-Only-2026!'
const OUTPUT = resolve(import.meta.dirname, '../src/.output/server/index.mjs')

export const built = () => existsSync(OUTPUT)

const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, () => {
    const port = (s.address() as { port: number }).port
    s.close(() => done(port))
  })
})

/** Starts the production build on a free port with a fresh database in demo mode. */
export async function startServer(extraEnv: Record<string, string> = {}): Promise<{ base: string, stop: () => void, dir: string }> {
  const port = await freePort()
  const dir = tempDir()
  const child: ChildProcess = spawn(process.execPath, [OUTPUT], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NUXT_DB_PATH: join(dir, 'app.sqlite'),
      NUXT_APP_SECRET: 'test-app-secret-0123456789abcdef-0123456789', NUXT_USE_SAMPLE: 'true', NUXT_SAMPLE_DIR: SAMPLE,
      NUXT_ADMIN_EMAIL: ADMIN.email, NUXT_ADMIN_PASSWORD: ADMIN.password, NUXT_SAP_EXPORT_DIR: join(dir, 'sap'),
      NUXT_PROMPT_DIR: resolve(import.meta.dirname, '../prompts'), NUXT_LLM_API_KEY: '', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const base = `http://127.0.0.1:${port}`
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    }
    catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500))
  }
  return { base, dir, stop: () => child.kill() }
}

export class Client {
  cookie = ''
  readonly base: string
  constructor(base: string) {
    this.base = base
  }
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(this.base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie, ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
    const set = res.headers.getSetCookie?.() ?? []
    if (set.length) this.cookie = set.map(c => c.split(';')[0]).join('; ')
    const text = await res.text()
    let json: unknown = null
    try {
      json = JSON.parse(text)
    }
    catch { /* not JSON */ }
    return { status: res.status, json: json as any, text, headers: res.headers }
  }

  async login(email: string, password: string) {
    return this.call('POST', '/api/auth/login', { email, password })
  }
}
