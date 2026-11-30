import { tx } from '../../utils/db.js'
import { owner, log } from '../../utils/workspace.js'
import { formatMoney } from '#shared/desk.js'

export default defineEventHandler(event => {
  owner(event)
  tx(db => {
    const p = db.prepare('SELECT p.*, c.currency FROM payments p JOIN clients c ON c.id = p.client_id WHERE p.id = ?')
      .get(String(getRouterParam(event, 'id') ?? ''))
    if (!p) throw createError({ statusCode: 404, statusMessage: 'This payment no longer exists.' })
    db.prepare('DELETE FROM payments WHERE id = ?').run(p.id)
    log(db, p.client_id, `Removed payment ${p.label} · ${formatMoney(p.amount, p.currency)}`)
  })
  return { ok: true }
})
