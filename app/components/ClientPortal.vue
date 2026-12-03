<script setup>
import { due, statusLabel, formatWhen, requestBookingUrl, providerUrl } from '#shared/desk.js'

const props = defineProps({ client: String, preview: Boolean })
defineEmits(['logout'])
const portal = ref(null), message = ref(''), failed = ref(false), links = reactive({})

const yours = computed(() => portal.value?.requests.filter(r => !r.done && r.owner === 'Client') || [])
// The freelancer's Cal.com or Calendly page. Hidden when none is set, so the client never hits a dead end.
const bookingPage = computed(() => providerUrl(portal.value?.bookingUrl || ''))
const bookingOpened = ref(false)
const picking = ref('')
const standaloneBooking = Symbol('standalone booking')
const component = reactive({ title: '', details: '' })
const requesting = ref(false), sending = ref(false), componentMessage = ref(''), componentError = ref('')

async function requestComponent() {
  if (sending.value) return
  sending.value = true
  componentError.value = ''
  componentMessage.value = ''
  try {
    await $fetch('/api/portal/components', { method: 'POST', body: component })
    component.title = ''
    component.details = ''
    requesting.value = false
    componentMessage.value = 'Component request sent.'
    await refresh()
  } catch (e) {
    componentError.value = e.data?.statusMessage || 'Could not send your request. Please try again.'
  } finally {
    sending.value = false
  }
}

async function booked(when) {
  picking.value = ''
  message.value = `Booked for ${when}. A Google Meet invitation is on its way to your email.`
  await refresh()
}
const components = computed(() => portal.value?.requests.filter(r => r.componentDetails) || [])
const others = computed(() => portal.value?.requests.filter(r => !r.componentDetails && (r.done || r.owner !== 'Client')) || [])

async function refresh() {
  try {
    portal.value = await $fetch('/api/portal', { query: { client: props.client } })
  } catch {
    failed.value = true
    message.value = props.preview ? 'Client portal not found.' : 'This portal is unavailable. Ask your freelancer for a new link.'
  }
}
async function update(request, action) {
  try {
    await $fetch('/api/portal', { method: 'POST', body: {
      id: request.id, action, date: request.date, link: links[request.id],
    } })
    message.value = 'Saved'
    await refresh()
  } catch (e) {
    if (e.statusCode === 409) await refresh()
    message.value = e.data?.statusMessage || 'Unable to save. Reload the portal and try again.'
  }
}
async function upload(id, input) {
  const file = input.files[0]
  if (!file) return
  if (file.size > 5 * 1024 * 1024) { message.value = 'Choose a file up to 5 MB.'; return }
  const body = new FormData(); body.set('id', id); body.set('file', file)
  try { await $fetch('/api/upload', { method: 'POST', body }); message.value = 'File submitted'; await refresh() }
  catch { message.value = 'Upload failed. Please try again.' }
}
onMounted(refresh)
</script>

