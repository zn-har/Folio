<script setup>
// Owner settings for in-app booking: weekly hours, meeting rules and the Google Calendar connection.
const { desk, modal, form, error, busy, act } = useDesk()
const DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']]
const LENGTHS = [15, 20, 30, 45, 60, 90, 120]
const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
const google = computed(() => desk.value.google || {})

// Start from what is saved; a brand-new setup uses the browser's own time zone.
watch(modal, type => {
  if (type !== 'Availability') return
  const saved = desk.value.availability
  form.value = {
    timezone: saved.configured ? saved.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    length: saved.length, buffer: saved.buffer, notice: Math.round(saved.notice / 60), horizon: saved.horizon,
    days: Object.fromEntries(DAYS.map(([key]) => {
      const first = saved.days[key][0]
      return [key, { open: !!first, start: first?.start || '09:00', end: first?.end || '17:00' }]
    })),
  }
  error.value = ''
}, { immediate: true })

function payload() {
  const f = form.value
  return {
    timezone: f.timezone, length: Number(f.length), buffer: Number(f.buffer), horizon: Number(f.horizon),
    notice: Math.round(Number(f.notice) * 60),
    days: Object.fromEntries(DAYS.map(([key]) => [key, f.days[key].open ? [{ start: f.days[key].start, end: f.days[key].end }] : []])),
  }
}
const save = () => act('PUT', '/api/availability', payload(), 'Availability saved')

async function connect() {
  try {
    const { url } = await $fetch('/api/google/connect', { method: 'POST' })
    location.href = url
  } catch (e) { error.value = e.data?.statusMessage || 'Could not start the Google sign-in.' }
}
const disconnect = () => confirm('Disconnect Google Calendar? Clients will not be able to book until you reconnect.')
  && act('DELETE', '/api/google', undefined, 'Google Calendar disconnected')
</script>

<template>
  <DeskDialog v-if="modal === 'Availability'" key="Availability" title="Availability" class="wide" @close="modal = ''">
    <fieldset>
      <legend>Google Calendar</legend>
      <template v-if="!google.configured">
        <p class="muted">Google Calendar isn't set up on the server yet. Add the Google keys to the backend settings first.</p>
      </template>
      <template v-else-if="!google.connected">
        <p class="muted">Connect Google so clients only see times you are free, and each booking gets a Google Meet link emailed to them.</p>
        <button type="button" class="primary" @click="connect">Connect Google Calendar</button>
      </template>
      <template v-else>
        <p>Connected as <strong>{{ google.email }}</strong>. Bookings are added to your “Folio” calendar.</p>
        <p v-if="google.error" role="alert" class="urgent">{{ google.error }}</p>
        <div class="row">
          <button v-if="google.error" type="button" class="primary" @click="connect">Reconnect</button>
          <button type="button" class="link danger" @click="disconnect">Disconnect</button>
        </div>
      </template>
    </fieldset>

    <form @submit.prevent="save">
      <fieldset>
        <legend>Weekly hours</legend>
        <p class="muted">Clients can book inside these hours, in the time zone below.</p>
        <div v-for="[key, name] in DAYS" :key="key" class="day">
          <label class="check"><input v-model="form.days[key].open" type="checkbox"><span>{{ name }}</span></label>
          <template v-if="form.days[key].open">
            <input v-model="form.days[key].start" type="time" required :aria-label="name + ' start'">
            <span aria-hidden="true">to</span>
            <input v-model="form.days[key].end" type="time" required :aria-label="name + ' end'">
          </template>
          <span v-else class="muted">Unavailable</span>
        </div>
      </fieldset>

      <fieldset>
        <legend>Meetings</legend>
        <div class="pair">
          <label>Length
            <select v-model="form.length"><option v-for="n in LENGTHS" :key="n" :value="n">{{ n }} minutes</option></select>
          </label>
          <label>Gap between meetings (minutes)<input v-model="form.buffer" type="number" min="0" max="60" step="5" required></label>
        </div>
        <div class="pair">
          <label>Minimum notice (hours)<input v-model="form.notice" type="number" min="0" max="336" required></label>
          <label>Bookable up to (days ahead)<input v-model="form.horizon" type="number" min="1" max="90" required></label>
        </div>
        <label>Your time zone
          <input v-model="form.timezone" list="zones" required autocomplete="off">
          <datalist id="zones"><option v-for="z in zones" :key="z" :value="z" /></datalist>
        </label>
      </fieldset>

      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <div class="submit"><button type="button" class="outline" @click="modal = ''">Cancel</button><button class="primary" :disabled="busy">{{ busy ? 'Saving…' : 'Save availability' }}</button></div>
    </form>
  </DeskDialog>
</template>

<style scoped>
fieldset { display:grid; gap:var(--s-3); margin-bottom:var(--s-4) }
legend { font-weight:700; margin-bottom:var(--s-2) }
.row { display:flex; align-items:center; gap:var(--s-4) }
.day { display:grid; grid-template-columns:140px 1fr auto 1fr; align-items:center; gap:var(--s-3) }
.day .muted { grid-column:2 / -1 }
.check { display:flex; align-items:center; gap:var(--s-2) }
@media (max-width: 560px) { .day { grid-template-columns:1fr 1fr; } .day .check { grid-column:1 / -1 } .day span[aria-hidden] { display:none } }
</style>
