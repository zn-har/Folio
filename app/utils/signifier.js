import { day } from '#shared/desk.js'

// Rapid-log signifiers. One place decides what each row's mark means, so every
// page (and the client portal, which sees the world from the other side) agrees.
export const signifierLabels = {
  task: 'Yours to do',
  waiting: 'Waiting on the other side',
  follow: 'Follow-up due',
  event: 'Meeting',
  submission: 'Submission to review',
  payment: 'Payment',
  done: 'Done or canceled',
}

export function signifier(item, viewer = 'owner') {
  if (!item) return 'task'
  // Payments
  if ('amount' in item) return item.paidOn ? 'done' : 'payment'
  // Meetings (requests carry an owner; meetings do not)
  if (!('owner' in item) && item.when) return item.canceled || new Date(item.when) < new Date() ? 'done' : 'event'
  // Requests
  if (item.done) return 'done'
  const mine = viewer === 'owner' ? 'You' : 'Client'
  if (item.status === 'submitted') return viewer === 'owner' ? 'submission' : 'waiting'
  if (viewer === 'owner' && item.follow && item.follow <= day()) return 'follow'
  if (item.booking) return item.owner === mine ? 'event' : 'waiting'
  return item.owner === mine ? 'task' : 'waiting'
}