<template>
  <div class="portal-shell">
    <header class="portal-bar">
      <div class="brand">Folio<span>.</span></div>
      <div class="bar-actions">
        <a v-if="preview" href="/" class="link"><DeskIcon name="back" :size="16" />Back to workspace</a>
        <button class="link" @click="$emit('logout')">Sign out</button>
      </div>
    </header>
    <p v-if="preview" class="preview">Read-only preview of what {{ client }} sees.</p>

    <main class="portal">
      <p v-if="message" role="status" :class="failed ? 'empty' : 'notice'">{{ message }}</p>
      <template v-if="portal">
        <h1>{{ portal.client }}</h1>

        <section>
          <div class="loghead meet-head">
            <h2>Component requests</h2>
            <button type="button" class="outline" :disabled="preview || sending" :aria-expanded="requesting"
              @click="requesting = !requesting; componentMessage = ''">
              {{ requesting ? 'Close form' : 'Request a component' }}
            </button>
          </div>
          <p v-if="componentMessage" class="booked" role="status">{{ componentMessage }}</p>
          <form v-if="requesting" class="component-form" @submit.prevent="requestComponent">
            <label>Component name<input v-model="component.title" maxlength="120" required></label>
            <label>What do you need?<textarea v-model="component.details" rows="4" maxlength="2000" required></textarea></label>
            <p v-if="componentError" role="alert" class="urgent">{{ componentError }}</p>
            <button class="primary" :disabled="sending">{{ sending ? 'Sending…' : 'Send request' }}</button>
          </form>
          <p v-else-if="!components.length && !componentMessage" class="empty">Ask your freelancer to build a new component.</p>
          <div v-for="r in components" :key="r.id" class="line">
            <span class="sig" :data-sig="signifier(r, 'client')"><DeskIcon :name="signifier(r, 'client')" :size="18" /></span>
            <div class="body">
              <strong>{{ r.title }}</strong>
              <small class="component-details">{{ r.componentDetails }}</small>
              <small>{{ statusLabel[r.status] }}<template v-if="r.date"> · {{ due(r.date, r.agreed) }}</template></small>
            </div>
          </div>
        </section>

        <section>
          <div class="loghead"><h2>For you to do</h2><span class="count">{{ yours.length }}</span></div>
          <p v-if="!yours.length" class="empty">Nothing is waiting on you right now.</p>
          <article v-for="r in yours" :key="r.id" class="req">
            <span class="sig" :data-sig="signifier(r, 'client')"><DeskIcon :name="signifier(r, 'client')" :size="18" /></span>
            <div class="body">
              <h3>{{ r.title }}</h3>
              <p class="meta">{{ statusLabel[r.status] }} · {{ due(r.date, r.agreed) }}</p>
              <p v-if="r.changeNote" class="changes"><strong>Changes requested:</strong> {{ r.changeNote }}</p>
              <div class="do">
                <button v-if="!r.booking && r.date && !r.agreed" class="outline" :disabled="preview" @click="update(r, 'agree')">Agree to date</button>
                <template v-if="r.booking && portal.canBook">
                  <span v-if="preview" class="outline" aria-disabled="true">Choose a meeting time</span>
                  <button v-else class="primary" :aria-expanded="picking === r.id" @click="picking = picking === r.id ? '' : r.id">Choose a meeting time</button>
                </template>
                <template v-else-if="r.booking && portal.bookingUrl">
                  <span v-if="preview" class="outline" aria-disabled="true">Choose a meeting time</span>
                  <a v-else class="primary" :href="requestBookingUrl(portal.bookingUrl, r.id)" target="_blank" rel="noopener">Choose a meeting time</a>
                </template>
              </div>
              <BookingPicker v-if="picking === r.id && !preview" :request-id="r.id" @booked="booked" />
              <form v-if="!r.booking" class="submit" @submit.prevent="update(r, 'submit')">
                <label>Deliverable link<input v-model="links[r.id]" :disabled="preview" required type="url" placeholder="https://"></label>
                <button class="primary" :disabled="preview">Submit for review</button>
              </form>
              <label v-if="!r.booking" class="file">Or upload a file (up to 5 MB)<input :disabled="preview" type="file" @change="upload(r.id, $event.target)"></label>
            </div>
          </article>
        </section>

        <section v-if="others.length">
          <div class="loghead"><h2>Everything else</h2><span class="count">{{ others.length }}</span></div>
          <div v-for="r in others" :key="r.id" class="line">
            <span class="sig" :data-sig="signifier(r, 'client')"><DeskIcon :name="signifier(r, 'client')" :size="18" /></span>
            <div class="body">
              <strong>{{ r.title }}</strong>
              <small>{{ statusLabel[r.status] }}<template v-if="!r.done"> · Waiting on: {{ r.owner === 'You' ? 'your freelancer' : r.owner }}</template> · {{ due(r.date, r.agreed) }}</small>
              <small v-if="r.changeNote">Requested changes · {{ r.changeNote }}</small>
            </div>
          </div>
        </section>

        <section>
          <div class="loghead meet-head">
            <h2>Meetings <span class="count">{{ portal.meetings.length }}</span></h2>
            <button v-if="portal.canBook" type="button" class="primary book" :disabled="preview"
              :aria-expanded="picking === standaloneBooking"
              @click="picking = picking === standaloneBooking ? '' : standaloneBooking">Book a meeting</button>
            <template v-else-if="bookingPage">
              <span v-if="preview" class="primary book" aria-disabled="true">Book a meeting</span>
              <a v-else class="primary book" :href="bookingPage" target="_blank" rel="noopener" @click="bookingOpened = true">Book a meeting</a>
            </template>
          </div>
          <BookingPicker v-if="picking === standaloneBooking && !preview" @booked="booked" />
          <p v-if="bookingOpened" class="booked" role="status">Booked a time? Your confirmation comes by email.</p>
          <p v-if="!portal.meetings.length" class="empty">No meetings yet.<template v-if="portal.canBook || bookingPage"> Book a time that suits you.</template></p>
          <div v-for="m in portal.meetings" :key="m.id" class="line">
            <span class="sig" :data-sig="signifier(m, 'client')"><DeskIcon :name="signifier(m, 'client')" :size="18" /></span>
            <div class="body">
              <strong>{{ m.title }}</strong>
              <small v-if="m.link && !m.canceled"><a :href="m.link" target="_blank" rel="noopener">Join with Google Meet</a></small>
            </div>
            <span class="when">{{ m.canceled ? 'Canceled' : formatWhen(m.when) }}</span>
          </div>
        </section>
      </template>
    </main>
  </div>
