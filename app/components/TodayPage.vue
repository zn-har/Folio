<script setup>
import { day, due, requestDue, formatDate, formatWhen, formatMoney } from '#shared/desk.js'

const { desk, act, busy, show, downloadFile } = useDesk()
defineProps({ agenda: { type: Object, required: true } })
const money = p => formatMoney(p.amount, desk.value.deals[p.client]?.currency)
const review = ref(null), note = ref(''), writing = ref(false)
const waitingLimit = ref(6)
function toggleReview(submission) {
  review.value = review.value?.id === submission.id ? null : submission
  note.value = ''
  writing.value = false
}
const actions = { Task: 'Mark done', 'Follow-up': 'Follow up', Submission: 'Review', Payment: 'Mark received', Proposal: 'Follow up' }
const sigFor = { Task: 'task', 'Follow-up': 'follow', Proposal: 'follow', Submission: 'submission', Payment: 'payment', Meeting: 'event', Request: 'waiting' }
const legend = ['task', 'submission', 'follow', 'payment', 'event', 'waiting']
function handle(row) {
  const id = row.item.id
  if (row.type === 'Submission') return toggleReview(row.item)
  if (row.type === 'Proposal') return show('Proposal details', row.item)
  if (row.type === 'Payment')
    return act('PATCH', '/api/payments/' + id, { action: 'paid', paidOn: day() }, row.title + ' marked received')
  if (row.type === 'Follow-up')
    return act('PATCH', '/api/requests/' + id, { action: 'follow', follow: '' }, 'Follow-up logged for ' + row.title)
  return act('PATCH', '/api/requests/' + id, { action: 'complete' }, row.title + ' marked done')
}
async function decide(action) {
  const submission = review.value
  if (await act('PATCH', '/api/requests/' + submission.id, { action, note: note.value, reviewedAt: submission.waitingSince },
    action === 'approve' ? 'Submission approved' : 'Changes requested')) review.value = null
}
const late = row => row.type !== 'Meeting' && row.date && row.date < day()
function dateLabel(row) {
  if (row.type === 'Meeting') return formatWhen(row.item.when)
  if (row.type === 'Follow-up' || row.type === 'Proposal') return 'Follow up ' + formatDate(row.date)
  return due(row.date, row.item.agreed)
}
const time = iso => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="today">
    <section class="needs" aria-labelledby="needs-h">
      <div class="loghead"><h2 id="needs-h">Needs you</h2><span class="count">{{ agenda.needs.length }}</span></div>
      <div v-if="!agenda.needs.length" class="empty">
        <p><strong>Nothing needs you today.</strong></p>
        <p v-if="agenda.next">Up next: {{ agenda.next.title }} · {{ agenda.next.item.client }} · {{ dateLabel(agenda.next) }}</p>
        <p v-else>Your schedule is clear. Use New to add a request or meeting.</p>
      </div>
      <article v-for="row in agenda.needs" :key="row.type + row.item.id" class="entry" :class="{ open: review?.id === row.item.id && row.type === 'Submission' }">
        <span class="sig" :data-sig="sigFor[row.type]"><DeskIcon :name="sigFor[row.type]" :size="18" /></span>
        <div class="what">
          <h3><span class="sr">{{ row.type }}: </span>{{ row.title }}<span v-if="row.type === 'Payment'" class="amount"> · {{ money(row.item) }}</span></h3>
          <p>{{ row.type }} · {{ row.item.client }}</p>
        </div>
        <span class="when" :class="{ urgent: late(row) }">{{ dateLabel(row) }}</span>
        <button :class="row.type === 'Submission' ? 'primary' : 'outline'" :disabled="busy"
          :aria-expanded="row.type === 'Submission' ? review?.id === row.item.id : undefined" @click="handle(row)">{{ actions[row.type] }}</button>
        <div v-if="row.type === 'Submission' && review?.id === row.item.id" class="review">
          <div class="files">
            <a v-if="review.submission" :href="review.submission" target="_blank" rel="noopener"><DeskIcon name="link" :size="16" />Open submitted link</a>
            <button v-if="review.attachment" class="textbtn" @click="downloadFile(review.attachment)"><DeskIcon name="file" :size="16" />Download {{ review.attachment.name }}</button>
          </div>
          <div class="decide">
            <button class="primary" :disabled="busy" @click="decide('approve')">Approve</button>
            <button class="outline" :aria-expanded="writing" @click="writing = !writing">Request changes</button>
          </div>
          <form v-if="writing" @submit.prevent="decide('changes')">
            <label>Changes needed<textarea v-model="note" required maxlength="2000"></textarea></label>
            <button class="primary" :disabled="busy">Send to client</button>
          </form>
        </div>
      </article>
    </section>

    <div class="aside">
      <section aria-labelledby="meet-h">
        <div class="loghead"><h2 id="meet-h">Meetings today</h2><span class="count">{{ agenda.meetings.length }}</span></div>
        <p v-if="!agenda.meetings.length" class="none">No meetings today.</p>
        <button v-for="row in agenda.meetings" :key="row.item.id" class="line" @click="show('Meeting details', row.item)">
          <time class="clock">{{ time(row.item.when) }}</time>
          <span><strong>{{ row.title }}</strong><small>{{ row.item.client }}</small></span>
        </button>
      </section>
      <section aria-labelledby="week-h">
        <div class="loghead"><h2 id="week-h">This week</h2><span class="count">{{ agenda.week.length }}</span></div>
        <p v-if="!agenda.week.length" class="none">No meetings or payments in the next seven days.</p>
        <div v-for="row in agenda.week" :key="row.type + row.item.id" class="line">
          <span class="sig" :data-sig="sigFor[row.type]"><DeskIcon :name="sigFor[row.type]" :size="16" /></span>
          <span><strong>{{ row.title }}</strong><small>{{ row.item.client }}</small></span>
          <span class="right"><b v-if="row.type === 'Payment'">{{ money(row.item) }}</b><small>{{ row.type === 'Meeting' ? formatWhen(row.item.when) : formatDate(row.date) }}</small></span>
        </div>
      </section>
      <section aria-labelledby="wait-h">
        <div class="loghead"><h2 id="wait-h">Waiting on clients</h2><span class="count">{{ agenda.waiting.length + agenda.proposals.length }}</span></div>
        <p v-if="!agenda.waiting.length && !agenda.proposals.length" class="none">Clients don't owe you anything right now.</p>
        <button v-for="p in agenda.proposals" :key="p.id" class="line" @click="show('Proposal details', p)">
          <span class="sig" data-sig="waiting"><DeskIcon name="waiting" :size="16" /></span>
          <span><strong>{{ p.title }}</strong><small>{{ p.kind === 'quote' ? 'Quote' : 'Proposal' }} · {{ p.client }}</small></span>
          <small class="right">{{ p.viewedAt ? 'opened ' + formatDate(p.viewedAt) : 'sent ' + formatDate(p.sentAt) }}</small>
        </button>
        <button v-for="r in agenda.waiting.slice(0, waitingLimit)" :key="r.id" class="line" @click="show('Request details', r)">
          <span class="sig" data-sig="waiting"><DeskIcon name="waiting" :size="16" /></span>
          <span><strong>{{ r.title }}</strong><small>{{ r.client }} · {{ due(r.date, r.agreed) }}</small></span>
          <small class="right">since {{ formatDate(r.waitingSince || r.createdAt) }}</small>
        </button>
        <button v-if="agenda.waiting.length > waitingLimit" class="textbtn more" @click="waitingLimit = Infinity">Show all {{ agenda.waiting.length }}</button>
      </section>
    </div>

    <ul class="legend" aria-label="Signifier key">
      <li v-for="s in legend" :key="s"><span class="sig" :data-sig="s"><DeskIcon :name="s" :size="16" /></span>{{ signifierLabels[s] }}</li>
    </ul>
  </div>
