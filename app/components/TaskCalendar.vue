<script setup>
import { day } from '../../shared/desk.js'

const selected = defineModel({ type: String, required: true })
const props = defineProps({ requests: { type: Array, required: true } })
defineEmits(['details'])

const view = ref('week')
const length = computed(() => view.value === 'week' ? 7 : 35)
const activeDate = computed(() => new Date(selected.value + 'T12:00'))
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' })
const rangeName = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' })
const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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
    add(request.date, request, sameDay ? 'Due · Follow up' : 'Due')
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
</script>

<template>
  <section class="planner" aria-label="Task calendar">
    <div class="toolbar">
      <div class="controls">
        <button class="pill" @click="goToday">Today</button>
        <button class="icon" :aria-label="view === 'week' ? 'Previous week' : 'Previous 5 weeks'" @click="shiftWindow(-1)">‹</button>
        <button class="icon" :aria-label="view === 'week' ? 'Next week' : 'Next 5 weeks'" @click="shiftWindow(1)">›</button>
        <h2>{{ rangeName.formatRange(startDate, endDate) }}</h2>
      </div>
      <div class="switch" role="group" aria-label="Calendar view">
        <button :aria-pressed="view === 'week'" @click="view = 'week'">Week</button>
        <button :aria-pressed="view === 'month'" @click="view = 'month'">Month</button>
      </div>
    </div>

    <div v-if="view === 'week'" class="week">
      <div v-for="cell in cells" :key="cell.key" class="column"
        :class="{ past: cell.past, chosen: selected === cell.key }">
        <button class="head" :aria-label="fullDate.format(cell.date) + ', ' + cell.entries.length + ' tasks'"
          :aria-pressed="selected === cell.key" :aria-current="cell.today ? 'date' : undefined"
          @click="selected = cell.key">
          <span class="dow">{{ weekdayNames[cell.date.getDay()] }}</span>
          <span class="big">{{ cell.date.getDate() }}</span>
        </button>
        <div class="body" @click.self="selected = cell.key">
          <button v-for="entry in cell.entries" :key="entry.request.id + entry.label" class="card"
            :class="{ follow: entry.label === 'Follow up' }" @click="$emit('details', entry.request)">
            <strong>{{ entry.request.title }}</strong>
            <span>{{ entry.label }} · {{ entry.request.client }}</span>
          </button>
          <p v-if="!cell.entries.length" class="empty">No tasks</p>
        </div>
      </div>
    </div>

    <template v-else>
      <div class="month">
        <span v-for="weekday in weekdays" :key="weekday" class="weekday">{{ weekday }}</span>
        <button v-for="cell in cells" :key="cell.key" class="cell"
          :class="{ outside: cell.past, chosen: selected === cell.key }"
          :aria-label="fullDate.format(cell.date) + ', ' + cell.entries.length + ' tasks'"
          :aria-pressed="selected === cell.key" :aria-current="cell.today ? 'date' : undefined"
          @click="selected = cell.key">
          <span class="number">{{ cell.date.getDate() === 1 ? cell.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : cell.date.getDate() }}</span>
          <span v-for="entry in cell.entries.slice(0, 2)" :key="entry.request.id + entry.label" class="chip">
            {{ entry.label === 'Follow up' ? 'Follow up · ' : '' }}{{ entry.request.title }}
          </span>
          <span v-if="cell.entries.length > 2" class="extra">+{{ cell.entries.length - 2 }} more</span>
          <span v-if="cell.entries.length" class="compact-count">{{ cell.entries.length }}</span>
        </button>
      </div>
      <section aria-label="Selected day's tasks">
        <h2 aria-live="polite">{{ fullDate.format(activeDate) }}</h2>
        <DeskRow v-for="{ request, label } in agenda" :key="request.id + label" icon="task"
          :title="request.title" :subtitle="request.client + ' · ' + request.owner" :status="label"
          @click="$emit('details', request)" />
        <p v-if="!agenda.length">No tasks scheduled for this day.</p>
      </section>
    </template>
  </section>
</template>

