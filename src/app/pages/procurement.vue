<script setup lang="ts">
interface Reason { submissionId: number, supplier: string, effectiveDate: string, oldPrice: string | null, newPrice: string, currency: string,
  per: string, reason: string, imported: boolean, status: string, quality: string, source: { file: string, sheet: string, row: number } | null }
interface Item { material: string, description: string, status: string, oldValue: string | null, currentValue: string | null,
  recostedValue: string | null, change: string, share: string | null, priceEffect: string, fxEffect: string, mixEffect: string,
  otherEffect: string, reasons: Reason[], flags: { kind: string, message: string }[] }
interface Comparison { product: string, name: string, oldDate: string | null, costingDate: string, at: string, oldTotal: string | null,
  currentTotal: string, recostedTotal: string, change: string | null, items: Item[], flags: { kind: string, message: string }[], notes: string[] }
interface Answer { themes: { theme: string, summary: string, evidence: string[] }[], unexplained: string[], caveats: string[],
  writtenBy: string, model: string | null, notes: string[] }
const products = ref<{ code: string, name: string }[]>([])
const reproduction = ref<{ total: number, matching: number } | null>(null)
const choice = reactive({ product: '', at: '2027-01-01', pending: false })
const cmp = ref<Comparison | null>(null)
const answer = ref<Answer | null>(null)
const error = ref('')
const loading = ref(false)
const thinking = ref(false)
const seconds = ref(0)
onMounted(async () => {
  const res = await api<{ products: { code: string, name: string }[], reproduction: { total: number, matching: number } }>('/api/procurement/products')
  products.value = res.data?.products ?? []
  reproduction.value = res.data?.reproduction ?? null
  error.value = res.error ?? ''
})
const reasons = computed(() => Object.fromEntries((cmp.value?.items ?? []).flatMap(i => i.reasons.map(r => [`S${r.submissionId}`, { ...r, item: i.description }]))))
async function compare() {
  if (!choice.product) return
  loading.value = true
  answer.value = null
  const res = await api<Comparison>(`/api/procurement/compare?product=${choice.product}&at=${choice.at}&pending=${choice.pending ? 1 : 0}`)
  cmp.value = res.data
  error.value = res.error ?? ''
  loading.value = false
}
async function explain() {
  thinking.value = true
  seconds.value = 0
  const timer = setInterval(() => seconds.value++, 1000)
  const res = await api<Answer>('/api/procurement/explain', { method: 'POST', body: { product: choice.product, at: choice.at, pending: choice.pending } })
  clearInterval(timer)
  thinking.value = false
  answer.value = res.data
  if (res.error) error.value = res.error
}
const source = (r: Reason) => (r.source ? `${r.source.file} › ${r.source.sheet} › row ${r.source.row}` : `submission ${r.submissionId}`)
</script>