</template>

<style scoped>
/* The last row takes the spare height so the key sits at the bottom of the screen. */
.today { display:grid; grid-template-columns:minmax(0,1fr) minmax(280px,360px); grid-template-rows:auto 1fr; gap:var(--s-6) var(--s-7); align-items:start }
.entry { display:grid; grid-template-columns:20px minmax(0,1fr) auto 8.5rem; align-items:center; gap:var(--s-1) var(--s-3); min-height:46px; padding:4px var(--s-2); border-bottom:1px dashed var(--line-strong) }
.entry > .outline, .entry > .primary { min-height:28px }
.entry.open { background:var(--hover) }
.entry > .outline, .entry > .primary { width:100% }
.what { min-width:0 }
.what h3 { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.what p { font-size:var(--t-sm); color:var(--muted); margin-top:1px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.amount { font-variant-numeric:tabular-nums }
.when { font-size:var(--t-sm); color:var(--muted); text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums }
.when.urgent { color:var(--problem); font-weight:600 }
.review { grid-column:2 / -1; display:grid; gap:var(--s-3); padding:var(--s-2) 0 var(--s-2) }
.files { display:flex; flex-wrap:wrap; gap:var(--s-2) var(--s-4) }
.files a { display:inline-flex; align-items:center; gap:6px; font-size:var(--t-sm); font-weight:600 }
.decide { display:flex; gap:var(--s-2) }
.review form { display:grid; gap:var(--s-2); max-width:34rem; justify-items:start }
.review label { width:100% }
.legend { grid-column:1 / -1; align-self:end; list-style:none; padding:var(--s-3) 0 0; border-top:1px dashed var(--line-strong); display:flex; flex-wrap:wrap; gap:var(--s-1) var(--s-4); font-size:var(--t-xs); color:var(--muted) }
.legend li { display:flex; align-items:center; gap:2px }
.legend .sig { width:16px; height:16px }
.aside { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--s-6) }
.none { padding:var(--s-3) 0; color:var(--muted); font-size:var(--t-sm) }
.line { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:var(--s-3); width:100%; min-height:42px; padding:5px var(--s-1); border-bottom:1px dashed var(--line-strong); text-align:left }
button.line small:not(.right) { white-space:normal }
button.line:hover { background:var(--hover) }
.line strong { display:block; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.line small { display:block; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.line .sig { width:16px }
.clock { font-weight:700; font-size:var(--t-sm); min-width:4.2em }
.right { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums }
.right b { display:block; font-weight:650 }
.more { margin-top:var(--s-2) }
@media (max-width:1100px) { .today { grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto 1fr } }
@media (max-width:760px) {
  .entry { grid-template-columns:20px minmax(0,1fr) auto; grid-template-areas:"sig what btn" ". when btn"; row-gap:0 }
  .entry .sig { grid-area:sig } .what { grid-area:what } .when { grid-area:when; text-align:left } .entry > .outline, .entry > .primary { grid-area:btn; width:auto }
  .what h3 { white-space:normal; overflow-wrap:anywhere }
  .review { grid-column:1 / -1 }
}
</style>
