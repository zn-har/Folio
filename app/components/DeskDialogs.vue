<script setup>
import { day, requestDue, formatDate, formatWhen, statusLabel, localInput, requestBookingUrl, CURRENCIES, PAYMENT_PRESETS } from '#shared/desk.js'

const { act, desk, modal, form, error, busy, booking, activeClients, openRequests, blocker, show, save, resolveRequest, cancelMeeting, downloadFile } = useDesk()
// Keep an archived client selectable when editing something that already belongs to them.
const clientOptions = computed(() => !form.value.client || activeClients.value.includes(form.value.client)
  ? activeClients.value : [form.value.client, ...activeClients.value])
const isRequestForm = computed(() => ['Ask client to book a time', 'New request'].includes(modal.value))
const isMeetingForm = computed(() => ['Add meeting manually', 'Mark as booked', 'Reschedule meeting'].includes(modal.value))
function requestAction(action) {
  const r = form.value
  return act('PATCH', '/api/requests/' + r.id, { action, note: r.note, reviewedAt: r.waitingSince })
}

async function signOut() {
  try { await $fetch('/api/auth', { method: 'POST', body: { action: 'logout' } }) } finally { location.reload() }
}

function deleteRequest() {
  const r = form.value
  if (confirm('Delete “' + r.title + '” and its submitted files?'))
    act('DELETE', '/api/requests/' + r.id, undefined, 'Request deleted')
}
</script>