<style scoped>
.toolbar, .controls { display:flex; align-items:center; gap:.5rem }
.toolbar { justify-content:space-between; flex-wrap:wrap; gap:.75rem; margin-bottom:1rem }
.toolbar h2 { margin:0 0 0 .5rem; font-weight:500 }
.pill { height:2.5rem; padding:0 1.1rem; border:1px solid #c9cfc5; border-radius:999px; font-weight:600 }
.icon { width:2.5rem; height:2.5rem; border-radius:50%; font-size:1.5rem; line-height:1 }
.pill:hover, .icon:hover { background:#edf3eb }
.switch { display:flex; border:1px solid #c9cfc5; border-radius:999px; overflow:hidden }
.switch button { height:2.5rem; padding:0 1.1rem; font-weight:600 }
.switch button + button { border-left:1px solid #c9cfc5 }
.switch [aria-pressed="true"] { background:#0c5236; color:#fff }

/* Week view */
.week { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); border:1px solid #d1d6cc; border-radius:12px; overflow:hidden; background:#fff }
.column { display:flex; flex-direction:column; min-width:0 }
.column + .column { border-left:1px solid #e3e6df }
.head { display:flex; flex-direction:column; align-items:center; gap:.25rem; padding:.75rem .25rem .6rem; border-bottom:1px solid #e3e6df }
.dow { font-size:.75rem; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:#5b6159 }
.big { display:grid; place-items:center; width:2.9rem; height:2.9rem; border-radius:50%; font-size:1.6rem }
.head:hover .big { background:#edf3eb }
.head[aria-current="date"] .dow { color:#0c5236 }
.head[aria-current="date"] .big { background:#0c5236; color:#fff }
.chosen .big { outline:2px solid #52775f; outline-offset:2px }
.past { background:#f7f7f4 }
.past .dow, .past .big { color:#8a8f88 }
.body { display:flex; flex-direction:column; gap:.4rem; flex:1; min-height:26rem; padding:.5rem .4rem }
.card { display:flex; flex-direction:column; gap:.1rem; width:100%; padding:.45rem .55rem; border-radius:6px; text-align:left; background:#0c5236; color:#fff; font-size:.82rem }
.card strong, .card span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.card span { opacity:.85; font-size:.75rem }
.card.follow { background:#deebdf; color:#244831 }
.card:hover { filter:brightness(1.08) }
.empty { margin:0; font-size:.75rem; color:#8a8f88; text-align:center; pointer-events:none }

/* Month view */
.month { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:1px; border:1px solid #d1d6cc; background:#d1d6cc; border-radius:8px; overflow:hidden }
.weekday { padding:.55rem 0; text-align:center; background:#f1f3ed; font-size:.875rem; font-weight:600 }
.cell { display:flex; flex-direction:column; align-items:flex-start; gap:.18rem; padding:.4rem; min-width:0; min-height:6.6rem; text-align:left; background:#fff }
.outside { background:#f7f7f4; color:#696e68 }
.cell:hover, .cell.chosen { background:#edf3eb }
.cell.chosen { box-shadow:inset 0 0 0 2px #52775f }
.cell:focus-visible { outline-offset:-3px }
.number { display:grid; place-items:center; min-width:1.7rem; height:1.7rem; padding:0 .3rem; border-radius:999px }
.cell[aria-current="date"] .number { background:#0c5236; color:white }
.chip, .extra { display:block; max-width:100%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:.8rem }
.chip, .compact-count { background:#deebdf; color:#244831; border-radius:4px; padding:.12rem .35rem }
.compact-count { display:none }

@media(max-width:720px) {
  .week { grid-template-columns:1fr }
  .column { flex-direction:row }
  .column + .column { border-left:0; border-top:1px solid #e3e6df }
  .head { width:4.5rem; flex:none; border-bottom:0; border-right:1px solid #e3e6df }
  .body { min-height:0; justify-content:center }
  .empty { text-align:left }
  .cell { align-items:center; min-height:3.8rem; padding:.2rem }
  .chip, .extra { display:none }
  .compact-count { display:block; font-size:.75rem }
}
</style>
