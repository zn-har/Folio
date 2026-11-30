import { tx } from '../../utils/db.js'
import { owner, findRequest, log } from '../../utils/workspace.js'
import { date, text } from '../../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const input = await readBody(event)
  tx(db => {
    const r = findRequest(db, getRouterParam(event, 'id'))
    if (!r) throw createError({ statusCode: 404 })
    const conflict = () => createError({ statusCode: 409, statusMessage: 'This request has changed. Reload to see its current status.' })
    const now = new Date().toISOString()
    const action = input.action
    if ((action === 'approve' || action === 'changes') && input.reviewedAt !== r.waitingSince)
      throw createError({ statusCode: 409, statusMessage: 'Reload the request to review the latest submission.' })
    if (action === 'edit') {
      const title = text(input.title, 'a request title')
      const due = date(input.date, 'due date', { required: !r.booking })
      const follow = date(input.follow, 'follow-up date')
      const agreed = r.agreed && (due || '') === r.date
      const status = r.status === 'agreed' && !agreed ? 'requested' : r.status
      db.prepare('UPDATE requests SET title = ?, due_date = ?, follow_date = ?, agreed = ?, status = ? WHERE id = ?')
        .run(title, due, follow, Number(agreed), status, r.id)
      log(db, r.clientId, 'Edited request ' + title)
    } else if (action === 'reopen') {
      if (!r.done) throw conflict()
      const status = r.changeNote ? 'changes_requested' : r.submission || r.attachment ? 'submitted' : r.agreed ? 'agreed' : 'requested'
      db.prepare('UPDATE requests SET status = ?, waiting_since = ? WHERE id = ?').run(status, now, r.id)
      log(db, r.clientId, 'Reopened ' + r.title)
    } else if (r.done) {
      throw conflict()
    } else if (action === 'approve' || action === 'complete') {
      if ((action === 'approve') !== (r.status === 'submitted')) throw conflict()
      db.prepare("UPDATE requests SET status = 'done', follow_date = NULL WHERE id = ?").run(r.id)
      log(db, r.clientId, (action === 'approve' ? 'Approved ' : 'Completed ') + r.title)
    } else if (action === 'changes') {
      if (r.status !== 'submitted') throw conflict()
      const note = text(input.note, 'a note for the client', { max: 2000 })
      db.prepare("UPDATE requests SET status = 'changes_requested', change_note = ?, waiting_since = ? WHERE id = ?").run(note, now, r.id)
      log(db, r.clientId, 'Requested changes to ' + r.title + ' · ' + note)
    } else if (action === 'follow') {
      db.prepare('UPDATE requests SET follow_date = ? WHERE id = ?').run(date(input.follow, 'follow-up date'), r.id)
      log(db, r.clientId, 'Followed up on ' + r.title)
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
