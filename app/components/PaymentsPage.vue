<script setup>
import { day, formatDate, formatMoney } from '#shared/desk.js'

// Payment statistics across every client. Owner-only, read from the loaded workspace.
const { desk, act, busy, navigate, client } = useDesk()

const currencyOf = p => desk.value.deals?.[p.client]?.currency || 'INR'
const sum = list => list.reduce((total, p) => total + p.amount, 0)
const monthKey = date => date.slice(0, 7)

// Money is per client currency and never added across currencies.
const currencies = computed(() => {
  const counts = new Map()
  for (const p of desk.value.payments || []) counts.set(currencyOf(p), (counts.get(currencyOf(p)) || 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([c]) => c)
})
const picked = ref('')
const currency = computed(() => currencies.value.includes(picked.value) ? picked.value : currencies.value[0] || 'INR')
const money = minor => formatMoney(minor, currency.value)
const compact = minor => new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.value, notation: 'compact', maximumFractionDigits: 1 }).format(minor / 100)

const payments = computed(() => (desk.value.payments || []).filter(p => currencyOf(p) === currency.value))
const paid = computed(() => payments.value.filter(p => p.paidOn))
const unpaid = computed(() => payments.value.filter(p => !p.paidOn))
const isOverdue = p => !p.paidOn && p.due && p.due < day()

const figures = computed(() => {
  const today = day(), soon = day(30)
  return {
    received: sum(paid.value),
    outstanding: sum(unpaid.value),
    overdue: sum(unpaid.value.filter(isOverdue)),
    overdueCount: unpaid.value.filter(isOverdue).length,
    soon: sum(unpaid.value.filter(p => p.due && p.due >= today && p.due <= soon)),
  }
})
const unscheduled = computed(() => unpaid.value.filter(p => !p.due))

// Chart: six months back to five months ahead. Overdue money is still owed, so it sits on this month.
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'short' })
const longMonth = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' })
const months = computed(() => {
  const now = new Date(), today = day(), current = monthKey(today)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() + i - 6, 1)
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    const isCurrent = key === current
    return {
      key, isCurrent, past: key < current,
      short: monthName.format(d), long: longMonth.format(d),
      received: sum(paid.value.filter(p => monthKey(p.paidOn) === key)),
      expected: key < current ? 0 : sum(unpaid.value.filter(p => p.due && monthKey(p.due) === key && p.due >= today)),
      overdue: isCurrent ? figures.value.overdue : 0,
    }
  })
})
// Round the scale up to 1, 2 or 5 × a power of ten so gridlines land on plain numbers.
const scale = computed(() => {
  const top = Math.max(...months.value.map(m => m.received + m.expected + m.overdue), 0)
  if (!top) return 0
  const step = 10 ** Math.floor(Math.log10(top))
  return [1, 2, 5, 10].map(n => n * step).find(n => n >= top)
})
const ticks = computed(() => scale.value ? [1, 0.75, 0.5, 0.25].map(f => scale.value * f) : [])
const pct = value => scale.value ? (value / scale.value) * 100 + '%' : '0%'
// Bars are 200px tall above a 24px month-label row (matches .col in the styles).
const gridAt = value => 24 + (scale.value ? (value / scale.value) * 200 : 0) + 'px'
const activeKey = ref('')
const active = computed(() => months.value.find(m => m.key === activeKey.value) || months.value.find(m => m.isCurrent))
function describe(m) {
  const parts = []
  if (m.received) parts.push(money(m.received) + ' received')
  if (m.expected) parts.push(money(m.expected) + ' expected')
  if (m.overdue) parts.push(money(m.overdue) + ' overdue')
  return parts.join(', ') || 'Nothing received or due'
}
const asTable = ref(false)

