import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import Decimal from 'decimal.js'
import { audit } from '../db/audit.ts'
import type { Comparison } from '../costing/compare.ts'

export const PROMPT_VERSION = 'explain_v1'
const ATTEMPTS = 2
const TOTAL_TIMEOUT_MS = 30_000
const ATTEMPT_TIMEOUT_MS = 14_000
// Standard tier, USD per 1M tokens, read 2026-12-07 from https://developers.openai.com/api/docs/pricing
const MODEL_PRICES: Record<string, [string, string]> = { 'gpt-6-luna': ['0.10', '0.50'], 'gpt-4.1-mini': ['0.40', '1.60'] }
// Unknown models are priced high on purpose, so the daily cap errs on the safe side.
const UNKNOWN_PRICES: [string, string] = ['2.00', '8.00']

export const THEMES: Record<string, string[]> = {
  labour: ['labour', 'labor', 'wage', 'wages', 'gaji', 'worker', 'workers', 'minimum', 'min wage', 'upah'],
  tariff_duty: ['tariff', 'duty', 'import duty', 'customs', 'cukai'],
  exchange_rate: ['exchange', 'currency', 'rmb', 'usd stronger', 'eur rate', 'fx', 'forex'],
  freight: ['freight', 'shipping', 'container', 'sea freight', 'red sea', 'logistics'],
  raw_material: ['resin', 'aluminium', 'aluminum', 'alu', 'steel', 'copper', 'nickel', 'metal', 'oil', 'petrochemical', 'plastic',
    'raw material', 'material', 'ingot', 'brass', 'cu', 'bahan'],
  discount: ['discount', 'promo', 'competitive', 'better price', 'volume', 'rebate', 'diskaun'],
  general: ['inflation', 'annual', 'yearly', 'general cost', 'cost up', 'price revision', 'across the board', 'increment'],
}
const THEME_NAMES: Record<string, string> = { labour: 'Labour and wages', tariff_duty: 'Tariffs and import duty',
  exchange_rate: 'Supplier currency adjustments', freight: 'Freight and shipping', raw_material: 'Raw material costs',
  discount: 'Discounts and better terms', general: 'General or annual increases', other: 'Other reasons' }

export interface AiSettings { apiKey: string, model: string, baseUrl: string, dailyCapUsd: string, perUserPerHour: number, promptDir?: string, totalTimeoutMs?: number }
export interface ModelReply { text: string, inputTokens: number, outputTokens: number }
export interface Model { complete(system: string, user: string): Promise<ModelReply> }
export interface Theme { theme: string, summary: string, evidence: string[] }
export interface Answer { themes: Theme[], unexplained: string[], caveats: string[], writtenBy: 'ai' | 'fallback',
  model: string | null, promptVersion: string | null, notes: string[] }

export class KeyRejected extends Error {}

function close(token: string, keyword: string): boolean {
  if (token === keyword) return true
  const sameLetters = [...token].sort().join('') === [...keyword].sort().join('')
  if (keyword.length <= 4) return sameLetters
  if (sameLetters) return true
  let matches = 0
  const used = new Set<number>()
  for (const ch of token) {
    const i = [...keyword].findIndex((k, j) => k === ch && !used.has(j))
    if (i >= 0) {
      used.add(i)
      matches++
    }
  }
  return (2 * matches) / (token.length + keyword.length) >= 0.8 && Math.abs(token.length - keyword.length) <= 2
}

export function themeOf(remark: string | null): string {
  const text = (remark ?? '').trim().toLowerCase()
  if (!text || text === '-') return 'other'
  const tokens = text.match(/[a-z]+/g) ?? []
  for (const [theme, keywords] of Object.entries(THEMES)) {
    for (const k of keywords) {
      if (k.includes(' ') ? text.includes(k) : tokens.some(t => close(t, k))) return theme
    }
  }
  return 'other'
}

