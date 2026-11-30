import { tx } from '../utils/db.js'
import { owner, clientId, log } from '../utils/workspace.js'
import { text, date, money } from '../utils/validate.js'
import { formatMoney } from '#shared/desk.js'

// Add a payment to a client's plan: the advance, a phase payment, the final payment.
export default defineEventHandler(async event => {
  owner(event)
  const b = await readBody(event)
  const label = text(b.label, 'a payment name', { max: 60 })
  const amount = money(b.amount, 'the amount')
  if (!amount) throw createError({ statusCode: 400, statusMessage: 'The amount must be more than zero.' })
  const due = date(b.due, 'due date')
  const milestone = text(b.milestone, 'when it is due', { max: 120, required: false }) || null
  const id = crypto.randomUUID()
  tx(db => {
    // Money can still be owed after a client is archived.
    const client = clientId(db, b.client, { allowArchived: true })
    const { currency } = db.prepare('SELECT currency FROM clients WHERE id = ?').get(client)
    const position = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM payments WHERE client_id = ?').get(client).next
    db.prepare(`INSERT INTO payments(id, client_id, label, amount, due_date, milestone, position, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)`).run(id, client, label, amount, due, milestone, position, new Date().toISOString())
    log(db, client, `Added payment ${label} · ${formatMoney(amount, currency)}`)
  })
  return { id }
})
