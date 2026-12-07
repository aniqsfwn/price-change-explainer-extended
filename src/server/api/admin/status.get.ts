export default defineEventHandler(async (event) => {
  await requireRole(event, ['admin'])
  const db = useDb()
  return {
    lastImport: db.prepare('SELECT * FROM import_runs ORDER BY id DESC LIMIT 1').get() ?? null,
    issues: db.prepare('SELECT kind, message, material, product, file, sheet, row FROM import_issues ORDER BY kind, material').all(),
    audit: db.prepare(`SELECT a.at, a.action, a.entity, a.entity_id, a.reason, u.email AS actor FROM audit_log a
      LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 200`).all(),
  }
})
