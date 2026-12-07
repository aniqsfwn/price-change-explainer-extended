<script setup lang="ts">
import { newUserSchema, ROLES, updateUserSchema } from '../../shared/schemas'
const hydrated = useHydrated()
interface User { id: number, email: string, name: string, role: string, supplierCode: string | null, active: boolean, locked: boolean, demo: boolean }
interface Vendor { code: string, name: string }
interface Status { lastImport: { at: string, counts: string, costing_date: string } | null,
  issues: { kind: string, message: string, material: string | null, file: string | null, row: number | null }[],
  audit: { at: string, action: string, entity: string, entity_id: string | null, actor: string | null, reason: string | null }[] }
const ai = ref<{ installed: boolean, keyMasked: string, model: string } | null>(null)
const aiForm = reactive({ key: '', model: '' })
const users = ref<User[]>([])
const vendors = ref<Vendor[]>([])
const status = ref<Status | null>(null)
const message = ref('')
const fields = ref<Record<string, string>>({})
const form = reactive({ email: '', name: '', role: 'supplier', supplierCode: '', password: '' })
const reset = reactive({ id: '', password: '' })
const resetError = ref('')
const resettable = computed(() => users.value.filter(u => !u.email.endsWith('@deleted.invalid')))
async function load() {
  const [u, v, s] = await Promise.all([api<User[]>('/api/admin/users'), api<Vendor[]>('/api/admin/vendors'), api<Status>('/api/admin/status')])
  users.value = u.data ?? []
  ai.value = (await api<{ installed: boolean, keyMasked: string, model: string }>('/api/admin/settings')).data
  aiForm.model ||= ai.value?.model ?? ''
  vendors.value = v.data ?? []
  status.value = s.data
}
onMounted(load)
async function create() {
  const body = { ...form, supplierCode: form.role === 'supplier' ? form.supplierCode : null }
  const check = newUserSchema.safeParse(body)
  fields.value = check.success ? {} : Object.fromEntries(check.error.issues.map(i => [String(i.path[0]), i.message]))
  if (!check.success) return
  const res = await api('/api/admin/users', { method: 'POST', body: check.data })
  message.value = res.error ?? `Account ${form.email} created. Give the password to its owner in person.`
  if (!res.error) Object.assign(form, { email: '', name: '', password: '' })
  await load()
}
async function setActive(u: User, active: boolean) {
  const res = await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { active } })
  message.value = res.error ?? `${u.email} ${active ? 'enabled' : 'disabled'}.`
  await load()
}
async function remove(u: User) {
  if (!confirm(`Delete ${u.email}? Its name and email are removed for good; its submissions and audit rows stay.`)) return
  const res = await api(`/api/admin/users/${u.id}`, { method: 'DELETE' })
  message.value = res.error ?? `${u.email} deleted.`
  await load()
}
async function resetPassword() {
  const u = users.value.find(x => String(x.id) === reset.id)
  const check = updateUserSchema.safeParse({ password: reset.password })
  resetError.value = !u ? 'Choose an account.' : check.success ? '' : check.error.issues[0]!.message
  if (!u || !check.success) return
  const res = await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: check.data })
  message.value = res.error ?? `Password reset for ${u.email}. Its open sessions have ended; give the new password to its owner in person.`
  if (!res.error) Object.assign(reset, { id: '', password: '' })
  await load()
}
async function saveAi() {
  const res = await api<{ message: string }>('/api/admin/settings', { method: 'POST', body: { ...aiForm } })
  message.value = res.error ?? res.data!.message
  aiForm.key = ''
}
async function reimport() {
  message.value = 'Importing the legacy files…'
  const res = await api<{ counts: Record<string, number> }>('/api/admin/import', { method: 'POST' })
  message.value = res.error ?? `Import done: ${JSON.stringify(res.data?.counts)}`
  await load()
}
</script>

