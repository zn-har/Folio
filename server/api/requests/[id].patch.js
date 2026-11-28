import { tx } from '../../utils/db.js'
import { owner, findRequest, log } from '../../utils/workspace.js'
import { date } from '../../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const { action, follow } = await readBody(event)
  tx(db => {
    const r = findRequest(db, getRouterParam(event, 'id'))
    if (!r || r.done) throw createError({ statusCode: 409, statusMessage: 'This request is no longer open.' })
    if (action === 'complete') {
      db.prepare('UPDATE requests SET done = 1 WHERE id = ?').run(r.id)
      log(db, r.clientId, 'Completed ' + r.title)
    } else if (action === 'follow') {
      db.prepare('UPDATE requests SET follow_date = ? WHERE id = ?').run(date(follow, 'follow-up date'), r.id)
      log(db, r.clientId, 'Followed up on ' + r.title)
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
