import { tx } from '../../utils/db.js'
import { owner, log } from '../../utils/workspace.js'
import { text, date, money } from '../../utils/validate.js'
import { formatMoney } from '#shared/desk.js'

// Mark a payment received (or undo that), or edit its details.
export default defineEventHandler(async event => {
  owner(event)
  const b = await readBody(event)
  tx(db => {
    const p = db.prepare('SELECT p.*, c.currency FROM payments p JOIN clients c ON c.id = p.client_id WHERE p.id = ?')
      .get(String(getRouterParam(event, 'id') ?? ''))
    if (!p) throw createError({ statusCode: 404, statusMessage: 'This payment no longer exists.' })
    if (b.action === 'paid') {
      const on = date(b.paidOn, 'payment date', { required: true })
      db.prepare('UPDATE payments SET paid_on = ? WHERE id = ?').run(on, p.id)
      log(db, p.client_id, `Received ${p.label} · ${formatMoney(p.amount, p.currency)} on ${on}`)
    } else if (b.action === 'unpaid') {
      db.prepare('UPDATE payments SET paid_on = NULL WHERE id = ?').run(p.id)
      log(db, p.client_id, `Marked ${p.label} as not received`)
    } else if (b.action === 'edit') {
      const label = text(b.label, 'a payment name', { max: 60 })
      const amount = money(b.amount, 'the amount')
      if (!amount) throw createError({ statusCode: 400, statusMessage: 'The amount must be more than zero.' })
      const due = date(b.due, 'due date')
      const milestone = text(b.milestone, 'when it is due', { max: 120, required: false }) || null
      db.prepare('UPDATE payments SET label = ?, amount = ?, last_reminded_on = CASE WHEN due_date IS ? THEN last_reminded_on END, due_date = ?, milestone = ? WHERE id = ?').run(label, amount, due, due, milestone, p.id)
      log(db, p.client_id, `Updated payment ${label} · ${formatMoney(amount, p.currency)}`)
    } else throw createError({ statusCode: 400 })
  })
  return { ok: true }
})
