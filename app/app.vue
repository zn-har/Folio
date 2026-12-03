<script setup>
import { day as formatDay, formatDate, formatMoney } from '#shared/desk.js'
import { todayAgenda } from '#shared/today.js'
const { desk, page, client, selectedDay, notice, locked, booking, openRequests, activeClients, upcoming, refresh, navigate, show, archiveClient, modal, busy } = useDesk()
const now = ref(new Date())
const agenda = computed(() => todayAgenda(desk.value, now.value))
const weeklyAmounts = computed(() => [...agenda.value.totals].map(([currency, sum]) => formatMoney(sum, currency)).join(' + '))
let clock
const portalClient = ref(''), setupNeeded = ref(false), inviteToken = ref(''), resetToken = ref(''), canReset = ref(false), inviteEmail = ref(''), turnstileKey = ref(''), proposalToken = ref(''), loading = ref(true)
const portalPreview = ref(false)
const navigation = ['Today', 'Calendar', 'Clients', 'Proposals', 'Requests', 'Meetings', 'Payments']
const account = ref(null)
const counts = computed(() => ({
  Payments: (desk.value.payments || []).filter(p => !p.paidOn && p.due && p.due < formatDay()).length,
  Today: agenda.value.needs.length,
  Clients: activeClients.value.length,
  Proposals: (desk.value.proposals || []).filter(p => p.status === 'sent').length,
  Requests: openRequests.value.length,
  Meetings: upcoming.value.length,
}))
const newMenu = ref(null), moreMenu = ref(null)

// Client detail header: where the project stands, in one line.
const viewingClient = computed(() => page.value === 'Clients' && !!client.value && desk.value.clients.includes(client.value))
const clientArchived = computed(() => (desk.value.archived || []).includes(client.value))
const clientLine = computed(() => {
  if (!viewingClient.value) return ''
  const s = clientSummary(desk.value, client.value)
  const parts = []
  if (clientArchived.value) parts.push('Archived')
  if (s.deadline) parts.push('Ends ' + formatDate(s.deadline.end) + ' · ' + s.deadline.status)
  if (s.outstanding) parts.push(formatMoney(s.outstanding, s.currency) + ' outstanding')
  else if (s.total) parts.push('Paid in full')
  return parts.join(' · ')
})
function clientAction(action) {
  moreMenu.value.open = false
  if (action === 'rename') show('Rename client', { title: client.value, oldName: client.value })
  else archiveClient(client.value, !clientArchived.value)
}
// label is what the menu shows; dialog is the dialog it opens.
const creation = [
  { label: 'Request', dialog: 'New request', icon: 'Requests' },
  { label: 'Meeting', dialog: 'Add meeting manually', icon: 'Meetings' },
  { label: 'Proposal or quote', dialog: 'New proposal', icon: 'Proposals' },
  { label: 'Client', dialog: 'Add client', icon: 'Clients' },
  { label: 'Payment', dialog: 'New payment', icon: 'payment' },
]
function createItem(dialog) {
  newMenu.value.open = false
  show(dialog)
}

async function logout() {
  try { await $fetch('/api/auth', { method: 'POST', body: { action: 'logout' } }) } finally { location.reload() }
}

// Pick up changes made by clients or booking webhooks when the tab regains focus.
function onFocus() {
  now.value = new Date()
  if (!locked.value && !portalClient.value && !proposalToken.value && !modal.value && !busy.value) refresh()
}

onMounted(async () => {
  clock = setInterval(() => { now.value = new Date() }, 60000)
  const hash = new URLSearchParams(location.hash.slice(1))
  inviteToken.value = hash.get('invite') || ''
  resetToken.value = hash.get('reset') || ''
  inviteEmail.value = hash.get('email') || ''
  // A proposal link is public: show it whether or not anyone is signed in.
  proposalToken.value = hash.get('proposal') || ''
  if (proposalToken.value) { loading.value = false; return }
  try {
    const auth = await $fetch('/api/auth')
    setupNeeded.value = auth.setup
    canReset.value = !!auth.canReset
    turnstileKey.value = auth.turnstileSiteKey || ''
    account.value = auth.user
    if (inviteToken.value || resetToken.value || !auth.user) locked.value = true
    else {
      const match = location.pathname.match(/^\/([^/]+)\/?$/)
      const requested = match ? decodeURIComponent(match[1]) : ''
      if (auth.user.role === 'client') portalClient.value = requested || auth.user.client
      else if (requested) {
        portalClient.value = requested
        portalPreview.value = true
      } else {
        await refresh()
        const google = hash.get('google')
        if (google) {
          notice.value = { connected: 'Google Calendar connected. Set your available hours so clients can book.',
            denied: 'Google Calendar was not connected.', expired: 'That Google sign-in expired. Please try again.',
            failed: 'Could not connect Google Calendar. Please try again.' }[google] || ''
          if (google === 'connected') show('Availability')
          history.replaceState(null, '', location.pathname)
        }
      }
    }
  } catch {
    locked.value = true
  } finally {
    loading.value = false
  }
  window.addEventListener('focus', onFocus)
})
onBeforeUnmount(() => {
  clearInterval(clock)
  window.removeEventListener('focus', onFocus)
})
</script>

