import { tx } from '../utils/db.js'
import { owner, clientId, log } from '../utils/workspace.js'
import { text, date, email, money, oneOf } from '../utils/validate.js'
import { CURRENCIES, formatMoney } from '#shared/desk.js'

// Archive/restore a client, rename them, or set their project terms (fee and
// timeline). Clients are linked by id everywhere, so a rename keeps their
// requests, meetings, payments, history and portal login intact.
export default defineEventHandler(async event => {
  owner(event)
  const { name, archived, newName, deal, contact, note, noteId, revision, removeAccess } = await readBody(event)
  tx(db => {
    const id = clientId(db, name, { allowArchived: true })
    if (removeAccess === true) {
      db.prepare('DELETE FROM accounts WHERE client_id = ?').run(id) // Sessions cascade.
      db.prepare('DELETE FROM invites WHERE client_id = ?').run(id)
      log(db, id, 'Removed portal access')
    } else if (contact && typeof contact === 'object') {
      const field = (value, label) => text(value, label, { required: false })
      db.prepare('UPDATE clients SET contact_name = ?, contact_email = ?, phone = ?, company = ? WHERE id = ?')
        .run(field(contact.name, 'contact name'), email(contact.email, { required: false }) || '',
          field(contact.phone, 'phone number'), field(contact.company, 'company'), id)
      log(db, id, 'Updated contact details')
    } else if (note !== undefined) {
      if (typeof note !== 'string' || !note.trim() || note.trim().length > 5000)
        throw createError({ statusCode: 400, statusMessage: 'Enter a note of up to 5,000 characters.' })
      const now = new Date().toISOString()
      if (noteId === undefined) {
        db.prepare('INSERT INTO client_notes(id, client_id, body, created_at) VALUES(?, ?, ?, ?)')
          .run(crypto.randomUUID(), id, note.trim(), now)
        log(db, id, 'Added a client note')
      } else {
        const existing = db.prepare('SELECT body, coalesce(updated_at, created_at) AS savedAt FROM client_notes WHERE id = ? AND client_id = ?').get(noteId, id)
        if (!existing) throw createError({ statusCode: 404, statusMessage: 'This client note could not be found.' })
        const { count } = db.prepare('SELECT count(*) AS count FROM client_note_revisions WHERE note_id = ?').get(noteId)
        if (revision !== count) throw createError({ statusCode: 409, statusMessage: 'This note has changed. Reload before editing it again.' })
        if (existing.body === note.trim()) return
        db.prepare('INSERT INTO client_note_revisions(note_id, revision, body, saved_at) VALUES(?, ?, ?, ?)')
          .run(noteId, count + 1, existing.body, existing.savedAt)
        db.prepare('UPDATE client_notes SET body = ?, updated_at = ? WHERE id = ?').run(note.trim(), now, noteId)
        log(db, id, 'Edited a client note')
      }
    } else if (newName !== undefined) {
      const next = text(newName, 'a client name')
      const clash = db.prepare('SELECT name FROM clients WHERE name = ? AND id != ?').get(next, id)
      if (clash) throw createError({ statusCode: 409, statusMessage: `${clash.name} already exists.` })
      db.prepare('UPDATE clients SET name = ? WHERE id = ?').run(next, id)
      log(db, id, `Renamed ${name} to ${next}`)
    } else if (deal && typeof deal === 'object') {
      const fee = money(deal.fee, 'the project fee', { required: false })
      const currency = oneOf(deal.currency || 'INR', CURRENCIES, 'currency')
      const start = date(deal.start, 'start date')
      const end = date(deal.end, 'completion date')
      if (start && end && end < start)
        throw createError({ statusCode: 400, statusMessage: 'The completion date must be on or after the start date.' })
      db.prepare('UPDATE clients SET fee = ?, currency = ?, start_date = ?, end_date = ? WHERE id = ?').run(fee, currency, start, end, id)
      const parts = [fee != null ? 'fee ' + formatMoney(fee, currency) : 'no fee', start || end ? `timeline ${start || '?'} → ${end || '?'}` : 'no timeline']
      log(db, id, 'Updated project terms: ' + parts.join(', '))
    } else if (typeof archived === 'boolean') {
      db.prepare('UPDATE clients SET archived = ? WHERE id = ?').run(archived ? 1 : 0, id)
      if (archived) db.prepare('DELETE FROM sessions WHERE email IN (SELECT email FROM accounts WHERE client_id = ?)').run(id)
      log(db, id, (archived ? 'Archived ' : 'Restored ') + name)
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
