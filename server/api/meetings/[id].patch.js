import { tx } from '../../utils/db.js'
import { owner, findRequest, log, utc } from '../../utils/workspace.js'
import { text, instant, oneOf } from '../../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const b = await readBody(event)
  const reason = text(b.reason, 'a reason', { max: 500, required: false }) || 'Unrecorded'
  tx(db => {
    const m = db.prepare('SELECT * FROM meetings WHERE id = ?').get(getRouterParam(event, 'id'))
    if (!m || m.canceled) throw createError({ statusCode: 409, statusMessage: 'This meeting is no longer scheduled.' })
    if (b.action === 'reschedule') {
      const when = instant(b.when, 'meeting time', { future: true })
      const actor = oneOf(b.actor, ['You', 'Client'], 'requester')
      const dependency = b.dependency ? findRequest(db, b.dependency) : null
      if (b.dependency && (!dependency || dependency.clientId !== m.client_id))
        throw createError({ statusCode: 400, statusMessage: 'Choose a deliverable for this client.' })
      db.prepare('UPDATE meetings SET starts_at = ?, dependency_id = ? WHERE id = ?').run(when, dependency?.id ?? null, m.id)
      log(db, m.client_id, `${actor} moved ${m.title} from ${utc(m.starts_at)} to ${utc(when)}. Reason: ${reason}`)
    } else if (b.action === 'cancel') {
      db.prepare('UPDATE meetings SET canceled = 1 WHERE id = ?').run(m.id)
      log(db, m.client_id, `Canceled ${m.title}. Reason: ${reason}`)
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
