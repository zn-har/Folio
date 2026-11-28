import { createHmac, timingSafeEqual } from 'node:crypto'
import { applyBooking } from '../../utils/booking.js'

export default defineEventHandler(async event => {
  const secret = process.env.CAL_WEBHOOK_SECRET
  if (!secret) throw createError({ statusCode: 503 })
  const raw = await readRawBody(event, false)
  const actual = Buffer.from(getHeader(event, 'x-cal-signature-256') || '', 'hex')
  const expected = createHmac('sha256', secret).update(raw || '').digest()
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw createError({ statusCode: 401 })

  const { triggerEvent: type, payload: p, createdAt } = JSON.parse(raw)
  if (!['BOOKING_CREATED', 'BOOKING_RESCHEDULED', 'BOOKING_CANCELLED'].includes(type) || !p?.uid) return { ignored: true }
  const applied = applyBooking({
    providerIds: [p.uid, p.rescheduleUid],
    requestId: p.metadata?.folioRequest,
    timestamp: Date.parse(createdAt),
    title: p.title,
    start: p.startTime,
    canceled: type === 'BOOKING_CANCELLED',
    reason: p.rescheduleReason || p.cancellationReason,
  })
  return applied ? { ok: true } : { ignored: true }
})
