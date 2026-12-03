<script setup>
import { day, formatDate } from '../../shared/desk.js'

const selected = defineModel({ type: String, required: true })
const props = defineProps({ requests: { type: Array, required: true } })
defineEmits(['details'])

const view = ref('week')
const length = computed(() => view.value === 'week' ? 7 : 35)
const activeDate = computed(() => new Date(selected.value + 'T12:00'))
const rangeName = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' })
const monthName = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
const weekdayNames =['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function localKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}

function addDays(key, offset) {
  const date = new Date(key + 'T12:00')
  date.setDate(date.getDate() + offset)
  return localKey(date)
}

// The visible range is a rolling window that begins the day before today.
const start = ref(day(-1))
const startDate = computed(() => new Date(start.value + 'T12:00'))
const endDate = computed(() => new Date(addDays(start.value, length.value - 1) + 'T12:00'))
// Name the month view after the month that owns the middle of the grid.
const gridMonth = computed(() => new Date(addDays(start.value, Math.floor(length.value / 2)) + 'T12:00'))
const weekdays = computed(() => {
  const first = startDate.value.getDay()
  return [...weekdayNames.slice(first), ...weekdayNames.slice(0, first)]
})

// Keep the selected day visible when it changes from outside or the view shrinks.
watch([selected, length], ([key]) => {
  if (key < start.value || key > addDays(start.value, length.value - 1)) start.value = addDays(key, -1)
}, { immediate: true })

function shiftWindow(offset) {
  start.value = addDays(start.value, offset * length.value)
  selected.value = addDays(selected.value, offset * length.value)
}

function goToday() {
  start.value = day(-1)
  selected.value = day()
}

const byDay = computed(() => {
  const dates = new Map()
  function add(key, request, label) {
    if (!key) return
    if (!dates.has(key)) dates.set(key, [])
    dates.get(key).push({ request, label })
  }
  for (const request of props.requests) {
    const sameDay = request.follow === request.date
    add(request.date, request, (request.agreed ? 'Agreed due date' : 'Due') + (sameDay ? ' · Follow up' : ''))
    if (!sameDay) add(request.follow, request, 'Follow up')
  }
  return dates
})

const cells = computed(() => {
  const today = day()
  return Array.from({ length: length.value }, (_, i) => {
    const key = addDays(start.value, i)
    const date = new Date(key + 'T12:00')
    return { key, date, past: key < today, today: key === today, entries: byDay.value.get(key) || [] }
  })
})
const agenda = computed(() => byDay.value.get(selected.value) || [])
const markOf = entry => entry.label === 'Follow up' ? 'follow' : signifier(entry.request)
</script>

<template>
  <section class="planner" aria-label="Task calendar">
    <div class="toolbar">
      <div class="controls">
        <button class="outline" @click="goToday">Today</button>
        <div class="stepper">
          <button class="icon" :aria-label="view === 'week' ? 'Previous week' : 'Previous 5 weeks'" @click="shiftWindow(-1)"><DeskIcon name="back" :size="16" /></button>
          <button class="icon next" :aria-label="view === 'week' ? 'Next week' : 'Next 5 weeks'" @click="shiftWindow(1)"><DeskIcon name="back" :size="16" /></button>
        </div>
        <h2>{{ view === 'week' ? rangeName.formatRange(startDate, endDate) : monthName.format(gridMonth) }}</h2>
      </div>
      <div class="segmented" role="group" aria-label="Calendar view">
        <button :aria-pressed="view === 'week'" @click="view = 'week'">Week</button>
        <button :aria-pressed="view === 'month'" @click="view = 'month'">Month</button>
      </div>
    </div>

    <div v-if="view === 'week'" class="week">
      <div v-for="cell in cells" :key="cell.key" class="column"
        :class="{ past: cell.past, chosen: selected === cell.key }">
        <button class="head" :aria-label="formatDate(cell.date) + ', ' + cell.entries.length + ' tasks'"
          :aria-pressed="selected === cell.key" :aria-current="cell.today ? 'date' : undefined"
          @click="selected = cell.key">
          <span class="dow">{{ weekdayNames[cell.date.getDay()] }}</span>
          <span class="big">{{ cell.date.getDate() }}</span>
        </button>
        <div class="body" @click.self="selected = cell.key">
          <button v-for="entry in cell.entries" :key="entry.request.id + entry.label" class="card"
            :class="{ late: cell.past }" @click="$emit('details', entry.request)">
            <span class="sig" :data-sig="markOf(entry)"><DeskIcon :name="markOf(entry)" :size="14" /></span>
            <span class="card-text"><strong>{{ entry.request.title }}</strong><span>{{ entry.label }} · {{ entry.request.client }}</span></span>
          </button>
          <p v-if="!cell.entries.length" class="empty-day">No tasks</p>
        </div>
      </div>
    </div>

    <template v-else>
      <div class="month">
        <span v-for="weekday in weekdays" :key="weekday" class="weekday">{{ weekday }}</span>
        <button v-for="cell in cells" :key="cell.key" class="cell"
          :class="{ outside: cell.past, chosen: selected === cell.key }"
          :aria-label="formatDate(cell.date) + ', ' + cell.entries.length + ' tasks'"
          :aria-pressed="selected === cell.key" :aria-current="cell.today ? 'date' : undefined"
          @click="selected = cell.key">
          <span class="number">{{ cell.date.getDate() === 1 ? formatDate(cell.key) : cell.date.getDate() }}</span>
          <span v-for="entry in cell.entries.slice(0, 2)" :key="entry.request.id + entry.label" class="chip" :data-sig="markOf(entry)">
            <DeskIcon :name="markOf(entry)" :size="12" /><span class="chip-text" :class="{ late: cell.past }">{{ entry.request.title }}</span>
          </span>
          <span v-if="cell.entries.length > 2" class="extra">+{{ cell.entries.length - 2 }} more</span>
          <span v-if="cell.entries.length" class="compact-count">{{ cell.entries.length }}</span>
        </button>
      </div>
      <section class="dayview" aria-label="Selected day's tasks">
        <div class="loghead"><h2 aria-live="polite">{{ formatDate(activeDate) }}</h2><span class="count">{{ agenda.length }}</span></div>
        <DeskRow v-for="entry in agenda" :key="entry.request.id + entry.label" :sig="markOf(entry)"
          :title="entry.request.title" :subtitle="entry.request.client + ' · Waiting on: ' + entry.request.owner" :status="entry.label"
          @click="$emit('details', entry.request)" />
        <p v-if="!agenda.length" class="empty">No tasks scheduled for this day.</p>
      </section>
    </template>
  </section>
</template>

<style scoped>
.controls { flex-wrap:wrap }
.toolbar, .controls { display:flex; align-items:center; gap:var(--s-2) }
.toolbar { justify-content:space-between; flex-wrap:wrap; gap:var(--s-3); margin-bottom:var(--s-4) }
.toolbar h2 { margin-left:var(--s-2); font-size:var(--t-xl) }
.stepper { display:flex; border:1px solid var(--line-strong); border-radius:var(--r); overflow:hidden }
.icon { width:32px; height:30px; display:grid; place-items:center; color:var(--ink-2) }
.icon + .icon { border-left:1px solid var(--line-strong) }
.icon:hover { background:var(--hover) }
.icon.next svg { transform:scaleX(-1) }

/* Week view */
.week { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); border:1px solid var(--line); border-radius:var(--r-lg); overflow:hidden }
.column { display:flex; flex-direction:column; min-width:0 }
.column + .column { border-left:1px solid var(--line) }
.head { display:flex; align-items:baseline; justify-content:center; gap:6px; padding:var(--s-2) var(--s-1); border-bottom:1px solid var(--line) }
.head:hover { background:var(--hover) }
.dow { font-size:var(--t-xs); font-weight:650; color:var(--muted) }
.big { display:inline-grid; place-items:center; min-width:28px; height:28px; padding:0 4px; border-radius:var(--r); font-size:var(--t-lg); font-weight:700; font-variant-numeric:tabular-nums }
.head[aria-current="date"] .dow { color:var(--ink) }
.head[aria-current="date"] .big { background:var(--ink); color:var(--on-ink) }
.chosen .head { box-shadow:inset 0 -2px 0 var(--marker) }
.past { background:var(--rail) }
.past .dow, .past .big { color:var(--muted) }
.body { display:flex; flex-direction:column; gap:2px; flex:1; min-height:24rem; padding:var(--s-1) }
.card { display:grid; grid-template-columns:14px minmax(0,1fr); gap:6px; align-items:start; width:100%; padding:6px; border-radius:4px; text-align:left; font-size:var(--t-sm) }
.card:hover { background:var(--hover) }
.card .sig { width:14px; height:18px }
.card-text { min-width:0 }
.card strong, .card-text span { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.card strong { font-weight:600 }
.card-text span { color:var(--muted); font-size:var(--t-xs) }
.card.late strong { color:var(--problem) }
.empty-day { margin:var(--s-2) 0 0; font-size:var(--t-xs); color:var(--faint); text-align:center; pointer-events:none }

/* Month view */
.month { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:1px; border:1px solid var(--line); background:var(--line); border-radius:var(--r-lg); overflow:hidden }
.weekday { padding:6px 0; text-align:center; background:var(--rail); font-size:var(--t-xs); font-weight:650; color:var(--muted) }
.cell { display:flex; flex-direction:column; align-items:flex-start; gap:2px; padding:4px; min-width:0; min-height:6rem; text-align:left; background:var(--sheet) }
.outside { background:var(--rail); color:var(--muted) }
.cell:hover { background:var(--hover) }
.cell.chosen { box-shadow:inset 0 0 0 2px var(--marker) }
.cell:focus-visible { outline-offset:-3px }
.number { display:grid; place-items:center; min-width:24px; height:24px; padding:0 5px; border-radius:var(--r); font-size:var(--t-sm); font-weight:650; font-variant-numeric:tabular-nums }
.cell[aria-current="date"] .number { background:var(--ink); color:var(--on-ink) }
.chip, .extra { display:flex; align-items:center; gap:4px; max-width:100%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:var(--t-xs) }
.chip svg { flex:none; color:var(--marker) }
.chip-text { min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; color:var(--ink) }
.chip-text.late { color:var(--problem) }
.chip[data-sig=waiting] svg { color:var(--faint) }
.extra { color:var(--muted); padding-left:16px }
.compact-count { display:none; font-size:var(--t-xs); font-weight:650; color:var(--marker-ink); background:var(--marker-soft); border-radius:4px; padding:0 5px }
.dayview { margin-top:var(--s-5) }

@media(max-width:960px) {
  .week { grid-template-columns:1fr }
  .column { flex-direction:row }
  .column + .column { border-left:0; border-top:1px solid var(--line) }
  .head { flex-direction:column; align-items:center; gap:0; width:3.5rem; flex:none; border-bottom:0; border-right:1px solid var(--line) }
  .chosen .head { box-shadow:none; background:var(--marker-soft) }
  .body { min-height:0; justify-content:center }
  .empty-day { text-align:left; margin:0 var(--s-2) }
}
@media(max-width:760px) {
  .cell { align-items:center; min-height:3.5rem; padding:3px }
  .number { min-width:0; height:auto; min-height:24px; padding:0 3px; text-align:center; overflow-wrap:anywhere }
  .chip, .extra { display:none }
  .compact-count { display:block }
  .toolbar h2 { font-size:var(--t-lg); margin-left:var(--s-1) }
}
</style>
