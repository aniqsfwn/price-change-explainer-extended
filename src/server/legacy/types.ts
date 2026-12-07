import type Decimal from 'decimal.js'

export interface Source { file: string, sheet: string, row: number }

export interface Issue {
  kind: string
  message: string
  material?: string | null
  product?: string | null
  source?: Source | null
}

export interface Vendor { code: string, name: string, country: string, city: string, currency: string }
export interface Material { code: string, description: string, kind: string, uom: string }
export interface Rate { currency: string, validFrom: string, myr: Decimal }
export interface BomLine { product: string, productName: string, item: string, material: string, qty: Decimal, uom: string }
export interface CostedLine {
  product: string, productName: string, material: string, description: string, qty: Decimal,
  unitCost: Decimal, value: Decimal, costingDate: string
}
export interface Condition {
  vendor: string, material: string, price: Decimal, currency: string, per: Decimal, validFrom: string, validTo: string
}
export interface PriceRow {
  material: string, supplierRaw: string, vendor: string | null, currency: string, price: Decimal | null,
  per: Decimal | null, effective: string, remark: string | null, pending: boolean, layout: string, source: Source
}
export interface OldSupplier {
  supplierRaw: string, vendor: string | null, currency: string, price: Decimal, per: Decimal, myrPerUnit: Decimal | null
}
export interface OldItem {
  material: string, description: string, qty: Decimal, unitCost: Decimal | null, value: Decimal,
  suppliers: OldSupplier[], source: Source
}
export interface OldBom {
  product: string, name: string, costingDate: string | null, items: OldItem[], materialCost: Decimal,
  rates: Record<string, Decimal>, file: string
}

export interface LegacyData {
  materials: Map<string, Material>
  vendors: Map<string, Vendor>
  rates: Rate[]
  bom: BomLine[]
  costed: CostedLine[]
  costingDate: string | null
  conditions: Condition[]
  priceRows: PriceRow[]
  oldBoms: OldBom[]
  issues: Issue[]
}