export function fallbackAnswer(cmp: Comparison): Answer {
  const grouped: Record<string, { id: string, supplier: string, item: string }[]> = {}
  for (const item of cmp.items) {
    for (const r of item.reasons.filter(r => r.quality === 'usable')) {
      (grouped[themeOf(r.reason)] ??= []).push({ id: `S${r.submissionId}`, supplier: r.supplier, item: item.description })
    }
  }
  const themes = [...Object.keys(THEMES), 'other'].filter(t => grouped[t]).map((t) => {
    const rs = grouped[t]!
    const items = [...new Set(rs.map(r => r.item))].sort().join(', ')
    const suppliers = [...new Set(rs.map(r => r.supplier))].sort().join(', ')
    return { theme: t, summary: `${THEME_NAMES[t]}: ${rs.length} supplier price change(s) on ${items}, from ${suppliers}.`, evidence: rs.map(r => r.id) }
  })
  const unexplained = cmp.items.filter(i => !i.unexplained.isZero()).map(i => i.material)
  const fx = cmp.items.reduce((s, i) => s.plus(i.fxEffect), new Decimal(0))
  const caveats = [
    ...(fx.isZero() ? [] : [`Part of the change (${fx.toFixed(4)} MYR) comes from SAP's exchange rates, calculated by this system, not stated by a supplier.`]),
    ...(unexplained.length ? [`${unexplained.length} item(s) changed partly without a usable supplier reason.`] : []),
  ]
  return { themes, unexplained, caveats, writtenBy: 'fallback', model: null, promptVersion: null, notes: [...cmp.notes] }
}

const plain = (v: Decimal | null) => (v === null ? null : v.toString())

export function buildInput(cmp: Comparison) {
  const changed = cmp.items.filter(i => i.status !== 'unchanged')
  return {
    product: `${cmp.product} ${cmp.name}`, old_total: plain(cmp.oldTotal), new_total: plain(cmp.recostedTotal), change: plain(cmp.change),
    items: changed.map(i => ({ material: i.material, description: i.description, status: i.status, old_value: plain(i.oldValue),
      new_value: plain(i.recostedValue), change: plain(i.change), share_of_change: plain(i.share), supplier_price_effect: plain(i.priceEffect),
      exchange_rate_effect: plain(i.fxEffect), supplier_mix_effect: plain(i.mixEffect), unexplained: plain(i.unexplained) })),
    reasons: changed.flatMap(i => i.reasons.map(r => ({ id: `S${r.submissionId}`, item: i.material, supplier: r.supplier,
      date: r.effectiveDate, old: r.oldPrice, new: r.newPrice, currency: r.currency, direction: r.direction, quality: r.quality,
      text: r.quality === 'suspicious' ? '' : r.reason }))),
    flags: changed.flatMap(i => i.flags.map(f => ({ kind: f.kind, item: i.material }))),
    themes: [...Object.keys(THEMES), 'other'],
  }
}

const NUMBER = /\d+(?:[.,]\d+)?/g
const QUOTED = /["“”]([^"“”]+)["“”]|(?<!\w)['‘]([^'‘’]{3,})['’](?!\w)/g
const PERCENT = /%|\bper ?cent\b/i
const NUMERIC_KEYS = new Set(['old_total', 'new_total', 'change', 'old_value', 'new_value', 'share_of_change', 'supplier_price_effect',
  'exchange_rate_effect', 'supplier_mix_effect', 'unexplained', 'old', 'new', 'description', 'product', 'material', 'item'])

function numbersIn(text: string): Set<string> {
  const found = new Set<string>()
  for (const n of text.match(NUMBER) ?? []) {
    try {
      found.add(new Decimal(n.replace(',', '.')).toString())
    }
    catch { /* not a number after all */ }
  }
  return found
}

function numericValues(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach(v => numericValues(v, out))
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (NUMERIC_KEYS.has(k) && typeof v === 'string') numbersIn(v).forEach(n => out.add(n))
      else if (typeof v === 'object') numericValues(v, out)
    }
  }
  return out
}

function checkText(text: string, allowed: Set<string>, remarks: Set<string>): string | null {
  for (const m of text.matchAll(QUOTED)) {
    const quote = (m[1] ?? m[2] ?? '').trim()
    if (!remarks.has(quote)) return `quote not found in the source: "${quote}"`
  }
  if (PERCENT.test(text)) return 'percentages are not allowed; the page shows every number'
  const invented = [...numbersIn(text)].filter(n => !allowed.has(n))
  return invented.length ? `number not in the data: ${invented.join(', ')}` : null
}

