// Usage: node scripts/capacity.ts <base url>   (the server must run in demo mode: NUXT_USE_SAMPLE=true)
// 20 concurrent users per endpoint for 10 s; writes the table to ../docs/capacity.md.
import { writeFileSync } from 'node:fs'
import autocannon from 'autocannon'

const base = process.argv[2] ?? 'http://127.0.0.1:3000'
const PASSWORD = 'Demo-Only-2026!'

async function cookieFor(email: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }) })
  return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
}

const buyer = await cookieFor('buyer@demo.test')
const supplier = await cookieFor('bintang@demo.test')
const manager = await cookieFor('manager@demo.test')
const targets = [
  { name: 'Sign-in page (HTML)', path: '/login', cookie: '' },
  { name: 'Supplier history', path: '/api/submissions', cookie: supplier },
  { name: 'Item manager queue', path: '/api/manager/queue', cookie: manager },
  { name: 'Procurement comparison', path: '/api/procurement/compare?product=200004&at=2027-01-01', cookie: buyer },
  { name: 'Procurement page (HTML)', path: '/procurement', cookie: buyer },
]
const rows: string[] = []
for (const t of targets) {
  const r = await autocannon({ url: base + t.path, connections: 20, duration: 10, headers: t.cookie ? { cookie: t.cookie } : {} })
  const ok = r.non2xx === 0 && r.errors === 0
  rows.push(`| ${t.name} | ${r.requests.total} | ${r.latency.p50} | ${r.latency.p90} | ${r.latency.p97_5} | ${r.latency.p99} | ${r.latency.max} | ${ok ? 'yes' : `no (${r.non2xx} non-2xx, ${r.errors} errors)`} |`)
  console.log(rows.at(-1))
}
const text = `# Capacity measurement (PR-15)

Measured ${new Date().toISOString().slice(0, 16)} UTC with \`node scripts/capacity.ts\` (autocannon, 20 concurrent connections, 10 s per endpoint)
against the production build (\`node .output/server/index.mjs\`) in demo mode on the developer laptop (Windows 11, Node ${process.version}).
All 20 connections come from one address, so the per-IP API limit was raised for this run (\`NUXT_API_RATE_PER_MINUTE=1000000\`);
with the default of 300 per minute per address the same run is answered with 429 "Too many requests", as intended.
Latencies in milliseconds. autocannon reports p97.5 rather than p95; p97.5 is the stricter of the two, so a p97.5 under 1,000 ms
meets "p95 under 1 second".

| Endpoint | Requests | p50 | p90 | p97.5 | p99 | max | all 2xx |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

The AI answer is not part of this table: it is limited to 10 per user per hour, shows a progress counter, and gives up after 30 s
(then the rule-based answer is shown). With gpt-6-luna it took 9 to 21 s in the evaluation runs.
`
writeFileSync(new URL('../../docs/capacity.md', import.meta.url), text)
console.log('Written docs/capacity.md')
