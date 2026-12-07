import type { Vendor } from './types.ts'

const SUFFIXES = new Set(['SDN', 'BHD', 'BERHAD', 'CO', 'LTD', 'LIMITED', 'GMBH', 'INC', 'JSC', 'PLC'])

export function normalise(name: string): string {
  return (name || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !SUFFIXES.has(w)).join(' ')
}

/** SAP vendor code for a name as typed in Excel, or null when no single vendor fits. */
export function matchVendor(name: string, vendors: Map<string, Vendor>): string | null {
  const wanted = (name || '').trim().toUpperCase()
  if (!wanted) return null
  for (const [code, v] of vendors) if (v.name.toUpperCase() === wanted) return code
  const short = normalise(wanted)
  const known = [...vendors].map(([code, v]) => [code, normalise(v.name)] as const)
  const words = short.split(' ')
  const tests: ((n: string) => boolean)[] = [
    n => n === short,
    n => short.length >= 3 && n.startsWith(short),
    n => words.length >= 2 && n.split(' ').slice(0, 2).join(' ') === words.slice(0, 2).join(' '),
  ]
  for (const test of tests) {
    const hits = known.filter(([, n]) => test(n))
    if (hits.length === 1) return hits[0]![0]
    if (hits.length) return null
  }
  return null
}
