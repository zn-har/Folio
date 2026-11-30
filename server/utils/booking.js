import { tx } from './db.js'
import { findRequest, log } from './workspace.js'

// Shared by the Cal.com and Calendly webhooks: create, move or cancel the meeting
// that belongs to a booking request. Returns false when the event should be ignored.
export function applyBooking({ providerIds, requestId, timestamp, title, start, canceled, reason }) {
  if (!Number.isFinite(timestamp)) return false
  return tx(db => {
    const ids = providerIds.filter(Boolean)
    const meeting = ids.length
      ? db.prepare(`SELECT * FROM meetings WHERE provider_id IN (${ids.map(() => '?').join(',')})`).get(...ids)
      : null
    const request = findRequest(db, meeting?.request_id || requestId)
    if (!request?.booking) return false
    if (timestamp <= (meeting?.provider_ts || 0)) return false

    const begins = start || meeting?.starts_at
    if (!begins || Number.isNaN(Date.parse(begins)))
      throw createError({ statusCode: 422, statusMessage: 'Scheduled event start time missing' })
    const when = new Date(begins).toISOString()
    const name = title || request.title

    if (meeting) {
      db.prepare('UPDATE meetings SET title = ?, starts_at = ?, provider_id = ?, provider_ts = ?, canceled = ? WHERE id = ?')
        .run(name, when, providerIds[0], timestamp, canceled ? 1 : 0, meeting.id)
    } else {
      db.prepare('INSERT INTO meetings(id, client_id, request_id, title, starts_at, canceled, provider_id, provider_ts) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), request.clientId, request.id, name, when, canceled ? 1 : 0, providerIds[0], timestamp)
    }
    db.prepare('UPDATE requests SET status = ?, waiting_since = ? WHERE id = ?').run(canceled ? 'requested' : 'done', new Date(timestamp).toISOString(), request.id)

    const before = meeting?.starts_at
    const change = canceled ? 'Canceled' : before ? 'Rescheduled' : 'Booked'
    log(db, request.clientId,
      change + ' ' + name + (before && before !== when ? ' from ' + before : '') + ' · ' + when + (reason ? ' · ' + reason : ''),
      new Date(timestamp).toISOString())
    return true
  })
}
