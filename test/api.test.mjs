// End-to-end API tests against the built server and a throwaway SQLite database.
// Run `npm run build` first, then `npm test`.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { todayAgenda } from '../shared/today.js'
import { createHash, createHmac, randomBytes, scryptSync } from 'node:crypto'

const PORT = 3000 + Math.floor(Math.random() * 2000)
const BASE = `http://127.0.0.1:${PORT}/api`
const dir = mkdtempSync(join(tmpdir(), 'folio-test-'))
let server

const localPython = resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')
const python = process.env.FOLIO_PYTHON || (existsSync(localPython) ? localPython : 'python')

before(async () => {
  if (!existsSync('.output/public/index.html')) throw new Error('Run `npm run build` before `npm test`.')
  const env = { ...process.env, RESEND_API_KEY: 'test', FOLIO_FROM_EMAIL: 'folio@example.test', FOLIO_OWNER_EMAIL: 'owner@example.test',
    TEST_EMAIL_LOG: join(dir, 'mail.ndjson'), PORT: String(PORT), FOLIO_ENV: 'production',
    FOLIO_DB_PATH: join(dir, 'test.db'), FOLIO_SETUP_KEY: 'setup-key', CAL_WEBHOOK_SECRET: 'whsec' }
  server = spawn(python, ['-m', 'test.fastapi_fixture'], { env, stdio: ['ignore', 'ignore', 'inherit'] })
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/auth'); return } catch { await new Promise(r => setTimeout(r, 200)) }
  }
  throw new Error('Server did not start')
})

after(() => {
  server?.kill()
  try { rmSync(dir, { recursive: true, force: true }) } catch {}
})

