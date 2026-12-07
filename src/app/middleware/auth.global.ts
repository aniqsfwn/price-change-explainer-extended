export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, user } = useUserSession()
  if (to.path === '/setup') return
  if (!loggedIn.value) {
    // The installed program's first run: no administrator yet, so the set-up page comes first.
    const status = await $fetch<{ setup: boolean }>('/api/setup/status').catch(() => ({ setup: false }))
    if (status.setup) return navigateTo('/setup')
    if (to.path !== '/login') return navigateTo('/login')
    return
  }
  if (to.path === '/login') return
  const home: Record<string, string> = { supplier: '/supplier', item_manager: '/manager', procurement: '/procurement', admin: '/admin' }
  const allowed: Record<string, string[]> = { '/supplier': ['supplier'], '/supplier/new': ['supplier'], '/manager': ['item_manager'],
    '/admin': ['admin'], '/procurement': ['procurement', 'admin'] }
  const role = user.value?.role ?? ''
  if (to.path === '/' || (allowed[to.path] && !allowed[to.path]!.includes(role))) return navigateTo(home[role] ?? '/login')
})
