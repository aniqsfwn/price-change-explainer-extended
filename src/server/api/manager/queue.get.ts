import { managerQueue, recentDecisions } from '../../services/submissions.ts'

export default defineEventHandler(async (event) => {
  await requireRole(event, ['item_manager'])
  const db = useDb()
  return { pending: managerQueue(db), recent: recentDecisions(db) }
})