export function validate(raw: string, payload: ReturnType<typeof buildInput>) {
  const problems: string[] = []
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw)
    if (!data || !Array.isArray(data.themes)) throw new Error('shape')
  }
  catch {
    return { themes: null, unexplained: [], caveats: [], problems: ['the AI reply was not the expected JSON'] }
  }
  const usable = new Map(payload.reasons.filter(r => r.quality === 'usable').map(r => [r.id, r]))
  const known = new Set(payload.reasons.map(r => r.id))
  const remarks = new Set([...usable.values()].map(r => r.text.trim()))
  const allowed = numericValues(payload)
  for (const r of remarks) numbersIn(r).forEach(n => allowed.add(n))
  const themes: Theme[] = []
  for (const t of data.themes as unknown[]) {
    if (!t || typeof t !== 'object') {
      problems.push('a theme was not an object and was dropped')
      continue
    }
    const theme = t as Record<string, unknown>
    const ids = (Array.isArray(theme.evidence) ? theme.evidence : []).filter(i => typeof i === 'string') as string[]
    const summary = String(theme.summary ?? '')
    const wrong = ids.filter(i => !usable.has(i))
    const failure = wrong.some(i => !known.has(i)) ? `cites unknown evidence ${wrong.join(', ')}`
      : wrong.length ? `cites evidence that is not usable (${wrong.join(', ')})`
        : !ids.length ? 'cites no evidence'
          : !payload.themes.includes(String(theme.theme)) ? 'unknown theme'
              : checkText(summary, allowed, remarks)
    if (failure) problems.push(`theme '${String(theme.theme)}' dropped: ${failure}`)
    else themes.push({ theme: String(theme.theme), summary, evidence: ids })
  }
  const listed = (k: string) => (Array.isArray(data[k]) ? data[k] as unknown[] : [])
  const items = new Set(payload.items.map(i => i.material))
  const unexplained = listed('unexplained').filter((m): m is string => typeof m === 'string' && items.has(m))
  const caveats = listed('caveats').filter((c): c is string => typeof c === 'string' && !checkText(c, allowed, remarks) && !/["“”]/.test(c))
  const cited = new Set(themes.flatMap(t => t.evidence.map(id => usable.get(id)!.item)))
  for (const item of payload.items) {
    const hasReason = payload.reasons.some(r => r.item === item.material && r.quality === 'usable')
    if (!cited.has(item.material) && !unexplained.includes(item.material) && item.change !== '0' && (hasReason || item.unexplained !== '0')) {
      unexplained.push(item.material)
      problems.push(`item ${item.material} was not explained by the AI`)
    }
  }
  return { themes: themes.length ? themes : null, unexplained, caveats, problems }
}

export class OpenAIModel implements Model {
  private settings: AiSettings
  constructor(settings: AiSettings) {
    this.settings = settings
  }
  async complete(system: string, user: string): Promise<ModelReply> {
    const { default: OpenAI, AuthenticationError, PermissionDeniedError } = await import('openai')
    const client = new OpenAI({ apiKey: this.settings.apiKey, baseURL: this.settings.baseUrl || undefined, timeout: ATTEMPT_TIMEOUT_MS, maxRetries: 0 })
    try {
      const reply = await client.chat.completions.create({ model: this.settings.model, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
      return { text: reply.choices[0]?.message.content ?? '', inputTokens: reply.usage?.prompt_tokens ?? 0, outputTokens: reply.usage?.completion_tokens ?? 0 }
    }
    catch (error) {
      if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) throw new KeyRejected('rejected')
      throw error
    }
  }
}

export function loadPrompt(dir = '../prompts'): { system: string, user: string } {
  const text = readFileSync(join(dir, `${PROMPT_VERSION}.md`), 'utf8')
  return { system: text.split('## System')[1]!.split('## User')[0]!.trim(), user: text.split('## User')[1]!.trim() }
}

function costOf(model: string, reply: ModelReply): Decimal {
  const [pin, pout] = MODEL_PRICES[model] ?? UNKNOWN_PRICES
  return new Decimal(reply.inputTokens).times(pin).plus(new Decimal(reply.outputTokens).times(pout)).div(1_000_000).toDecimalPlaces(6)
}

/** Up to two attempts, all within one overall deadline (30 s), so the page never waits longer than promised. */
async function withRetry<T>(call: () => Promise<T>, totalMs: number): Promise<T> {
  const deadline = Date.now() + totalMs
  for (let attempt = 1; ; attempt++) {
    const remaining = deadline - Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([call(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI timeout')), Math.min(remaining, ATTEMPT_TIMEOUT_MS))
      })])
    }
    catch (error) {
      if (error instanceof KeyRejected || attempt >= ATTEMPTS || deadline - Date.now() < 2_000) throw error
      await new Promise(r => setTimeout(r, 500))
    }
    finally {
      clearTimeout(timer)
    }
  }
}

