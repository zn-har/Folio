<script setup>
import { day, requestDue, formatDate, formatWhen, formatMoney, statusLabel } from '#shared/desk.js'

const selected = defineModel({ type: String, default: '' })
const emit = defineEmits(['show'])
const { desk, busy, act, onboardingInvite } = useDesk()

const query = ref('')
const sort = ref('attention')
const showArchived = ref(false)
const showCompleted = ref(false)
const requestView = ref('List')
const historyLimit = ref(15)
const inviteEmail = ref('')
const inviteRecipient = ref('')
const invite = ref('')
const inviteError = ref('')
const inviting = ref(false)
const copied = ref(false), canEmail = ref(false), emailed = ref(false)

const today = () => day()
const archived = computed(() => new Set(desk.value.archived || []))
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

function ago(iso) {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour')
  const days = Math.round(hours / 24)
  return Math.abs(days) < 30 ? relative.format(days, 'day') : formatDate(iso)
}

// One pass over the workspace builds a summary for every client.
const summaries = computed(() => {
  const now = new Date(), t = today()
  const map = new Map(desk.value.clients.map(name => [name, {
    name, currency: desk.value.deals[name].currency, end: desk.value.deals[name].end,
    outstanding: desk.value.deals[name].fee || 0, open: 0, mine: 0, overdue: 0, completed: 0, nextMeeting: null, lastActivity: null, archived: archived.value.has(name),
  }]))
  for (const p of desk.value.payments) {
    const s = map.get(p.client)
    if (desk.value.deals[p.client].fee == null) s.outstanding += p.amount
    if (p.paidOn) s.outstanding -= p.amount
    else if (p.due && p.due < t) { s.overdue++; s.mine++ }
  }
  for (const s of map.values()) s.outstanding = Math.max(0, s.outstanding)
  for (const r of desk.value.requests) {
    const s = map.get(r.client); if (!s) continue
    if (r.done) s.completed++
    else {
      s.open++
      if (r.date && r.date < t) s.overdue++
      if (r.owner === 'You' || r.status === 'submitted' || (r.follow && r.follow <= t)) s.mine++
    }
  }
  for (const m of desk.value.meetings) {
    const s = map.get(m.client); if (!s || m.canceled || new Date(m.when) < now) continue
    if (!s.nextMeeting || m.when < s.nextMeeting) s.nextMeeting = m.when
  }
  for (const h of desk.value.history) {
    const s = map.get(h.client); if (!s) continue
    if (!s.lastActivity || h.time > s.lastActivity) s.lastActivity = h.time
  }
  return map
})

const archivedCount = computed(() => [...summaries.value.values()].filter(s => s.archived).length)

const list = computed(() => {
  const q = query.value.trim().toLowerCase()
  const rows = [...summaries.value.values()]
    .filter(s => s.archived === showArchived.value && (!q || s.name.toLowerCase().includes(q)))
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  if (sort.value === 'money') return rows.sort((a, b) =>
    Number(b.outstanding > 0) - Number(a.outstanding > 0) || a.currency.localeCompare(b.currency) || b.outstanding - a.outstanding || byName(a, b))
  if (sort.value === 'name') return rows.sort(byName)
  if (sort.value === 'recent') return rows.sort((a, b) => (b.lastActivity || '').localeCompare(a.lastActivity || '') || byName(a, b))
  return rows.sort((a, b) => b.overdue - a.overdue || b.open - a.open || byName(a, b))
})

