// Price change explainer extended: one Nuxt app for the pages (app/) and the back end (server/).
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"

export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  modules: ['nuxt-auth-utils'],
  css: ['~/assets/main.css'],
  runtimeConfig: {
    // Every value can be set with a NUXT_* environment variable; none of these reach the browser.
    dbPath: './.data/app.sqlite',
    exportDir: '',
    companyDir: '',
    useSample: false,
    sampleDir: '../sample_data',
    sapExportDir: './.data/sap-exports',
    adminEmail: '',
    adminPassword: '',
    llmApiKey: '',
    llmModel: 'gpt-6-luna',
    llmBaseUrl: '',
    dailyCostCapUsd: '2.00',
    largeChangePct: '30',
    apiRatePerMinute: '300',
    trustProxy: false,
    setupMode: false,
    settingsFile: '',
    promptDir: '../prompts',
    session: { maxAge: 60 * 60 * 8, cookie: { sameSite: 'lax', secure: false } },
    public: { appName: 'Price change explainer extended' },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Price change explainer extended',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }, { name: 'referrer', content: 'no-referrer' }],
    },
  },
  routeRules: {
    '/**': {
      headers: {
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
    '/api/**': { headers: { 'Cache-Control': 'no-store' } },
  },
  nitro: { experimental: { tasks: false }, typescript: { tsConfig: { compilerOptions: { allowImportingTsExtensions: true } } } },
  // Scripts run with Node's type stripping, so imports keep their .ts extension.
  typescript: { strict: true, tsConfig: { compilerOptions: { allowImportingTsExtensions: true }, include: ['../../tests/**/*'] } },
})
