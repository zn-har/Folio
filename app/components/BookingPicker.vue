<script setup>
// Lets a client pick one of the freelancer's free times. Times show in the client's own time zone.
const props = defineProps({ requestId: String })
const emit = defineEmits(['booked'])
const slots = ref([]), length = ref(30), loading = ref(true), error = ref(''), chosenDay = ref(''), chosen = ref(''), busy = ref(false)

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const dayKey = iso => new Date(iso).toLocaleDateString('en-CA')
const days = computed(() => {
  const byDay = new Map()
  for (const slot of slots.value) {
    const key = dayKey(slot)
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key).push(slot)
  }
  return [...byDay].map(([key, times]) => ({ key, times }))
})
const timesOfDay = computed(() => days.value.find(d => d.key === chosenDay.value)?.times || [])
const dayLabel = key => new Date(key + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const timeLabel = iso => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const fullLabel = iso => new Date(iso).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })

async function load() {
  loading.value = true; error.value = ''
  try {
    const data = await $fetch('/api/book', { query: { id: props.requestId } })
    slots.value = data.slots; length.value = data.length
    if (!days.value.some(d => d.key === chosenDay.value)) chosenDay.value = days.value[0]?.key || ''
    if (!slots.value.includes(chosen.value)) chosen.value = ''
  } catch (e) {
    error.value = e.data?.statusMessage || 'Could not load available times. Please try again.'
  } finally { loading.value = false }
}

async function book() {
  busy.value = true; error.value = ''
  try {
    await $fetch('/api/book', { method: 'POST', body: { id: props.requestId, start: chosen.value } })
    emit('booked', fullLabel(chosen.value))
  } catch (e) {
    error.value = e.data?.statusMessage || 'Could not book that time. Please try again.'
    if (e.statusCode === 409) await load() // someone took it, or the request closed: show what is left
  } finally { busy.value = false }
}
onMounted(load)
</script>

<template>
  <div class="picker" role="group" aria-label="Choose a meeting time">
    <p v-if="loading" class="muted">Looking for free times…</p>
    <template v-else>
      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <p v-if="!slots.length && !error" class="muted">There are no free times in the next few weeks. Please contact your freelancer.</p>
      <template v-if="slots.length">
        <p class="muted">{{ length }}-minute meeting · times shown in {{ zone.replace('_', ' ') }}</p>
        <div class="days" role="listbox" aria-label="Day">
          <button v-for="d in days" :key="d.key" type="button" class="chip" role="option" :aria-selected="d.key === chosenDay" @click="chosenDay = d.key; chosen = ''">{{ dayLabel(d.key) }}</button>
        </div>
        <div class="times" role="listbox" aria-label="Time">
          <button v-for="t in timesOfDay" :key="t" type="button" class="chip" role="option" :aria-selected="t === chosen" @click="chosen = t">{{ timeLabel(t) }}</button>
        </div>
        <div v-if="chosen" class="confirm">
          <p><strong>{{ fullLabel(chosen) }}</strong></p>
          <button type="button" class="primary" :disabled="busy" @click="book">{{ busy ? 'Booking…' : 'Confirm booking' }}</button>
          <p class="muted">A Google Meet invitation will be emailed to you.</p>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.picker { display:grid; gap:var(--s-3); padding:var(--s-3); border:1px solid var(--line-strong); border-radius:var(--r-lg); margin-top:var(--s-3) }
.days, .times { display:flex; flex-wrap:wrap; gap:var(--s-2) }
.days { max-height:120px; overflow:auto }
.chip { padding:6px 12px; border:1px solid var(--line-strong); border-radius:var(--r-lg); background:var(--sheet); font-variant-numeric:tabular-nums }
.chip:hover { background:var(--hover) }
.chip[aria-selected="true"] { border-color:var(--marker); background:var(--marker-soft); box-shadow:0 0 0 1px var(--marker) }
.confirm { display:grid; gap:var(--s-2); justify-items:start }
</style>
