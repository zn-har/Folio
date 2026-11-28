import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { sql, tx } from '../utils/db.js'
import { tokenHash } from '../utils/workspace.js'

const derive = promisify(scrypt)
const WEEK = 7 * 24 * 60 * 60 * 1000

export default defineEventHandler(async event => {
  const { action, email: raw, password, token } = await readBody(event)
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

  if (action === 'login') {
    const user = db.prepare('SELECT password FROM accounts WHERE email = ?').get(email)
    const [salt, hash] = (user?.password || 'invalid:').split(':')
    const computed = await derive(password, salt, 64)
    const stored = Buffer.from(hash, 'hex')
    if (!user || stored.length !== computed.length || !timingSafeEqual(computed, stored))
      throw createError({ statusCode: 401, statusMessage: 'Incorrect email or password' })
  } else {
    if (action !== 'setup' && action !== 'accept') throw createError({ statusCode: 400 })
    if (password.length < (action === 'setup' ? 8 : 12)) throw createError({ statusCode: 400, statusMessage: 'Password too short' })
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
        const invite = db.prepare('SELECT client_id FROM invites WHERE hash = ? AND email = ? AND expires_at > ?')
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
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)
    db.prepare('DELETE FROM invites WHERE expires_at <= ?').run(now)
    db.prepare('INSERT INTO sessions(hash, email, expires_at) VALUES(?, ?, ?)').run(tokenHash(session), email, now + WEEK)
  })
  setCookie(event, 'folio_session', session, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: WEEK / 1000,
    secure: getRequestURL(event, { xForwardedProto: true }).protocol === 'https:',
  })
  return { ok: true }
})