/** The fallback answer is always built first; the AI only replaces it when its reply passes every check. */
export async function explainProduct(db: DatabaseSync, userId: number, cmp: Comparison, settings: AiSettings, model?: Model): Promise<Answer> {
  const base = fallbackAnswer(cmp)
  if (!settings.apiKey) return { ...base, notes: [...base.notes, 'No AI key is set, so the rule-based answer is shown.'] }
  const today = new Date().toISOString().slice(0, 10)
  const spent = (db.prepare("SELECT coalesce(sum(cast(cost_usd AS REAL)), 0) AS s FROM ai_calls WHERE substr(at, 1, 10) = ?").get(today) as { s: number }).s
  if (spent >= Number(settings.dailyCapUsd || '0')) return { ...base, notes: [...base.notes, "Today's AI spending limit is reached, so the rule-based answer is shown."] }
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  const mine = (db.prepare('SELECT count(*) AS n FROM ai_calls WHERE user_id = ? AND at > ?').get(userId, hourAgo) as { n: number }).n
  if (mine >= settings.perUserPerHour) return { ...base, notes: [...base.notes, 'You reached the hourly limit of AI answers; the rule-based answer is shown.'] }
  const payload = buildInput(cmp)
  let prompt: { system: string, user: string }
  try {
    prompt = loadPrompt(settings.promptDir)
  }
  catch {
    return { ...base, notes: [...base.notes, 'The AI prompt file is missing, so the rule-based answer is shown.'] }
  }
  // "<" is escaped so no supplier text can close the <data> block.
  const message = prompt.user.replace('{payload}', JSON.stringify(payload).replace(/</g, '\\u003c'))
  const started = performance.now()
  const record = (fields: { output?: string, reply?: ModelReply, valid: boolean, writtenBy: string, problems: string[] }) => {
    const cost = fields.reply ? costOf(settings.model, fields.reply) : null
    db.prepare(`INSERT INTO ai_calls (at, user_id, product, model, prompt_version, input_tokens, output_tokens, seconds, cost_usd, valid,
      written_by, problems, input, output) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(new Date().toISOString(), userId,
      cmp.product, settings.model, PROMPT_VERSION, fields.reply?.inputTokens ?? 0, fields.reply?.outputTokens ?? 0,
      Math.round(performance.now() - started) / 1000, cost?.toString() ?? null, fields.valid ? 1 : 0, fields.writtenBy,
      JSON.stringify(fields.problems), JSON.stringify(payload), fields.output ?? null)
    audit(db, { actorId: userId, action: 'ai_call', entity: 'product', entityId: cmp.product,
      newValue: { model: settings.model, writtenBy: fields.writtenBy, cost: cost?.toString() ?? null } })
  }
  let reply: ModelReply
  try {
    reply = await withRetry(() => (model ?? new OpenAIModel(settings)).complete(prompt.system, message), settings.totalTimeoutMs ?? TOTAL_TIMEOUT_MS)
  }
  catch (error) {
    record({ valid: false, writtenBy: 'fallback', problems: [(error as Error).name] })
    if (error instanceof KeyRejected) throw error
    return { ...base, notes: [...base.notes, 'The AI did not answer in time, so the rule-based answer is shown.'] }
  }
  let checked: ReturnType<typeof validate>
  try {
    checked = validate(reply.text, payload)
  }
  catch {
    checked = { themes: null, unexplained: [], caveats: [], problems: ['the AI reply could not be checked'] }
  }
  record({ output: reply.text, reply, valid: checked.themes !== null, writtenBy: checked.themes ? 'ai' : 'fallback', problems: checked.problems })
  if (!checked.themes) return { ...base, notes: [...base.notes, `The AI answer failed the checks, so the rule-based answer is shown: ${checked.problems.join('; ')}`] }
  return { themes: checked.themes, unexplained: [...new Set([...checked.unexplained, ...base.unexplained])].sort(),
    caveats: [...checked.caveats, ...base.caveats], writtenBy: 'ai', model: settings.model, promptVersion: PROMPT_VERSION,
    notes: [...cmp.notes, ...checked.problems] }
}
