import { sql } from './db.js'

// Sign-in throttling stored in SQLite, so it holds across restarts and instances.
export function limit(key, { max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const now = Date.now()
  const db = sql()
  db.prepare('DELETE FROM login_attempts WHERE reset_at <= ?').run(now)
  const row = db.prepare(`
    INSERT INTO login_attempts(key, count, reset_at) VALUES(?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = count + 1
    RETURNING count, reset_at`).get(key, now + windowMs)
  if (row.count > max) {
    throw createError({ statusCode: 429, statusMessage: `Too many attempts. Try again in ${Math.ceil((row.reset_at - now) / 60000)} minutes.` })
  }
}

export function clearLimit(key) {
  sql().prepare('DELETE FROM login_attempts WHERE key = ?').run(key)
}
