import Decimal from 'decimal.js'

const NUMBER = /[-+]?\d[\d.,]*-?/
const ENGLISH_THOUSANDS = /^\d{1,3}(,\d{3})+$/
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07',
  aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' }

/** german=true only for SAP list downloads, where '.' groups thousands and ',' is the decimal mark. */
export function parseNumber(value: unknown, opts: { german?: boolean } = {}): Decimal | null {
  if (value === null || value === undefined || typeof value === 'boolean') return null
  if (typeof value === 'number') return Number.isFinite(value) ? new Decimal(String(value)) : null
  if (value instanceof Decimal) return value
  const text = String(value).trim().replace(/\s/g, '')
  const found = NUMBER.exec(text)
  if (!found) return null
  let raw = found[0]
  const negative = raw.startsWith('-') || (raw.endsWith('-') && raw.length > 1)
  raw = raw.replace(/^[+-]+|[+-]+$/g, '')
  if (opts.german) raw = raw.replace(/\./g, '').replace(',', '.')
  else if (raw.includes(',') && raw.includes('.')) {
    raw = raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '')
  }
  else if (raw.includes(',')) raw = ENGLISH_THOUSANDS.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.')
  try {
    const number = new Decimal(raw)
    return negative ? number.negated() : number
  }
  catch {
    return null
  }
}

export function currencyIn(text: unknown): string | null {
  return /\b([A-Z]{3})\b/.exec(String(text ?? ''))?.[1] ?? null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Every date form found in the legacy files, as YYYY-MM-DD. */
export function parseDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`
  }
  const text = String(value ?? '').trim()
  let m = /^(\d{2})[/.](\d{2})[/.](\d{4})$/.exec(text)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  m = /^(\d{2})-([A-Za-z]{3})-(\d{2}|\d{4})$/.exec(text)
  if (m && MONTHS[m[2]!.toLowerCase()]) {
    const year = m[3]!.length === 2 ? `20${m[3]}` : m[3]
    return `${year}-${MONTHS[m[2]!.toLowerCase()]}-${m[1]}`
  }
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  return m ? text : null
}

export const roundUnit = (x: Decimal) => x.toDecimalPlaces(5, Decimal.ROUND_HALF_UP)
export const roundValue = (x: Decimal) => x.toDecimalPlaces(4, Decimal.ROUND_HALF_UP)

export function code(raw: unknown): string {
  const text = String(raw ?? '').trim()
  return /^\d+$/.test(text) ? (text.replace(/^0+/, '') || '0') : text
}