<template>
  <DeskDialog v-if="modal && !/proposal|availability/i.test(modal)" :key="modal" :title="modal" @close="modal = ''">
    <!-- Request details -->
    <template v-if="modal === 'Request details'">
      <div class="subject">
        <span class="sig" :data-sig="signifier(form)"><DeskIcon :name="signifier(form)" :size="18" /></span>
        <div>
          <h3>{{ form.title }}</h3>
          <p class="muted">{{ form.client }}</p>
        </div>
      </div>
      <dl class="facts">
        <template v-if="form.componentDetails"><dt>Component details</dt><dd class="component-details">{{ form.componentDetails }}</dd></template>
        <dt>Status</dt><dd>{{ statusLabel[form.status] }}</dd>
        <template v-if="!form.done"><dt>Waiting on</dt><dd>{{ form.owner }}</dd></template>
        <dt>Due</dt><dd :class="{ urgent: !form.done && form.date && form.date < day() }">{{ requestDue(form) }}</dd>
        <template v-if="form.follow"><dt>Follow up</dt><dd>{{ formatDate(form.follow) }}</dd></template>
        <template v-if="form.changeNote"><dt>Changes</dt><dd>{{ form.changeNote }}</dd></template>
      </dl>
      <div v-if="form.attachment || form.submission" class="files">
        <button v-if="form.attachment" class="outline" @click="downloadFile(form.attachment)"><DeskIcon name="file" :size="16" />Download {{ form.attachment.name }}</button>
        <a v-if="form.submission" class="outline" :href="form.submission" target="_blank" rel="noopener"><DeskIcon name="link" :size="16" />Review submitted deliverable</a>
      </div>

      <div v-if="form.done" class="act">
        <button class="primary" :disabled="busy" @click="requestAction('reopen')">Reopen request</button>
      </div>
      <template v-else>
        <div v-if="form.booking" class="act">
          <a v-if="booking" class="outline" :href="requestBookingUrl(booking, form.id)" target="_blank" rel="noopener">Open booking page</a>
          <button v-else class="outline" @click="show('Booking settings', { url: '' })">Connect booking page</button>
          <button class="outline" @click="show('Mark as booked', { client: form.client, title: form.title, requestId: form.id })">Mark as booked</button>
        </div>
        <template v-if="form.status === 'submitted'">
          <div class="act"><button class="primary" :disabled="busy" @click="requestAction('approve')">Approve</button></div>
          <form class="panel" @submit.prevent="requestAction('changes')">
            <label>Changes needed<textarea v-model="form.note" required maxlength="2000"></textarea></label>
            <button class="outline" :disabled="busy">Request changes</button>
          </form>
        </template>
        <div v-else class="act"><button class="primary" :disabled="busy" @click="resolveRequest(form)">Mark done</button></div>
        <form class="panel inline" @submit.prevent="resolveRequest(form, true)">
          <label>Next follow-up (optional)<input v-model="form.nextFollow" type="date" :min="day(1)"></label>
          <button class="outline" :disabled="busy">Log follow-up</button>
        </form>
      </template>
      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <div class="footer">
        <button class="link" @click="show('Edit request', form)">Edit request</button>
        <button class="link danger" :disabled="busy" @click="deleteRequest">Delete request</button>
      </div>
    </template>

    <!-- Meeting details -->
    <template v-else-if="modal === 'Meeting details'">
      <div class="subject">
        <span class="sig" :data-sig="signifier(form)"><DeskIcon :name="signifier(form)" :size="18" /></span>
        <div>
          <h3>{{ form.title }}</h3>
          <p class="muted">{{ form.client }} · {{ formatWhen(form.when) }}</p>
        </div>
      </div>
      <p v-if="blocker(form)" class="urgent">{{ blocker(form) }} pending</p>
      <template v-if="!form.canceled">
        <div class="act"><button class="primary" @click="show('Reschedule meeting', { ...form, when: localInput(form.when), actor: 'You', reason: '' })">Reschedule</button></div>
        <div class="panel">
          <label>Cancellation reason<input v-model="form.reason" maxlength="500"></label>
          <button class="outline danger" :disabled="busy" @click="cancelMeeting(form)">Confirm cancellation</button>
        </div>
      </template>
      <p v-else class="muted">Canceled</p>
      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
    </template>

    <!-- Profile settings (read-only until the API supports account changes) -->
    <template v-else-if="modal === 'Profile settings'">
      <div class="subject">
        <span class="sig" data-sig="event"><DeskIcon name="profile" :size="18" /></span>
        <div>
          <h3>{{ form.account?.email || 'Signed in' }}</h3>
          <p class="muted">{{ form.account?.role === 'owner' ? 'Workspace owner' : 'Account' }}</p>
        </div>
      </div>
      <dl class="facts">
        <dt>Sign-in</dt><dd>{{ form.account?.email || '—' }}</dd>
        <dt>Booking page</dt><dd>{{ form.booking || 'Not connected' }}</dd>      </dl>
      <p class="muted">You can't change your sign-in or password here yet.</p>
      <div class="footer">
        <button class="link" @click="show('Booking settings', { url: form.booking })">{{ form.booking ? 'Change booking page' : 'Connect booking page' }}</button>
        <button class="link danger" :disabled="busy" @click="signOut">Sign out</button>
      </div>
    </template>

    <!-- Forms -->
    <form v-else @submit.prevent="save">
      <p v-if="modal === 'Add meeting manually'" class="muted">Add a meeting for a time you and the client have already chosen.</p>
      <p v-if="modal === 'Ask client to book a time'" class="muted">Give the client a booking request in their portal so they can choose a time.</p>
      <p v-if="modal === 'Mark as booked'" class="muted">Save the confirmed time and close this booking request.</p>
      <label v-if="modal === 'Booking settings'">Your Cal.com or Calendly booking link
        <input v-model="form.url" type="url" placeholder="https://cal.com/your-name/review" required>
      </label>
      <template v-else>
        <label v-if="modal !== 'Add client' && modal !== 'Rename client'">Client
          <select v-model="form.client" :disabled="modal === 'Edit request' || modal === 'Reschedule meeting' || !!form.requestId" @change="form.dependency = ''">
            <option v-for="c in clientOptions" :key="c">{{ c }}</option>
          </select>
        </label>
        <label>{{ modal === 'Add client' ? 'Client name' : modal === 'Rename client' ? 'New name for ' + form.oldName : 'Title' }}
          <input v-model="form.title" required :readonly="modal === 'Reschedule meeting'" :maxlength="modal === 'New payment' ? 60 : 120">
        </label>

        <template v-if="modal === 'Add client'">
          <fieldset class="onboarding-section">
            <legend>Contact details</legend>
            <div class="pair">
              <label>Contact name<input v-model.trim="form.contact.name" autocomplete="name" maxlength="120" required></label>
              <label>Company<input v-model.trim="form.contact.company" autocomplete="organization" maxlength="120" required></label>
              <label>Email<input v-model.trim="form.contact.email" type="email" autocomplete="email" maxlength="254" required></label>
              <label>Phone<input v-model.trim="form.contact.phone" type="tel" autocomplete="tel" maxlength="120" required></label>
            </div>
          </fieldset>
          <fieldset class="onboarding-section">
            <legend>Payment terms</legend>
            <div class="pair">
              <label>Project fee<input v-model.trim="form.deal.fee" inputmode="decimal" required></label>
              <label>Currency
                <select v-model="form.deal.currency" required><option v-for="currency in CURRENCIES" :key="currency">{{ currency }}</option></select>
              </label>
            </div>
            <label>Payment schedule
              <select v-model="form.paymentPreset" required>
                <option value="" disabled>Choose a payment schedule</option>
                <option v-for="(preset, key) in PAYMENT_PRESETS" :key="key" :value="key">{{ preset.label }}</option>
              </select>
            </label>
          </fieldset>
          <fieldset class="onboarding-section">
            <legend>Project timeline</legend>
            <div class="pair">
              <label>Start date<input v-model="form.deal.start" type="date" required></label>
              <label>Completion deadline<input v-model="form.deal.end" type="date" :min="form.deal.start || undefined" required></label>
            </div>
          </fieldset>
          <fieldset class="onboarding-section">
            <legend>Portal access</legend>
            <label class="invite-option"><input v-model="form.invite" type="checkbox" :aria-describedby="form.invite ? 'onboarding-invite-help' : undefined"> Create a portal invitation</label>
            <p v-if="form.invite" id="onboarding-invite-help" class="muted">After saving, you can copy the link or email it to the client if email is configured.</p>
          </fieldset>
        </template>

        <template v-if="isRequestForm || modal === 'Edit request'">
          <label v-if="modal === 'New request'">Waiting on
            <select v-model="form.owner"><option>You</option><option>Client</option></select>
          </label>
          <div class="pair">
            <label>Due date{{ modal === 'Ask client to book a time' || form.booking || form.componentDetails ? ' (optional)' : '' }}<input v-model="form.date" type="date" :required="modal !== 'Ask client to book a time' && !form.booking && !form.componentDetails"></label>
            <label>Follow up on<input v-model="form.follow" type="date"></label>
          </div>
          <label v-if="form.owner === 'Client' && modal === 'New request'">Client reminder email (optional)<input v-model="form.reminderEmail" type="email"></label>
        </template>

        <template v-if="modal === 'New payment'">
          <div class="pair">
            <label>Amount ({{ desk.deals[form.client]?.currency || 'INR' }})<input v-model="form.amount" required inputmode="decimal"></label>
            <label>Due date (optional)<input v-model="form.paymentDate" type="date"></label>
          </div>
          <label>Milestone (optional)<input v-model="form.milestone" maxlength="120"></label>
        </template>
        <template v-if="isMeetingForm">
          <label>Local meeting time<input v-model="form.when" type="datetime-local" required></label>
          <label>Required deliverable
            <select v-model="form.dependency">
              <option value="">None</option>
              <option v-for="r in openRequests.filter(r => r.client === form.client && !r.booking)" :key="r.id" :value="r.id">{{ r.title }}</option>
            </select>
          </label>
          <template v-if="modal === 'Reschedule meeting'">
            <label>Requested change<select v-model="form.actor"><option>You</option><option>Client</option></select></label>
            <label>Reason<input v-model="form.reason" maxlength="500"></label>
          </template>
        </template>
      </template>
      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <div class="submit"><button type="button" class="outline" @click="modal = ''">Cancel</button><button class="primary" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button></div>
    </form>
  </DeskDialog>
