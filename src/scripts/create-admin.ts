// Usage: node scripts/create-admin.ts <email> <name>   (password read from ADMIN_PASSWORD, never from the command line)
// Creates an administrator, or resets the password of an existing account. Useful when every admin is locked out.
import { resolve } from 'node:path'
import { openDb } from '../server/db/db.ts'
import { createUser, updateUser } from '../server/services/accounts.ts'
import { PASSWORD_MIN } from '../shared/schemas.ts'

const [email, name = 'Administrator'] = process.argv.slice(2)
const password = process.env.ADMIN_PASSWORD ?? ''
if (!email || password.length < PASSWORD_MIN) {
  console.error(`Usage: ADMIN_PASSWORD=<${PASSWORD_MIN}+ characters> node scripts/create-admin.ts <email> [name]`)
  process.exit(1)
}
const db = openDb(resolve(process.env.NUXT_DB_PATH ?? '.data/app.sqlite'))
const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase()) as { id: number } | undefined
if (existing) {
  await updateUser(db, existing.id, existing.id, { active: true, password }, 'cli')
  console.log(`Password reset and account enabled for ${email}`)
}
else {
  await createUser(db, null, { email, name, role: 'admin', password }, 'cli')
  console.log(`Administrator ${email} created`)
}
