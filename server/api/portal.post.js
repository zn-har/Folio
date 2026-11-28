import { tx } from '../utils/db.js'
import { portalClient, findRequest, log } from '../utils/workspace.js'

export default defineEventHandler(async event => {
  const client = portalClient(event)
  const input = await readBody(event)
  tx(db => {
    const r = findRequest(db, input.id)
    if (!r || r.clientId !== client.id || r.done || r.owner !== 'Client')
      throw createError({ statusCode: 409, statusMessage: 'This request is no longer open' })
    if (input.action === 'agree') {
      db.prepare('UPDATE requests SET agreed = 1 WHERE id = ?').run(r.id)
      log(db, client.id, 'Client agreed to ' + r.date + ' for ' + r.title)
    } else if (input.action === 'submit') {
      let url
      try { url = new URL(input.link) } catch {}
      if (!url || url.protocol !== 'https:' || url.username || url.password || url.href.length > 2000)
        throw createError({ statusCode: 400, statusMessage: 'Enter an HTTPS deliverable link' })
      db.prepare("UPDATE requests SET submission = ?, owner = 'You', follow_date = NULL WHERE id = ?").run(url.href, r.id)
      log(db, client.id, 'Client submitted ' + r.title + ' for review')
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
