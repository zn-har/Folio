<script setup>
import { formatDate, formatMoney } from '#shared/desk.js'
import { todayAgenda } from '#shared/today.js'
const { desk, page, client, selectedDay, notice, locked, booking, openRequests, activeClients, upcoming, refresh, navigate, show, archiveClient, renameClient, modal, busy } = useDesk()
const now = ref(new Date())
const agenda = computed(() => todayAgenda(desk.value, now.value))
const weeklyAmounts = computed(() => [...agenda.value.totals].map(([currency, sum]) => formatMoney(sum, currency)).join(' + '))
let clock
const portalClient = ref(''), setupNeeded = ref(false), inviteToken = ref(''), inviteEmail = ref(''), proposalToken = ref(''), loading = ref(true)
const portalPreview = ref(false)
const navigation = ['Today', 'Calendar', 'Clients', 'Proposals', 'Requests', 'Meetings']
const counts = computed(() => ({
  Today: agenda.value.needs.length,
  Clients: activeClients.value.length,
  Proposals: (desk.value.proposals || []).filter(p => p.status === 'sent').length,
  Requests: openRequests.value.length,
  Meetings: upcoming.value.length,
}))
const newMenu = ref(null)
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
  inviteEmail.value = hash.get('email') || ''
  // A proposal link is public: show it whether or not anyone is signed in.
  proposalToken.value = hash.get('proposal') || ''
  if (proposalToken.value) { loading.value = false; return }
  try {
    const auth = await $fetch('/api/auth')
    setupNeeded.value = auth.setup
    if (inviteToken.value || !auth.user) locked.value = true
    else {
      const match = location.pathname.match(/^\/([^/]+)\/?$/)
      const requested = match ? decodeURIComponent(match[1]) : ''
      if (auth.user.role === 'client') portalClient.value = requested || auth.user.client
      else if (requested) {
        portalClient.value = requested
        portalPreview.value = true
      } else await refresh()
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
  <AccountLogin v-else-if="locked" :setup-needed="setupNeeded" :token="inviteToken" :email="inviteEmail" />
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
        <button class="navitem" :aria-label="'Booking settings'" @click="show('Booking settings', { url: booking })"><DeskIcon name="settings" :size="18" /><span class="label-long">Booking settings</span></button>
        <button class="navitem" aria-label="Sign out" @click="logout"><DeskIcon name="logout" :size="18" /><span class="label-long">Sign out</span></button>
      </div>
    </aside>
    <main class="workspace">
      <header class="mast">
        <div class="mast-title">
          <h1>{{ client || page }}</h1>
          <p v-if="page === 'Today'" class="mast-meta">
            {{ formatDate(now) }} · <b>{{ agenda.needs.length }} {{ agenda.needs.length === 1 ? 'thing needs' : 'things need' }} you</b> · {{ weeklyAmounts ? weeklyAmounts + ' due this week' : 'No payments due this week' }}
          </p>
        </div>
        <details ref="newMenu" class="new-menu" @keydown.esc="newMenu.open = false" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (newMenu.open = false)">
          <summary class="primary"><DeskIcon name="plus" :size="14" />New</summary>
          <div class="menu">
            <button v-for="item in creation" :key="item.dialog" @click="createItem(item.dialog)"><DeskIcon :name="item.icon" :size="18" />{{ item.label }}</button>
          </div>
        </details>
      </header>
      <div v-if="notice" role="status" class="notice">{{ notice }} <button aria-label="Dismiss" @click="notice = ''"><DeskIcon name="close" :size="16" /></button></div>
      <div class="page">
        <TodayPage v-if="page === 'Today'" :agenda="agenda" />
        <TaskCalendar v-else-if="page === 'Calendar'" v-model="selectedDay" :requests="openRequests" @details="show('Request details', $event)" />
        <ClientsPage v-else-if="page === 'Clients'" v-model="client" @show="show" @archive="archiveClient" @rename="renameClient" />
        <ProposalsPage v-else-if="page === 'Proposals'" />
        <RequestsPage v-else-if="page === 'Requests'" />
        <MeetingsPage v-else />
      </div>
    </main>
  </div>
  <DeskDialogs />
  <ProposalDialogs v-if="!proposalToken" />
</template>
