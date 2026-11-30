import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { sql, tx } from '../utils/db.js'
import { tokenHash, sessionCookie, SESSION_MS } from '../utils/workspace.js'
import { limit, clearLimit } from '../utils/ratelimit.js'

const derive = promisify(scrypt)

// Creating the owner account needs FOLIO_SETUP_KEY, so a fresh deploy can't be
// claimed by whoever finds the URL first. Only local development may skip it.
function checkSetupKey(given) {
  const expected = process.env.FOLIO_SETUP_KEY
  if (!expected) {
    if (process.env.NODE_ENV === 'production')
      throw createError({ statusCode: 403, statusMessage: 'Set FOLIO_SETUP_KEY on the server to create the freelancer account' })
    return
  }
  const a = Buffer.from(String(given || '')), b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw createError({ statusCode: 403, statusMessage: 'Incorrect setup key' })
}

export default defineEventHandler(async event => {
  const { action, email: raw, password, token, setupKey } = await readBody(event)
  const db = sql()

  if (action === 'logout') {
    const cookie = getCookie(event, 'folio_session')
    if (cookie) db.prepare('DELETE FROM sessions WHERE hash = ?').run(tokenHash(cookie))
    deleteCookie(event, 'folio_session', { path: '/' })
    return { ok: true }
  }

  const email = String(raw || '').trim().toLowerCase()
  const validUsername = action !== 'accept' && /^[a-z][a-z0-9_.-]{2,39}$/.test(email)
  if ((!validUsername && !/^\S+@\S+\.\S+$/.test(email)) || typeof password !== 'string' || password.length > 256)
    throw createError({ statusCode: 400 })

  // Throttle guessing per address and per account.
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  limit('ip:' + ip, { max: 30 })
  limit('account:' + email)

  let verifiedPassword
  if (action === 'login') {
    const user = db.prepare('SELECT password FROM accounts WHERE email = ?').get(email)
    const [salt, hash] = (user?.password || 'invalid:').split(':')
    const computed = await derive(password, salt, 64)
    const stored = Buffer.from(hash, 'hex')
    if (!user || stored.length !== computed.length || !timingSafeEqual(computed, stored))
      throw createError({ statusCode: 401, statusMessage: 'Incorrect email or password' })
    verifiedPassword = user.password
    clearLimit('account:' + email)
  } else {
    if (action !== 'setup' && action !== 'accept') throw createError({ statusCode: 400 })
    if (action === 'setup') checkSetupKey(setupKey)
    if (password.length < 12) throw createError({ statusCode: 400, statusMessage: 'Use at least 12 characters' })
    const salt = randomBytes(16).toString('hex')
    const hash = (await derive(password, salt, 64)).toString('hex')
    tx(db => {
      if (db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(email))
        throw createError({ statusCode: 409, statusMessage: 'An account with this email already exists' })
      if (action === 'setup') {
        if (db.prepare("SELECT 1 FROM accounts WHERE role = 'owner'").get())
          throw createError({ statusCode: 403, statusMessage: 'Freelancer account already exists' })
        db.prepare("INSERT INTO accounts(email, password, role) VALUES(?, ?, 'owner')").run(email, salt + ':' + hash)
      } else {
        const invite = db.prepare('SELECT i.client_id FROM invites i JOIN clients c ON c.id = i.client_id WHERE i.hash = ? AND i.email = ? AND i.expires_at > ? AND c.archived = 0')
          .get(tokenHash(token), email, Date.now())
        if (!invite) throw createError({ statusCode: 403, statusMessage: 'Check the invitation and invited email' })
        db.prepare('DELETE FROM invites WHERE hash = ?').run(tokenHash(token))
        db.prepare("INSERT INTO accounts(email, password, role, client_id) VALUES(?, ?, 'client', ?)").run(email, salt + ':' + hash, invite.client_id)
      }
    })
  }

  const now = Date.now()
  const session = randomBytes(32).toString('hex')
  tx(db => {
    const current = db.prepare(`SELECT a.password FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
      WHERE a.email = ? AND (a.role = 'owner' OR c.archived = 0)`).get(email)
    if (!current || (action === 'login' && current.password !== verifiedPassword))
      throw createError({ statusCode: 401, statusMessage: 'Portal access is unavailable.' })
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)
    db.prepare('DELETE FROM invites WHERE expires_at <= ?').run(now)
    db.prepare('INSERT INTO sessions(hash, email, expires_at) VALUES(?, ?, ?)').run(tokenHash(session), email, now + SESSION_MS)
  })
  sessionCookie(event, session)
  return { ok: true }
})
