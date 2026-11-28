import { createHash } from 'node:crypto'
import { sql } from './db.js'

export function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

export function account(event) {
  const cookie = getCookie(event, 'folio_session')
  if (!cookie) return null
  return sql().prepare(`
    SELECT a.email, a.role, a.client_id AS clientId, c.name AS client
    FROM sessions s JOIN accounts a USING(email) LEFT JOIN clients c ON c.id = a.client_id
    WHERE s.hash = ? AND s.expires_at > ?`).get(tokenHash(cookie), Date.now()) || null
}

export function owner(event) {
  const user = account(event)
  if (user?.role !== 'owner') throw createError({ statusCode: 403 })
  return user
}

export function portalClient(event) {
  const user = account(event)
  if (user?.role !== 'client') throw createError({ statusCode: 403 })
  return { id: user.clientId, name: user.client }
}

export function log(db, clientId, message, at = new Date().toISOString()) {
  db.prepare('INSERT INTO history(id, client_id, message, at) VALUES(?, ?, ?, ?)')
    .run(crypto.randomUUID(), clientId, message, at)
}

export function clientId(db, name, { allowArchived = false } = {}) {
  const row = db.prepare('SELECT id, archived FROM clients WHERE name = ?').get(String(name ?? ''))
  if (!row) throw createError({ statusCode: 400, statusMessage: 'Choose an existing client.' })
  if (row.archived && !allowArchived) throw createError({ statusCode: 400, statusMessage: 'Restore this client first.' })
  return row.id
}

export function setting(db, key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? ''
}

// Short, unambiguous time for server-written history messages.
export function utc(iso) {
  return iso.slice(0, 16).replace('T', ' ') + ' UTC'
}

const requestColumns = `r.id, c.name AS client, r.title, r.owner, r.due_date, r.follow_date, r.agreed,
  r.booking, r.done, r.reminder_email, r.submission, r.attachment_id, r.attachment_name`

export function mapRequest(r) {
  return {
    id: r.id, client: r.client, title: r.title, owner: r.owner,
    date: r.due_date || '', follow: r.follow_date || '',
    agreed: !!r.agreed, booking: !!r.booking, done: !!r.done,
    reminderEmail: r.reminder_email || '', submission: r.submission || '',
    attachment: r.attachment_id ? { id: r.attachment_id, name: r.attachment_name } : null,
  }
}

export function findRequest(db, id) {
  const row = db.prepare(`SELECT ${requestColumns}, r.client_id FROM requests r JOIN clients c ON c.id = r.client_id WHERE r.id = ?`).get(String(id ?? ''))
  return row ? { ...mapRequest(row), clientId: row.client_id } : null
}

// Everything the owner's app renders, in the shape the UI expects.
export function loadWorkspace() {
  const db = sql()
  const clients = db.prepare('SELECT name, archived FROM clients ORDER BY name').all()
  return {
    clients: clients.map(c => c.name),
    archived: clients.filter(c => c.archived).map(c => c.name),
    requests: db.prepare(`SELECT ${requestColumns} FROM requests r JOIN clients c ON c.id = r.client_id ORDER BY r.created_at`).all().map(mapRequest),
    meetings: db.prepare(`
      SELECT m.id, c.name AS client, m.title, m.starts_at, m.dependency_id, m.request_id, m.canceled
      FROM meetings m JOIN clients c ON c.id = m.client_id ORDER BY m.starts_at`).all()
      .map(m => ({ id: m.id, client: m.client, title: m.title, when: m.starts_at, dependency: m.dependency_id || '', requestId: m.request_id || '', canceled: !!m.canceled })),
    history: db.prepare(`
      SELECT h.id, c.name AS client, h.message, h.at FROM history h JOIN clients c ON c.id = h.client_id
      ORDER BY h.at DESC LIMIT 1000`).all()
      .map(h => ({ id: h.id, client: h.client, message: h.message, time: h.at })),
    bookingUrl: setting(db, 'bookingUrl'),
  }
}
