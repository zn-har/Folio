import { sql } from '../utils/db.js'
import { owner } from '../utils/workspace.js'
import { text } from '../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const name = text((await readBody(event)).name, 'a client name')
  const db = sql()
  const existing = db.prepare('SELECT name, archived FROM clients WHERE name = ?').get(name)
  if (existing) throw createError({
    statusCode: 409,
    statusMessage: existing.archived ? `${existing.name} is archived. Restore them from the archived list instead.` : `${existing.name} already exists.`,
  })
  db.prepare('INSERT INTO clients(id, name, created_at) VALUES(?, ?, ?)').run(crypto.randomUUID(), name, new Date().toISOString())
  return { name }
})