// One row per client billed in this currency.
const clients = computed(() => {
  const names = new Set(payments.value.map(p => p.client))
  return [...names].map(name => {
    const own = payments.value.filter(p => p.client === name)
    const fee = desk.value.deals?.[name]?.fee
    const received = sum(own.filter(p => p.paidOn))
    const total = fee ?? sum(own)
    return {
      name, received, total,
      outstanding: Math.max(total - received, 0),
      progress: total ? Math.min(100, (received / total) * 100) : 0,
      late: own.some(isOverdue),
      archived: desk.value.archived?.includes(name),
    }
  }).sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name))
})
function openClient(name) {
  navigate('Clients')
  client.value = name
}

// Overdue first, then by due date; undated payments last.
const queue = computed(() => [...unpaid.value].sort((a, b) =>
  (isOverdue(b) - isOverdue(a)) || (!a.due - !b.due) || (a.due || '').localeCompare(b.due || '')))
const queueLimit = ref(8)
function dueLabel(p) {
  if (!p.due) return p.milestone || 'No due date'
  return (isOverdue(p) ? 'Overdue since ' : 'Due ') + formatDate(p.due)
}
const markReceived = p => act('PATCH', '/api/payments/' + p.id, { action: 'paid', paidOn: day() }, p.label + ' marked received')
</script>

<template>
  <div v-if="!(desk.payments || []).length" class="empty">
    <p><strong>No payments yet.</strong></p>
    <p>Add a payment plan from a client's page, or use New → Payment.</p>
  </div>

  <div v-else class="payments">
    <div v-if="currencies.length > 1" class="currency">
      <span id="cur-label" class="muted">Currency</span>
      <div class="segmented" role="group" aria-labelledby="cur-label">
        <button v-for="c in currencies" :key="c" :aria-pressed="currency === c" @click="picked = c">{{ c }}</button>
      </div>
    </div>

    <dl class="figures">
      <div><dt>Received</dt><dd>{{ money(figures.received) }}</dd></div>
      <div><dt>Outstanding</dt><dd>{{ money(figures.outstanding) }}</dd></div>
      <div :class="{ alert: figures.overdue }"><dt>Overdue</dt><dd>{{ money(figures.overdue) }}<small v-if="figures.overdueCount"> · {{ figures.overdueCount }} {{ figures.overdueCount === 1 ? 'payment' : 'payments' }}</small></dd></div>
      <div><dt>Due in 30 days</dt><dd>{{ money(figures.soon) }}</dd></div>
    </dl>

    <section class="trend" aria-labelledby="trend-h">
      <div class="loghead">
        <h2 id="trend-h">By month</h2>
        <button class="textbtn" :aria-pressed="asTable" @click="asTable = !asTable">{{ asTable ? 'Show as chart' : 'Show as table' }}</button>
      </div>

      <template v-if="!asTable">
        <p class="readout" aria-live="polite"><strong>{{ active.long }}</strong> · {{ describe(active) }}</p>
        <div class="chart">
          <div class="axis" aria-hidden="true">
            <span v-for="t in ticks" :key="t" :style="{ bottom: pct(t) }">{{ compact(t) }}</span>
          </div>
          <div class="plot">
            <span v-for="t in [...ticks, 0]" :key="t" class="grid" :class="{ base: !t }" :style="{ bottom: gridAt(t) }" aria-hidden="true" />
            <button v-for="m in months" :key="m.key" class="col" :class="{ current: m.isCurrent, on: active.key === m.key }"
              :aria-label="m.long + ': ' + describe(m)" @mouseenter="activeKey = m.key" @focus="activeKey = m.key" @click="activeKey = m.key">
              <span class="stack">
                <span v-if="m.overdue" class="seg overdue" :style="{ height: pct(m.overdue) }" />
                <span v-if="m.expected" class="seg expected" :style="{ height: pct(m.expected) }" />
                <span v-if="m.received" class="seg received" :style="{ height: pct(m.received) }" />
              </span>
              <span class="mlabel">{{ m.short }}</span>
            </button>
          </div>
        </div>
        <ul class="key" aria-label="Chart key">
          <li><span class="swatch received" />Received</li>
          <li><span class="swatch expected" />Expected</li>
          <li><span class="swatch overdue" />Overdue</li>
        </ul>
      </template>

      <div v-else class="table-scroll" role="region" aria-label="Payments by month" tabindex="0"><table class="months">
        <thead><tr><th scope="col">Month</th><th scope="col">Received</th><th scope="col">Expected</th><th scope="col">Overdue</th></tr></thead>
        <tbody>
          <tr v-for="m in months" :key="m.key" :class="{ current: m.isCurrent }">
            <th scope="row">{{ m.long }}</th>
            <td>{{ m.received ? money(m.received) : '—' }}</td>
            <td>{{ m.expected ? money(m.expected) : '—' }}</td>
            <td :class="{ urgent: m.overdue }">{{ m.overdue ? money(m.overdue) : '—' }}</td>
          </tr>
        </tbody>
      </table></div>
      <p v-if="unscheduled.length" class="note">{{ money(sum(unscheduled)) }} across {{ unscheduled.length }} {{ unscheduled.length === 1 ? 'payment has' : 'payments have' }} no due date, so {{ unscheduled.length === 1 ? 'it is' : 'they are' }} not on the chart.</p>
    </section>

    <div class="lower">
      <section aria-labelledby="clients-h">
        <div class="loghead"><h2 id="clients-h">By client</h2><span class="count">{{ clients.length }}</span></div>
        <button v-for="c in clients" :key="c.name" class="crow" @click="openClient(c.name)">
          <span class="who"><strong>{{ c.name }}</strong><small>{{ money(c.received) }} of {{ money(c.total) }}{{ c.archived ? ' · Archived' : '' }}</small></span>
          <span class="right"><b :class="{ urgent: c.late }">{{ c.outstanding ? money(c.outstanding) : 'Paid' }}</b><small>{{ c.outstanding ? 'outstanding' : 'in full' }}</small></span>
          <span class="bar" role="img" :aria-label="Math.round(c.progress) + '% received'"><span :style="{ width: c.progress + '%' }" /></span>
        </button>
      </section>

      <section aria-labelledby="queue-h">
        <div class="loghead"><h2 id="queue-h">Upcoming &amp; overdue</h2><span class="count">{{ queue.length }}</span></div>
        <p v-if="!queue.length" class="none">Every planned payment has been received.</p>
        <article v-for="p in queue.slice(0, queueLimit)" :key="p.id" class="qrow">
          <span class="sig" data-sig="payment"><DeskIcon name="payment" :size="16" /></span>
          <span class="who"><strong>{{ p.label }} · {{ money(p.amount) }}</strong><small :class="{ urgent: isOverdue(p) }">{{ p.client }} · {{ dueLabel(p) }}</small></span>
          <button class="outline" :disabled="busy" @click="markReceived(p)">Mark received</button>
        </article>
        <button v-if="queue.length > queueLimit" class="textbtn more" @click="queueLimit = Infinity">Show all {{ queue.length }}</button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.payments { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--s-6) }
