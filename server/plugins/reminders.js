import { emailConfigured, sendEmail } from '../utils/email.js'
import { remindPayments } from '../utils/payment-reminders.js'
import { createHash } from 'node:crypto'
import { day, due } from '#shared/desk.js'
import { waitingOnColumn } from '../utils/workspace.js'
import { sql } from '../utils/db.js'

export default defineNitroPlugin(nitro => {
  if (!emailConfigured()) return
  let running = false
  async function deliver() {
    if (running) return
    running = true
    try {
      const db = sql()
      // Due dates are calendar days in the freelancer's zone, not the server's.
      const zone = process.env.FOLIO_TIMEZONE
      const today = zone ? new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date()) : day()
      await remindPayments(db, today, process.env.FOLIO_OWNER_EMAIL)
      const records = db.prepare(`
        SELECT r.id, c.name AS client, r.title, ${waitingOnColumn}, r.due_date, r.follow_date, r.agreed, r.reminder_email
        FROM requests r JOIN clients c ON c.id = r.client_id
        WHERE r.status <> 'done' AND c.archived = 0`).all()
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
          const sent = await sendEmail({ to: recipient, key: id, subject: label + ' · ' + r.title,
            text: r.client + ' — ' + r.title + '\nWaiting on: ' + r.owner + '\n' + due(r.due_date, r.agreed) })
          if (!sent) db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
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