<template>
  <section class="card">
    <h1>Why did the price change?</h1>
    <p v-if="reproduction" class="muted small">Re-costing check: reproduces {{ reproduction.matching }} of {{ reproduction.total }} SAP unit costs before any submission.</p>
    <form class="grid3" @submit.prevent="compare">
      <div>
        <label for="product">Product</label>
        <select id="product" v-model="choice.product">
          <option value="" disabled>Choose a product</option>
          <option v-for="p in products" :key="p.code" :value="p.code">{{ p.code }} {{ p.name }}</option>
        </select>
      </div>
      <div><label for="at">Re-cost at date</label><input id="at" v-model="choice.at" type="date"></div>
      <div><label class="check"><input v-model="choice.pending" type="checkbox"> What if pending submissions were approved</label></div>
      <div class="end"><button type="submit" :disabled="!choice.product || loading">{{ loading ? 'Comparing…' : 'Compare' }}</button></div>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
  <template v-if="cmp">
    <section class="card">
      <h2>{{ cmp.product }} {{ cmp.name }}</h2>
      <div class="figures">
        <div><span class="label">Last year (FY2025 sheet)</span><span class="big">{{ money(cmp.oldTotal) }}</span></div>
        <div><span class="label">SAP today ({{ cmp.costingDate }})</span><span class="big">{{ money(cmp.currentTotal) }}</span></div>
        <div><span class="label">Re-costed at {{ cmp.at }}</span><span class="big">{{ money(cmp.recostedTotal) }}</span></div>
        <div><span class="label">Change since last year</span><span class="big">{{ signed(cmp.change) }} MYR</span></div>
      </div>
      <p v-for="n in cmp.notes" :key="n" class="note">{{ n }}</p>
      <button type="button" :disabled="thinking" @click="explain">{{ thinking ? `Writing the explanation… ${seconds}s (up to 30 s)` : 'Explain the change' }}</button>
      <div v-if="answer" class="answer" aria-live="polite">
        <p class="muted small">{{ answer.writtenBy === 'ai' ? `Written by the AI (${answer.model}); every quote and number was checked against the data.` : 'Written by the rule-based fallback, without AI.' }}</p>
        <article v-for="t in answer.themes" :key="t.theme" class="theme">
          <h3>{{ t.theme.replace('_', ' ') }}</h3>
          <p>{{ t.summary }}</p>
          <ul>
            <li v-for="id in t.evidence" :key="id">
              <strong>{{ id }}</strong> <q>{{ reasons[id]?.reason }}</q> – {{ reasons[id]?.supplier }},
              {{ reasons[id]?.effectiveDate }}, {{ reasons[id]?.item }} <small class="muted">({{ reasons[id] ? source(reasons[id]!) : '' }})</small>
            </li>
          </ul>
        </article>
        <p v-for="c in [...answer.caveats, ...answer.notes]" :key="c" class="note">{{ c }}</p>
      </div>
    </section>
    <section class="card">
      <h2>Items that changed</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Item</th><th scope="col" class="num">FY2025</th><th scope="col" class="num">SAP today</th><th scope="col" class="num">Re-costed</th>
              <th scope="col" class="num">Change</th><th scope="col" class="num">Share</th><th scope="col" class="num">Supplier prices</th><th scope="col" class="num">Exchange rates</th>
              <th scope="col" class="num">Supplier mix / other</th><th scope="col">Reasons (supplier, date, source)</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in cmp.items.filter(x => x.status !== 'unchanged')" :key="i.material">
              <th scope="row">{{ i.material }} {{ i.description }} <small v-if="i.status !== 'changed'">({{ i.status }})</small></th>
              <td class="num">{{ money(i.oldValue) }}</td><td class="num">{{ money(i.currentValue) }}</td><td class="num">{{ money(i.recostedValue) }}</td>
              <td :class="['num', Number(i.change) > 0 ? 'up' : 'down']">{{ signed(i.change) }}</td><td class="num">{{ pct(i.share) }}</td>
              <td class="num">{{ signed(i.priceEffect) }}</td><td class="num">{{ signed(i.fxEffect) }}</td>
              <td class="num">{{ signed(String(Number(i.mixEffect) + Number(i.otherEffect))) }}</td>
              <td>
                <ul class="plain">
                  <li v-for="r in i.reasons" :key="r.submissionId">
                    <q>{{ r.reason || 'no reason recorded' }}</q> – {{ r.supplier }}, {{ r.effectiveDate }}
                    <small :class="r.quality === 'usable' ? 'muted' : 'warn'">{{ r.quality === 'usable' ? '' : r.quality.replace('_', ' ') }} {{ r.status === 'pending' ? 'pending' : '' }}</small>
                    <small class="muted">{{ source(r) }}</small>
                  </li>
                </ul>
                <p v-for="(f, n) in i.flags" :key="n" class="flag">{{ f.kind.replace('_', ' ') }}: {{ f.message }}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </template>
</template>
