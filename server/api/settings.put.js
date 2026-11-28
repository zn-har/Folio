import { sql } from '../utils/db.js'
import { owner } from '../utils/workspace.js'
import { providerUrl } from '#shared/desk.js'

export default defineEventHandler(async event => {
  owner(event)
  const url = providerUrl((await readBody(event)).bookingUrl)
  if (!url) throw createError({ statusCode: 400, statusMessage: 'Enter a full HTTPS Cal.com or Calendly scheduling link.' })
  sql().prepare("INSERT INTO settings(key, value) VALUES('bookingUrl', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(url)
  return { bookingUrl: url }
})
