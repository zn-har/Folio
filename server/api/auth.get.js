import { sql } from '../utils/db.js'
import { account } from '../utils/workspace.js'

export default defineEventHandler(event => {
  setHeader(event, 'Cache-Control', 'no-store')
  const user = account(event)
  return {
    user: user ? { email: user.email, role: user.role, client: user.client || null } : null,
    setup: !sql().prepare("SELECT 1 FROM accounts WHERE role = 'owner'").get(),
  }
})
