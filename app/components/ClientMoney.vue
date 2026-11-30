<script setup>
import { day, formatDate, CURRENCIES, formatMoney, moneyInput } from '#shared/desk.js'

// Project terms and payment plan for one client. Owner-only: the client portal never sees this.
const props = defineProps({ client: { type: String, required: true } })
const { desk, act, busy, error } = useDesk()

const deal = computed(() => desk.value.deals?.[props.client] || { fee: null, currency: 'INR', start: '', end: '' })
const payments = computed(() => (desk.value.payments || []).filter(p => p.client === props.client))
const money = minor => formatMoney(minor, deal.value.currency)

const received = computed(() => payments.value.filter(p => p.paidOn).reduce((sum, p) => sum + p.amount, 0))
const planned = computed(() => payments.value.reduce((sum, p) => sum + p.amount, 0))
const outstanding = computed(() => (deal.value.fee ?? planned.value) - received.value)
const next = computed(() => payments.value.find(p => !p.paidOn))
// A plan that doesn't add up to the fee is easy to miss, so say so.
const planGap = computed(() => deal.value.fee != null && payments.value.length ? deal.value.fee - planned.value : 0)

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const timeline = computed(() => {
  const { start, end } = deal.value, t = day()
  if (!end) return null
  const left = daysBetween(t, end)
  const plural = n => n + ' ' + (n === 1 ? 'day' : 'days')
  let status
  if (start && t < start) status = 'Starts in ' + plural(daysBetween(t, start))
  else if (left > 0) status = plural(left) + ' left'
  else if (left === 0) status = 'Due today'
  else status = plural(-left) + ' past deadline'
  const total = start ? Math.max(daysBetween(start, end), 1) : 0
  const progress = start ? Math.min(100, Math.max(0, (daysBetween(start, t) / total) * 100)) : null
  return { status, late: left < 0, progress }
})

function when(p) {
  if (p.paidOn) return 'Received ' + formatDate(p.paidOn)
  const parts = []
  if (p.milestone) parts.push(p.milestone)
  if (p.due) parts.push((p.due < day() ? 'Overdue since ' : 'Due ') + formatDate(p.due))
  return parts.join(' · ') || 'No date set'
}

// Terms form
const editingTerms = ref(false)
const terms = ref({})
function editTerms() {
  error.value = ''
  terms.value = { fee: moneyInput(deal.value.fee), currency: deal.value.currency || 'INR', start: deal.value.start, end: deal.value.end }
  editingTerms.value = true
}
async function saveTerms() {
  if (await act('PATCH', '/api/clients', { name: props.client, deal: terms.value }, 'Project terms saved')) editingTerms.value = false
}

// Payment form (add or edit)
const paymentForm = ref(null)
function addPayment() {
  error.value = ''
  const label = !payments.value.length ? 'Advance' : 'Phase ' + payments.value.length
  paymentForm.value = { id: '', label, amount: '', due: '', milestone: '' }
}
function editPayment(p) {
  error.value = ''
  paymentForm.value = { id: p.id, label: p.label, amount: moneyInput(p.amount), due: p.due, milestone: p.milestone }
}
async function savePayment() {
  const f = paymentForm.value
  const ok = f.id
    ? await act('PATCH', '/api/payments/' + f.id, { action: 'edit', ...f }, f.label + ' updated')
    : await act('POST', '/api/payments', { client: props.client, ...f }, f.label + ' added')
  if (ok) paymentForm.value = null
}

// Marking received
const paying = ref('')
const paidOn = ref('')
function startPaid(p) { error.value = ''; paying.value = p.id; paidOn.value = day() }
async function confirmPaid(p) {
  if (await act('PATCH', '/api/payments/' + p.id, { action: 'paid', paidOn: paidOn.value }, p.label + ' marked received')) paying.value = ''
}
const undoPaid = p => act('PATCH', '/api/payments/' + p.id, { action: 'unpaid' }, p.label + ' marked not received')
function removePayment(p) {
  if (confirm(`Remove ${p.label} (${money(p.amount)}) from the payment plan?`))
    act('DELETE', '/api/payments/' + p.id, undefined, p.label + ' removed')
}
</script>

