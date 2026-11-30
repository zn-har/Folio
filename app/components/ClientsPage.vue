<script setup>
import { day, requestDue, formatDate, formatWhen, formatMoney } from '#shared/desk.js'

const selected = defineModel({ type: String, default: '' })
const emit = defineEmits(['show', 'archive', 'rename'])
const { desk, busy, act } = useDesk()
const renaming = ref(false)
const newName = ref('')

const query = ref('')
const sort = ref('attention')
const showArchived = ref(false)
const showCompleted = ref(false)
const requestView = ref('List')
const historyLimit = ref(15)
const inviteEmail = ref('')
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

function subtitle(s) {
  const parts = [s.open ? s.open + ' open' : 'No open requests']
  parts.push(formatMoney(s.outstanding, s.currency) + ' outstanding', s.end ? 'Ends ' + formatDate(s.end) : 'No end date')
  if (s.overdue) parts.push(s.overdue + ' overdue')
  if (s.nextMeeting) parts.push('Meeting ' + formatWhen(s.nextMeeting))
  return parts.join(' · ')
}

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

watch(selected, () => {
  requestView.value = 'List'
  invite.value = ''; inviteEmail.value = ''; inviteError.value = ''
  showCompleted.value = false; historyLimit.value = 15; renaming.value = false
})

function startRename() {
  newName.value = selected.value
  renaming.value = true
}

function submitRename() {
  const name = newName.value.trim()
  if (!name || name === selected.value) { renaming.value = false; return }
  emit('rename', selected.value, name)
}

async function share() {
  const name = selected.value
  inviteError.value = ''; inviting.value = true
  try {
    const result = await $fetch('/api/invite', { method: 'POST', body: { client: name, email: inviteEmail.value.trim() } })
    if (selected.value !== name) return
    canEmail.value = result.canEmail
    emailed.value = false
    invite.value = location.origin + location.pathname + '#invite=' + result.token
  } catch (e) {
    inviteError.value = e.data?.statusMessage || 'Could not create the invitation. Check the email and try again.'
  } finally { inviting.value = false }
}

