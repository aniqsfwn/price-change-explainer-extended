<script setup lang="ts">
import { CURRENCIES, submissionSchema } from '../../../shared/schemas'
const hydrated = useHydrated()
interface Item { material: string, description: string, currency: string }
const items = ref<Item[]>([])
const loadError = ref('')
const form = reactive({ material: '', price: '', currency: 'MYR', per: '1', effectiveDate: '', reason: '', idempotencyKey: crypto.randomUUID() })
const fields = ref<Record<string, string>>({})
const error = ref('')
const done = ref<{ id: number, flaggedLarge: boolean } | null>(null)
const busy = ref(false)
onMounted(async () => {
  const res = await api<Item[]>('/api/items')
  items.value = res.data ?? []
  loadError.value = res.error ?? ''
})
watch(() => form.material, (m) => {
  const item = items.value.find(i => i.material === m)
  if (item && (CURRENCIES as readonly string[]).includes(item.currency)) form.currency = item.currency
})
async function submit() {
  error.value = ''
  const check = submissionSchema.safeParse(form)
  fields.value = check.success ? {} : Object.fromEntries(check.error.issues.map(i => [String(i.path[0]), i.message]))
  if (!check.success) return
  busy.value = true
  const res = await api<{ id: number, flaggedLarge: boolean }>('/api/submissions', { method: 'POST', body: check.data })
  busy.value = false
  if (res.error) {
    error.value = res.error
    fields.value = res.fields
    return
  }
  done.value = res.data
  Object.assign(form, { price: '', reason: '', idempotencyKey: crypto.randomUUID() })
}
</script>

<template>
  <section class="card narrow">
    <h1>Submit a new price</h1>
    <p class="muted">Every price needs the reason for the change. The item manager reviews it before it is used.</p>
    <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
    <div v-if="done" class="ok" role="status">
      Submission {{ done.id }} received{{ done.flaggedLarge ? ' and flagged as a large change for review' : '' }}.
      <NuxtLink to="/supplier">See its status</NuxtLink>
    </div>
    <form novalidate @submit.prevent="submit">
      <label for="material">Item</label>
      <select id="material" v-model="form.material" :aria-invalid="Boolean(fields.material)" aria-describedby="material-err">
        <option value="" disabled>Choose one of your items</option>
        <option v-for="i in items" :key="i.material" :value="i.material">{{ i.material }} {{ i.description }}</option>
      </select>
      <p v-if="fields.material" id="material-err" class="error">{{ fields.material }}</p>
      <div class="grid3">
        <div>
          <label for="price">Price</label>
          <input id="price" v-model="form.price" inputmode="decimal" :aria-invalid="Boolean(fields.price)" aria-describedby="price-err">
          <p v-if="fields.price" id="price-err" class="error">{{ fields.price }}</p>
        </div>
        <div>
          <label for="currency">Currency</label>
          <select id="currency" v-model="form.currency"><option v-for="c in CURRENCIES" :key="c">{{ c }}</option></select>
        </div>
        <div>
          <label for="per">Price per</label>
          <select id="per" v-model="form.per" :aria-invalid="Boolean(fields.per)"><option value="1">1 unit</option><option value="100">100 units</option><option value="1000">1000 units</option></select>
        </div>
      </div>
      <label for="effective">Effective from</label>
      <input id="effective" v-model="form.effectiveDate" type="date" :aria-invalid="Boolean(fields.effectiveDate)" aria-describedby="date-err date-help">
      <p id="date-help" class="muted small">The price applies from 00:00 Malaysia time on this date.</p>
      <p v-if="fields.effectiveDate" id="date-err" class="error">{{ fields.effectiveDate }}</p>
      <label for="reason">Reason for the change (required)</label>
      <textarea id="reason" v-model="form.reason" rows="3" maxlength="500" :aria-invalid="Boolean(fields.reason)" aria-describedby="reason-err" />
      <p v-if="fields.reason" id="reason-err" class="error">{{ fields.reason }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="busy || !hydrated">{{ busy ? 'Sending…' : 'Submit price' }}</button>
    </form>
  </section>
</template>
