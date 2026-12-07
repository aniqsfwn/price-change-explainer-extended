import { describe, expect, it } from 'vitest'
import { code, parseDate, parseNumber, roundUnit, roundValue } from '../server/utils/money.ts'
import Decimal from 'decimal.js'

const n = (v: Decimal | null) => v?.toString()

describe('money', () => {
  it('reads SAP German numbers only when asked', () => {
    expect(n(parseNumber('1.000', { german: true }))).toBe('1000')
    expect(n(parseNumber('0,70012', { german: true }))).toBe('0.70012')
    expect(n(parseNumber('3,45-', { german: true }))).toBe('-3.45')
  })

  it('reads plain decimals everywhere else', () => {
    expect(n(parseNumber('0.655'))).toBe('0.655')
    expect(n(parseNumber('EUR 0.193'))).toBe('0.193')
    expect(n(parseNumber(0.1268))).toBe('0.1268')
    expect(parseNumber('pc')).toBeNull()
    expect(parseNumber('')).toBeNull()
  })

  it('rounds like SAP', () => {
    expect(roundUnit(new Decimal('0.700118')).toString()).toBe('0.70012')
    expect(roundValue(new Decimal('0.935948')).toString()).toBe('0.9359')
  })

  it('parses every date form in the files', () => {
    for (const v of ['01/10/2025', '01-Oct-25', '01.10.2025', '20251001', new Date(Date.UTC(2025, 9, 1))]) {
      expect(parseDate(v)).toBe('2025-10-01')
    }
    expect(parseDate('--- 2026 ---')).toBeNull()
  })

  it('normalises codes', () => {
    expect(code('000000000000100005')).toBe('100005')
  })
})
