<script setup>
import { computed } from 'vue'
import { day, formatDate, localInput } from '#shared/desk.js'

const props = defineProps({ requests: { type: Array, required: true } })
const emit = defineEmits(['open'])
const dayMs = 86400000
const label = n => formatDate(new Date(n * dayMs).toISOString().slice(0, 10))
const dayNumber = value => Date.parse(value) / dayMs

const rows = computed(() => props.requests.filter(r => r.date).map(request => {
  const end = dayNumber(request.date)
  const created = dayNumber(localInput(request.createdAt).slice(0, 10))
  const start = Number.isFinite(created) && created < end ? created : end
  const status = request.done ? 'Completed' : request.date < day() ? 'Overdue' : 'Open'
  return { request, start, end, status }
}).filter(row => Number.isFinite(row.end)).sort((a, b) => a.start - b.start || a.end - b.end))

const unscheduled = computed(() => props.requests.filter(r => !Number.isFinite(dayNumber(r.date))))
const axis = computed(() => {
  if (!rows.value.length) return null
  const first = rows.value[0].start
  const last = rows.value.reduce((latest, row) => Math.max(latest, row.end), first)
  const step = Math.max(1, Math.ceil((last - first) / 3))
  return { first, days: step * 3 + 1, ticks: [first, first + step, first + step * 2, first + step * 3] }
})
const position = n => (n - axis.value.first) / axis.value.days * 100 + '%'
</script>

<template>
  <p v-if="!requests.length" class="none">No requests for this client yet.</p>
  <template v-if="axis">
    <p class="caption">Bars run from the date a request was recorded to its due date.</p>
    <div class="scroll" role="region" aria-label="Client request Gantt chart" tabindex="0">
      <div class="chart">
        <div class="line header">
          <strong>Request</strong>
          <div class="track">
            <span v-for="tick in axis.ticks" :key="tick" class="tick" :style="{ left: position(tick) }">{{ label(tick) }}</span>
          </div>
        </div>
        <button v-for="row in rows" :key="row.request.id" class="line task" @click="emit('open', row.request)">
          <span class="name">{{ row.request.title }}<small :class="{ urgent: row.status === 'Overdue' }">{{ row.status }} · {{ row.request.agreed ? 'Agreed due date' : 'Due' }} {{ label(row.end) }}</small></span>
          <span class="track" aria-hidden="true">
            <i v-for="tick in axis.ticks" :key="tick" class="guide" :style="{ left: position(tick) }"></i>
            <span class="bar" :data-status="row.status" :style="{ left: position(row.start), width: (row.end - row.start + 1) / axis.days * 100 + '%' }"
              :title="label(row.start) + ' – ' + label(row.end)"></span>
          </span>
        </button>
      </div>
    </div>
  </template>
  <template v-if="unscheduled.length">
    <h3>No due date</h3>
    <button v-for="request in unscheduled" :key="request.id" class="link undated" @click="emit('open', request)">{{ request.title }}</button>
  </template>
</template>

<style scoped>
.none { padding:var(--s-3) 0; color:var(--muted); font-size:var(--t-sm) }
.caption { margin:var(--s-3) 0 var(--s-2); font-size:var(--t-sm); color:var(--muted) }
.scroll { max-width:100%; overflow-x:auto; border:1px solid var(--line); border-radius:var(--r-lg) }
.chart { min-width:39rem }
.line { display:grid; grid-template-columns:minmax(10rem,30%) 1fr; width:100%; padding:0; text-align:left }
.header { background:var(--rail); font-size:var(--t-xs); color:var(--muted) }
.header strong { font-weight:650 }
.header strong, .name { padding:10px var(--s-3) }
.track { position:relative; display:block; margin-right:var(--s-3) }
.tick { position:absolute; top:50%; transform:translateY(-50%); white-space:nowrap; font-variant-numeric:tabular-nums }
.tick:last-child { transform:translate(-100%,-50%) }
.tick:not(:first-child):not(:last-child) { transform:translate(-50%,-50%) }
.task { border-top:1px solid var(--line) }
.task:hover { background:var(--hover) }
.task:focus-visible { outline-offset:-3px }
.name { overflow-wrap:anywhere; font-weight:600; font-size:var(--t-sm) }
.name small { display:block; margin-top:2px; font-size:var(--t-xs); font-weight:400; color:var(--muted) }
.name small.urgent { color:var(--problem) }
.guide { position:absolute; inset-block:0; border-left:1px dashed var(--line) }
.bar { position:absolute; top:50%; transform:translateY(-50%); height:10px; min-width:3px; border-radius:3px; background:var(--marker) }
.bar[data-status="Completed"] { background:var(--line-strong) }
.bar[data-status="Overdue"] { background:var(--problem) }
h3 { margin:var(--s-4) 0 var(--s-1) }
.undated { display:flex }
@media(max-width:760px) {
  .chart { min-width:0 }
  .line { grid-template-columns:minmax(0,40%) minmax(0,1fr) }
  .header .tick:not(:first-child):not(:last-child) { display:none }
  .header strong, .name { padding:10px 6px }
}
</style>
