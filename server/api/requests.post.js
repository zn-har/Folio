import { tx } from '../utils/db.js'
import { owner, clientId, log } from '../utils/workspace.js'
import { text, date, email, oneOf } from '../utils/validate.js'

export default defineEventHandler(async event => {
  owner(event)
  const b = await readBody(event)
  const title = text(b.title, 'a request title')
  const who = oneOf(b.booking ? 'Client' : (b.owner || 'Client'), ['You', 'Client'], 'owner')
  const due = date(b.date, 'due date', { required: !b.booking })
  const follow = date(b.follow, 'follow-up date')
  const reminder = email(b.reminderEmail, { required: false })
  const id = crypto.randomUUID()
  tx(db => {
    const client = clientId(db, b.client)
    db.prepare(`INSERT INTO requests(id, client_id, title, task_for, due_date, follow_date, agreed, booking, reminder_email, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, client, title, who, due, follow, 0, b.booking ? 1 : 0, reminder, new Date().toISOString())
    log(db, client, 'Requested ' + title)
  })
  return { id }
})
