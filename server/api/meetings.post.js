import { tx } from '../utils/db.js'
import { owner, clientId, findRequest, log } from '../utils/workspace.js'
import { text, instant } from '../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const b = await readBody(event)
  const title = text(b.title, 'a meeting title')
  const when = instant(b.when, 'meeting time', { future: true })
  const id = crypto.randomUUID()
  tx(db => {
    const client = clientId(db, b.client)
    const dependency = b.dependency ? findRequest(db, b.dependency) : null
    if (b.dependency && (!dependency || dependency.clientId !== client || dependency.done))
      throw createError({ statusCode: 400, statusMessage: 'Choose an open deliverable for this client.' })
    const request = b.requestId ? findRequest(db, b.requestId) : null
    if (b.requestId && (!request?.booking || request.done || request.clientId !== client))
      throw createError({ statusCode: 400, statusMessage: 'The booking request was not found.' })
    db.prepare('INSERT INTO meetings(id, client_id, request_id, dependency_id, title, starts_at) VALUES(?, ?, ?, ?, ?, ?)')
      .run(id, client, request?.id ?? null, dependency?.id ?? null, title, when)
    if (request) db.prepare("UPDATE requests SET status = 'done' WHERE id = ?").run(request.id)
    log(db, client, 'Booked ' + title)
  })
  return { id }
})
