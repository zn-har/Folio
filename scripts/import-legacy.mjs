// One-time import from the old single-JSON workspace (PGlite in .data/postgres, or
// Postgres via DATABASE_URL) into the SQLite tables.
//   node scripts/import-legacy.mjs            # import into an empty SQLite database
//   node scripts/import-legacy.mjs --force    # wipe SQLite first, then import
import { existsSync } from 'node:fs'
import { openDatabase, tx } from './legacy-sqlite.mjs'

async function readLegacy() {
  if (process.env.DATABASE_URL) {
    const { default: postgres } = await import('postgres')
    const pg = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 })
    const q = text => pg.unsafe(text)
    try { return await load(q) } finally { await pg.end() }
  }
  const dir = process.env.LEGACY_PGLITE_PATH || '.data/postgres'
  if (!existsSync(dir)) throw new Error(`No legacy database found at ${dir} and DATABASE_URL is not set.`)
  const { PGlite } = await import('@electric-sql/pglite')
  const pg = new PGlite(dir)
  try { return await load(async text => (await pg.query(text)).rows) } finally { await pg.close() }
}

async function load(q) {
  const safe = async text => { try { return await q(text) } catch { return [] } }
  const [workspace] = await q('SELECT data FROM folio.workspace WHERE id = 1')
  return {
    desk: typeof workspace.data === 'string' ? JSON.parse(workspace.data) : workspace.data,
    accounts: await safe('SELECT email, password, client FROM folio.accounts'),
    invites: await safe('SELECT hash, email, client, expires FROM folio.invites WHERE expires > now()'),
    attachments: await safe('SELECT id, bytes FROM folio.attachments'),
    reminders: await safe('SELECT id FROM folio.reminders'),
  }
}

const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null }

const { desk, accounts, invites, attachments, reminders } = await readLegacy()
const db = openDatabase()
const force = process.argv.includes('--force')
const existing = db.prepare('SELECT (SELECT count(*) FROM clients) + (SELECT count(*) FROM accounts) AS n').get().n
if (existing && !force) {
  console.error('The SQLite database already has data. Re-run with --force to replace it.')
  process.exit(1)
}

const counts = tx(db => {
  if (force) for (const t of ['history', 'meetings', 'requests', 'invites', 'sessions', 'accounts', 'clients', 'attachments', 'reminders', 'settings']) db.exec(`DELETE FROM ${t}`)
  const now = new Date().toISOString()
  const ids = new Map()
  const clientId = name => {
    const key = String(name || '').trim()
    if (!key) return null
    const found = ids.get(key.toLowerCase())
    if (found) return found
    const id = crypto.randomUUID()
    db.prepare('INSERT INTO clients(id, name, archived, created_at) VALUES(?, ?, ?, ?)')
      .run(id, key, (desk.archived || []).includes(key) ? 1 : 0, now)
    ids.set(key.toLowerCase(), id)
    return id
  }
  for (const name of desk.clients || []) clientId(name)

  const fileIds = new Set()
  for (const a of attachments) {
    db.prepare('INSERT INTO attachments(id, bytes) VALUES(?, ?)').run(a.id, Buffer.from(a.bytes))
    fileIds.add(a.id)
  }

  const requestIds = new Set()
  for (const r of desk.requests || []) {
    const client = clientId(r.client)
    if (!client || !r.id || !r.title) continue
    const file = r.attachment?.id && fileIds.has(r.attachment.id) ? r.attachment : null
    db.prepare(`INSERT INTO requests(id, client_id, title, task_for, due_date, follow_date, agreed, booking, status,
      reminder_email, submission, attachment_id, attachment_name, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(String(r.id), client, String(r.title).slice(0, 120), r.owner === 'You' && !file && !r.submission && !r.booking ? 'You' : 'Client', isDate(r.date), isDate(r.follow),
        r.agreed ? 1 : 0, r.booking ? 1 : 0, r.done ? 'done' : file || r.submission ? 'submitted' : r.agreed ? 'agreed' : 'requested', r.reminderEmail || null, r.submission || null,
        file?.id ?? null, file?.name ?? null, now)
    requestIds.add(String(r.id))
  }

  let meetings = 0
  for (const m of desk.meetings || []) {
    const client = clientId(m.client), when = iso(m.when) // old local times are read in this machine's zone
    if (!client || !when || !m.title) continue
    db.prepare(`INSERT INTO meetings(id, client_id, request_id, dependency_id, title, starts_at, canceled, provider_id, provider_ts)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(String(m.id || crypto.randomUUID()), client, requestIds.has(m.requestId) ? m.requestId : null,
        requestIds.has(m.dependency) ? m.dependency : null, String(m.title), when, m.canceled ? 1 : 0,
        m.providerId || null, Number.isFinite(m.providerTimestamp) ? m.providerTimestamp : null)
    meetings++
  }

  let history = 0
  for (const h of desk.history || []) {
    const client = ids.get(String(h.client || '').trim().toLowerCase()), at = iso(h.time)
    if (!client || !at || !h.message) continue
    db.prepare('INSERT INTO history(id, client_id, message, at) VALUES(?, ?, ?, ?)').run(String(h.id || crypto.randomUUID()), client, String(h.message), at)
    history++
  }

  for (const a of accounts) {
    const client = a.client ? clientId(a.client) : null
    db.prepare('INSERT INTO accounts(email, password, role, client_id) VALUES(?, ?, ?, ?)').run(a.email, a.password, client ? 'client' : 'owner', client)
  }
  for (const i of invites) {
    const client = clientId(i.client)
    if (client) db.prepare('INSERT INTO invites(hash, email, client_id, expires_at) VALUES(?, ?, ?, ?)').run(i.hash, i.email, client, new Date(i.expires).getTime())
  }
  for (const r of reminders) db.prepare('INSERT INTO reminders(id, sent_at) VALUES(?, ?)').run(r.id, now)
  if (desk.bookingUrl) db.prepare("INSERT INTO settings(key, value) VALUES('bookingUrl', ?)").run(desk.bookingUrl)

  return { clients: ids.size, requests: requestIds.size, meetings, history, accounts: accounts.length, invites: invites.length, attachments: fileIds.size }
}, db)

console.log('Imported:', counts)
console.log('Everyone needs to sign in again (sessions are not carried over).')
