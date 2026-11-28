import { sql } from '../utils/db.js'
import { owner } from '../utils/workspace.js'

export default defineEventHandler(event => {
  owner(event)
  const id = getQuery(event).id
  if (typeof id !== 'string') throw createError({ statusCode: 400 })
  const row = sql().prepare('SELECT bytes FROM attachments WHERE id = ?').get(id)
  if (!row) throw createError({ statusCode: 404 })
  setHeaders(event, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
  return Buffer.from(row.bytes)
})