.muted { color:var(--muted); font-size:var(--t-sm) }
.currency { display:flex; align-items:center; gap:var(--s-3) }
.figures { display:flex; flex-wrap:wrap; gap:var(--s-3) var(--s-7); padding-bottom:var(--s-4); border-bottom:1px solid var(--line) }
.figures div { display:grid; gap:2px; min-width:0 }
.figures dt { font-size:var(--t-sm); color:var(--muted) }
.figures dd { font-size:var(--t-xl); font-weight:700; font-variant-numeric:tabular-nums }
.figures dd small { font-size:var(--t-sm); font-weight:500 }
.figures .alert dt, .figures .alert dd { color:var(--problem) }

.loghead { align-items:center }
.readout { margin:var(--s-3) 0 var(--s-2); font-size:var(--t-sm); color:var(--muted); font-variant-numeric:tabular-nums }
.readout strong { color:var(--ink); font-weight:650 }
.chart { display:grid; grid-template-columns:auto minmax(0,1fr); gap:var(--s-2) }
.axis { position:relative; width:3.5rem; height:200px; font-size:var(--t-xs); color:var(--faint); font-variant-numeric:tabular-nums }
.axis span { position:absolute; right:0; transform:translateY(50%); white-space:nowrap }
.plot { position:relative; display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:var(--s-1); height:224px }
.grid { position:absolute; left:0; right:0; border-top:1px dashed var(--line-strong); pointer-events:none }
.grid.base { border-top:1px solid var(--ink-2) }
.col { position:relative; display:grid; grid-template-rows:200px 24px; align-items:end; min-width:0; padding:0; border-radius:var(--r) var(--r) 0 0 }
.col:hover, .col.on { background:var(--hover) }
.stack { display:flex; flex-direction:column; justify-content:flex-end; height:100%; width:min(70%,28px); margin:0 auto }
.seg { display:block; min-height:2px }
.seg:first-child { border-radius:3px 3px 0 0 }
.received { background:var(--marker) }
.expected { background:var(--marker-soft); box-shadow:inset 0 0 0 1.5px var(--marker) }
.overdue { background:var(--problem) }
.mlabel { align-self:center; font-size:var(--t-xs); color:var(--muted); text-align:center; overflow:hidden; white-space:nowrap }
.col.current .mlabel { color:var(--ink); font-weight:700 }
.key { list-style:none; padding:0; margin-top:var(--s-3); display:flex; flex-wrap:wrap; gap:var(--s-1) var(--s-4); font-size:var(--t-xs); color:var(--muted) }
.key li { display:flex; align-items:center; gap:6px }
.swatch { width:12px; height:12px; border-radius:2px }
.note { margin-top:var(--s-3); font-size:var(--t-sm); color:var(--muted) }

