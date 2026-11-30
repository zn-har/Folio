import { tx } from '../../utils/db.js'
import { owner, findRequest, log } from '../../utils/workspace.js'

export default defineEventHandler(event => {
  owner(event)
  tx(db => {
    const r = findRequest(db, getRouterParam(event, 'id'))
    if (!r) throw createError({ statusCode: 404 })
    db.prepare('DELETE FROM requests WHERE id = ?').run(r.id)
    if (r.attachment) db.prepare('DELETE FROM attachments WHERE id = ?').run(r.attachment.id)
    log(db, r.clientId, 'Deleted request ' + r.title)
  })
  return { ok: true }
})
