import { tx } from '../utils/db.js'
import { owner, clientId, log } from '../utils/workspace.js'

export default defineEventHandler(async event => {
  owner(event)
  const { name, archived } = await readBody(event)
  if (typeof archived !== 'boolean') throw createError({ statusCode: 400 })
  tx(db => {
    const id = clientId(db, name, { allowArchived: true })
    db.prepare('UPDATE clients SET archived = ? WHERE id = ?').run(archived ? 1 : 0, id)
    log(db, id, (archived ? 'Archived ' : 'Restored ') + name)
  })
  return { ok: true }
})
