export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, user } = useUserSession()
  if (to.path === '/login') return
  if (!loggedIn.value) return navigateTo('/login')
  const home: Record<string, string> = { supplier: '/supplier', item_manager: '/manager', procurement: '/procurement', admin: '/admin' }
  const allowed: Record<string, string[]> = { '/supplier': ['supplier'], '/supplier/new': ['supplier'], '/manager': ['item_manager'],
    '/admin': ['admin'], '/procurement': ['procurement', 'admin'] }
  const role = user.value?.role ?? ''
  if (to.path === '/' || (allowed[to.path] && !allowed[to.path]!.includes(role))) return navigateTo(home[role] ?? '/login')
})