<template>
  <main v-if="loading" class="auth"><div class="brand">Folio<span>.</span></div><p class="loading">Opening Folio…</p></main>
  <ProposalView v-else-if="proposalToken" :token="proposalToken" />
  <ClientPortal v-else-if="portalClient" :client="portalClient" :preview="portalPreview" @logout="logout" />
  <AccountLogin v-else-if="locked" :setup-needed="setupNeeded" :token="inviteToken" :reset-token="resetToken" :can-reset="canReset" :email="inviteEmail" :turnstile-key="turnstileKey" />
  <div v-else class="shell">
    <aside class="rail">
      <div class="brand">Folio<span>.</span></div>
      <nav aria-label="Workspace">
        <button v-for="p in navigation" :key="p" class="navitem" :class="{ active: page === p }" :aria-current="page === p ? 'page' : undefined" @click="navigate(p)">
          <DeskIcon :name="p" :size="18" /><span>{{ p }}</span>
          <span v-if="counts[p]" class="count">{{ counts[p] }}</span>
        </button>
      </nav>
      <div class="rail-foot">
        <button class="navitem" aria-label="Profile settings" @click="show('Profile settings', { account, booking })"><DeskIcon name="profile" :size="18" /><span class="label-long">Profile settings</span></button>
        <button class="navitem" aria-label="Availability" @click="show('Availability')"><DeskIcon name="Calendar" :size="18" /><span class="label-long">Availability</span></button>
        <button class="navitem" :aria-label="'Booking settings'" @click="show('Booking settings', { url: booking })"><DeskIcon name="settings" :size="18" /><span class="label-long">Booking settings</span></button>
        <button class="navitem" aria-label="Sign out" @click="logout"><DeskIcon name="logout" :size="18" /><span class="label-long">Sign out</span></button>
      </div>
    </aside>
    <main class="workspace">
      <header class="mast">
        <div class="mast-title">
          <button v-if="viewingClient" class="link crumb" @click="client = ''"><DeskIcon name="back" :size="14" />Clients</button>
          <h1>{{ client || page }}</h1>
          <p v-if="viewingClient && clientLine" class="mast-meta">{{ clientLine }}</p>
          <p v-if="page === 'Today'" class="mast-meta">
            {{ formatDate(now) }} · <b>{{ agenda.needs.length }} {{ agenda.needs.length === 1 ? 'thing needs' : 'things need' }} you</b> · {{ weeklyAmounts ? weeklyAmounts + ' due this week' : 'No payments due this week' }}
          </p>
        </div>
        <div class="mast-actions">
        <template v-if="viewingClient">
          <a class="link" :href="'/' + encodeURIComponent(client)">Preview portal</a>
          <details ref="moreMenu" class="new-menu more-menu" @keydown.esc="moreMenu.open = false" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (moreMenu.open = false)">
            <summary class="outline" aria-label="More client actions"><DeskIcon name="more" :size="18" /></summary>
            <div class="menu">
              <button @click="clientAction('rename')">Rename client</button>
              <button class="danger" @click="clientAction('archive')">{{ clientArchived ? 'Restore client' : 'Archive client' }}</button>
            </div>
          </details>
        </template>
        <details ref="newMenu" class="new-menu" @keydown.esc="newMenu.open = false" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (newMenu.open = false)">
          <summary class="primary"><DeskIcon name="plus" :size="14" />New</summary>
          <div class="menu">
            <button v-for="item in creation" :key="item.dialog" @click="createItem(item.dialog)"><DeskIcon :name="item.icon" :size="18" />{{ item.label }}</button>
          </div>
        </details>
        </div>
      </header>
      <div v-if="notice" role="status" class="notice">{{ notice }} <button aria-label="Dismiss" @click="notice = ''"><DeskIcon name="close" :size="16" /></button></div>
      <div class="page" :class="{ fill: page === 'Today' }">
        <TodayPage v-if="page === 'Today'" :agenda="agenda" />
        <TaskCalendar v-else-if="page === 'Calendar'" v-model="selectedDay" :requests="openRequests" @details="show('Request details', $event)" />
        <ClientsPage v-else-if="page === 'Clients'" v-model="client" @show="show" />
        <ProposalsPage v-else-if="page === 'Proposals'" />
        <RequestsPage v-else-if="page === 'Requests'" />
        <PaymentsPage v-else-if="page === 'Payments'" />
        <MeetingsPage v-else />
      </div>
    </main>
  </div>
  <DeskDialogs />
  <ProposalDialogs v-if="!proposalToken" />
  <AvailabilityDialog v-if="!proposalToken" />
</template>
