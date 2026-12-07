// Starts the installed program: settings and data in %APPDATA%, the server on 127.0.0.1, the browser opened.
// Closing this window stops the program. After first-run set-up it restarts the server with the saved settings.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = dirname(fileURLToPath(import.meta.url))
const DATA = join(process.env.APPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Roaming'), 'PriceChangeExplainerExtended')
const SETTINGS = join(DATA, 'settings.json')
mkdirSync(DATA, { recursive: true })

const read = () => (existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, 'utf8')) : {})
let settings = read()
if (!settings.appSecret) {
  settings.appSecret = randomBytes(32).toString('hex')
  writeFileSync(SETTINGS, JSON.stringify(settings, null, 2))
}

const freePort = start => new Promise((done) => {
  const server = createServer().once('error', () => done(freePort(start + 1))).listen(start, '127.0.0.1', () => server.close(() => done(start)))
})
const port = await freePort(3000)
const url = `http://127.0.0.1:${port}/`
let child = null
let opened = false

function start() {
  settings = read()
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1',
    NUXT_DB_PATH: join(DATA, 'app.sqlite'), NUXT_SAP_EXPORT_DIR: join(DATA, 'sap-exports'), NUXT_SETTINGS_FILE: SETTINGS,
    NUXT_PROMPT_DIR: join(APP, 'prompts'), NUXT_SAMPLE_DIR: join(APP, 'sample_data'), NUXT_APP_SECRET: settings.appSecret,
    NUXT_SETUP_MODE: settings.setupDone ? 'false' : 'true', NUXT_LLM_API_KEY: settings.apiKey ?? '', NUXT_LLM_MODEL: settings.model ?? 'gpt-6-luna',
    NUXT_USE_SAMPLE: settings.useSample ? 'true' : 'false', NUXT_EXPORT_DIR: settings.exportDir ?? '', NUXT_COMPANY_DIR: settings.companyDir ?? '' }
  child = spawn(process.execPath, [join(APP, '.output', 'server', 'index.mjs')], { env, stdio: ['ignore', 'ignore', 'inherit'] })
  child.on('exit', code => code && code !== 0 && console.error(`The server stopped (code ${code}). See the messages above.`))
}

async function openWhenReady() {
  for (let i = 0; i < 120 && !opened; i++) {
    try {
      const res = await fetch(`${url}api/health`)
      if (res.ok || res.status === 503) {
        opened = true
        if (!process.env.PCX_NO_BROWSER) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' })
      }
    }
    catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500))
  }
}

console.log('Price change explainer extended')
console.log(`Open ${url} in your browser. Close this window to stop the program.`)
console.log(`Your data and settings: ${DATA}`)
start()
openWhenReady()
// Restart whenever the saved settings that the server uses change (first-run set-up, a new AI key).
const used = s => JSON.stringify([s.setupDone, s.apiKey, s.model, s.useSample, s.exportDir, s.companyDir])
let last = used(settings)
let pending = null
watch(DATA, (_, name) => {
  if (name !== 'settings.json') return
  clearTimeout(pending)
  pending = setTimeout(() => {
    const now = used(read())
    if (now === last) return
    last = now
    console.log('Settings saved; restarting with them…')
    child?.kill()
    setTimeout(start, 1500)
  }, 300)
})
const stop = () => {
  child?.kill()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
process.on('SIGHUP', stop)
