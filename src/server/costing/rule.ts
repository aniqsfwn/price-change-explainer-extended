import Decimal from 'decimal.js'

export interface RateRow { currency: string, validFrom: string, myr: Decimal }
export interface ConditionRow { vendor: string, material: string, price: Decimal, currency: string, per: Decimal, validFrom: string, validTo: string }
export interface ExcelRow { vendor: string | null, price: Decimal | null, per: Decimal | null, effective: string, pending: boolean, source: { file: string, sheet: string, row: number } }
export interface Override { vendor: string, price: Decimal, currency: string, per: Decimal, effective: string, submissionId: number }

export interface SupplierPrice {
  vendor: string, currency: string, price: Decimal, per: Decimal, rate: Decimal, myrPerUnit: Decimal,
  from: 'sap' | 'excel' | 'submission', submissionId: number | null
}

export function rateOn(rates: RateRow[], currency: string, on: string): Decimal | null {
  if (currency === 'MYR') return new Decimal(1)
  const known = rates.filter(r => r.currency === currency && r.validFrom <= on)
  return known.length ? known.reduce((a, b) => (b.validFrom > a.validFrom ? b : a)).myr : null
}

/** SAP's price download keeps 2 decimals; the Excel lists keep 4. */
export function sameAsSap(price: Decimal, per: Decimal | null, cond: ConditionRow): boolean {
  const normalised = price.div(per ?? cond.per).times(cond.per)
  return normalised.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).equals(cond.price.toDecimalPlaces(2, Decimal.ROUND_HALF_UP))
}

export function conditionsOn(conditions: ConditionRow[], material: string, on: string): Map<string, ConditionRow> {
  const live = new Map<string, ConditionRow>()
  for (const c of conditions) {
    if (c.material !== material || c.validFrom > on || on > c.validTo) continue
    const seen = live.get(c.vendor)
    if (!seen || c.validFrom > seen.validFrom) live.set(c.vendor, c)
  }
  return live
}

const latest = <T extends { effective: string }>(rows: T[]) => rows.reduce<T | null>((a, b) => (!a || b.effective > a.effective ? b : a), null)

/**
 * SAP's costing rule: every supplier with a condition valid on the date; the exact Excel price when it agrees
 * with SAP's 2-decimal price, otherwise SAP's own; an approved submission from its date on replaces both.
 */
export function validPrices(material: string, on: string, data: { rates: RateRow[], conditions: ConditionRow[],
  excel: ExcelRow[], overrides?: Override[] }): SupplierPrice[] {
  const prices: SupplierPrice[] = []
  for (const [vendor, cond] of [...conditionsOn(data.conditions, material, on)].sort(([a], [b]) => a.localeCompare(b))) {
    const override = latest((data.overrides ?? []).filter(o => o.vendor === vendor && o.effective <= on))
    const currency = override?.currency ?? cond.currency
    const rate = rateOn(data.rates, currency, on)
    if (!rate) continue
    let price = cond.price
    let per = cond.per
    let from: SupplierPrice['from'] = 'sap'
    if (override) {
      price = override.price
      per = override.per
      from = 'submission'
    }
    else {
      const row = latest(data.excel.filter(r => r.vendor === vendor && !r.pending && r.price && r.effective <= on))
      if (row?.price && sameAsSap(row.price, row.per, cond)) {
        price = row.price.div(row.per ?? cond.per).times(cond.per)
        from = 'excel'
      }
    }
    prices.push({ vendor, currency, price, per, rate, myrPerUnit: price.div(per).times(rate), from,
      submissionId: override?.submissionId ?? null })
  }
  return prices
}

export function average(prices: SupplierPrice[]): Decimal | null {
  if (!prices.length) return null
  return prices.reduce((s, p) => s.plus(p.myrPerUnit), new Decimal(0)).div(prices.length)
}
