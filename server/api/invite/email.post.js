import { sql } from '../../utils/db.js'
import { owner, tokenHash } from '../../utils/workspace.js'
import { emailConfigured, sendEmail } from '../../utils/email.js'

export default defineEventHandler(async event => {
  owner(event)
  if (!emailConfigured()) throw createError({ statusCode: 503, statusMessage: 'Invite email is unavailable. Copy the link to share it.' })
  const { token } = await readBody(event)
  const hash = tokenHash(token)
  const invite = sql().prepare(`SELECT i.email, c.name FROM invites i JOIN clients c ON c.id = i.client_id
    WHERE i.hash = ? AND i.expires_at > ? AND c.archived = 0`).get(hash, Date.now())
  if (!invite) throw createError({ statusCode: 404, statusMessage: 'Create a fresh invitation.' })
  const url = getRequestURL(event, { xForwardedProto: true }).origin + '/#invite=' + encodeURIComponent(token)
  const sent = await sendEmail({ to: invite.email, key: 'invite-' + hash, subject: 'Your Folio portal invitation',
    text: 'You have been invited to the ' + invite.name + ' portal. Open this link to create your account:\n' + url })
  if (!sent) throw createError({ statusCode: 502, statusMessage: 'Email delivery failed. Try again or copy the link.' })
  return { ok: true }
})
