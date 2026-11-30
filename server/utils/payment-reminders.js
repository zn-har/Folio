import { formatDate, formatMoney } from '#shared/desk.js'
import { sendEmail } from './email.js'

// Store the last successful delivery day so a missed run resumes the three-day cadence.
export async function remindPayments(db, today, recipient, send = sendEmail) {
  if (!recipient) return
  const payments = db.prepare(`SELECT p.*, c.name, c.currency FROM payments p JOIN clients c ON c.id = p.client_id
    WHERE c.archived = 0 AND p.paid_on IS NULL AND p.due_date <= ?
    AND (p.last_reminded_on IS NULL OR p.last_reminded_on <= date(?, '-3 days'))`).all(today, today)
  for (const p of payments) {
    const label = p.due_date === today ? 'Payment due today' : 'Payment overdue'
    const sent = await send({ to: recipient, key: ['payment', p.id, p.due_date, today].join('/'),
      subject: label + ' · ' + p.name,
      text: p.name + ' · ' + p.label + ' · ' + formatMoney(p.amount, p.currency) + '\nDue ' + formatDate(p.due_date) })
    if (sent) db.prepare('UPDATE payments SET last_reminded_on = ? WHERE id = ? AND due_date = ? AND paid_on IS NULL')
      .run(today, p.id, p.due_date)
  }
}
