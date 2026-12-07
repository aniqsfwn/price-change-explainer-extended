import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from '../src/test-kit.ts'
import { ADMIN, built, Client, DEMO_PASSWORD, startServer } from './server.ts'

let server: Awaited<ReturnType<typeof startServer>>

describe.skipIf(!built())('API over HTTP (production build)', () => {
  beforeAll(async () => {
    server = await startServer()
  })
  afterAll(() => server?.stop())

  it('reports health with the database and migration level', async () => {
    const res = await new Client(server.base).call('GET', '/api/health')
    expect(res.status).toBe(200)
    expect(res.json.database).toEqual({ status: 'ok', migration: 2 })
    expect(res.headers.get('x-request-id')).toBeTruthy()
  })

  it('sets security headers', async () => {
    const res = await new Client(server.base).call('GET', '/login')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
  })

  it('needs a session for every data route', async () => {
    const anon = new Client(server.base)
    for (const path of ['/api/submissions', '/api/items', '/api/manager/queue', '/api/admin/users', '/api/procurement/products']) {
      expect((await anon.call('GET', path)).status, path).toBe(401)
    }
  })

  it('keeps a supplier to its own data, even when calling the API directly (focus 1)', async () => {
    const s = new Client(server.base)
    expect((await s.login('bintang@demo.test', DEMO_PASSWORD)).status).toBe(200)
    expect(new Set((await s.call('GET', '/api/submissions')).json.map((r: any) => r.supplierCode))).toEqual(new Set(['100003']))
    const foreign = await s.call('POST', '/api/submissions', { material: '100013', price: '5.00', currency: 'USD', per: '1',
      effectiveDate: '2027-02-01', reason: 'trying another supplier item', idempotencyKey: randomUUID() })
    expect(foreign.status).toBe(403)
    for (const path of ['/api/manager/queue', '/api/admin/users', '/api/procurement/products']) {
      expect((await s.call('GET', path)).status, path).toBe(403)
    }
    expect((await s.call('POST', '/api/manager/1/approve', {})).status).toBe(403)
  })

  it('validates on the server with plain messages', async () => {
    const s = new Client(server.base)
    await s.login('bintang@demo.test', DEMO_PASSWORD)
    const bad = await s.call('POST', '/api/submissions', { material: '100018', price: '-1', currency: 'MYR', per: '7',
      effectiveDate: '2027-13-40', reason: 'short', idempotencyKey: 'x' })
    expect(bad.status).toBe(400)
    expect(bad.json.data.errors.map((e: any) => e.field)).toEqual(expect.arrayContaining(['price', 'per', 'effectiveDate', 'reason']))
  })

  it('lets many people sign in from one address (review 4)', async () => {
    for (let i = 0; i < 25; i++) expect((await new Client(server.base).login('buyer@demo.test', DEMO_PASSWORD)).status).toBe(200)
  })

  it('refuses a body sent without a length, before reading it (review 8)', async () => {
    const status = await new Promise<number>((done) => {
      const url = new URL('/api/auth/login', server.base)
      const req = request({ host: url.hostname, port: url.port, path: url.pathname, method: 'POST',
        headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' } }, res => done(res.statusCode ?? 0))
      req.write('{"email":"a@b.c","password":"' + 'x'.repeat(200_000))
      req.end('"}')
    })
    expect(status).toBe(411)
  })

  it('keeps the AI key masked and its change limited to the installed program', async () => {
    const admin = new Client(server.base)
    await admin.login(ADMIN.email, ADMIN.password)
    expect((await admin.call('GET', '/api/admin/settings')).json).toEqual({ installed: false, keyMasked: '', model: 'gpt-6-luna' })
    expect((await admin.call('POST', '/api/admin/settings', { key: 'sk-whatever-123456', model: 'gpt-6-luna' })).status).toBe(404)
    const buyer = new Client(server.base)
    await buyer.login('buyer@demo.test', DEMO_PASSWORD)
    expect((await buyer.call('GET', '/api/admin/settings')).status).toBe(403)
  })

  it('refuses bodies over 64 KB', async () => {
    const res = await new Client(server.base).call('POST', '/api/auth/login', JSON.stringify({ email: 'a@b.c', password: 'x'.repeat(70_000) }))
    expect(res.status).toBe(413)
  })

  it('locks out a disabled account at once, even with a valid cookie (focus 3)', async () => {
    const admin = new Client(server.base)
    expect((await admin.login(ADMIN.email, ADMIN.password)).status).toBe(200)
    const users = (await admin.call('GET', '/api/admin/users')).json
    expect(JSON.stringify(users)).not.toMatch(/argon2|password/i)
    const dongguan = users.find((u: any) => u.email === 'dongguan@demo.test')
    const s = new Client(server.base)
    await s.login('dongguan@demo.test', DEMO_PASSWORD)
    expect((await s.call('GET', '/api/submissions')).status).toBe(200)
    expect((await admin.call('PATCH', `/api/admin/users/${dongguan.id}`, { active: false })).status).toBe(200)
    expect((await s.call('GET', '/api/submissions')).status).toBe(401)
  })

  it('signs out open sessions when an administrator resets the password', async () => {
    const admin = new Client(server.base)
    await admin.login(ADMIN.email, ADMIN.password)
    const sinar = (await admin.call('POST', '/api/admin/users', { email: 'temp@demo.test', name: 'Temp buyer', role: 'procurement',
      password: 'first pass 1234' })).json
    const s = new Client(server.base)
    await s.login('temp@demo.test', 'first pass 1234')
    expect((await s.call('GET', '/api/procurement/products')).status).toBe(200)
    expect((await admin.call('PATCH', `/api/admin/users/${sinar.id}`, { password: 'a brand new pass 1' })).status).toBe(200)
    expect((await s.call('GET', '/api/procurement/products')).status).toBe(401)
    expect((await s.login('temp@demo.test', 'a brand new pass 1')).status).toBe(200)
    expect((await s.call('GET', '/api/procurement/products')).status).toBe(200)
  })

  it('deletes a disabled account only, and answers a disabled sign-in like a wrong password', async () => {
    const admin = new Client(server.base)
    await admin.login(ADMIN.email, ADMIN.password)
    const sinar = (await admin.call('GET', '/api/admin/users')).json.find((u: any) => u.email === 'temp@demo.test')
    expect((await admin.call('DELETE', `/api/admin/users/${sinar.id}`)).status).toBe(409)
    await admin.call('PATCH', `/api/admin/users/${sinar.id}`, { active: false })
    const wrong = await new Client(server.base).login('nobody@demo.test', 'whatever password')
    const disabled = await new Client(server.base).login('temp@demo.test', 'a brand new pass 1')
    expect(disabled.status).toBe(401)
    expect(disabled.json.message).toBe(wrong.json.message)
    expect((await admin.call('DELETE', `/api/admin/users/${sinar.id}`)).status).toBe(200)
    const after = (await admin.call('GET', '/api/admin/users')).json.find((u: any) => u.id === sinar.id)
    expect(after.email).toBe(`deleted-${sinar.id}@deleted.invalid`)
    expect((await new Client(server.base).call('DELETE', `/api/admin/users/${sinar.id}`)).status).toBe(401)
  })

  it('runs the journey: submit, approve, re-cost, explain without AI', async () => {
    const s = new Client(server.base)
    await s.login('bintang@demo.test', DEMO_PASSWORD)
    const key = randomUUID()
    const body = { material: '100018', price: '13.10', currency: 'MYR', per: '1', effectiveDate: '2027-03-01',
      reason: 'Stainless coil surcharge from the mill', idempotencyKey: key }
    const created = await s.call('POST', '/api/submissions', body)
    expect(created.status).toBe(201)
    expect((await s.call('POST', '/api/submissions', body)).status).toBe(409)
    const m = new Client(server.base)
    await m.login('manager@demo.test', DEMO_PASSWORD)
    expect((await m.call('POST', `/api/manager/${created.json.id}/approve`, {})).status).toBe(200)
    const exported = await m.call('POST', '/api/manager/export')
    expect(exported.json.rows).toBeGreaterThanOrEqual(1)
    expect((await m.call('GET', `/api/manager/exports/${exported.json.file}`)).text).toMatch(/000000000000100018;[^;]*;13,10;MYR;1;01.03.2027/)
    const b = new Client(server.base)
    await b.login('buyer@demo.test', DEMO_PASSWORD)
    const cmp = await b.call('GET', '/api/procurement/compare?product=200004&at=2027-03-01')
    const basket = cmp.json.items.find((i: any) => i.material === '100018')
    expect(basket.reasons.some((r: any) => r.reason === body.reason && r.supplier.startsWith('BINTANG'))).toBe(true)
    const answer = await b.call('POST', '/api/procurement/explain', { product: '200004', at: '2027-03-01' })
    expect(answer.status).toBe(200)
    expect(answer.json.writtenBy).toBe('fallback')
  })

  // Last on purpose: it uses up this address's failed sign-in allowance for 15 minutes.
  it('limits failed sign-ins per address (review 4)', async () => {
    let last = 0
    for (let i = 0; i < 22; i++) last = (await new Client(server.base).login(`nobody${i}@demo.test`, 'wrong-password')).status
    expect(last).toBe(429)
  })
})