// A tiny cookie-keeping client per user.
function agent() {
  let cookie = ''
  return async (method, path, body, headers = {}) => {
    const isForm = body instanceof FormData
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(cookie && { cookie }), ...(body && !isForm && { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const text = await res.text()
    let data
    try { data = JSON.parse(text) } catch { data = text }
    return { status: res.status, data }
  }
}

const owner = agent(), client = agent(), anon = agent()
const ids = {}

test('setup requires the setup key and only works once', async () => {
  assert.equal((await anon('GET', '/auth')).data.setup, true)
  assert.equal((await owner('POST', '/auth', { action: 'setup', email: 'owner@test.dev', password: 'longpassword123' })).status, 403)
  assert.equal((await owner('POST', '/auth', { action: 'setup', email: 'owner@test.dev', password: 'short', setupKey: 'setup-key' })).status, 400)
  assert.equal((await owner('POST', '/auth', { action: 'setup', email: 'owner@test.dev', password: 'longpassword123', setupKey: 'setup-key' })).status, 200)
  assert.equal((await anon('POST', '/auth', { action: 'setup', email: 'x@test.dev', password: 'longpassword123', setupKey: 'setup-key' })).status, 403)
})

test('owner-only endpoints reject anonymous users', async () => {
  assert.equal((await anon('GET', '/workspace')).status, 403)
  assert.equal((await anon('POST', '/clients', { name: 'Nope' })).status, 403)
})

test('clients: create, normalise, reject duplicates, rename', async () => {
  assert.equal((await owner('POST', '/clients', { name: '  Acme   Co ' })).data.name, 'Acme Co')
  assert.equal((await owner('POST', '/clients', { name: 'acme co' })).status, 409)
  assert.equal((await owner('POST', '/clients', { name: 'Beta' })).status, 200)
  assert.equal((await owner('PATCH', '/clients', { name: 'Beta', newName: 'acme co' })).status, 409)
  assert.equal((await owner('PATCH', '/clients', { name: 'Beta', newName: 'Beta Labs' })).status, 200)
  assert.deepEqual((await owner('GET', '/workspace')).data.clients, ['Acme Co', 'Beta Labs'])
})

test('requests: validation and lifecycle', async () => {
  assert.equal((await owner('POST', '/requests', { client: 'Acme Co', title: 'Logo', date: 'nope' })).status, 400)
  assert.equal((await owner('POST', '/requests', { client: 'Missing', title: 'Logo', date: '2030-01-01' })).status, 400)
  const created = await owner('POST', '/requests', { client: 'Acme Co', title: 'Logo files', owner: 'Client', date: '2030-01-05', agreed: true })
  assert.equal(created.status, 200)
  ids.request = created.data.id
  assert.equal((await owner('GET', '/workspace')).data.requests.find(r => r.id === ids.request).agreed, false)
  assert.equal((await owner('POST', '/requests', { client: 'Acme Co', title: 'Needs a date' })).status, 400)
  ids.booking = (await owner('POST', '/requests', { client: 'Acme Co', title: 'Pick a time', booking: true })).data.id
  assert.equal((await owner('PATCH', `/requests/${ids.request}`, { action: 'follow', follow: '2030-01-10' })).status, 200)
})

test('meetings: future-only, reschedule, cancel, times stored in UTC', async () => {
  assert.equal((await owner('POST', '/meetings', { client: 'Acme Co', title: 'Kickoff', when: '2020-01-01T00:00:00Z' })).status, 400)
  const created = await owner('POST', '/meetings', { client: 'Acme Co', title: 'Kickoff', when: '2030-02-10T11:00:00+05:30', dependency: ids.request })
  assert.equal(created.status, 200)
  const meeting = (await owner('GET', '/workspace')).data.meetings.find(m => m.id === created.data.id)
  assert.equal(meeting.when, '2030-02-10T05:30:00.000Z')
  assert.equal((await owner('PATCH', `/meetings/${created.data.id}`, { action: 'reschedule', when: '2030-02-11T05:30:00Z', actor: 'Client', reason: 'travel' })).status, 200)
  assert.equal((await owner('PATCH', `/meetings/${created.data.id}`, { action: 'cancel', reason: 'no longer needed' })).status, 200)
  assert.equal((await owner('PATCH', `/meetings/${created.data.id}`, { action: 'cancel' })).status, 409)
})

test('invites and the client portal', async () => {
  const invite = await owner('POST', '/invite', { client: 'Acme Co', email: 'client@test.dev' })
  assert.equal(invite.status, 200)
  assert.equal((await client('POST', '/auth', { action: 'accept', email: 'other@test.dev', password: 'clientpassword1', token: invite.data.token })).status, 403)
  assert.equal((await client('POST', '/auth', { action: 'accept', email: 'client@test.dev', password: 'clientpassword1', token: invite.data.token })).status, 200)
  assert.equal((await client('GET', '/workspace')).status, 403)
  assert.equal((await client('POST', '/portal', { id: ids.booking, action: 'agree' })).status, 409)
  assert.equal((await client('POST', '/portal', { id: ids.request, action: 'agree', date: '2030-01-04' })).status, 409)
  assert.equal((await client('POST', '/portal', { id: ids.request, action: 'agree', date: '2030-01-05' })).status, 200)
  const portal = await client('GET', '/portal')
  assert.equal(portal.data.requests.find(r => r.id === ids.request).agreed, true)
  assert.equal(portal.data.client, 'Acme Co')
  assert.ok(portal.data.meetings.every(m => !('providerId' in m) && !('dependency' in m)), 'portal hides internal meeting fields')
  const namedPortal = '/portal?client=acme%20co'
  assert.equal((await anon('GET', namedPortal)).status, 403)
  assert.deepEqual((await owner('GET', namedPortal)).data, portal.data)
  assert.deepEqual((await client('GET', namedPortal)).data, portal.data)
  assert.equal((await owner('GET', '/portal?client=Missing')).status, 404)
  assert.equal((await client('GET', '/portal?client=Beta')).status, 403)
  assert.equal((await owner('POST', '/portal', { id: ids.request, action: 'agree' })).status, 403)
  assert.equal((await fetch(new URL('/Acme%20Co', BASE))).status, 200)
})

test('uploads: size limit, ownership, download is owner-only', async () => {
  const big = new FormData()
  big.set('id', ids.request)
  big.set('file', new Blob([new Uint8Array(6 * 1024 * 1024)]), 'big.bin')
  assert.equal((await client('POST', '/upload', big)).status, 413)

  const form = new FormData()
  form.set('id', ids.request)
  form.set('file', new Blob(['hello']), 'hello.txt')
  assert.equal((await client('POST', '/upload', form)).status, 200)
  assert.equal((await client('POST', '/upload', form)).status, 409, 'request moved to the freelancer after upload')

  const request = (await owner('GET', '/workspace')).data.requests.find(r => r.id === ids.request)
  assert.equal(request.owner, 'You')
  assert.equal((await owner('GET', `/attachment?id=${request.attachment.id}`)).data, 'hello')
  assert.equal((await client('GET', `/attachment?id=${request.attachment.id}`)).status, 403)
})

test('Cal.com webhook: signature, booking, replay, reschedule, missing start', async () => {
  const send = async body => {
    const raw = JSON.stringify(body)
    const res = await fetch(BASE + '/webhooks/cal', {
      method: 'POST', body: raw,
      headers: { 'content-type': 'application/json', 'x-cal-signature-256': createHmac('sha256', 'whsec').update(raw).digest('hex') },
    })
    return { status: res.status, data: await res.json() }
  }
  const bad = await fetch(BASE + '/webhooks/cal', { method: 'POST', headers: { 'x-cal-signature-256': '00' }, body: '{}' })
  assert.equal(bad.status, 401)
  const created = { triggerEvent: 'BOOKING_CREATED', createdAt: '2029-12-01T10:00:00Z', payload: { uid: 'u1', title: 'Review call', startTime: '2030-01-08T09:00:00Z', metadata: { folioRequest: ids.booking } } }
  assert.deepEqual((await send(created)).data, { ok: true })
  assert.deepEqual((await send(created)).data, { ignored: true })
  assert.deepEqual((await send({ triggerEvent: 'BOOKING_RESCHEDULED', createdAt: '2029-12-01T11:00:00Z', payload: { uid: 'u2', rescheduleUid: 'u1', startTime: '2030-01-09T09:00:00Z' } })).data, { ok: true })
  assert.equal((await send({ triggerEvent: 'BOOKING_CREATED', createdAt: '2029-12-01T12:00:00Z', payload: { uid: 'u9', metadata: { folioRequest: ids.booking } } })).status, 422)
  const ws = (await owner('GET', '/workspace')).data
  assert.equal(ws.meetings.filter(m => m.requestId === ids.booking).length, 1)
  assert.equal(ws.meetings.find(m => m.requestId === ids.booking).when, '2030-01-09T09:00:00.000Z')
  assert.equal(ws.requests.find(r => r.id === ids.booking).done, true)
})

test('archived clients are protected from new work', async () => {
  assert.equal((await owner('PATCH', '/clients', { name: 'Acme Co', archived: true })).status, 200)
  assert.equal((await owner('POST', '/requests', { client: 'Acme Co', title: 'x', date: '2030-01-01' })).status, 400)
  assert.equal((await owner('POST', '/invite', { client: 'Acme Co', email: 'new@test.dev' })).status, 400)
  assert.equal((await client('GET', '/portal')).status, 403)
  assert.equal((await client('POST', '/auth', { action: 'login', email: 'client@test.dev', password: 'clientpassword1' })).status, 401)
  assert.equal((await owner('PATCH', '/clients', { name: 'Acme Co', archived: false })).status, 200)
  assert.equal((await client('POST', '/auth', { action: 'login', email: 'client@test.dev', password: 'clientpassword1' })).status, 200)
})

test('project terms and payment plan', async () => {
  // Terms: fee in minor units, timeline must run forwards.
  assert.equal((await owner('PATCH', '/clients', { name: 'Beta Labs', deal: { fee: '60,000', currency: 'INR', start: '2030-01-10', end: '2030-01-01' } })).status, 400)
  assert.equal((await owner('PATCH', '/clients', { name: 'Beta Labs', deal: { fee: '12.345' } })).status, 400)
  assert.equal((await owner('PATCH', '/clients', { name: 'Beta Labs', deal: { fee: '60,000', currency: 'XYZ' } })).status, 400)
  assert.equal((await owner('PATCH', '/clients', { name: 'Beta Labs', deal: { fee: '60,000', currency: 'INR', start: '2030-01-01', end: '2030-03-31' } })).status, 200)

  // Plan: advance plus a phase payment tied to a milestone.
  assert.equal((await owner('POST', '/payments', { client: 'Beta Labs', label: 'Advance', amount: '0' })).status, 400)
  assert.equal((await owner('POST', '/payments', { client: 'Missing', label: 'Advance', amount: '100' })).status, 400)
  const advance = await owner('POST', '/payments', { client: 'Beta Labs', label: 'Advance', amount: '20000', due: '2030-01-01' })
  assert.equal(advance.status, 200)
  const phase = await owner('POST', '/payments', { client: 'Beta Labs', label: 'Phase 1', amount: '20000.50', milestone: 'After phase 1 is approved' })
  assert.equal(phase.status, 200)

  assert.equal((await owner('PATCH', `/payments/${advance.data.id}`, { action: 'paid' })).status, 400)
  assert.equal((await owner('PATCH', `/payments/${advance.data.id}`, { action: 'paid', paidOn: '2030-01-02' })).status, 200)
  assert.equal((await owner('PATCH', `/payments/${phase.data.id}`, { action: 'edit', label: 'Phase 1', amount: '25000', milestone: 'After designs sign-off' })).status, 200)

  let ws = (await owner('GET', '/workspace')).data
  assert.deepEqual(ws.deals['Beta Labs'], { fee: 6000000, currency: 'INR', start: '2030-01-01', end: '2030-03-31' })
  const plan = ws.payments.filter(p => p.client === 'Beta Labs')
  assert.deepEqual(plan.map(p => [p.label, p.amount, p.paidOn]), [['Advance', 2000000, '2030-01-02'], ['Phase 1', 2500000, '']])
  assert.equal(plan[1].milestone, 'After designs sign-off')

  assert.equal((await owner('DELETE', `/payments/${phase.data.id}`)).status, 200)
  assert.equal((await owner('DELETE', `/payments/${phase.data.id}`)).status, 404)
  ws = (await owner('GET', '/workspace')).data
  assert.equal(ws.payments.filter(p => p.client === 'Beta Labs').length, 1)

  // Money is owner-only.
  assert.equal((await client('POST', '/payments', { client: 'Acme Co', label: 'x', amount: '1' })).status, 403)
  assert.ok(!('payments' in (await client('GET', '/portal')).data))
})

test('settings only accept Cal.com or Calendly HTTPS links', async () => {
  assert.equal((await owner('PUT', '/settings', { bookingUrl: 'http://evil.example' })).status, 400)
  assert.equal((await owner('PUT', '/settings', { bookingUrl: 'https://cal.com/me/review' })).status, 200)
})

test('security headers are sent', async () => {
  const res = await fetch(`http://127.0.0.1:${PORT}/`)
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'none'/)
})

test('sign-in is rate limited per account', async () => {
  const statuses = []
  for (let i = 0; i < 12; i++) statuses.push((await anon('POST', '/auth', { action: 'login', email: 'client@test.dev', password: 'wrong-password' })).status)
  assert.ok(statuses.slice(0, 5).every(s => s === 401))
  assert.equal(statuses.at(-1), 429)
})

test('request review, revisions, editing, reopening and owner-only deletion', async () => {
  const create = await owner('POST', '/requests', { client: 'Acme Co', title: 'Draft', date: '2030-02-01' })
  const id = create.data.id, path = '/requests/' + id
  const change = (action, extra = {}) => owner('PATCH', path, { action, ...extra })
  const send = (action, extra = {}) => client('POST', '/portal', { id, action, ...extra })
  const current = async () => (await client('GET', '/portal')).data.requests.find(r => r.id === id)
  assert.equal((await current()).status, 'requested')
  assert.equal((await change('approve')).status, 409)
  await send('agree', { date: '2030-02-01' })
  assert.equal((await current()).status, 'agreed')
  await change('edit', { title: 'Second draft', date: '2030-02-02', follow: '2030-02-01' })
  assert.equal((await current()).agreed, false)
  assert.equal((await current()).title, 'Second draft')
  await send('submit', { link: 'https://example.com/draft' })
  assert.equal((await current()).status, 'submitted')
  const reviewTime = async () => (await owner('GET', '/workspace')).data.requests.find(r => r.id === id).waitingSince
  const reviewedAt = await reviewTime()
  assert.equal((await change('changes', { reviewedAt, note: ' ' })).status, 400)
  assert.equal((await change('changes', { reviewedAt, note: 'Update the caption' })).status, 200)
  assert.equal((await current()).status, 'changes_requested')
  assert.equal((await current()).owner, 'Client')
  assert.equal((await current()).changeNote, 'Update the caption')
  await send('submit', { link: 'https://example.com/revision' })
  assert.equal((await current()).owner, 'You')
  assert.equal((await change('approve', { reviewedAt })).status, 409)
  assert.equal((await current()).status, 'submitted')
  assert.equal((await change('approve', { reviewedAt: await reviewTime() })).status, 200)
  assert.equal((await current()).status, 'done')
  await change('reopen')
  assert.equal((await current()).status, 'submitted')
  assert.equal((await client('DELETE', path)).status, 403)
  assert.equal((await owner('DELETE', path)).status, 200)
  assert.equal((await owner('DELETE', path)).status, 404)
  assert.equal(await current(), undefined)
})

test('personal tasks stay with the owner after reopening', async () => {
  const { data } = await owner('POST', '/requests', { client: 'Beta Labs', title: 'Prepare agenda', owner: 'You', date: '2030-03-01' })
  for (const action of ['complete', 'reopen'])
    assert.equal((await owner('PATCH', '/requests/' + data.id, { action })).status, 200)
  const task = (await owner('GET', '/workspace')).data.requests.find(r => r.id === data.id)
  assert.equal(task.owner, 'You')
  assert.equal(task.status, 'requested')
})

test('existing SQLite requests migrate with completion before submission before agreement', () => {
  const path = join(dir, 'upgrade.db')
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE clients(id TEXT PRIMARY KEY);
    CREATE TABLE payments(id TEXT PRIMARY KEY);
    CREATE TABLE requests(id TEXT PRIMARY KEY, title TEXT, owner TEXT, agreed INTEGER, done INTEGER,
      submission TEXT, attachment_id TEXT, booking INTEGER DEFAULT 0, created_at TEXT);
    PRAGMA user_version = 3;`)
  const cases = [
    ['finished', 'You', 1, 1, 'link', null, 'done', 'Client'],
    ['file', 'You', 1, 0, null, 'file-id', 'submitted', 'Client'],
    ['link', 'Client', 0, 0, 'link', null, 'submitted', 'Client'],
    ['accepted', 'Client', 1, 0, null, null, 'agreed', 'Client'],
    ['personal', 'You', 0, 0, null, null, 'requested', 'You'],
    ['new', 'Client', 0, 0, null, null, 'requested', 'Client'],
  ]
  for (const [id, who, agreed, done, link, file] of cases)
    old.prepare('INSERT INTO requests(id,title,owner,agreed,done,submission,attachment_id,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, id, who, agreed, done, link, file, '2025-01-01')
  old.close()
  execFileSync(python, ['-c', 'from backend.core import initialize; initialize()'], { env: { ...process.env, FOLIO_DB_PATH: path } })
  const upgraded = new DatabaseSync(path)
  try {
    for (const [id,,,, link, file, status, who] of cases) {
      const r = upgraded.prepare('SELECT * FROM requests WHERE id = ?').get(id)
      assert.deepEqual([r.title, r.submission, r.attachment_id, r.status, r.task_for, r.waiting_since], [id, link, file, status, who, '2025-01-01'])
    }
  } finally { upgraded.close() }
})

test('Today orders mixed actions, waiting time, future meetings and currency totals', () => {
  const now = new Date('2030-03-12T09:00:00')
  const request = { client: 'A', owner: 'Client', status: 'requested', createdAt: '2030-03-01' }
  const ws = {
    requests: [
      { ...request, title: 'Older wait', date: '2030-04-01', follow: '2030-03-11' },
      { ...request, title: 'Revised', status: 'changes_requested', waitingSince: '2030-03-09' },
      { ...request, title: 'Review', status: 'submitted', waitingSince: '2030-03-12' },
      { ...request, title: 'Own task', owner: 'You', date: '2030-03-12' },
      { ...request, title: 'Later', owner: 'You', date: '2030-03-13' },
    ],
    payments: [
      { client: 'A', label: 'Overdue', due: '2030-03-10', amount: 100 },
      { client: 'B', label: 'Today', due: '2030-03-12', amount: 200 },
      { client: 'A', label: 'One week', due: '2030-03-19', amount: 300 },
      { client: 'A', label: 'Outside week', due: '2030-03-20', amount: 400 },
      { client: 'A', label: 'Paid', due: '2030-03-12', amount: 500, paidOn: '2030-03-10' },
    ],
    meetings: [
      { client: 'A', title: 'Call', when: '2030-03-12T10:00' },
      { client: 'A', title: 'Next call', when: '2030-03-14T10:00' },
      { client: 'A', title: 'Canceled', when: '2030-03-14T11:00', canceled: true },
    ], deals: { A: { currency: 'INR' }, B: { currency: 'USD' } }, archived: [],
  }
  const agenda = todayAgenda(ws, now)
  assert.deepEqual(agenda.needs.map(r => r.title), ['Overdue', 'Older wait', 'Own task', 'Review', 'Today'])
  assert.deepEqual(agenda.waiting.map(r => r.title), ['Older wait', 'Revised'])
  assert.deepEqual(agenda.week.map(r => r.title), ['Next call', 'One week'])
  assert.deepEqual([...agenda.totals], [['USD', 200], ['INR', 300]])
  assert.equal(agenda.next.title, 'Call')
  assert.equal(agenda.meetings.length, 1)
  const empty = todayAgenda({ ...ws, requests: [], payments: [] }, now)
  assert.equal(empty.needs.length, 0)
  assert.equal(empty.next.title, 'Call')
})

test('Today prioritizes an overdue deliverable even when a later deadline was submitted first', () => {
  const item = { status: 'submitted', title: 'Draft', client: 'A', owner: 'You' }
  const desk = { archived: [], meetings: [], payments: [], deals: {}, requests: [
    { ...item, id: 'later', date: '2030-03-15', waitingSince: '2030-03-01' },
    { ...item, id: 'today', date: '2030-03-12', waitingSince: '2030-03-11' },
    { ...item, id: 'late', date: '2030-03-10', waitingSince: '2030-03-12' },
  ] }
  assert.deepEqual(todayAgenda(desk, new Date('2030-03-12T09:00')).needs.map(r => r.item.id), ['late', 'today', 'later'])
})

test('contact details and dated notes persist and stay owner-only', async () => {
  const contact = { name: 'Asha', email: 'asha@example.test', phone: '+91 12345', company: 'Acme Studio' }
  const update = body => owner('PATCH', '/clients', { name: 'Acme Co', ...body })
  assert.equal((await update({ contact })).status, 200)
  assert.equal((await update({ note: 'First line\nSecond line' })).status, 200)
  assert.equal((await update({ note: 'Later note' })).status, 200)
  assert.equal((await update({ note: ' ' })).status, 400)
  assert.equal((await update({ contact: { email: 'invalid' } })).status, 400)
  const ws = (await owner('GET', '/workspace')).data
  assert.deepEqual(ws.contacts['Acme Co'], contact)
  assert.deepEqual(ws.notes.map(n => n.body), ['Later note', 'First line\nSecond line'])
  assert.ok(ws.notes.every(n => Number.isFinite(Date.parse(n.createdAt))))
  const portal = await client('GET', '/portal')
  assert.equal(portal.status, 200)
  for (const field of ['contacts', 'notes', 'deals', 'payments']) assert.ok(!(field in portal.data))
})

test('editing a private note preserves dated versions and rejects stale or wrong-client edits', async () => {
  const update = body => owner('PATCH', '/clients', { name: 'Beta Labs', ...body })
  const notes = async () => (await owner('GET', '/workspace')).data.notes.filter(n => n.client === 'Beta Labs')
  assert.equal((await update({ note: 'Original note' })).status, 200)
  const original = (await notes())[0]
  const edit = { noteId: original.id, revision: 0, note: 'Revised\nwith detail' }
  assert.equal((await client('PATCH', '/clients', { name: 'Beta Labs', ...edit })).status, 403)
  assert.equal((await update({ ...edit, name: 'Acme Co' })).status, 404)
  assert.equal((await update(edit)).status, 200)
  assert.equal((await update({ ...edit, note: 'Stale draft' })).status, 409)
  const first = (await notes())[0]
  assert.equal((await update({ ...edit, revision: 1, note: 'Final version' })).status, 200)
  const latest = (await notes())[0]
  assert.equal(latest.body, 'Final version')
  assert.equal(latest.createdAt, original.createdAt)
  assert.deepEqual(latest.history.map(r => [r.body, r.savedAt]), [[first.body, first.updatedAt], [original.body, original.createdAt]])
  const portal = await owner('GET', '/portal?client=Beta%20Labs')
  assert.equal(portal.status, 200)
  assert.ok(!JSON.stringify(portal.data).includes('Final version'))
  assert.ok(!JSON.stringify(portal.data).includes('Original note'))
})

test('invites last seven days and email only the address tied to the active token', async () => {
  const recipient = 'invite@example.test'
  const { data } = await owner('POST', '/invite', { client: 'Beta Labs', email: recipient })
  assert.equal(data.canEmail, true)
  const db = new DatabaseSync(join(dir, 'test.db'))
  db.exec('PRAGMA busy_timeout = 5000')
  const expiry = db.prepare('SELECT expires_at FROM invites WHERE email = ?').get(recipient).expires_at
  db.close()
  assert.ok(Math.abs(expiry - Date.now() - 7 * 86400000) < 60000)
  assert.equal((await anon('POST', '/invite/email', { token: data.token })).status, 403)
  assert.equal((await owner('POST', '/invite/email', { token: 'missing' })).status, 404)
  assert.equal((await owner('POST', '/invite/email', { token: data.token, email: 'wrong@example.test' })).status, 200)
  const mail = JSON.parse(readFileSync(join(dir, 'mail.ndjson'), 'utf8').trim().split('\n').at(-1))
  assert.deepEqual(mail.to, [recipient])
  assert.ok(mail.text.includes('/#invite=' + data.token))
  await owner('PATCH', '/clients', { name: 'Beta Labs', archived: true })
  assert.equal((await owner('POST', '/invite/email', { token: data.token })).status, 404)
  assert.equal((await anon('POST', '/auth', { action: 'accept', token: data.token, email: recipient, password: 'clientpassword1' })).status, 403)
  await owner('PATCH', '/clients', { name: 'Beta Labs', archived: false })
})

test('removing portal access revokes accounts, sessions and pending invites for that client', async () => {
  const { data } = await owner('POST', '/invite', { client: 'Acme Co', email: 'pending@example.test' })
  assert.equal((await client('PATCH', '/clients', { name: 'Acme Co', removeAccess: true })).status, 403)
  assert.equal((await owner('PATCH', '/clients', { name: 'Acme Co', removeAccess: true })).status, 200)
  assert.equal((await client('GET', '/portal')).status, 403)
  assert.equal((await anon('POST', '/auth', { action: 'accept', email: 'pending@example.test', token: data.token, password: 'clientpassword1' })).status, 403)
  assert.equal((await owner('GET', '/workspace')).status, 200)
  const result = await owner('POST', '/invite', { client: 'Acme Co', email: 'client@test.dev' })
  assert.equal(result.status, 200, 'removed accounts can be invited again')
})

test('owner payment reminders retry failed delivery and recur every three calendar days', () => {
  execFileSync(python, ['-m', 'unittest', 'test.fastapi_fixture.PaymentReminderTest'], {
    env: { ...process.env, FOLIO_DB_PATH: join(dir, 'reminders.db') },
  })
})

test('FastAPI accepts existing Node password hashes and sessions', async () => {
  const email = 'legacy@example.test'
  const password = 'legacy-password-for-test'
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  const session = randomBytes(32).toString('hex')
  const sessionHash = createHash('sha256').update(session).digest('hex')
  const db = new DatabaseSync(join(dir, 'test.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const { id } = db.prepare("SELECT id FROM clients WHERE name = 'Beta Labs'").get()
    db.prepare("INSERT INTO accounts(email, password, role, client_id) VALUES(?, ?, 'client', ?)")
      .run(email, salt + ':' + hash, id)
    db.prepare('INSERT INTO sessions(hash, email, expires_at) VALUES(?, ?, ?)')
      .run(sessionHash, email, Date.now() + 86400000)
  } finally {
    db.close()
  }
  const signedIn = await fetch(BASE + '/auth', { headers: { cookie: 'folio_session=' + session } })
  assert.equal((await signedIn.json()).user.email, email)
  const legacy = agent()
  assert.equal((await legacy('POST', '/auth', { action: 'login', email, password })).status, 200)
  assert.equal((await legacy('GET', '/auth')).data.user.email, email)
})

// Proposals and quotes ---------------------------------------------------------

function proposalBody(overrides = {}) {
  return {
    kind: 'proposal', title: 'Website redesign', sender: 'Studio Owner', newClient: 'Gamma Foods',
    contactName: 'Ravi', contactEmail: 'ravi@gamma.test', company: 'Gamma Foods Pvt Ltd',
    intro: 'A faster, clearer site.', terms: 'Two rounds of revisions.', currency: 'INR',
    items: [
      { title: 'Design', amount: '30000', due: '2099-02-01' },
      { title: 'Build', amount: '45000.50' },
      { title: 'Hosting setup', amount: '', task: false },
    ],
    schedule: [
      { label: 'Advance', amount: '37500.25', onAccept: true },
      { label: 'Final', amount: '37500.25', milestone: 'On launch', due: '2099-03-01' },
    ],
    start: '2099-01-10', end: '2099-03-01', validUntil: '2099-12-31',
    ...overrides,
  }
}
const proposalOf = async id => (await owner('GET', '/workspace')).data.proposals.find(p => p.id === id)

test('proposals: owner-only drafting with validation', async () => {
  assert.equal((await anon('POST', '/proposals', proposalBody())).status, 403)
  assert.equal((await client('POST', '/proposals', proposalBody())).status, 403)
  assert.equal((await owner('POST', '/proposals', proposalBody({ items: [] }))).status, 400)
  assert.equal((await owner('POST', '/proposals', proposalBody({ newClient: 'acme co' }))).status, 409)
  const short = await owner('POST', '/proposals', proposalBody({ schedule: [{ label: 'Advance', amount: '100', onAccept: true }] }))
  assert.equal(short.status, 400)
  assert.match(short.data.statusMessage, /add up to the total/)
  assert.equal((await owner('POST', '/proposals', proposalBody({ end: '2098-01-01' }))).status, 400)
})

test('proposals: send, view, accept onboards the client in one step', async () => {
  const { data: { id } } = await owner('POST', '/proposals', proposalBody())
  let p = await proposalOf(id)
  assert.equal(p.status, 'draft')
  assert.equal(p.total, 7500050)
  // Drafts are invisible to the public.
  assert.equal((await anon('GET', '/proposal?token=' + p.token)).status, 404)
  assert.equal((await owner('PATCH', '/proposals/' + id, { action: 'edit', ...proposalBody({ title: 'Website rebuild' }) })).status, 200)
  assert.equal((await owner('PATCH', '/proposals/' + id, { action: 'send' })).status, 200)
  p = await proposalOf(id)
  assert.equal(p.status, 'sent')
  assert.ok(p.follow, 'sending sets a follow-up date')
  assert.equal((await owner('PATCH', '/proposals/' + id, { action: 'edit', ...proposalBody() })).status, 409)
  assert.equal((await owner('DELETE', '/proposals/' + id)).status, 409)

  // The owner preview does not count as the client opening it.
  const preview = await owner('GET', '/proposal?token=' + p.token)
  assert.equal(preview.data.preview, true)
  assert.equal((await proposalOf(id)).viewedAt, '')
  assert.equal((await owner('POST', '/proposal', { token: p.token, action: 'accept', name: 'Me', agree: true, version: p.sentAt })).status, 403)

  const viewer = agent()
  const seen = await viewer('GET', '/proposal?token=' + p.token)
  assert.equal(seen.status, 200)
  assert.equal(seen.data.title, 'Website rebuild')
  assert.equal(seen.data.token, undefined)
  assert.equal(seen.data.contactEmail, undefined)
  assert.ok((await proposalOf(id)).viewedAt)

  const accept = body => viewer('POST', '/proposal', { token: p.token, action: 'accept', name: 'Ravi Kumar', agree: true, version: p.sentAt, ...body })
  assert.equal((await accept({ version: 'stale' })).status, 409)
  assert.equal((await accept({ agree: false })).status, 400)
  const accepted = await accept()
  assert.equal(accepted.status, 200)
  assert.ok(accepted.data.invite)
  assert.equal(accepted.data.email, 'ravi@gamma.test')
  assert.equal((await accept()).status, 409)

  const desk = (await owner('GET', '/workspace')).data
  assert.ok(desk.clients.includes('Gamma Foods'))
  assert.deepEqual(desk.contacts['Gamma Foods'], { name: 'Ravi', email: 'ravi@gamma.test', phone: '', company: 'Gamma Foods Pvt Ltd' })
  assert.deepEqual(desk.deals['Gamma Foods'], { fee: 7500050, currency: 'INR', start: '2099-01-10', end: '2099-03-01' })
  const plan = desk.payments.filter(x => x.client === 'Gamma Foods')
  assert.deepEqual(plan.map(x => [x.label, x.amount, x.milestone]), [['Advance', 3750025, ''], ['Final', 3750025, 'On launch']])
  assert.ok(plan[0].due, 'the advance is due on acceptance')
  assert.equal(plan[1].due, '2099-03-01')
  const tasks = desk.requests.filter(r => r.client === 'Gamma Foods')
  assert.deepEqual(tasks.map(r => [r.title, r.owner, r.date]), [['Design', 'You', '2099-02-01'], ['Build', 'You', '2099-03-01']])
  const done = desk.proposals.find(x => x.id === id)
  assert.equal(done.status, 'accepted')
  assert.equal(done.client, 'Gamma Foods')
  assert.equal(done.acceptedName, 'Ravi Kumar')
  assert.ok(desk.history.some(h => h.client === 'Gamma Foods' && h.message.includes('Ravi Kumar accepted')))
  const mail = readFileSync(join(dir, 'mail.ndjson'), 'utf8').trim().split('\n').map(JSON.parse)
  assert.ok(mail.some(m => m.to[0] === 'owner@example.test' && m.subject === 'Accepted · Website rebuild'))

  // The returned invitation opens the new client's portal.
  const newcomer = agent()
  assert.equal((await newcomer('POST', '/auth', { action: 'accept', email: 'ravi@gamma.test', password: 'gammapassword1', token: accepted.data.invite })).status, 200)
  const portal = await newcomer('GET', '/portal')
  assert.equal(portal.data.client, 'Gamma Foods')
})

test('proposals: existing clients get added terms; decline, withdraw and expiry close the link', async () => {
  const body = proposalBody({ newClient: '', client: 'Gamma Foods', title: 'Phase two', items: [{ title: 'SEO', amount: '10000', task: false }],
    schedule: [{ label: 'Phase two', amount: '10000', onAccept: true }], end: '2099-06-01', contactEmail: 'ravi@gamma.test' })
  assert.equal((await owner('POST', '/proposals', { ...body, currency: 'USD' })).status, 200)
  const usd = (await owner('GET', '/workspace')).data.proposals.find(p => p.currency === 'USD')
  assert.equal((await owner('PATCH', '/proposals/' + usd.id, { action: 'send' })).status, 409)
  assert.equal((await owner('DELETE', '/proposals/' + usd.id)).status, 200)

  const { data: { id } } = await owner('POST', '/proposals', body)
  await owner('PATCH', '/proposals/' + id, { action: 'send' })
  const p = await proposalOf(id)
  const reply = await anon('POST', '/proposal', { token: p.token, action: 'accept', name: 'Ravi', agree: true, version: p.sentAt })
  assert.equal(reply.status, 200)
  assert.equal(reply.data.invite, null)
  assert.equal(reply.data.hasAccount, true)
  const desk = (await owner('GET', '/workspace')).data
  assert.equal(desk.deals['Gamma Foods'].fee, 8500050)
  assert.equal(desk.deals['Gamma Foods'].end, '2099-06-01')
  assert.equal(desk.payments.filter(x => x.client === 'Gamma Foods').length, 3)
  assert.equal(desk.requests.filter(r => r.client === 'Gamma Foods').length, 2)

  const draft = async overrides => {
    const { data } = await owner('POST', '/proposals', proposalBody({ newClient: 'Delta', ...overrides }))
    return data.id
  }
  const declined = await draft()
  await owner('PATCH', '/proposals/' + declined, { action: 'send' })
  const d = await proposalOf(declined)
  assert.equal((await anon('POST', '/proposal', { token: d.token, action: 'decline', reason: 'Over budget', version: d.sentAt })).status, 200)
  assert.equal((await anon('POST', '/proposal', { token: d.token, action: 'accept', name: 'X', agree: true, version: d.sentAt })).status, 409)
  assert.equal((await proposalOf(declined)).declineReason, 'Over budget')
  assert.ok(!(await owner('GET', '/workspace')).data.clients.includes('Delta'))

  const withdrawn = await draft()
  await owner('PATCH', '/proposals/' + withdrawn, { action: 'send' })
  assert.equal((await owner('PATCH', '/proposals/' + withdrawn, { action: 'withdraw' })).status, 200)
  assert.equal((await anon('GET', '/proposal?token=' + (await proposalOf(withdrawn)).token)).status, 404)

  const expired = await draft()
  await owner('PATCH', '/proposals/' + expired, { action: 'send' })
  const db = new DatabaseSync(join(dir, 'test.db'))
  try { db.exec('PRAGMA busy_timeout = 5000'); db.prepare("UPDATE proposals SET valid_until = '2000-01-01' WHERE id = ?").run(expired) } finally { db.close() }
  const e = await proposalOf(expired)
  assert.equal((await anon('GET', '/proposal?token=' + e.token)).data.expired, true)
  assert.equal((await anon('POST', '/proposal', { token: e.token, action: 'accept', name: 'X', agree: true, version: e.sentAt })).status, 409)
  assert.equal((await anon('GET', '/proposal?token=nope')).status, 404)
})