// Detail view
const current = computed(() => summaries.value.get(selected.value))
const requests = computed(() => desk.value.requests.filter(r => r.client === selected.value))
const openRequests = computed(() => requests.value.filter(r => !r.done)
  .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')))
const completedRequests = computed(() => requests.value.filter(r => r.done))
const meetings = computed(() => {
  const now = new Date()
  const all = desk.value.meetings.filter(m => m.client === selected.value)
  return {
    upcoming: all.filter(m => !m.canceled && new Date(m.when) >= now).sort((a, b) => a.when.localeCompare(b.when)),
    past: all.filter(m => m.canceled || new Date(m.when) < now).sort((a, b) => b.when.localeCompare(a.when)),
  }
})
const history = computed(() => desk.value.history.filter(h => h.client === selected.value))

// Overview: who holds the ball, money and the deadline.
const money = computed(() => clientSummary(desk.value, selected.value))
const fmt = minor => formatMoney(minor, money.value.currency)
const needsYou = r => signifier(r) !== 'waiting'
const isLate = r => !!r.date && r.date < today()
const groups = computed(() => [
  { key: 'you', label: 'Needs you', rows: openRequests.value.filter(needsYou) },
  { key: 'client', label: 'Waiting on client', rows: openRequests.value.filter(r => !needsYou(r)) },
])
const figure = rows => ({ count: rows.length, late: rows.filter(isLate).length })
const yours = computed(() => figure(groups.value[0].rows))
const theirs = computed(() => figure(groups.value[1].rows))
function requestLine(r) {
  // "Requested" and "Agreed" are already said by the due-date column.
  return [!['requested', 'agreed'].includes(r.status) && statusLabel[r.status], r.follow && 'Follow up ' + formatDate(r.follow)].filter(Boolean).join(' · ')
}

// At most one suggested next step, and only when something is genuinely missing.
const nudge = computed(() => {
  if (current.value?.archived) return null
  const m = money.value
  if (m.total && !m.payments.length) return { text: 'No payment plan yet. ' + fmt(m.total) + " isn't scheduled.", action: 'Set up payment plan', plan: true }
  if (m.unscheduled > 0) return { text: fmt(m.unscheduled) + ' of the fee has no planned payment.', action: 'Review payment plan', plan: true }
  if (m.deal.fee == null && !m.deal.end && !m.payments.length) return { text: 'No fee or deadline set for this project.', action: 'Set fee and timeline', plan: true }
  if (openRequests.value.length && !meetings.value.upcoming.length) return { text: 'No meeting booked.', action: 'Add meeting', meeting: true }
  return null
})
const planSection = ref(null)
function followNudge(n) {
  if (n.meeting) return emit('show', 'Add meeting manually', { client: selected.value })
  planSection.value?.$el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

const showPast = ref(false)
const inviteOpen = ref(false)

watch(selected, () => {
  requestView.value = 'List'
  invite.value = ''; inviteEmail.value = ''; inviteRecipient.value = ''; inviteError.value = ''
  showCompleted.value = false; historyLimit.value = 15; showPast.value = false; inviteOpen.value = false
  if (onboardingInvite.value?.client === selected.value) {
    setInvite(onboardingInvite.value)
    onboardingInvite.value = null
  }
}, { immediate: true })

function setInvite(result, recipient = result.recipient) {
  canEmail.value = result.canEmail
  inviteRecipient.value = recipient
  emailed.value = false
  inviteOpen.value = false
  invite.value = location.origin + location.pathname + '#invite=' + result.token
}

function openInvite() {
  inviteEmail.value = desk.value.contacts[selected.value]?.email || ''
  inviteOpen.value = true
}

async function share() {
  const name = selected.value
  const recipient = inviteEmail.value.trim().toLowerCase()
  inviteError.value = ''; inviting.value = true
  try {
    const result = await $fetch('/api/invite', { method: 'POST', body: { client: name, email: recipient } })
    if (selected.value !== name) return
    setInvite(result, recipient)
  } catch (e) {
    inviteError.value = e.data?.statusMessage || 'Could not create the invitation. Check the email and try again.'
  } finally { inviting.value = false }
}

async function emailInvite() {
  if (inviting.value || emailed.value || !inviteRecipient.value) return
  if (!confirm(`Send the Photon Labs welcome email for ${selected.value} to ${inviteRecipient.value}?`)) return
  const link = invite.value
  inviting.value = true
  inviteError.value = ''
  try {
    const token = new URLSearchParams(new URL(link).hash.slice(1)).get('invite')
    await $fetch('/api/invite/email', { method: 'POST', body: { token } })
    if (invite.value === link) emailed.value = true
  } catch (e) {
    if (invite.value === link) inviteError.value = e.data?.statusMessage || 'Could not email this invitation.'
  }
  finally { inviting.value = false }
}

async function removeAccess() {
  if (!confirm('Remove all portal accounts and invitations for ' + selected.value + ' and sign them out?')) return
  if (await act('PATCH', '/api/clients', { name: selected.value, removeAccess: true }, 'Portal access removed')) invite.value = ''
}

async function copyInvite() {
  try { await navigator.clipboard.writeText(invite.value); copied.value = true; setTimeout(() => copied.value = false, 2000) }
  catch { inviteError.value = 'Select the link and copy it manually.' }
}

// A client row's mark: something there needs you, you are only waiting on them, or nothing is open.
const clientSig = s => s.mine || s.overdue ? 'task' : s.open ? 'waiting' : 'done'
</script>

<template>
  <section class="clients">
    <!-- List -->
    <template v-if="!selected">
      <div class="filters">
        <label class="search">
          <span class="sr">Search clients</span>
          <DeskIcon name="search" :size="16" />
          <input v-model="query" type="search" placeholder="Search clients" autocomplete="off">
        </label>
        <label class="sort">
          <span class="sr">Sort clients</span>
          <select v-model="sort">
            <option value="attention">Needs attention</option>
            <option value="recent">Recent activity</option>
            <option value="name">Name</option>
            <option value="money">Most money outstanding</option>
          </select>
        </label>
        <div v-if="archivedCount || showArchived" class="tabs" role="group" aria-label="Which clients">
          <button :class="{ selected: !showArchived }" :aria-pressed="!showArchived" @click="showArchived = false">Active</button>
          <button :class="{ selected: showArchived }" :aria-pressed="showArchived" @click="showArchived = true">Archived <span class="num">{{ archivedCount }}</span></button>
        </div>
      </div>

      <p v-if="sort === 'money' && new Set(list.filter(s => s.outstanding).map(s => s.currency)).size > 1" class="hint">Balances are ranked within each currency.</p>
      <ul v-if="list.length" class="client-list" aria-label="Clients">
        <li v-for="s in list" :key="s.name">
          <button type="button" class="client-row" @click="selected = s.name">
            <span class="sig client-icon" :data-sig="clientSig(s)">
              <DeskIcon :name="clientSig(s)" :size="18" />
              <span class="sr">{{ signifierLabels[clientSig(s)] }}:</span>
            </span>
            <span class="client-main">
              <strong>{{ s.name }}</strong>
              <span class="client-meta">
                <span>{{ s.open ? s.open + ' open' : 'No open requests' }}</span>
                <span v-if="s.end">Ends {{ formatDate(s.end) }}</span>
                <span v-if="s.nextMeeting">Meeting {{ formatWhen(s.nextMeeting) }}</span>
              </span>
            </span>
            <span class="client-balance">
              <strong>{{ formatMoney(s.outstanding, s.currency) }}</strong>
              <small>Outstanding</small>
            </span>
            <span class="client-status" :class="{ 'client-overdue': s.overdue }">
              {{ s.overdue ? s.overdue + ' overdue' : s.lastActivity ? 'Active ' + ago(s.lastActivity) : 'No activity yet' }}
            </span>
            <DeskIcon name="back" :size="16" class="client-arrow" />
          </button>
        </li>
      </ul>

      <div v-else class="empty client-empty">
        <template v-if="!desk.clients.length">
          <p><strong>No clients yet.</strong> Add your first client to start tracking requests, payments and meetings.</p>
          <button class="primary" @click="emit('show', 'Add client')">Add client</button>
        </template>
        <p v-else-if="query.trim()">No {{ showArchived ? 'archived ' : '' }}clients match “{{ query.trim() }}”.
          <button class="link" @click="query = ''">Clear search</button></p>
        <p v-else-if="showArchived">No archived clients.</p>
        <p v-else>All clients are archived. <button class="link" @click="showArchived = true">Show archived</button></p>
      </div>
    </template>

    <!-- Client no longer exists (e.g. workspace reloaded) -->
    <div v-else-if="!current" class="empty">
      <p>This client could not be found. It may have been removed.</p>
      <button class="outline" @click="selected = ''">Back to all clients</button>
    </div>

    <!-- Detail -->
    <template v-else>
      <p v-if="current.archived" class="banner">This client is archived. Their history is kept, and you can restore them at any time.</p>

      <dl class="overview">
        <div :class="{ alert: yours.late }">
          <dt>Waiting on you</dt>
          <dd>{{ yours.count }}</dd>
          <small>{{ yours.late ? yours.late + ' overdue' : yours.count ? 'On time' : 'Nothing to do' }}</small>
        </div>
        <div :class="{ alert: theirs.late }">
          <dt>Waiting on client</dt>
          <dd>{{ theirs.count }}</dd>
          <small>{{ theirs.late ? theirs.late + ' overdue' : theirs.count ? 'On time' : 'Nothing pending' }}</small>
        </div>
        <div :class="{ alert: money.overduePayments }">
          <dt>Received</dt>
          <dd>{{ fmt(money.received) }}</dd>
          <small>{{ money.total ? 'of ' + fmt(money.total) : 'No fee set' }}{{ money.overduePayments ? ' · ' + money.overduePayments + ' overdue' : '' }}</small>
          <span v-if="money.total" class="meter" role="img" :aria-label="Math.round(money.received / money.total * 100) + '% received'"><span :style="{ width: Math.min(100, money.received / money.total * 100) + '%' }" /></span>
        </div>
        <div :class="{ alert: money.deadline?.late }">
          <dt>Deadline</dt>
          <dd>{{ money.deadline ? formatDate(money.deadline.end) : '—' }}</dd>
          <small>{{ money.deadline ? money.deadline.status : 'No end date' }}</small>
          <span v-if="money.deadline?.progress != null" class="meter" role="img" :aria-label="Math.round(money.deadline.progress) + '% of the time used'"><span :class="{ late: money.deadline.late }" :style="{ width: money.deadline.progress + '%' }" /></span>
        </div>
      </dl>

      <p v-if="nudge" class="nudge">{{ nudge.text }} <button class="link" @click="followNudge(nudge)">{{ nudge.action }}</button></p>

      <div class="detail">
        <div class="main-col">
          <div class="request-heading loghead">
            <h2>{{ requestView === 'List' ? 'Open requests' : 'Request timeline' }}</h2>
            <div class="segmented" role="group" aria-label="Request view">
              <button v-for="view in ['List', 'Gantt']" :key="view" :aria-pressed="requestView === view" @click="requestView = view">{{ view }}</button>
            </div>
          </div>
          <ClientGantt v-if="requestView === 'Gantt'" :requests="requests" @open="emit('show', 'Request details', $event)" />
          <template v-else>
            <template v-for="g in groups" :key="g.key">
              <template v-if="g.rows.length">
                <h3 class="group">{{ g.label }} <span>{{ g.rows.length }}</span></h3>
                <DeskRow v-for="r in g.rows" :key="r.id" :sig="signifier(r)" :title="r.title" :subtitle="requestLine(r)"
                  :status="requestDue(r)" :urgent="isLate(r)" @click="emit('show', 'Request details', r)" />
              </template>
            </template>
            <p v-if="!openRequests.length" class="empty">No open requests.</p>
            <button v-if="completedRequests.length" class="link toggle-done" :aria-expanded="showCompleted" @click="showCompleted = !showCompleted">
              {{ showCompleted ? 'Hide' : 'Show' }} {{ completedRequests.length }} completed
            </button>
            <template v-if="showCompleted">
              <DeskRow v-for="r in completedRequests" :key="r.id" sig="done" :title="r.title" :subtitle="r.client"
                status="Completed" @click="emit('show', 'Request details', r)" />
            </template>
          </template>

          <div class="loghead block"><h2>Meetings</h2><span class="count">{{ meetings.upcoming.length }} upcoming</span></div>
          <DeskRow v-for="m in meetings.upcoming" :key="m.id" :sig="signifier(m)" :title="m.title" subtitle="Upcoming"
            :status="formatWhen(m.when)" @click="emit('show', 'Meeting details', m)" />
          <p v-if="!meetings.upcoming.length" class="empty">No meetings booked.</p>
          <button v-if="meetings.past.length" class="link toggle-done" :aria-expanded="showPast" @click="showPast = !showPast">
            {{ showPast ? 'Hide' : 'Show' }} {{ meetings.past.length }} past
          </button>
          <template v-if="showPast">
            <DeskRow v-for="m in meetings.past" :key="m.id" :sig="signifier(m)" :title="m.title" :subtitle="m.canceled ? 'Canceled' : 'Past'"
              :status="formatWhen(m.when)" @click="emit('show', 'Meeting details', m)" />
          </template>

          <ClientMoney ref="planSection" :key="selected" :client="selected" class="block" />
        </div>

        <div class="side-col">
          <ClientDetails :key="selected" :client="selected" />

          <section class="portal-access">
            <div class="loghead"><h2>Portal access</h2></div>
            <p class="none">The client signs in to agree dates, send work and book meetings.</p>
            <template v-if="!current.archived">
              <form v-if="inviteOpen" class="inviteform" @submit.prevent="share">
                <label>Client's email<input v-model="inviteEmail" type="email" required placeholder="client@example.com" autofocus></label>
                <div class="row-btns">
                  <button class="outline" :disabled="inviting">{{ inviting ? 'Creating…' : 'Create invitation' }}</button>
                  <button type="button" class="link" @click="inviteOpen = false">Cancel</button>
                </div>
              </form>
              <button v-else-if="!invite" class="outline invite-open" @click="openInvite">Invite client to portal</button>
            </template>
            <div v-if="invite" class="invite-link">
              <label>Invitation link · expires in 7 days
                <input readonly :value="invite" @focus="$event.target.select()">
              </label>
              <div class="row-btns">
                <button class="outline" @click="copyInvite">{{ copied ? 'Copied' : 'Copy link' }}</button>
                <button v-if="canEmail" class="outline" :disabled="inviting || emailed" @click="emailInvite">{{ emailed ? 'Invite emailed' : 'Email this invite' }}</button>
              </div>
            </div>
            <p v-if="inviteError" role="alert" class="urgent">{{ inviteError }}</p>
            <button class="link danger" :disabled="busy" @click="removeAccess">Remove portal access</button>
          </section>

          <section class="client-activity">
            <div class="loghead"><h2>Activity</h2><span class="count">{{ history.length }}</span></div>
            <p v-if="!history.length" class="empty">New activity for this client will appear here.</p>
            <ol class="activity">
              <li v-for="h in history.slice(0, historyLimit)" :key="h.id">
                <span>{{ h.message }}</span><time :title="formatWhen(h.time)">{{ ago(h.time) }}</time>
              </li>
            </ol>
            <button v-if="history.length > historyLimit" class="link" @click="historyLimit += 30">
              Show older activity ({{ history.length - historyLimit }} more)
            </button>
          </section>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.filters { display:flex; flex-wrap:wrap; gap:var(--s-2); align-items:center; padding:var(--s-3); border:1px solid var(--line); border-radius:var(--r-lg); background:var(--rail) }
.search { position:relative; flex:1 1 16rem; display:block }
.search svg { position:absolute; left:10px; top:50%; transform:translateY(-50%); color:var(--faint); pointer-events:none }
.clients .search input[type=search] { padding-left:34px }
.sort { display:block; width:13rem }
.hint { margin:var(--s-2) 0; font-size:var(--t-sm); color:var(--muted) }
.client-list { list-style:none; margin:var(--s-3) 0 0; padding:0; border:1px solid var(--line); border-radius:var(--r-lg) }
.client-list li + li { border-top:1px solid var(--line) }
.client-row { display:grid; width:100%; grid-template-columns:34px minmax(0,1fr) minmax(7rem,auto) minmax(6rem,auto) 16px; grid-template-areas:"icon name balance status arrow"; align-items:center; gap:var(--s-3); padding:var(--s-3) var(--s-4); text-align:left }
.client-row:hover { background:var(--hover) }
.client-row:focus-visible { outline-offset:-2px }
.client-icon { grid-area:icon; width:34px; height:34px; border-radius:var(--r); background:var(--marker-soft) }
.client-main { grid-area:name; min-width:0; overflow-wrap:anywhere }
.client-main strong, .client-balance strong, .client-balance small { display:block }
.client-main strong { font-weight:700 }
.client-meta { display:flex; flex-wrap:wrap; gap:2px var(--s-3); margin-top:4px; color:var(--muted); font-size:var(--t-sm) }
.client-balance { grid-area:balance; text-align:right; font-variant-numeric:tabular-nums }
.client-balance small, .client-status { color:var(--muted); font-size:var(--t-sm) }
.client-status { grid-area:status; justify-self:end; text-align:right }
.client-overdue { padding:2px 7px; border-radius:var(--r); color:var(--problem); background:var(--problem-soft); font-weight:600 }
.client-arrow { grid-area:arrow; transform:rotate(180deg); color:var(--muted) }
.client-empty { margin-top:var(--s-3); padding:var(--s-4); border:1px solid var(--line); border-radius:var(--r-lg) }
.banner { margin-bottom:var(--s-4); padding:10px var(--s-3); border-radius:var(--r); background:var(--rail); color:var(--ink-2); font-size:var(--t-sm) }
.overview { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); border:1px solid var(--line); border-radius:var(--r-lg); background:var(--rail) }
.overview div { display:grid; align-content:start; gap:3px; min-width:0; padding:var(--s-4); border-left:1px solid var(--line) }
.overview div:first-child { border-left:0 }
.overview dt { font-size:var(--t-sm); color:var(--muted) }
.overview dd { font-size:var(--t-xl); font-weight:700; font-variant-numeric:tabular-nums; overflow-wrap:anywhere }
.overview small { font-size:var(--t-sm); color:var(--muted) }
.overview .alert dd, .overview .alert small { color:var(--problem) }
.meter { height:4px; margin-top:6px; border-radius:2px; background:var(--line); overflow:hidden }
.meter span { display:block; height:100%; background:var(--marker); border-radius:2px }
.meter span.late { background:var(--problem) }
.nudge { margin-top:var(--s-3); padding:var(--s-2) var(--s-3); border-radius:var(--r); background:var(--marker-soft); font-size:var(--t-sm); color:var(--marker-ink) }
.nudge .link { margin-left:var(--s-1) }
.detail { margin-top:var(--s-6) }
.group { display:flex; align-items:baseline; gap:6px; margin:var(--s-4) 0 2px; font-size:var(--t-xs); font-weight:650; letter-spacing:.02em; color:var(--muted) }
.group span { font-weight:500; font-variant-numeric:tabular-nums }
.portal-access .none { color:var(--muted); font-size:var(--t-sm) }
.invite-open { justify-self:start }
.detail { display:grid; grid-template-columns:minmax(0,1fr) minmax(260px,340px); gap:var(--s-6) var(--s-7); align-items:start }
.side-col { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--s-6) }
.request-heading { align-items:center }
.toggle-done { margin-top:var(--s-2) }
.block { margin-top:var(--s-6) }
.portal-access { display:grid; gap:var(--s-3) }
.portal-access, .client-activity { min-width:0; padding:var(--s-4); border:1px solid var(--line); border-radius:var(--r-lg) }
.portal-access .loghead, .client-activity .loghead { border-bottom-color:var(--line) }
.inviteform { display:grid; gap:var(--s-2); justify-items:start }
.inviteform label, .invite-link label { width:100% }
.invite-link { display:grid; gap:var(--s-2) }
.row-btns { display:flex; gap:var(--s-2); flex-wrap:wrap }
.portal-access .danger { justify-self:start }
.activity { list-style:none; padding:0 }
.activity li { display:flex; justify-content:space-between; gap:var(--s-3); padding:8px 0; border-bottom:1px solid var(--line); font-size:var(--t-sm) }
.activity span { overflow-wrap:anywhere }
.activity time { flex:none; color:var(--muted); font-size:var(--t-xs) }
@media(max-width:1100px) { .detail { grid-template-columns:minmax(0,1fr) } }
@media(max-width:900px) {
  .overview { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .overview div:nth-child(odd) { border-left:0 }
  .overview div:nth-child(n+3) { border-top:1px solid var(--line) }
}
@media(max-width:760px) {
  .sort { width:auto; flex:1 1 10rem }
  .overview div { padding:var(--s-3) }
  .overview dd { font-size:var(--t-lg) }
  .client-row { grid-template-columns:34px minmax(0,1fr) 16px; grid-template-areas:"icon name arrow" ". balance ." ". status ."; row-gap:var(--s-1) }
  .client-balance { text-align:left }
  .client-balance strong, .client-balance small { display:inline }
  .client-balance small { margin-inline-start:var(--s-1) }
  .client-status { justify-self:start; text-align:left }
}
</style>