<template>
  <section class="money">
    <div class="loghead"><h2>Project &amp; payments</h2>
      <button v-if="!editingTerms" class="link" @click="editTerms">{{ deal.fee == null && !deal.end ? 'Set fee and timeline' : 'Edit terms' }}</button>
    </div>

    <form v-if="editingTerms" class="grid-form" @submit.prevent="saveTerms">
      <label>Project fee<input v-model="terms.fee" inputmode="decimal" placeholder="e.g. 60000"></label>
      <label>Currency<select v-model="terms.currency"><option v-for="c in CURRENCIES" :key="c">{{ c }}</option></select></label>
      <label>Start date<input v-model="terms.start" type="date"></label>
      <label>Complete by<input v-model="terms.end" type="date" :min="terms.start || undefined"></label>
      <div class="form-actions">
        <button class="primary" :disabled="busy">Save terms</button>
        <button type="button" class="link" @click="editingTerms = false">Cancel</button>
      </div>
    </form>

    <dl class="figures">
      <div><dt>Fee</dt><dd>{{ deal.fee != null ? money(deal.fee) : '—' }}</dd></div>
      <div><dt>Received</dt><dd>{{ money(received) }}</dd></div>
      <div :class="{ alert: next?.due && next.due < day() }"><dt>Outstanding</dt><dd>{{ money(Math.max(outstanding, 0)) }}</dd></div>
      <div class="next-pay">
        <dt>Next</dt>
        <dd v-if="next">{{ money(next.amount) }} <small>{{ next.label }} · {{ when(next) }}</small></dd>
        <dd v-else><small>{{ payments.length ? 'All received' : '—' }}</small></dd>
      </div>
    </dl>

    <div v-if="timeline" class="timeline">
      <div class="dates">
        <span>{{ deal.start ? 'Started ' + formatDate(deal.start) : 'No start date' }}</span>
        <strong :class="{ urgent: timeline.late }">{{ timeline.status }}</strong>
        <span>Complete by {{ formatDate(deal.end) }}</span>
      </div>
      <div v-if="timeline.progress != null" class="bar" role="progressbar" :aria-valuenow="Math.round(timeline.progress)" aria-valuemin="0" aria-valuemax="100" aria-label="Time used">
        <span :class="{ late: timeline.late }" :style="{ width: timeline.progress + '%' }" />
      </div>
    </div>

    <h3>Payment plan</h3>
    <p v-if="!payments.length" class="none">No payments planned yet. Start with the advance, then add one payment per phase.</p>
    <ol v-else class="plan">
      <li v-for="p in payments" :key="p.id" :class="{ paid: p.paidOn, next: p === next }">
        <span class="sig" :data-sig="signifier(p)"><DeskIcon :name="signifier(p)" :size="18" /></span>
        <div class="what">
          <strong>{{ p.label }}<span v-if="p === next" class="tag">&nbsp;· Next</span></strong>
          <small :class="{ urgent: !p.paidOn && p.due && p.due < day() }">{{ when(p) }}</small>
        </div>
        <span class="amount">{{ money(p.amount) }}</span>
        <div class="row-actions">
          <template v-if="paying === p.id">
            <label>Received on<input v-model="paidOn" type="date" :max="day()"></label>
            <button class="primary" :disabled="busy || !paidOn" @click="confirmPaid(p)">Confirm</button>
            <button class="link" @click="paying = ''">Cancel</button>
          </template>
          <template v-else>
            <button v-if="!p.paidOn" class="outline" :disabled="busy" @click="startPaid(p)">Mark received</button>
            <button v-else class="link" :disabled="busy" @click="undoPaid(p)">Undo</button>
            <button class="link" @click="editPayment(p)">Edit</button>
            <button class="link danger" :disabled="busy" @click="removePayment(p)">Remove</button>
          </template>
        </div>
      </li>
    </ol>
    <p v-if="planGap > 0" class="note">The plan covers {{ money(planned) }}. That leaves {{ money(planGap) }} of the fee unscheduled.</p>
    <p v-else-if="planGap < 0" class="note urgent">The plan adds up to {{ money(planned) }}, which is {{ money(-planGap) }} more than the fee.</p>

    <form v-if="paymentForm" class="grid-form" @submit.prevent="savePayment">
      <label>Name<input v-model="paymentForm.label" required maxlength="60" list="payment-names"></label>
      <datalist id="payment-names"><option>Advance</option><option>Phase 1</option><option>Phase 2</option><option>Phase 3</option><option>Final payment</option></datalist>
      <label>Amount ({{ deal.currency }})<input v-model="paymentForm.amount" required inputmode="decimal" placeholder="e.g. 20000"></label>
      <label>Due when (optional)<input v-model="paymentForm.milestone" maxlength="120" placeholder="e.g. After phase 1 is approved"></label>
      <label>Due date (optional)<input v-model="paymentForm.due" type="date"></label>
      <div class="form-actions">
        <button class="primary" :disabled="busy">{{ paymentForm.id ? 'Save payment' : 'Add payment' }}</button>
        <button type="button" class="link" @click="paymentForm = null">Cancel</button>
      </div>
    </form>
    <button v-else class="outline add" @click="addPayment">{{ payments.length ? 'Add payment' : 'Add advance' }}</button>
    <p v-if="error && (editingTerms || paymentForm || paying)" role="alert" class="urgent">{{ error }}</p>
  </section>
