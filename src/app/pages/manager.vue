<script setup lang="ts">
interface Row { id: number, supplier: string, material: string, description: string, price: string, currency: string, per: string,
  effectiveDate: string, reason: string, status: string, flaggedLarge: boolean, changePct: string | null, previousPrice: string | null,
  decidedAt: string | null, decisionReason: string | null, exportedAt: string | null }
interface Note { id: number, at: string, subject: string, body: string }
const data = ref<{ pending: Row[], recent: Row[] } | null>(null)
const notes = ref<Note[]>([])
const error = ref('')
const message = ref('')
const rejectFor = ref<number | null>(null)
const rejectReason = ref('')
const exportFile = ref<string | null>(null)
async function load() {
  const [q, o] = await Promise.all([api<{ pending: Row[], recent: Row[] }>('/api/manager/queue'), api<Note[]>('/api/outbox')])
  data.value = q.data
  notes.value = o.data ?? []
  error.value = q.error ?? ''
}
onMounted(load)
async function approve(id: number) {
  const res = await api(`/api/manager/${id}/approve`, { method: 'POST', body: {} })
  message.value = res.error ?? `Submission ${id} approved.`
  await load()
}
async function reject(id: number) {
  const res = await api(`/api/manager/${id}/reject`, { method: 'POST', body: { reason: rejectReason.value } })
  if (res.error) {
    message.value = res.fields.reason ?? res.error
    return
  }
  message.value = `Submission ${id} rejected.`
  rejectFor.value = null
  rejectReason.value = ''
  await load()
}
async function exportForSap() {
  const res = await api<{ rows: number, file: string | null }>('/api/manager/export', { method: 'POST' })
  message.value = res.error ?? (res.data?.rows ? `${res.data.rows} approved price(s) exported for SAP.` : 'Nothing new to export.')
  exportFile.value = res.data?.file ?? null
  await load()
}
</script>

<template>
  <section class="card">
    <div class="row-between">
      <h1>Approval queue</h1>
      <button type="button" @click="exportForSap">Export approved prices for SAP</button>
    </div>
    <p v-if="message" role="status" class="ok">{{ message }} <a v-if="exportFile" :href="`/api/manager/exports/${exportFile}`">Download {{ exportFile }}</a></p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="!data && !error" role="status">Loading…</p>
    <p v-else-if="data && !data.pending.length">No submissions are waiting.</p>
    <div v-else-if="data" class="table-wrap">
      <table>
        <caption class="sr-only">Submissions waiting for a decision, large changes first</caption>
        <thead><tr><th scope="col">Supplier</th><th scope="col">Item</th><th scope="col">New price</th><th scope="col">Change</th><th scope="col">From</th><th scope="col">Reason</th><th scope="col">Decision</th></tr></thead>
        <tbody>
          <tr v-for="r in data.pending" :key="r.id" :class="{ flagged: r.flaggedLarge }">
            <td>{{ r.supplier }}</td>
            <td>{{ r.material }} {{ r.description }}</td>
            <td class="num">{{ r.price }} {{ r.currency }} / {{ r.per }}</td>
            <td class="num">
              {{ r.changePct === null ? 'new' : `${Number(r.changePct) > 0 ? '+' : ''}${r.changePct}%` }}
              <strong v-if="r.flaggedLarge" class="warn"> large</strong>
            </td>
            <td>{{ r.effectiveDate }}</td>
            <td>{{ r.reason }}</td>
            <td>
              <div v-if="rejectFor === r.id">
                <label :for="`rr-${r.id}`">Why reject?</label>
                <input :id="`rr-${r.id}`" v-model="rejectReason">
                <button type="button" @click="reject(r.id)">Confirm reject</button>
                <button type="button" class="link" @click="rejectFor = null">Cancel</button>
              </div>
              <div v-else class="actions">
                <button type="button" @click="approve(r.id)">Approve</button>
                <button type="button" class="secondary" @click="rejectFor = r.id">Reject</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
  <section v-if="data?.recent.length" class="card">
    <h2>Recent decisions</h2>
    <ul>
      <li v-for="r in data.recent" :key="r.id">
        {{ r.decidedAt?.slice(0, 16) }} – {{ r.supplier }} {{ r.material }}: <strong>{{ r.status }}</strong>
        {{ r.decisionReason ? `(${r.decisionReason})` : '' }} {{ r.exportedAt ? '· exported for SAP' : '' }}
      </li>
    </ul>
  </section>
  <section class="card">
    <h2>Notifications (simulated email)</h2>
    <p v-if="!notes.length">No notifications.</p>
    <ul><li v-for="n in notes" :key="n.id">{{ n.at.slice(0, 16) }} – {{ n.subject }}</li></ul>
  </section>
</template>