<template>
  <section class="card">
    <h1>Administration</h1>
    <p v-if="message" role="status" class="ok">{{ message }}</p>
    <h2>Accounts</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th scope="col">Email</th><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Supplier</th><th scope="col">State</th><th scope="col">Action</th></tr></thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>{{ u.email }} <small v-if="u.demo" class="warn">demo</small></td><td>{{ u.name }}</td><td>{{ u.role }}</td><td>{{ u.supplierCode ?? '' }}</td>
            <td>{{ u.active ? (u.locked ? 'locked' : 'active') : 'disabled' }}</td>
            <td>
              <button type="button" class="secondary" @click="setActive(u, !u.active)">{{ u.active ? 'Disable' : 'Enable' }}</button>
              <button v-if="!u.active && !u.email.endsWith('@deleted.invalid')" type="button" class="secondary" @click="remove(u)">Delete</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <h2>Create an account</h2>
    <form class="grid3" novalidate @submit.prevent="create">
      <div><label for="u-email">Email</label><input id="u-email" v-model="form.email" type="email"><p v-if="fields.email" class="error">{{ fields.email }}</p></div>
      <div><label for="u-name">Name</label><input id="u-name" v-model="form.name"><p v-if="fields.name" class="error">{{ fields.name }}</p></div>
      <div><label for="u-role">Role</label><select id="u-role" v-model="form.role"><option v-for="r in ROLES" :key="r">{{ r }}</option></select></div>
      <div v-if="form.role === 'supplier'">
        <label for="u-sup">Supplier</label>
        <select id="u-sup" v-model="form.supplierCode"><option value="" disabled>Choose</option><option v-for="v in vendors" :key="v.code" :value="v.code">{{ v.name }}</option></select>
        <p v-if="fields.supplierCode" class="error">{{ fields.supplierCode }}</p>
      </div>
      <div>
        <label for="u-pw">First password (12+ characters)</label><input id="u-pw" v-model="form.password" type="password" autocomplete="new-password">
        <p v-if="fields.password" class="error">{{ fields.password }}</p>
      </div>
      <div class="end"><button type="submit" :disabled="!hydrated">Create account</button></div>
    </form>
    <h2>Reset a password</h2>
    <form class="grid3" novalidate @submit.prevent="resetPassword">
      <div>
        <label for="r-user">Account</label>
        <select id="r-user" v-model="reset.id"><option value="" disabled>Choose</option><option v-for="u in resettable" :key="u.id" :value="String(u.id)">{{ u.email }}</option></select>
      </div>
      <div>
        <label for="r-pw">New password (12+ characters)</label><input id="r-pw" v-model="reset.password" type="password" autocomplete="new-password">
        <p v-if="resetError" class="error">{{ resetError }}</p>
      </div>
      <div class="end"><button type="submit" :disabled="!hydrated">Reset password</button></div>
    </form>
  </section>
  <section v-if="ai" class="card">
    <h2>AI settings</h2>
    <p>Current key: <strong>{{ ai.keyMasked || 'none (the rule-based answer is used)' }}</strong> · model {{ ai.model }}</p>
    <form v-if="ai.installed" class="grid3" novalidate @submit.prevent="saveAi">
      <div><label for="ai-key">New AI key</label><input id="ai-key" v-model="aiForm.key" type="password" autocomplete="off"></div>
      <div><label for="ai-model">Model</label><input id="ai-model" v-model="aiForm.model"></div>
      <div class="end"><button type="submit" :disabled="!hydrated">Test and save</button></div>
    </form>
    <p v-else class="muted small">On a server the key is set in the environment (NUXT_LLM_API_KEY); see the runbook.</p>
  </section>
  <section class="card">
    <div class="row-between"><h2>Legacy data</h2><button type="button" class="secondary" @click="reimport">Re-import the SAP and Excel files</button></div>
    <p v-if="status?.lastImport">Last import {{ status.lastImport.at }} · SAP costing date {{ status.lastImport.costing_date }}</p>
    <p v-if="status && !status.issues.length">No problems found in the files.</p>
    <ul v-else>
      <li v-for="(i, n) in status?.issues" :key="n">
        <strong>{{ i.kind }}</strong> {{ i.material ?? '' }}: {{ i.message }}
        <small v-if="i.file" class="muted">({{ i.file }}{{ i.row ? `, row ${i.row}` : '' }})</small>
      </li>
    </ul>
  </section>
  <section class="card">
    <h2>Audit trail (latest 200, read only)</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th scope="col">When (UTC)</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">On</th><th scope="col">Reason</th></tr></thead>
        <tbody>
          <tr v-for="(a, n) in status?.audit" :key="n">
            <td>{{ a.at.slice(0, 19) }}</td><td>{{ a.actor ?? 'system' }}</td><td>{{ a.action }}</td>
            <td>{{ a.entity }} {{ a.entity_id ?? '' }}</td><td>{{ a.reason ?? '' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