</template>

<style scoped>
.portal-bar { display:flex; align-items:center; justify-content:space-between; gap:var(--s-3); padding:var(--s-3) var(--s-5); border-bottom:1px dashed var(--line-strong) }
.portal-bar .brand { padding:0; font-size:1.1875rem }
.bar-actions { display:flex; align-items:center; gap:var(--s-4) }
.preview { padding:8px var(--s-5); background:var(--rail); color:var(--ink-2); font-size:var(--t-sm); text-align:center }
.portal { grid-template-columns:minmax(0,1fr); max-width:760px; margin:0 auto; padding:var(--s-6) var(--s-5) var(--s-7); display:grid; gap:var(--s-6) }
.portal h1 { margin-bottom:calc(var(--s-2) * -1) }
.req { display:grid; grid-template-columns:20px minmax(0,1fr); gap:var(--s-3); padding:var(--s-4) var(--s-2); border-bottom:1px dashed var(--line-strong) }
.req .sig { margin-top:1px }
.req h3 { font-size:var(--t-lg); font-weight:650 }
.body { min-width:0; display:grid; grid-template-columns:minmax(0,1fr); gap:var(--s-2) }
.meta { font-size:var(--t-sm); color:var(--muted); margin-top:-4px }
.changes { padding:var(--s-2) var(--s-3); background:var(--rail); border-radius:var(--r); font-size:var(--t-sm) }
.do { display:flex; flex-wrap:wrap; gap:var(--s-2) }
.do:empty { display:none }
.do a { text-decoration:none }
.submit { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:var(--s-2); align-items:end }
.component-form { display:grid; gap:var(--s-3); padding-top:var(--s-3) }
.component-form button { justify-self:start }
.component-details { white-space:pre-wrap; overflow-wrap:anywhere }
.file { display:grid; grid-template-columns:minmax(0,1fr); gap:6px }
.line { display:grid; grid-template-columns:20px minmax(0,1fr) auto; gap:var(--s-3); align-items:center; min-height:46px; padding:8px var(--s-2); border-bottom:1px dashed var(--line-strong) }
.line .body { gap:1px }
.line strong { font-weight:600; overflow-wrap:anywhere }
.line small { color:var(--muted) }
.meet-head { align-items:center; flex-wrap:wrap }
.meet-head h2 { display:flex; align-items:baseline; gap:var(--s-2) }
.book { text-decoration:none; min-height:30px }
.book[aria-disabled="true"] { opacity:.5; cursor:not-allowed }
.booked { margin-top:var(--s-3); padding:8px var(--s-3); border-radius:var(--r); background:var(--marker-soft); color:var(--marker-ink); font-size:var(--t-sm) }
.when { font-size:var(--t-sm); color:var(--muted); font-variant-numeric:tabular-nums; white-space:nowrap }
@media(max-width:760px) {
  .portal-bar { padding:var(--s-3) var(--s-4) }
  .portal { padding:var(--s-5) var(--s-4) var(--s-6) }
  .submit { grid-template-columns:1fr }
  .line { grid-template-columns:20px minmax(0,1fr) }
  .when { grid-column:2 }
}
</style>