</template>

<style scoped>
.money { margin-top:var(--s-6) }
.loghead { align-items:center }
h3 { margin:var(--s-5) 0 var(--s-1) }
.none, .note { color:var(--muted); font-size:var(--t-sm); margin:var(--s-2) 0 }
.note.urgent { color:var(--problem) }
.grid-form { display:grid; grid-template-columns:repeat(auto-fit,minmax(11rem,1fr)); gap:var(--s-3); align-items:end; margin:var(--s-3) 0; padding:var(--s-4); border-radius:var(--r-lg); background:var(--rail) }
.form-actions { display:flex; gap:var(--s-3); align-items:center }
.figures { display:flex; flex-wrap:wrap; gap:var(--s-1) var(--s-6); padding:var(--s-3) 0; border-bottom:1px solid var(--line) }
.figures div { display:flex; align-items:baseline; gap:var(--s-2); min-width:0 }
.figures dt { font-size:var(--t-sm); color:var(--muted) }
.figures dd { font-size:var(--t-lg); font-weight:700; font-variant-numeric:tabular-nums }
.figures dd small { font-size:var(--t-sm); font-weight:400; color:var(--muted) }
.figures .alert dd, .figures .alert dt { color:var(--problem) }
.timeline { margin-top:var(--s-3) }
.dates { display:flex; justify-content:space-between; gap:var(--s-3); flex-wrap:wrap; font-size:var(--t-sm); color:var(--muted) }
.dates strong { color:var(--ink) }
.dates strong.urgent { color:var(--problem) }
.bar { height:6px; margin-top:6px; border-radius:3px; background:var(--line); overflow:hidden }
.bar span { display:block; height:100%; background:var(--marker); border-radius:3px }
.bar span.late { background:var(--problem) }
.plan { list-style:none; padding:0 }
.plan li { display:grid; grid-template-columns:20px minmax(0,1fr) auto auto; align-items:center; gap:var(--s-1) var(--s-3); min-height:48px; padding:6px var(--s-2); border-bottom:1px dashed var(--line-strong) }
.tag { font-size:var(--t-sm); font-weight:750; color:var(--ink) }
.plan li.paid .what strong, .plan li.paid .amount { color:var(--muted) }
.what { min-width:0 }
.what strong { display:block; font-weight:600 }
.what small { display:block; color:var(--muted) }
.what small.urgent { color:var(--problem); font-weight:600 }
.amount { font-weight:650; font-variant-numeric:tabular-nums; text-align:right }
.row-actions { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:var(--s-2) var(--s-3) }
.row-actions label { display:flex; align-items:center; gap:var(--s-2) }
.row-actions input { width:auto }
.add { margin-top:var(--s-3) }
@media(max-width:760px) {
  .plan li { grid-template-columns:20px minmax(0,1fr) auto }
  .row-actions { grid-column:2 / -1; justify-content:flex-start }
}
</style>
