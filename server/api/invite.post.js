import { emailConfigured } from '../utils/email.js'
import { randomBytes } from 'node:crypto'
import { sql } from '../utils/db.js'
import { owner, clientId, tokenHash } from '../utils/workspace.js'
import { email as validEmail } from '../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const body = await readBody(event)
  const db = sql()
  const email = validEmail(body.email)
  const client = clientId(db, body.client)
  if (db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(email))
    throw createError({ statusCode: 409, statusMessage: 'Email already registered' })
  const token = randomBytes(32).toString('hex')
  db.prepare(`INSERT INTO invites(hash, email, client_id, expires_at) VALUES(?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, client_id = excluded.client_id, expires_at = excluded.expires_at`)
    .run(tokenHash(token), email, client, Date.now() + 7 * 24 * 60 * 60 * 1000)
  return { token, canEmail: emailConfigured() }
})
