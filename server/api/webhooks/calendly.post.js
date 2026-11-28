import { createHmac, timingSafeEqual } from 'node:crypto'
import { applyBooking } from '../../utils/booking.js'

export default defineEventHandler(async event => {
  const secret = process.env.CALENDLY_WEBHOOK_SECRET
  if (!secret) throw createError({ statusCode: 503 })
  const raw = await readRawBody(event)
  const parts = Object.fromEntries((getHeader(event, 'calendly-webhook-signature') || '').split(',').map(s => s.trim().split('=')))
  const time = Number(parts.t)
  const signature = Buffer.from(parts.v1 || '', 'hex')
  const expected = createHmac('sha256', secret).update(parts.t + '.' + raw).digest()
  if (!Number.isFinite(time) || Math.abs(Date.now() / 1000 - time) > 180 || signature.length !== expected.length || !timingSafeEqual(signature, expected))
    throw createError({ statusCode: 401 })

  const { event: type, payload: p, created_at } = JSON.parse(raw)
  if (!['invitee.created', 'invitee.canceled'].includes(type) || !p?.uri) return { ignored: true }
  if (type === 'invitee.canceled' && p.rescheduled) return { ignored: true }
  const applied = applyBooking({
    providerIds: [p.uri, p.old_invitee],
    requestId: p.tracking?.utm_content,
    timestamp: Date.parse(p.updated_at || created_at),
    title: p.scheduled_event?.name,
    start: p.scheduled_event?.start_time,
    canceled: type === 'invitee.canceled',
    reason: p.cancellation?.reason,
  })
  return applied ? { ok: true } : { ignored: true }
})
