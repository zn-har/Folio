import { localInput } from './desk.js'

export function todayAgenda(desk, now = new Date()) {
  const today = localInput(now).slice(0, 10)
  const end = new Date(now)
  end.setDate(end.getDate() + 7)
  const weekEnd = localInput(end).slice(0, 10)
  const archived = new Set(desk.archived)
  const needs = [], future = [], waiting = [], meetings = [], week = [], proposals = []
  const totals = new Map()
  function work(type, item, date) {
    const row = { type, item, date, title: item.title || item.label }
    if (type === 'Submission' || !date || date <= today) needs.push(row)
    else future.push(row)
  }

  for (const r of desk.requests) {
    if (r.done || archived.has(r.client)) continue
    if (r.status === 'submitted') {
      work('Submission', r, r.date)
    } else {
      if (r.owner === 'You') work('Task', r, r.date)
      else {
        waiting.push(r)
        if (r.date > today) future.push({ type: 'Request', item: r, date: r.date, title: r.title })
      }
      if (r.follow) work('Follow-up', r, r.follow)
    }
  }

  for (const p of desk.payments) {
    if (p.paidOn || !p.due || archived.has(p.client)) continue
    const row = { type: 'Payment', item: p, date: p.due, title: p.label }
    if (p.due <= today) needs.push(row)
    else {
      future.push(row)
      if (p.due <= weekEnd) week.push(row)
    }
    if (p.due >= today && p.due <= weekEnd) {
      const currency = desk.deals[p.client]?.currency || 'INR'
      totals.set(currency, (totals.get(currency) || 0) + p.amount)
    }
  }

  // Sent proposals wait on the client; a due follow-up is the owner's to act on.
  for (const p of desk.proposals || []) {
    if (p.status !== 'sent' || archived.has(p.client)) continue
    proposals.push(p)
    if (p.follow && p.follow <= today) needs.push({ type: 'Proposal', item: p, date: p.follow, title: p.title })
  }

  for (const m of desk.meetings) {
    if (m.canceled || archived.has(m.client)) continue
    const date = localInput(m.when).slice(0, 10)
    const row = { type: 'Meeting', item: m, title: m.title, date, time: m.when }
    if (date === today) meetings.push(row)
    if (new Date(m.when) < now) continue
    future.push(row)
    if (date > today && date <= weekEnd) week.push(row)
  }

  const chronological = (a, b) => (a.date || today).localeCompare(b.date || today)
    || (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title)
  waiting.sort((a, b) => (a.waitingSince || a.createdAt).localeCompare(b.waitingSince || b.createdAt))
  proposals.sort((a, b) => a.sentAt.localeCompare(b.sentAt))
  return { needs: needs.sort(chronological), waiting, proposals, meetings: meetings.sort(chronological),
    week: week.sort(chronological), next: future.sort(chronological)[0], totals }
}
