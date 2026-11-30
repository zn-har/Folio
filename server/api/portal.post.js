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
      if (r.booking || !r.date || r.agreed) throw createError({ statusCode: 409, statusMessage: 'No date to agree.' })
      if (input.date !== r.date) throw createError({ statusCode: 409, statusMessage: 'Please review the current due date before agreeing.' })
      db.prepare("UPDATE requests SET agreed = 1, status = CASE WHEN status = 'requested' THEN 'agreed' ELSE status END WHERE id = ?").run(r.id)
      log(db, client.id, 'Client agreed to ' + r.date + ' for ' + r.title)
    } else if (input.action === 'submit') {
      if (r.booking) throw createError({ statusCode: 409 })
      let url
      try { url = new URL(input.link) } catch {}
      if (!url || url.protocol !== 'https:' || url.username || url.password || url.href.length > 2000)
        throw createError({ statusCode: 400, statusMessage: 'Enter an HTTPS deliverable link' })
      if (r.attachment) db.prepare('DELETE FROM attachments WHERE id = ?').run(r.attachment.id)
      db.prepare("UPDATE requests SET attachment_id = NULL, attachment_name = NULL, submission = ?, status = 'submitted', change_note = NULL, waiting_since = ?, follow_date = NULL WHERE id = ?").run(url.href, new Date().toISOString(), r.id)
      log(db, client.id, 'Client submitted ' + r.title + ' for review')
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
