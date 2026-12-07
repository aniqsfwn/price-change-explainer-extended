<script setup lang="ts">
interface Row { id: number, material: string, description: string, price: string, currency: string, per: string, effectiveDate: string,
  reason: string, status: string, flaggedLarge: boolean, submittedAt: string, decisionReason: string | null, imported: boolean }
const rows = ref<Row[]>([])
const error = ref('')
const loading = ref(true)
const showImported = ref(false)
onMounted(async () => {
  const res = await api<Row[]>('/api/submissions')
  rows.value = res.data ?? []
  error.value = res.error ?? ''
  loading.value = false
})
const shown = computed(() => rows.value.filter(r => showImported.value || !r.imported))
</script>

<template>
  <section class="card">
    <div class="row-between">
      <h1>My price submissions</h1>
      <NuxtLink class="button" to="/supplier/new">Submit a new price</NuxtLink>
    </div>
    <label class="check"><input v-model="showImported" type="checkbox"> Also show prices taken from the old Excel price lists</label>
    <p v-if="loading" role="status">Loading…</p>
    <p v-else-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!shown.length">You have not submitted any prices yet.</p>
    <div v-else class="table-wrap">
      <table>
        <caption class="sr-only">Your submissions, newest first</caption>
        <thead><tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">From</th><th scope="col">Reason</th><th scope="col">Status</th><th scope="col">Sent</th></tr></thead>
        <tbody>
          <tr v-for="r in shown" :key="r.id">
            <td>{{ r.material }} {{ r.description }}</td>
            <td class="num">{{ r.price }} {{ r.currency }} / {{ r.per }}</td>
            <td>{{ r.effectiveDate }}</td>
            <td>{{ r.reason }}</td>
            <td>
              <span :class="['badge', r.status]">{{ r.imported ? 'from price list' : r.status }}</span>
              <small v-if="r.flaggedLarge" class="warn"> large change</small>
              <small v-if="r.decisionReason" class="muted"> – {{ r.decisionReason }}</small>
            </td>
            <td>{{ r.submittedAt.slice(0, 10) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
