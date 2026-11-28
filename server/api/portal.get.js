import { sql } from '../utils/db.js'
import { portalClient, setting } from '../utils/workspace.js'

export default defineEventHandler(event => {
  const client = portalClient(event)
  const db = sql()
  setHeader(event, 'Cache-Control', 'no-store')
  return {
    client: client.name,
    bookingUrl: setting(db, 'bookingUrl'),
    requests: db.prepare(`SELECT id, title, due_date, done, owner, agreed, booking, submission
      FROM requests WHERE client_id = ? ORDER BY created_at`).all(client.id)
      .map(r => ({ id: r.id, title: r.title, date: r.due_date || '', done: !!r.done, owner: r.owner, agreed: !!r.agreed, booking: !!r.booking, submission: r.submission || '' })),
    meetings: db.prepare('SELECT id, title, starts_at, canceled FROM meetings WHERE client_id = ? ORDER BY starts_at').all(client.id)
      .map(m => ({ id: m.id, title: m.title, when: m.starts_at, canceled: !!m.canceled })),
  }
})
