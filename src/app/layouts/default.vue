<script setup lang="ts">
const { loggedIn, user, clear } = useUserSession()
const links = computed(() => ({
  supplier: [{ to: '/supplier', label: 'My submissions' }, { to: '/supplier/new', label: 'Submit a price' }],
  item_manager: [{ to: '/manager', label: 'Approval queue' }],
  procurement: [{ to: '/procurement', label: 'Price change explainer' }],
  admin: [{ to: '/admin', label: 'Administration' }, { to: '/procurement', label: 'Price change explainer' }],
}[user.value?.role ?? ''] ?? []))
async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div>
    <a class="skip" href="#main">Skip to content</a>
    <header class="bar">
      <strong>Randicor price submissions</strong>
      <nav v-if="loggedIn" aria-label="Main">
        <NuxtLink v-for="l in links" :key="l.to" :to="l.to">{{ l.label }}</NuxtLink>
        <span class="who">{{ user?.name }}</span>
        <button class="link" type="button" @click="logout">Sign out</button>
      </nav>
    </header>
    <main id="main"><slot /></main>
  </div>
</template>
