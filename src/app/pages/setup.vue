<script setup lang="ts">
const form = reactive({ key: '', model: 'gpt-6-luna', useSample: false, exportDir: '', companyDir: '', adminName: '', adminEmail: '', adminPassword: '' })
const keyState = ref<{ ok: boolean, message: string } | null>(null)
const folderState = reactive<Record<string, { ok: boolean, message: string } | null>>({ exports: null, company: null })
const result = ref('')
const error = ref('')
const busy = ref(false)
onMounted(async () => {
  const status = await $fetch<{ setup: boolean, model: string }>('/api/setup/status')
  if (!status.setup) await navigateTo('/login')
  form.model = status.model || form.model
})
watch(() => form.key, () => { keyState.value = null })
async function testKey() {
  keyState.value = { ok: false, message: 'Checking…' }
  const res = await api<{ ok: boolean, message: string }>('/api/setup/test-key', { method: 'POST', body: { key: form.key, model: form.model } })
  keyState.value = res.data ?? { ok: false, message: res.error ?? 'The key could not be checked.' }
}
async function checkFolder(kind: 'exports' | 'company') {
  const path = kind === 'exports' ? form.exportDir : form.companyDir
  const res = await api<{ ok: boolean, message: string }>('/api/setup/check-folder', { method: 'POST', body: { path, kind } })
  folderState[kind] = res.data ?? { ok: false, message: res.error ?? 'Could not check the folder.' }
}
const ready = computed(() => keyState.value?.ok && (form.useSample || (folderState.exports?.ok && folderState.company?.ok))
  && form.adminName && form.adminEmail && form.adminPassword.length >= 12)
async function save() {
  busy.value = true
  error.value = ''
  const res = await api<{ message: string }>('/api/setup/save', { method: 'POST', body: { ...form } })
  busy.value = false
  if (res.error) {
    error.value = Object.values(res.fields)[0] ?? res.error
    return
  }
  result.value = res.data!.message
  setTimeout(() => location.assign('/login'), 6000)
}
</script>

<template>
  <section class="card narrow">
    <h1>Set up the price system</h1>
    <p class="muted">First run only. Everything stays on this computer in your user folder.</p>
    <form novalidate @submit.prevent="save">
      <fieldset>
        <legend>1. Your AI key</legend>
        <p class="small muted">
          The key is yours and the AI service charges your account (about USD 0.002 per explanation). Get one at
          <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">platform.openai.com/api-keys</a>.
        </p>
        <label for="key">AI service key</label>
        <input id="key" v-model="form.key" type="password" autocomplete="off">
        <details><summary>Advanced</summary><label for="model">Model</label><input id="model" v-model="form.model"></details>
        <button type="button" class="secondary" @click="testKey">Test key</button>
        <p v-if="keyState" :class="keyState.ok ? 'ok' : 'error'" role="status">{{ keyState.message }}</p>
      </fieldset>
      <fieldset>
        <legend>2. Where the legacy files are</legend>
        <label class="check"><input v-model="form.useSample" type="checkbox"> Use sample data (3 products, demo supplier accounts)</label>
        <template v-if="!form.useSample">
          <label for="exports">Folder with the SAP export files</label>
          <input id="exports" v-model="form.exportDir" placeholder="C:\…\exports">
          <button type="button" class="secondary" @click="checkFolder('exports')">Check</button>
          <p v-if="folderState.exports" :class="folderState.exports.ok ? 'ok' : 'error'">{{ folderState.exports.message }}</p>
          <label for="company">Folder with the company's Excel files</label>
          <input id="company" v-model="form.companyDir" placeholder="C:\…\company_files">
          <button type="button" class="secondary" @click="checkFolder('company')">Check</button>
          <p v-if="folderState.company" :class="folderState.company.ok ? 'ok' : 'error'">{{ folderState.company.message }}</p>
        </template>
      </fieldset>
      <fieldset>
        <legend>3. The first administrator</legend>
        <label for="a-name">Name</label><input id="a-name" v-model="form.adminName" autocomplete="name">
        <label for="a-email">Email</label><input id="a-email" v-model="form.adminEmail" type="email" autocomplete="username">
        <label for="a-pw">Password (12 or more characters; there is no default password)</label>
        <input id="a-pw" v-model="form.adminPassword" type="password" autocomplete="new-password">
      </fieldset>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="result" class="ok" role="status">{{ result }}</p>
      <button type="submit" :disabled="!ready || busy">{{ busy ? 'Saving…' : 'Save and start' }}</button>
    </form>
  </section>
</template>
