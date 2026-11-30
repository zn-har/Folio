import { createHash } from 'node:crypto'
import { formatDate } from '#shared/desk.js'
import { sql } from './db.js'

export function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000

export function sessionCookie(event, value) {
  setCookie(event, 'folio_session', value, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: SESSION_MS / 1000,
    secure: getRequestURL(event, { xForwardedProto: true }).protocol === 'https:',
  })
}

export function account(event) {
  const cookie = getCookie(event, 'folio_session')
  if (!cookie) return null
  const now = Date.now(), hash = tokenHash(cookie)
  const user = sql().prepare(`
    SELECT a.email, a.role, a.client_id AS clientId, c.name AS client, s.expires_at AS expiresAt
    FROM sessions s JOIN accounts a USING(email) LEFT JOIN clients c ON c.id = a.client_id
    WHERE s.hash = ? AND s.expires_at > ? AND (a.role = 'owner' OR c.archived = 0)`).get(hash, now)
  if (!user) return null
  // Sliding expiry: someone who keeps using Folio stays signed in.
  if (user.expiresAt - now < SESSION_MS / 2) {
    sql().prepare('UPDATE sessions SET expires_at = ? WHERE hash = ?').run(now + SESSION_MS, hash)
    sessionCookie(event, cookie)
  }
  return user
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

function historyDates(message) {
  return message.replace(/\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?\b/g, value => value.includes('T') ? formatDate(value.slice(0, 10)) + ' ' + value.slice(11, 16) + ' UTC' : formatDate(value))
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

export const waitingOnColumn = "CASE WHEN r.status = 'submitted' THEN 'You' ELSE r.task_for END AS owner"

const requestColumns = `r.id, c.name AS client, r.title, ${waitingOnColumn}, r.task_for, r.due_date, r.follow_date, r.agreed,
  r.booking, r.status, r.change_note, r.waiting_since, r.reminder_email, r.submission, r.attachment_id, r.attachment_name, r.created_at`

export function mapRequest(r) {
  return {
    id: r.id, client: r.client, title: r.title, owner: r.owner,
    date: r.due_date || '', follow: r.follow_date || '',
    agreed: !!r.agreed, booking: !!r.booking, done: r.status === 'done', status: r.status, changeNote: r.change_note || '',
    personal: r.task_for === 'You', waitingSince: r.waiting_since || r.created_at,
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
  const clients = db.prepare('SELECT name, archived, fee, currency, start_date, end_date, contact_name, contact_email, phone, company FROM clients ORDER BY name').all()
  const notes = db.prepare(`SELECT n.id, c.name AS client, n.body, n.created_at AS createdAt, n.updated_at AS updatedAt
    FROM client_notes n JOIN clients c ON c.id = n.client_id ORDER BY n.created_at DESC, n.rowid DESC`).all()
  const notesById = new Map()
  for (const note of notes) {
    note.history = []
    notesById.set(note.id, note)
  }
  for (const { noteId, ...revision } of db.prepare(`SELECT note_id AS noteId, revision, body, saved_at AS savedAt
    FROM client_note_revisions ORDER BY note_id, revision DESC`).all()) {
    notesById.get(noteId).history.push(revision)
  }
  return {
    clients: clients.map(c => c.name),
    contacts: Object.fromEntries(clients.map(c => [c.name, {
      name: c.contact_name, email: c.contact_email, phone: c.phone, company: c.company,
    }])),
    notes,
    archived: clients.filter(c => c.archived).map(c => c.name),
    deals: Object.fromEntries(clients.map(c => [c.name, { fee: c.fee, currency: c.currency, start: c.start_date || '', end: c.end_date || '' }])),
    payments: db.prepare(`
      SELECT p.id, c.name AS client, p.label, p.amount, p.due_date, p.milestone, p.paid_on
      FROM payments p JOIN clients c ON c.id = p.client_id ORDER BY p.position`).all()
      .map(p => ({ id: p.id, client: p.client, label: p.label, amount: p.amount, due: p.due_date || '', milestone: p.milestone || '', paidOn: p.paid_on || '' })),
    requests: db.prepare(`SELECT ${requestColumns} FROM requests r JOIN clients c ON c.id = r.client_id ORDER BY r.created_at`).all()
      .map(r => ({ ...mapRequest(r), createdAt: r.created_at })),
    meetings: db.prepare(`
      SELECT m.id, c.name AS client, m.title, m.starts_at, m.dependency_id, m.request_id, m.canceled
      FROM meetings m JOIN clients c ON c.id = m.client_id ORDER BY m.starts_at`).all()
      .map(m => ({ id: m.id, client: m.client, title: m.title, when: m.starts_at, dependency: m.dependency_id || '', requestId: m.request_id || '', canceled: !!m.canceled })),
    history: db.prepare(`
      SELECT h.id, c.name AS client, h.message, h.at FROM history h JOIN clients c ON c.id = h.client_id
      ORDER BY h.at DESC LIMIT 1000`).all()
      .map(h => ({ id: h.id, client: h.client, message: historyDates(h.message), time: h.at })),
    bookingUrl: setting(db, 'bookingUrl'),
  }
}
