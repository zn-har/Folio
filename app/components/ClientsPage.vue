<script setup>
import { day, due } from '../../shared/desk.js'

const selected = defineModel({ type: String, default: '' })
const props = defineProps({
  desk: { type: Object, required: true },
  shared: { type: Boolean, default: false },
})
const emit = defineEmits(['show', 'archive'])

const query = ref('')
const sort = ref('attention')
const showArchived = ref(false)
const showCompleted = ref(false)
const historyLimit = ref(15)
const inviteEmail = ref('')
const invite = ref('')
const inviteError = ref('')
const inviting = ref(false)
const copied = ref(false)

const today = () => day()
const archived = computed(() => new Set(props.desk.archived || []))
const when = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

function ago(iso) {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour')
  const days = Math.round(hours / 24)
  return Math.abs(days) < 30 ? relative.format(days, 'day') : new Date(iso).toLocaleDateString()
}

// One pass over the workspace builds a summary for every client.
const summaries = computed(() => {
  const now = new Date(), t = today()
  const map = new Map(props.desk.clients.map(name => [name, {
    name, open: 0, overdue: 0, completed: 0, nextMeeting: null, lastActivity: null, archived: archived.value.has(name),
  }]))
  for (const r of props.desk.requests) {
    const s = map.get(r.client); if (!s) continue
    if (r.done) s.completed++
    else { s.open++; if (r.date && r.date < t) s.overdue++ }
  }
  for (const m of props.desk.meetings) {
    const s = map.get(m.client); if (!s || m.canceled || new Date(m.when) < now) continue
    if (!s.nextMeeting || m.when < s.nextMeeting) s.nextMeeting = m.when
  }
  for (const h of props.desk.history) {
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
  if (sort.value === 'name') return rows.sort(byName)
  if (sort.value === 'recent') return rows.sort((a, b) => (b.lastActivity || '').localeCompare(a.lastActivity || '') || byName(a, b))
  return rows.sort((a, b) => b.overdue - a.overdue || b.open - a.open || byName(a, b))
})

function subtitle(s) {
  const parts = [s.open ? s.open + ' open' : 'No open requests']
  if (s.overdue) parts.push(s.overdue + ' overdue')
  if (s.nextMeeting) parts.push('Meeting ' + when.format(new Date(s.nextMeeting)))
  return parts.join(' · ')
}

// Detail view
const current = computed(() => summaries.value.get(selected.value))
const requests = computed(() => props.desk.requests.filter(r => r.client === selected.value))
const openRequests = computed(() => requests.value.filter(r => !r.done)
  .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')))
const completedRequests = computed(() => requests.value.filter(r => r.done))
const meetings = computed(() => {
  const now = new Date()
  const all = props.desk.meetings.filter(m => m.client === selected.value)
  return {
    upcoming: all.filter(m => !m.canceled && new Date(m.when) >= now).sort((a, b) => a.when.localeCompare(b.when)),
    past: all.filter(m => m.canceled || new Date(m.when) < now).sort((a, b) => b.when.localeCompare(a.when)),
  }
})
const history = computed(() => props.desk.history.filter(h => h.client === selected.value))

watch(selected, () => {
  invite.value = ''; inviteEmail.value = ''; inviteError.value = ''
  showCompleted.value = false; historyLimit.value = 15
})

async function share() {
  inviteError.value = ''; inviting.value = true
  try {
    const result = await $fetch('/api/invite', { method: 'POST', body: { client: selected.value, email: inviteEmail.value.trim() } })
    invite.value = location.origin + location.pathname + '#invite=' + result.token
  } catch (e) {
    inviteError.value = e.data?.statusMessage || 'Could not create the invitation. Check the email and try again.'
  } finally { inviting.value = false }
}

async function copyInvite() {
  try { await navigator.clipboard.writeText(invite.value); copied.value = true; setTimeout(() => copied.value = false, 2000) }
  catch { inviteError.value = 'Select the link and copy it manually.' }
}
</script>

<template>
  <section class="clients">
    <!-- List -->
    <template v-if="!selected">
      <div class="filters">
        <label class="search">
          <span class="sr">Search clients</span>
          <input v-model="query" type="search" placeholder="Search clients" autocomplete="off">
        </label>
        <label>
          <span class="sr">Sort clients</span>
          <select v-model="sort">
            <option value="attention">Needs attention</option>
            <option value="recent">Recent activity</option>
            <option value="name">Name</option>
          </select>
        </label>
        <button v-if="archivedCount || showArchived" class="toggle" :aria-pressed="showArchived" @click="showArchived = !showArchived">
          {{ showArchived ? 'Back to active' : 'Archived (' + archivedCount + ')' }}
        </button>
      </div>

      <DeskRow v-for="s in list" :key="s.name" icon="Clients" :title="s.name" :subtitle="subtitle(s)"
        :status="s.overdue ? 'Needs attention' : s.lastActivity ? 'Active ' + ago(s.lastActivity) : 'No activity yet'"
        :urgent="s.overdue > 0" @click="selected = s.name" />

      <div v-if="!list.length" class="empty">
        <template v-if="!desk.clients.length">
          <p>No clients yet. Add your first client to start tracking requests and meetings.</p>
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
        <button class="link" @click="selected = ''">← All clients</button>
        <div class="actions">
          <template v-if="!current.archived">
            <button class="outline" @click="emit('show', 'New request', { client: selected })">New request</button>
            <button class="outline" @click="emit('show', 'Record meeting', { client: selected })">Record meeting</button>
          </template>
          <button class="link" @click="emit('archive', selected, !current.archived)">
            {{ current.archived ? 'Restore client' : 'Archive client' }}
          </button>
        </div>
      </div>

      <p v-if="current.archived" class="banner">This client is archived. Their history is kept, and you can restore them at any time.</p>

      <dl class="stats">
        <div><dt>Open</dt><dd>{{ current.open }}</dd></div>
        <div :class="{ alert: current.overdue }"><dt>Overdue</dt><dd>{{ current.overdue }}</dd></div>
        <div><dt>Completed</dt><dd>{{ current.completed }}</dd></div>
        <div><dt>Upcoming meetings</dt><dd>{{ meetings.upcoming.length }}</dd></div>
      </dl>

      <div v-if="shared && !current.archived" class="invite">
        <form class="inviteform" @submit.prevent="share">
          <label>Invite client to their portal <input v-model="inviteEmail" type="email" required placeholder="client@example.com"></label>
          <button class="outline" :disabled="inviting">{{ inviting ? 'Creating…' : 'Create invitation' }}</button>
        </form>
        <div v-if="invite" class="invite-link">
          <label>Invitation link · expires in 48 hours
            <input readonly :value="invite" @focus="$event.target.select()">
          </label>
          <button class="outline" @click="copyInvite">{{ copied ? 'Copied' : 'Copy link' }}</button>
        </div>
        <p v-if="inviteError" role="alert" class="urgent">{{ inviteError }}</p>
      </div>

      <h2>Open requests</h2>
      <DeskRow v-for="r in openRequests" :key="r.id" :icon="r.booking ? 'Meetings' : 'file'" :title="r.title"
        :subtitle="'Assigned to ' + r.owner.toLowerCase() + (r.follow ? ' · Follow up ' + r.follow : '')"
        :status="due(r.date)" :urgent="!!r.date && r.date < today()" @click="emit('show', 'Request details', r)" />
      <p v-if="!openRequests.length" class="muted">No open requests.</p>
      <button v-if="completedRequests.length" class="link" :aria-expanded="showCompleted" @click="showCompleted = !showCompleted">
        {{ showCompleted ? 'Hide' : 'Show' }} {{ completedRequests.length }} completed
      </button>
      <template v-if="showCompleted">
        <DeskRow v-for="r in completedRequests" :key="r.id" :title="r.title" :subtitle="'Assigned to ' + r.owner.toLowerCase()"
          status="Completed" @click="emit('show', 'Request details', r)" />
      </template>

      <h2>Meetings</h2>
      <DeskRow v-for="m in meetings.upcoming" :key="m.id" icon="Meetings" :title="m.title" subtitle="Upcoming"
        :status="when.format(new Date(m.when))" @click="emit('show', 'Meeting details', m)" />
      <DeskRow v-for="m in meetings.past" :key="m.id" icon="Meetings" :title="m.title" :subtitle="m.canceled ? 'Canceled' : 'Past'"
        :status="when.format(new Date(m.when))" @click="emit('show', 'Meeting details', m)" />
      <p v-if="!meetings.upcoming.length && !meetings.past.length" class="muted">No meetings recorded.</p>

      <h2>Timeline</h2>
      <p v-if="!history.length" class="muted">New activity for this client will appear here.</p>
      <div v-for="h in history.slice(0, historyLimit)" :key="h.id" class="event">
        {{ h.message }}<small :title="new Date(h.time).toLocaleString()">{{ ago(h.time) }}</small>
      </div>
      <button v-if="history.length > historyLimit" class="link" @click="historyLimit += 30">
        Show older activity ({{ history.length - historyLimit }} more)
      </button>
    </template>
  </section>
</template>

<style scoped>
.sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap }
.filters { display:flex; flex-wrap:wrap; gap:.6rem; align-items:center; margin-bottom:.5rem }
.filters input, .filters select { height:2.6rem; padding:0 .8rem; border:1px solid #aeb5a9; border-radius:6px; background:#fff }
.search { flex:1 1 16rem }
.search input { width:100% }
.toggle { height:2.6rem; padding:0 1rem; border:1px solid #c9cfc5; border-radius:6px; font-weight:600 }
.toggle[aria-pressed="true"] { background:#e3e9dd }
.link { padding:.4rem 0; color:#165b3b; text-decoration:underline; font-weight:550 }
.link:hover { background:none; color:#083d28 }
.empty { padding:2rem 0; color:#5c605b }
.empty p { margin:0 0 1rem }
.muted { color:#5c605b; margin:.5rem 0 }
.detail-bar { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:.75rem }
.actions { display:flex; flex-wrap:wrap; align-items:center; gap:.6rem }
.banner { margin:1rem 0 0; padding:.75rem 1rem; border-radius:6px; background:#f1f3ed; color:#3d443e }
.stats { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:1px; margin:1.25rem 0 0; border:1px solid #d6d7d0; border-radius:8px; overflow:hidden; background:#d6d7d0 }
.stats div { padding:.9rem 1rem; background:#fff }
.stats dt { font-size:.85rem; color:#5c605b }
.stats dd { margin:.2rem 0 0; font-family:Georgia,"Times New Roman",serif; font-size:2rem; letter-spacing:-.03em }
.stats .alert dd { color:#a33b21 }
.invite { margin-top:1rem }
.inviteform label, .invite-link label { display:grid; gap:.35rem; font-weight:550 }
.invite-link { display:flex; align-items:flex-end; flex-wrap:wrap; gap:.75rem }
.invite-link label { flex:1 1 20rem }
.invite-link input { width:100%; padding:10px; border:1px solid #aeb5a9; border-radius:5px }
h2 { margin-top:2rem }
@media(max-width:720px) {
  .stats { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .stats dd { font-size:1.6rem }
}
</style>
