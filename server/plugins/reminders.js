import { createHash } from 'node:crypto'
import { day } from '#shared/desk.js'
import { sql } from '../utils/db.js'

export default defineNitroPlugin(nitro => {
  if (!process.env.RESEND_API_KEY || !process.env.FOLIO_FROM_EMAIL) return
  let running = false
  async function deliver() {
    if (running) return
    running = true
    try {
      const db = sql()
      const today = day()
      const records = db.prepare(`
        SELECT r.id, c.name AS client, r.title, r.owner, r.due_date, r.follow_date, r.agreed, r.reminder_email
        FROM requests r JOIN clients c ON c.id = r.client_id
        WHERE r.done = 0 AND c.archived = 0`).all()
      for (const r of records) {
        const emails = []
        if ((r.follow_date && r.follow_date <= today) || (r.owner === 'You' && r.due_date && r.due_date <= today)) {
          if (process.env.FOLIO_OWNER_EMAIL) emails.push([process.env.FOLIO_OWNER_EMAIL, r.follow_date || r.due_date, 'Follow up'])
        }
        if (r.owner === 'Client' && r.agreed && r.reminder_email && r.due_date && r.due_date <= today)
          emails.push([r.reminder_email, r.due_date, 'Request due'])
        for (const [recipient, date, label] of emails) {
          const id = createHash('sha256').update(JSON.stringify([r.id, recipient, date, label])).digest('hex')
          // Claim the reminder first so a second check can't send it again.
          if (!db.prepare('INSERT INTO reminders(id, sent_at) VALUES(?, ?) ON CONFLICT DO NOTHING').run(id, new Date().toISOString()).changes) continue
          const result = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': id },
            body: JSON.stringify({ from: process.env.FOLIO_FROM_EMAIL, to: [recipient], subject: label + ' · ' + r.title, text: r.client + ' — ' + r.title + '\nAssigned to: ' + r.owner + '\nDue: ' + r.due_date }),
          }).catch(() => null)
          if (!result?.ok) db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
        }
      }
    } catch (err) {
      console.error('Folio reminder check could not finish. It will retry.', err)
    } finally {
      running = false
    }
  }
  const timer = setInterval(deliver, 60000)
  timer.unref?.()
  nitro.hooks.hook('close', () => clearInterval(timer))
})
