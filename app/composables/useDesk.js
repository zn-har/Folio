import { day, emptyDesk, providerUrl, splitPayments, toMinor } from '#shared/desk.js'

// Shared owner-app state. The app is client-only (ssr: false), so module-level
// refs act as a single store for every component.
const desk = ref(emptyDesk())
const page = ref('Today')
const client = ref('')
const selectedDay = ref(day())
const modal = ref('')
const form = ref({})
const error = ref('')
const notice = ref('')
const busy = ref(false)
const locked = ref(false)
const onboardingInvite = ref(null)

const activeClients = computed(() => desk.value.clients.filter(c => !desk.value.archived.includes(c)))
const openRequests = computed(() => desk.value.requests.filter(r => !r.done))
const upcoming = computed(() => desk.value.meetings
  .filter(m => !m.canceled && new Date(m.when) >= new Date())
  .sort((a, b) => a.when.localeCompare(b.when)))
const booking = computed(() => providerUrl(desk.value.bookingUrl))
const blocker = m => openRequests.value.find(r => r.id === m.dependency)?.title

// The server is the source of truth: each change is one API call, then a reload.
async function refresh() {
  try {
    desk.value = await $fetch('/api/workspace')
  } catch (e) {
    if (e.statusCode === 403) locked.value = true
    else notice.value = 'Could not load the workspace. Check your connection and try again.'
  }
}

async function act(method, url, body, message = 'Changes saved') {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  try {
    const result = await $fetch(url, { method, body })
    modal.value = ''
    notice.value = message
    await refresh()
    return result || true
  } catch (e) {
    if (e.statusCode === 403) { locked.value = true; return false }
    error.value = e.data?.statusMessage || 'Could not save. Check your connection and try again.'
    if (!modal.value) notice.value = error.value
    return false
  } finally {
    busy.value = false
  }
}

function navigate(p) {
  page.value = p
  client.value = ''
  notice.value = ''
}

function show(type, data = {}) {
  error.value = ''
  form.value = {
    client: client.value || activeClients.value[0] || '',
    owner: 'Client',
    date: type === 'Ask client to book a time' ? '' : page.value === 'Calendar' ? selectedDay.value : day(),
    follow: '', reason: '', when: day(1) + 'T11:00',
    ...(type === 'Add client' ? { contact: {}, deal: { currency: 'INR' }, paymentPreset: '', invite: false } : {}),
    ...data,
  }
  modal.value = type
}

const archiveClient = (name, archive) => act('PATCH', '/api/clients', { name, archived: archive }, name + (archive ? ' archived' : ' restored'))

async function renameClient(name, newName) {
  if (await act('PATCH', '/api/clients', { name, newName }, 'Renamed to ' + newName.trim())) client.value = newName.trim().replace(/\s+/g, ' ')
}

const resolveRequest = (f, follow = false) =>
  act('PATCH', '/api/requests/' + f.id, follow ? { action: 'follow', follow: f.nextFollow || '' } : { action: 'complete' })

const cancelMeeting = f => act('PATCH', '/api/meetings/' + f.id, { action: 'cancel', reason: f.reason })

async function save() {
  const f = form.value
  if (modal.value === 'Booking settings') {
    const url = providerUrl(f.url)
    if (!url) { error.value = 'Enter a full HTTPS Cal.com or Calendly scheduling link.'; return }
    return act('PUT', '/api/settings', { bookingUrl: url })
  }
  if (modal.value === 'Rename client') {
    const name = (f.title || '').trim()
    if (!name || name === f.oldName) { modal.value = ''; return }
    return renameClient(f.oldName, name)
  }
  if (modal.value === 'Add client') {
    const name = (f.title || '').trim().replace(/\s+/g, ' ')
    if (!name) { error.value = 'Enter a client name.'; return }
    const payments = splitPayments(f.paymentPreset, toMinor(f.deal.fee), f.deal.end).map(({ onAccept, ...payment }) => ({
      ...payment,
      due: onAccept ? f.deal.start : payment.due,
      milestone: onAccept ? 'Upfront' : payment.milestone,
    }))
    const result = await act('POST', '/api/clients', {
      name, contact: f.contact, deal: f.deal, payments, invite: f.invite,
    }, f.invite ? name + ' added. The invitation is ready under Portal access.' : name + ' added')
    if (result) {
      onboardingInvite.value = result.invitation
        ? { client: result.name, recipient: f.contact.email.trim().toLowerCase(), ...result.invitation }
        : null
      page.value = 'Clients'
      client.value = result.name
    }
    return
  }
  if (!f.client) { error.value = 'Add a client first, then try again.'; return }
  if (modal.value === 'New request' || modal.value === 'Ask client to book a time') {
    if (!f.title?.trim()) { error.value = 'Enter a request title.'; return }
    const isBooking = modal.value === 'Ask client to book a time'
    return act('POST', '/api/requests', {
      client: f.client, title: f.title, owner: isBooking ? 'Client' : f.owner, date: f.date, follow: f.follow,
      booking: isBooking, reminderEmail: f.reminderEmail || '',
    })
  }
  if (modal.value === 'Edit request')
    return act('PATCH', '/api/requests/' + f.id, { action: 'edit', title: f.title, date: f.date, follow: f.follow }, 'Request updated')
  if (modal.value === 'New payment')
    return act('POST', '/api/payments', { client: f.client, label: f.title, amount: f.amount, due: f.paymentDate, milestone: f.milestone }, 'Payment added')
  if (!f.title?.trim() || !(new Date(f.when) > new Date())) { error.value = 'Enter a title and a future meeting time.'; return }
  const when = new Date(f.when).toISOString()
  if (modal.value === 'Reschedule meeting')
    return act('PATCH', '/api/meetings/' + f.id, { action: 'reschedule', when, dependency: f.dependency || '', actor: f.actor, reason: f.reason })
  return act('POST', '/api/meetings', { client: f.client, title: f.title, when, dependency: f.dependency || '', requestId: f.requestId || '' })
}

async function downloadFile(file) {
  try {
    const response = await fetch('/api/attachment?id=' + encodeURIComponent(file.id))
    if (!response.ok) throw new Error()
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    error.value = notice.value = 'Could not download the attachment.'
  }
}

export function useDesk() {
  return {
    desk, page, client, selectedDay, modal, form, error, notice, busy, locked, onboardingInvite,
    activeClients, openRequests, upcoming, booking, blocker,
    refresh, act, navigate, show, save, archiveClient, renameClient, resolveRequest, cancelMeeting, downloadFile,
  }
}
