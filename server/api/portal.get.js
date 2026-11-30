import { sql } from '../utils/db.js'
import { account, setting, waitingOnColumn } from '../utils/workspace.js'

export default defineEventHandler(event => {
  const user = account(event)
  const name = getQuery(event).client
  if (!user || (!name && user.role !== 'client')) throw createError({ statusCode: 403 })
  if (name !== undefined && typeof name !== 'string') throw createError({ statusCode: 400 })

  const db = sql()
  let client = { id: user.clientId, name: user.client }
  if (name) {
    const matches = db.prepare(`SELECT id, name FROM clients WHERE lower(name) = lower(?)
      ORDER BY CASE WHEN name = ? THEN 0 ELSE 1 END LIMIT 2`).all(name, name)
    const requested = matches[0]
    if (user.role === 'client' && requested?.id !== client.id) throw createError({ statusCode: 403 })
    if (!requested || (matches.length > 1 && requested.name !== name)) throw createError({ statusCode: 404 })
    client = requested
  }
  setHeader(event, 'Cache-Control', 'no-store')
  return {
    client: client.name,
    bookingUrl: setting(db, 'bookingUrl'),
    requests: db.prepare(`SELECT id, title, due_date, status, change_note, ${waitingOnColumn}, agreed, booking, submission
      FROM requests r WHERE client_id = ? ORDER BY created_at`).all(client.id)
      .map(r => ({ id: r.id, title: r.title, date: r.due_date || '', status: r.status, changeNote: r.change_note || '', done: r.status === 'done', owner: r.owner, agreed: !!r.agreed, booking: !!r.booking, submission: r.submission || '' })),
    meetings: db.prepare('SELECT id, title, starts_at, canceled FROM meetings WHERE client_id = ? ORDER BY starts_at').all(client.id)
      .map(m => ({ id: m.id, title: m.title, when: m.starts_at, canceled: !!m.canceled })),
  }
})