</template>

<style scoped>
.subject { display:grid; grid-template-columns:20px minmax(0,1fr); gap:var(--s-3); align-items:start }
.subject .sig { margin-top:1px }
.subject h3 { font-size:var(--t-lg); font-weight:700; overflow-wrap:anywhere }
.subject p { font-size:var(--t-sm); margin-top:2px }
.facts { display:grid; grid-template-columns:auto minmax(0,1fr); gap:6px var(--s-4); padding:var(--s-3) 0; border-block:1px solid var(--line); font-size:var(--t-sm) }
.facts dt { color:var(--muted) }
.facts dd { overflow-wrap:anywhere }
.component-details { white-space:pre-wrap }
.files, .act { display:flex; flex-wrap:wrap; gap:var(--s-2) }
.files a, .act a { text-decoration:none }
.panel { display:grid; gap:var(--s-2); justify-items:start; padding:var(--s-3); background:var(--rail); border-radius:var(--r) }
.panel label { width:100% }
.panel.inline { grid-template-columns:minmax(0,1fr) auto; align-items:end }
.footer { display:flex; flex-wrap:wrap; justify-content:space-between; gap:var(--s-3); padding-top:var(--s-3); border-top:1px solid var(--line) }
.pair { display:grid; grid-template-columns:1fr 1fr; gap:var(--s-3) }
.onboarding-section { display:grid; min-width:0; margin:0; padding:var(--s-3); gap:var(--s-3); border:1px solid var(--line); border-radius:var(--r) }
.onboarding-section legend { padding-inline:var(--s-1); font-weight:650 }
.onboarding-section .invite-option { display:flex; align-items:center; gap:var(--s-2) }
.submit { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:var(--s-2); padding-top:var(--s-2) }
.outline.danger { color:var(--problem) }
@media(max-width:480px) { .pair, .panel.inline { grid-template-columns:1fr } }
</style>
