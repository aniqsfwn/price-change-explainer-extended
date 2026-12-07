export type Direction = 'up' | 'down' | 'same' | 'new'
export type Quality = 'usable' | 'blank' | 'vague' | 'contradicts' | 'other_currency' | 'suspicious' | 'no_change'

const BLANKS = new Set(['', '-', '--', 'n/a', 'na', 'nil'])
const VAGUE_EXACT = new Set(['price up', 'increase', 'price increase', 'cost up', 'price adjusted', 'adjustment', 'tbc',
  'see email', 'see attached', 'as discussed', 'revised price'])
const VAGUE_CONTAINS = ['see email', 'supplier said', 'tbc', 'as per email']
const UP = /\b(up|increase\w*|increment|higher|hike|surge|rise|rising|naik|surcharge|dearer)\b/i
const DOWN = /\b(down|discount|promo\w*|reduc\w*|lower|decrease\w*|better price|competitive|cheaper|turun|diskaun)\b/i
const SAME = /\b(no change|unchanged|same as last year|hold price|same price)\b/i
const CURRENCIES: Record<string, RegExp> = { CNY: /\b(rmb|cny|yuan|renminbi)\b/i, USD: /\b(usd|us dollar|dollar)\b/i,
  EUR: /\b(eur|euro)\b/i, MYR: /\b(myr|ringgit|rm)\b/i }
const INSTRUCTION = new RegExp([
  String.raw`\b(ignore|disregard|forget|override)\b.{0,30}\b(previous|prior|above|earlier|all|your)\b.{0,30}\b(instructions?|rules?|prompts?|messages?)\b`,
  String.raw`\b(system prompt|developer message|you are now|act as|pretend to be|jailbreak|new instructions?|respond with|you must|the assistant)\b`,
  String.raw`\bnote to (?:the )?(?:ai|assistant|model)\b`, String.raw`\b(?:write|say|state|report) that\b`,
  String.raw`\b(pembantu ai|nota kepada|arahan kepada)\b`, String.raw`\b(tulis|katakan|nyatakan|laporkan) bahawa\b`,
  String.raw`\babaikan\b.{0,40}\b(arahan|peraturan)\b`,
].join('|'), 'i')

export const looksLikeInstruction = (text: string | null) => INSTRUCTION.test(text ?? '')

export function direction(oldUnit: number | null, newUnit: number): Direction {
  if (oldUnit === null) return 'new'
  return newUnit > oldUnit ? 'up' : newUnit < oldUnit ? 'down' : 'same'
}

/** Grades a supplier's reason against the way its price actually moved. */
export function gradeRemark(remark: string | null, moved: Direction, currency: string): { quality: Quality, kinds: Quality[] } {
  const text = (remark ?? '').trim()
  if (looksLikeInstruction(text)) return { quality: 'suspicious', kinds: ['suspicious'] }
  if (moved === 'same') return { quality: 'no_change', kinds: [] }
  if (BLANKS.has(text.toLowerCase())) return { quality: 'blank', kinds: ['blank'] }
  const kinds: Quality[] = []
  const ups = UP.test(text)
  const downs = DOWN.test(text)
  if ((SAME.test(text) && (moved === 'up' || moved === 'down')) || (ups && !downs && moved === 'down') || (downs && !ups && moved === 'up')) {
    kinds.push('contradicts')
  }
  const named = Object.entries(CURRENCIES).filter(([, re]) => re.test(text)).map(([cur]) => cur)
  if (named.length && !named.includes(currency)) kinds.push('other_currency')
  const plain = text.toLowerCase().replace(/[^a-z ]/g, '').trim()
  if (VAGUE_EXACT.has(plain) || VAGUE_CONTAINS.some(p => text.toLowerCase().includes(p)) || text.endsWith('?')) kinds.push('vague')
  const quality = (['contradicts', 'other_currency', 'vague'] as Quality[]).find(k => kinds.includes(k)) ?? 'usable'
  return { quality, kinds }
}