.table-scroll { overflow-x:auto }
.months { width:100%; margin-top:var(--s-3); border-collapse:collapse; font-size:var(--t-sm); font-variant-numeric:tabular-nums }
.months th, .months td { padding:6px var(--s-2); border-bottom:1px dashed var(--line-strong); text-align:right }
.months th:first-child { text-align:left; font-weight:500 }
.months thead th { color:var(--muted); font-weight:600; border-bottom:1px solid var(--line-strong) }
.months tr.current th, .months tr.current td { font-weight:700 }
.urgent { color:var(--problem); font-weight:600 }

.lower { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--s-6) var(--s-7); align-items:start }
.none { padding:var(--s-3) 0; color:var(--muted); font-size:var(--t-sm) }
.who { min-width:0 }
.who strong { display:block; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.who small { display:block; color:var(--muted); font-size:var(--t-sm); overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.who small.urgent { color:var(--problem) }
.crow { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px var(--s-3); width:100%; padding:var(--s-2) var(--s-1); border-bottom:1px dashed var(--line-strong); text-align:left }
.crow:hover { background:var(--hover) }
.right { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums }
.right b { display:block; font-weight:650 }
.right small { display:block; color:var(--muted); font-size:var(--t-xs) }
.bar { grid-column:1 / -1; height:4px; border-radius:2px; background:var(--line); overflow:hidden }
.bar span { display:block; height:100%; background:var(--marker) }
.qrow { display:grid; grid-template-columns:16px minmax(0,1fr) auto; align-items:center; gap:var(--s-3); min-height:46px; padding:4px var(--s-1); border-bottom:1px dashed var(--line-strong) }
.qrow .outline { min-height:28px }
.more { margin-top:var(--s-2) }

@media (max-width:1100px) { .lower { grid-template-columns:minmax(0,1fr) } }
@media (max-width:760px) {
  .figures { display:grid; grid-template-columns:1fr 1fr; gap:var(--s-3) var(--s-4) }
  .figures dd { font-size:var(--t-lg) }
  .figures dd { overflow-wrap:anywhere }
  .months th, .months td { white-space:nowrap }
  .qrow { grid-template-columns:16px minmax(0,1fr); padding-block:var(--s-2) }
  .qrow .outline { grid-column:2; justify-self:start }
  .qrow .who strong, .qrow .who small { white-space:normal; overflow-wrap:anywhere }
  .axis { width:2.75rem }
  .plot { gap:2px }
  .stack { width:min(80%,20px) }
  .mlabel { font-size:11px }
}
</style>