async function emailInvite() {
  inviting.value = true
  inviteError.value = ''
  try {
    const token = new URLSearchParams(new URL(invite.value).hash.slice(1)).get('invite')
    await $fetch('/api/invite/email', { method: 'POST', body: { token } })
    emailed.value = true
  } catch (e) { inviteError.value = e.data?.statusMessage || 'Could not email this invitation.' }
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
      <div class="list">
        <DeskRow v-for="s in list" :key="s.name" :sig="clientSig(s)" :title="s.name" :subtitle="subtitle(s)"
          :status="s.overdue ? 'Needs attention' : s.lastActivity ? 'Active ' + ago(s.lastActivity) : 'No activity yet'"
          :urgent="s.overdue > 0" @click="selected = s.name" />
      </div>

      <div v-if="!list.length" class="empty">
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
      <div class="detail-bar">
        <button class="link back" @click="selected = ''"><DeskIcon name="back" :size="16" />All clients</button>
        <div class="actions">
          <template v-if="!current.archived">
            <button class="outline" @click="emit('show', 'New request', { client: selected })">New request</button>
            <button class="outline" @click="emit('show', 'Add meeting manually', { client: selected })">Add meeting</button>
            <button class="outline" @click="emit('show', 'New proposal')">New proposal</button>
          </template>
          <a class="link" :href="'/' + encodeURIComponent(selected)">Preview portal</a>
          <button v-if="!renaming" class="link" @click="startRename">Rename</button>
          <button class="link" @click="emit('archive', selected, !current.archived)">
            {{ current.archived ? 'Restore client' : 'Archive client' }}
          </button>
        </div>
      </div>

      <form v-if="renaming" class="rename" @submit.prevent="submitRename">
        <label>New name for {{ selected }}<input v-model="newName" required maxlength="120" autofocus></label>
        <button class="primary" :disabled="busy">Save name</button>
        <button type="button" class="link" @click="renaming = false">Cancel</button>
      </form>

      <p v-if="current.archived" class="banner">This client is archived. Their history is kept, and you can restore them at any time.</p>

      <dl class="figures">
        <div><dt>Open</dt><dd>{{ current.open }}</dd></div>
        <div :class="{ alert: current.overdue }"><dt>Overdue (requests + payments)</dt><dd>{{ current.overdue }}</dd></div>
        <div><dt>Completed</dt><dd>{{ current.completed }}</dd></div>
        <div><dt>Upcoming meetings</dt><dd>{{ meetings.upcoming.length }}</dd></div>
      </dl>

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
            <DeskRow v-for="r in openRequests" :key="r.id" :sig="signifier(r)" :title="r.title"
              :subtitle="'Waiting on: ' + r.owner + (r.follow ? ' · Follow up ' + formatDate(r.follow) : '')"
              :status="requestDue(r)" :urgent="!!r.date && r.date < today()" @click="emit('show', 'Request details', r)" />
            <p v-if="!openRequests.length" class="empty">No open requests.</p>
            <button v-if="completedRequests.length" class="link toggle-done" :aria-expanded="showCompleted" @click="showCompleted = !showCompleted">
              {{ showCompleted ? 'Hide' : 'Show' }} {{ completedRequests.length }} completed
            </button>
            <template v-if="showCompleted">
              <DeskRow v-for="r in completedRequests" :key="r.id" sig="done" :title="r.title" :subtitle="r.client"
                status="Completed" @click="emit('show', 'Request details', r)" />
            </template>
          </template>

          <ClientMoney :key="selected" :client="selected" />

          <div class="loghead block"><h2>Meetings</h2><span class="count">{{ meetings.upcoming.length + meetings.past.length }}</span></div>
          <DeskRow v-for="m in meetings.upcoming" :key="m.id" :sig="signifier(m)" :title="m.title" subtitle="Upcoming"
            :status="formatWhen(m.when)" @click="emit('show', 'Meeting details', m)" />
          <DeskRow v-for="m in meetings.past" :key="m.id" :sig="signifier(m)" :title="m.title" :subtitle="m.canceled ? 'Canceled' : 'Past'"
            :status="formatWhen(m.when)" @click="emit('show', 'Meeting details', m)" />
          <p v-if="!meetings.upcoming.length && !meetings.past.length" class="empty">No meetings recorded.</p>
        </div>

        <div class="side-col">
          <ClientDetails :key="selected" :client="selected" />

          <section class="portal-access">
            <div class="loghead"><h2>Portal access</h2></div>
            <form v-if="!current.archived" class="inviteform" @submit.prevent="share">
              <label>Invite client by email<input v-model="inviteEmail" type="email" required placeholder="client@example.com"></label>
              <button class="outline" :disabled="inviting">{{ inviting ? 'Creating…' : 'Create invitation' }}</button>
            </form>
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

          <section>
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
.filters { display:flex; flex-wrap:wrap; gap:var(--s-2); align-items:center; padding-bottom:var(--s-3); border-bottom:1px solid var(--ink) }
.search { position:relative; flex:1 1 16rem; display:block }
.search svg { position:absolute; left:10px; top:50%; transform:translateY(-50%); color:var(--faint); pointer-events:none }
.clients .search input[type=search] { padding-left:34px }
.sort { display:block; width:13rem }
.hint { margin:var(--s-2) 0; font-size:var(--t-sm); color:var(--muted) }
.detail-bar { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:var(--s-3) }
.back svg { margin-left:-4px }
.actions { display:flex; flex-wrap:wrap; align-items:center; gap:var(--s-2) var(--s-4) }
.rename { display:flex; align-items:flex-end; flex-wrap:wrap; gap:var(--s-3); margin-top:var(--s-4) }
.rename label { flex:1 1 18rem }
.banner { margin-top:var(--s-4); padding:10px var(--s-3); border-radius:var(--r); background:var(--rail); color:var(--ink-2); font-size:var(--t-sm) }
.figures { display:flex; flex-wrap:wrap; gap:var(--s-1) var(--s-6); margin:var(--s-4) 0 var(--s-5); padding:var(--s-3) 0; border-block:1px solid var(--line) }
.figures div { display:flex; align-items:baseline; gap:var(--s-2) }
.figures dt { font-size:var(--t-sm); color:var(--muted) }
.figures dd { font-size:var(--t-lg); font-weight:700; font-variant-numeric:tabular-nums; order:-1 }
.figures .alert dd, .figures .alert dt { color:var(--problem) }
.detail { display:grid; grid-template-columns:minmax(0,1fr) minmax(260px,340px); gap:var(--s-6) var(--s-7); align-items:start }
.side-col { display:grid; gap:var(--s-6) }
.request-heading { align-items:center }
.toggle-done { margin-top:var(--s-2) }
.block { margin-top:var(--s-6) }
.portal-access { display:grid; gap:var(--s-3) }
.inviteform { display:grid; gap:var(--s-2); justify-items:start }
.inviteform label, .invite-link label { width:100% }
.invite-link { display:grid; gap:var(--s-2) }
.row-btns { display:flex; gap:var(--s-2); flex-wrap:wrap }
.portal-access .danger { justify-self:start }
.activity { list-style:none; padding:0 }
.activity li { display:flex; justify-content:space-between; gap:var(--s-3); padding:8px 0; border-bottom:1px solid var(--line); font-size:var(--t-sm) }
.activity span { overflow-wrap:anywhere }
.activity time { flex:none; color:var(--muted); font-size:var(--t-xs) }
@media(max-width:1100px) { .detail { grid-template-columns:1fr } }
@media(max-width:760px) { .sort { width:auto; flex:1 1 10rem } .figures { gap:var(--s-1) var(--s-4) } }
</style>
