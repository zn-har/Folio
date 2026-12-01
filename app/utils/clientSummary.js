import { day } from '#shared/desk.js'

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const plural = n => n + ' ' + (n === 1 ? 'day' : 'days')

// Where a project stands against its dates: status text, lateness and share of time used.
export function projectDeadline(deal) {
  const { start, end } = deal || {}, t = day()
  if (!end) return null
  const left = daysBetween(t, end)
  let status
  if (start && t < start) status = 'Starts in ' + plural(daysBetween(t, start))
  else if (left > 0) status = plural(left) + ' left'
  else if (left === 0) status = 'Due today'
  else status = plural(-left) + ' past deadline'
  const total = start ? Math.max(daysBetween(start, end), 1) : 0
  const progress = start ? Math.min(100, Math.max(0, (daysBetween(start, t) / total) * 100)) : null
  return { start, end, status, late: left < 0, soon: left >= 0 && left <= 7, progress }
}

// Money and dates for one client, shared by the page header, the overview and the payment plan.
export function clientSummary(desk, name) {
  const deal = desk.deals?.[name] || { fee: null, currency: 'INR', start: '', end: '' }
  const payments = (desk.payments || []).filter(p => p.client === name)
  const received = payments.filter(p => p.paidOn).reduce((s, p) => s + p.amount, 0)
  const planned = payments.reduce((s, p) => s + p.amount, 0)
  const total = deal.fee ?? planned
  const t = day()
  return {
    deal, payments, received, planned, total,
    currency: deal.currency || 'INR',
    outstanding: Math.max(total - received, 0),
    overduePayments: payments.filter(p => !p.paidOn && p.due && p.due < t).length,
    // Fee that no planned payment covers yet (negative when the plan exceeds the fee).
    unscheduled: deal.fee != null ? deal.fee - planned : 0,
    deadline: projectDeadline(deal),
  }
}
