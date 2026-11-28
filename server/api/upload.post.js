import { tx } from '../utils/db.js'
import { portalClient, findRequest, log } from '../utils/workspace.js'

const MAX = 5 * 1024 * 1024

export default defineEventHandler(async event => {
  const client = portalClient(event)
  await assertBodySize(event, MAX + 8192)
  const parts = await readMultipartFormData(event)
  const file = parts?.find(p => p.name === 'file')
  const id = parts?.find(p => p.name === 'id')?.data.toString()
  if (!file?.filename || !file.data.length || file.data.length > MAX)
    throw createError({ statusCode: 400, statusMessage: 'Choose a file up to 5 MB' })
  const name = file.filename.slice(0, 200)
  tx(db => {
    const r = findRequest(db, id)
    if (!r || r.clientId !== client.id || r.done || r.owner !== 'Client' || r.booking)
      throw createError({ statusCode: 409, statusMessage: 'This request is no longer open' })
    const fileId = crypto.randomUUID()
    db.prepare('INSERT INTO attachments(id, bytes) VALUES(?, ?)').run(fileId, file.data)
    // A new upload replaces the previous file, so remove the old bytes.
    if (r.attachment) db.prepare('DELETE FROM attachments WHERE id = ?').run(r.attachment.id)
    db.prepare("UPDATE requests SET attachment_id = ?, attachment_name = ?, owner = 'You', follow_date = NULL WHERE id = ?").run(fileId, name, r.id)
    log(db, client.id, 'Client uploaded ' + name + ' for ' + r.title)
  })
  return { ok: true }
})
