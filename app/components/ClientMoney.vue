<script setup>
import { day, formatDate, CURRENCIES, formatMoney, moneyInput, toMinor, PAYMENT_PRESETS, splitPayments } from '#shared/desk.js'

// Project terms and payment plan for one client. Owner-only: the client portal never sees this.
// Received, outstanding and the deadline headline live in the client overview; this section is the plan itself.
const props = defineProps({ client: { type: String, required: true } })
const { desk, act, busy, error, notice, refresh } = useDesk()

const deal = computed(() => desk.value.deals?.[props.client] || { fee: null, currency: 'INR', start: '', end: '' })
const payments = computed(() => (desk.value.payments || []).filter(p => p.client === props.client))
const money = minor => formatMoney(minor, deal.value.currency)
const sum = list => list.reduce((total, p) => total + p.amount, 0)

const planned = computed(() => sum(payments.value))
const received = computed(() => sum(payments.value.filter(p => p.paidOn)))
const next = computed(() => payments.value.find(p => !p.paidOn))
const isOverdue = p => !p.paidOn && p.due && p.due < day()
// A plan that doesn't add up to the fee is easy to miss, so say so.
const planGap = computed(() => deal.value.fee != null && payments.value.length ? deal.value.fee - planned.value : 0)
const share = amount => deal.value.fee ? Math.round((amount / deal.value.fee) * 100) + '%' : ''

function stateOf(p) {
  if (p.paidOn) return 'paid'
  if (isOverdue(p)) return 'overdue'
  return p === next.value ? 'next' : 'later'
}
function when(p) {
  if (p.paidOn) return 'Received ' + formatDate(p.paidOn)
  const parts = []
  if (p.milestone) parts.push(p.milestone)
  if (p.due) parts.push((isOverdue(p) ? 'Overdue since ' : 'Due ') + formatDate(p.due))
  return parts.join(' · ') || 'No date set'
}

// Ready-made plans, reusing the proposal presets. Upfront parts fall due today; completion parts on the end date.
const presetNames = { half: '50 / 50', thirds: '30 / 40 / 30', full: 'Full upfront', completion: 'On completion' }
const preset = ref('')
function presetPayments(key) {
  return splitPayments(key, deal.value.fee || 0, deal.value.end).map(p => ({
    label: p.label, amount: toMinor(p.amount), due: p.onAccept ? day() : p.due, milestone: p.onAccept ? 'Upfront' : p.milestone,
  }))
}
const presets = computed(() => Object.keys(PAYMENT_PRESETS).map(key => ({
  key, name: presetNames[key], detail: PAYMENT_PRESETS[key].label,
  amounts: presetPayments(key).map(p => money(p.amount)).join(' + '),
})))
async function createPlan() {
  if (!preset.value || busy.value) return
  busy.value = true
  error.value = ''
  const list = presetPayments(preset.value)
  try {
    for (const p of list)
      await $fetch('/api/payments', { method: 'POST', body: { client: props.client, label: p.label, amount: moneyInput(p.amount), due: p.due, milestone: p.milestone } })
    notice.value = 'Payment plan created with ' + list.length + (list.length === 1 ? ' payment' : ' payments')
    preset.value = ''
  } catch (e) {
    error.value = e.data?.statusMessage || 'Could not create the whole plan. Check the payments below and try again.'
  } finally {
    await refresh()
    busy.value = false
  }
}

// Fee bar: the whole fee, one segment per payment, striped where nothing is planned yet.
const hovered = ref('')
const bar = computed(() => {
  const preview = !payments.value.length && preset.value
  const items = preview
    ? presetPayments(preset.value).map((p, i) => ({ id: 'preview' + i, label: p.label, amount: p.amount, state: 'preview' }))
    : payments.value.map(p => ({ id: p.id, label: p.label, amount: p.amount, state: stateOf(p) }))
  const total = sum(items), fee = deal.value.fee
  const scale = Math.max(fee ?? total, total)
  if (!scale) return null
  const segments = items.map(s => ({ ...s, width: (s.amount / scale) * 100 + '%' }))
  if (fee != null && fee > total) segments.push({ id: 'gap', label: 'Not planned yet', amount: fee - total, state: 'gap', width: ((fee - total) / scale) * 100 + '%' })
  return { segments, over: fee != null && total > fee, preview }
})
const barLabel = computed(() => bar.value?.segments.map(s => s.label + ' ' + money(s.amount) + (s.state === 'paid' ? ' received' : '')).join(', '))

// Terms form
const editingTerms = ref(false)
const termsForm = ref({})
function editTerms() {
  error.value = ''
  termsForm.value = { fee: moneyInput(deal.value.fee), currency: deal.value.currency || 'INR', start: deal.value.start, end: deal.value.end }
  editingTerms.value = true
}
async function saveTerms() {
  if (await act('PATCH', '/api/clients', { name: props.client, deal: termsForm.value }, 'Project terms saved')) editingTerms.value = false
}

// Payment form (add or edit)
const paymentForm = ref(null)
function addPayment() {
  error.value = ''
  preset.value = ''
  const covered = deal.value.fee != null && planned.value >= deal.value.fee
  const label = !payments.value.length ? 'Advance' : covered ? 'Extra payment' : 'Phase ' + payments.value.length
  paymentForm.value = { id: '', label, amount: '', due: '', milestone: '' }
}
function editPayment(p) {
  error.value = ''
  paymentForm.value = { id: p.id, label: p.label, amount: moneyInput(p.amount), due: p.due, milestone: p.milestone }
}
// One-tap amounts: what's left of the fee, or a share of it.
const quickAmounts = computed(() => {
  const fee = deal.value.fee, f = paymentForm.value
  if (!fee || !f) return []
  const others = sum(payments.value.filter(p => p.id !== f.id))
  const list = []
  if (fee - others > 0) list.push({ label: 'Remaining ' + money(fee - others), value: fee - others })
  for (const pct of [25, 50]) list.push({ label: pct + '%', value: Math.round(fee * pct / 100) })
  return list
})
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
    <div class="loghead"><h2>Payment plan</h2>
      <button v-if="!editingTerms" class="link" @click="editTerms">{{ deal.fee == null && !deal.end ? 'Set fee and timeline' : 'Edit terms' }}</button>
    </div>

    <form v-if="editingTerms" class="panel grid-form" @submit.prevent="saveTerms">
      <label>Project fee<input v-model="termsForm.fee" inputmode="decimal" placeholder="e.g. 60000"></label>
      <label>Currency<select v-model="termsForm.currency"><option v-for="c in CURRENCIES" :key="c">{{ c }}</option></select></label>
      <label>Start date<input v-model="termsForm.start" type="date"></label>
      <label>Complete by<input v-model="termsForm.end" type="date" :min="termsForm.start || undefined"></label>
      <div class="form-actions">
        <button class="primary" :disabled="busy">Save terms</button>
        <button type="button" class="link" @click="editingTerms = false">Cancel</button>
      </div>
    </form>
    <div v-else-if="deal.fee != null || deal.start || deal.end" class="chips">
      <span v-if="deal.fee != null">Fee <b>{{ money(deal.fee) }}</b></span>
      <span v-if="deal.start || deal.end">{{ deal.start ? formatDate(deal.start) : 'No start' }} → {{ deal.end ? formatDate(deal.end) : 'No end date' }}</span>
    </div>

    <!-- Fee bar -->
    <template v-if="bar">
      <div class="feebar" :class="{ over: bar.over, preview: bar.preview, focus: hovered }" role="img" :aria-label="'Payment plan: ' + barLabel">
        <span v-for="s in bar.segments" :key="s.id" class="seg" :class="[s.state, { hl: hovered && hovered === s.id }]" :style="{ flexBasis: s.width }"
          :title="s.label + ' · ' + money(s.amount)" @mouseenter="hovered = s.id" @mouseleave="hovered = ''" />
      </div>
      <p v-if="bar.preview" class="barline">Preview · nothing is saved until you create the plan</p>
      <p v-else-if="!payments.length" class="barline"><span><i class="dot gap" />{{ money(deal.fee) }} not planned yet</span></p>
      <p v-else class="barline">
        <span><i class="dot paid" />{{ money(received) }} received</span>
        <span><i class="dot later" />{{ money(planned - received) }} still to come</span>
        <span v-if="planGap > 0"><i class="dot gap" />{{ money(planGap) }} not planned yet</span>
        <span v-else-if="planGap < 0" class="urgent">{{ money(-planGap) }} over the fee</span>
      </p>
    </template>

    <!-- Empty: ready-made plans -->
    <template v-if="!payments.length && !paymentForm">
      <div v-if="deal.fee" class="starter">
        <h3>Start from a ready-made plan</h3>
        <div class="presets" role="group" aria-label="Ready-made payment plans">
          <button v-for="p in presets" :key="p.key" class="preset" :aria-pressed="preset === p.key" @click="preset = preset === p.key ? '' : p.key">
            <strong>{{ p.name }}</strong>
            <span class="amounts">{{ p.amounts }}</span>
            <small>{{ p.detail }}</small>
          </button>
        </div>
        <div class="starter-actions">
          <button class="primary" :disabled="busy || !preset" @click="createPlan">{{ busy ? 'Creating…' : 'Create plan' }}</button>
          <button class="link" @click="addPayment">or add payments one by one</button>
        </div>
      </div>
      <div v-else class="starter bare">
        <p>Set the project fee to see ready-made plans.</p>
        <div class="starter-actions">
          <button class="outline" @click="editTerms">Set project fee</button>
          <button class="link" @click="addPayment">or add a payment</button>
        </div>
      </div>
    </template>

    <!-- Plan as a timeline -->
    <ol v-if="payments.length" class="steps">
      <li v-for="(p, i) in payments" :key="p.id" :class="[stateOf(p), { hl: hovered === p.id }]" @mouseenter="hovered = p.id" @mouseleave="hovered = ''">
        <span class="node" aria-hidden="true">
          <svg v-if="p.paidOn" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          <template v-else-if="stateOf(p) === 'overdue'">!</template>
          <template v-else>{{ i + 1 }}</template>
        </span>
        <div class="what">
          <strong>{{ p.label }}<span v-if="p === next" class="tag">Next</span><span class="sr"> ({{ { paid: 'received', overdue: 'overdue', next: 'next payment', later: 'planned' }[stateOf(p)] }})</span></strong>
          <small>{{ when(p) }}</small>
        </div>
        <div class="fig"><b>{{ money(p.amount) }}</b><small v-if="deal.fee">{{ share(p.amount) }}</small></div>
        <div class="row-actions">
          <template v-if="paying === p.id">
            <label>Received on<input v-model="paidOn" type="date" :max="day()"></label>
            <button class="primary" :disabled="busy || !paidOn" @click="confirmPaid(p)">Confirm</button>
            <button class="link" @click="paying = ''">Cancel</button>
          </template>
          <template v-else>
            <button v-if="!p.paidOn && (p === next || stateOf(p) === 'overdue')" class="outline" :disabled="busy" @click="startPaid(p)">Mark received</button>
            <span class="quiet">
              <button v-if="p.paidOn" class="link" :disabled="busy" @click="undoPaid(p)">Undo</button>
              <button v-else-if="p !== next && stateOf(p) !== 'overdue'" class="link" :disabled="busy" @click="startPaid(p)">Received</button>
              <button class="link" @click="editPayment(p)">Edit</button>
              <button class="link danger" :disabled="busy" @click="removePayment(p)">Remove</button>
            </span>
          </template>
        </div>
      </li>
    </ol>
    <p v-if="planGap < 0" class="note urgent">The plan adds up to {{ money(planned) }}, which is {{ money(-planGap) }} more than the fee.</p>

    <form v-if="paymentForm" class="panel grid-form" @submit.prevent="savePayment">
      <label>Name<input v-model="paymentForm.label" required maxlength="60" list="payment-names"></label>
      <datalist id="payment-names"><option>Advance</option><option>Phase 1</option><option>Phase 2</option><option>Phase 3</option><option>Final payment</option></datalist>
      <div class="amount-field">
        <label>Amount ({{ deal.currency }})<input v-model="paymentForm.amount" required inputmode="decimal" placeholder="e.g. 20000"></label>
        <div v-if="quickAmounts.length" class="quick" role="group" aria-label="Quick amounts">
          <button v-for="q in quickAmounts" :key="q.label" type="button" :aria-pressed="paymentForm.amount === moneyInput(q.value)" @click="paymentForm.amount = moneyInput(q.value)">{{ q.label }}</button>
        </div>
      </div>
      <label>Due when (optional)<input v-model="paymentForm.milestone" maxlength="120" placeholder="e.g. After phase 1 is approved"></label>
      <label>Due date (optional)<input v-model="paymentForm.due" type="date"></label>
      <div class="form-actions">
        <button class="primary" :disabled="busy">{{ paymentForm.id ? 'Save payment' : 'Add payment' }}</button>
        <button type="button" class="link" @click="paymentForm = null">Cancel</button>
      </div>
    </form>
    <button v-else-if="payments.length" class="outline add" @click="addPayment"><DeskIcon name="plus" :size="14" />Add payment</button>
    <p v-if="error && (editingTerms || paymentForm || paying || preset)" role="alert" class="urgent">{{ error }}</p>
  </section>
</template>

<style scoped>
.loghead { align-items:center }
.urgent { color:var(--problem) }
.note { font-size:var(--t-sm); margin:var(--s-2) 0 }

/* Terms */
.chips { display:flex; flex-wrap:wrap; gap:var(--s-2); margin-top:var(--s-3) }
.chips span { display:inline-flex; align-items:baseline; gap:6px; padding:3px 10px; border-radius:999px; background:var(--rail); font-size:var(--t-sm); color:var(--muted); font-variant-numeric:tabular-nums }
.chips b { color:var(--ink); font-weight:650 }

/* Fee bar */
.feebar { display:flex; gap:3px; height:14px; margin-top:var(--s-4); border-radius:7px; overflow:hidden }
.feebar.over { box-shadow:inset -4px 0 0 var(--problem) }
.seg { flex-grow:0; flex-shrink:1; min-width:6px; transition:opacity .15s var(--ease), transform .15s var(--ease) }
.feebar.focus .seg:not(.hl) { opacity:.45 }
.seg.paid { background:var(--marker) }
.seg.next { background:var(--marker-soft); box-shadow:inset 0 0 0 2px var(--marker) }
.seg.later { background:var(--marker-soft); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--marker) 35%, transparent) }
.seg.overdue { background:var(--problem) }
.seg.preview { background:color-mix(in srgb, var(--marker) 22%, var(--sheet)); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--marker) 45%, transparent) }
.seg.gap { flex-grow:1; background:repeating-linear-gradient(-45deg, var(--line) 0 5px, var(--sheet) 5px 9px); box-shadow:inset 0 0 0 1px var(--line-strong) }
.seg:first-child { border-radius:7px 0 0 7px }
.seg:last-child { border-radius:0 7px 7px 0 }
.seg:only-child { border-radius:7px }
.barline { display:flex; flex-wrap:wrap; gap:var(--s-1) var(--s-4); margin-top:var(--s-2); font-size:var(--t-sm); color:var(--muted); font-variant-numeric:tabular-nums }
.barline span { display:inline-flex; align-items:center; gap:6px }
.dot { width:8px; height:8px; border-radius:2px }
.dot.paid { background:var(--marker) }
.dot.later { background:var(--marker-soft); box-shadow:inset 0 0 0 1px var(--marker) }
.dot.gap { background:repeating-linear-gradient(-45deg, var(--line-strong) 0 2px, var(--sheet) 2px 4px); box-shadow:inset 0 0 0 1px var(--line-strong) }

/* Ready-made plans */
.starter { margin-top:var(--s-4) }
.starter h3 { font-size:var(--t-sm); font-weight:650; color:var(--ink-2); margin-bottom:var(--s-2) }
.starter.bare p { color:var(--muted); font-size:var(--t-sm) }
.presets { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--s-2) }
.preset { display:grid; gap:2px; padding:var(--s-3); border:1px solid var(--line-strong); border-radius:var(--r-lg); background:var(--sheet); text-align:left; transition:border-color .15s var(--ease), background-color .15s var(--ease), box-shadow .15s var(--ease) }
.preset:hover { border-color:var(--faint); background:var(--hover) }
.preset[aria-pressed="true"] { border-color:var(--marker); background:var(--marker-soft); box-shadow:0 0 0 1px var(--marker) }
.preset strong { font-weight:700 }
.preset .amounts { font-size:var(--t-sm); font-weight:600; color:var(--marker-ink); font-variant-numeric:tabular-nums }
.preset small { font-size:var(--t-xs); color:var(--muted) }
.starter-actions { display:flex; flex-wrap:wrap; align-items:center; gap:var(--s-2) var(--s-4); margin-top:var(--s-3) }

/* Timeline */
.steps { list-style:none; padding:0; margin-top:var(--s-4) }
.steps li { position:relative; display:grid; grid-template-columns:24px minmax(0,1fr) auto auto; align-items:center; gap:var(--s-1) var(--s-3); min-height:56px; padding:var(--s-2) var(--s-2) var(--s-2) 0; border-radius:var(--r) }
.steps li.hl { background:var(--hover) }
/* Connector between nodes */
.steps li:not(:last-child)::before { content:''; position:absolute; left:11px; top:calc(50% + 12px); width:2px; height:calc(100% - 24px); background:var(--line) }
.steps li.paid:not(:last-child)::before { background:var(--marker) }
.node { display:grid; place-items:center; width:24px; height:24px; border-radius:50%; font-size:var(--t-xs); font-weight:700; font-variant-numeric:tabular-nums; background:var(--sheet); color:var(--muted); box-shadow:inset 0 0 0 1.5px var(--line-strong); position:relative; z-index:1 }
.paid .node { background:var(--marker); color:var(--on-ink); box-shadow:none }
.next .node { color:var(--marker-ink); box-shadow:inset 0 0 0 2px var(--marker), 0 0 0 4px var(--marker-soft) }
.overdue .node { background:var(--problem); color:var(--on-ink); box-shadow:0 0 0 4px var(--problem-soft) }
.what { min-width:0 }
.what strong { display:flex; align-items:center; gap:var(--s-2); font-weight:650 }
.what small { display:block; color:var(--muted); font-size:var(--t-sm); margin-top:1px }
.overdue .what small { color:var(--problem); font-weight:600 }
.tag { padding:1px 7px; border-radius:999px; background:var(--marker-soft); color:var(--marker-ink); font-size:var(--t-xs); font-weight:700 }
.paid .what strong, .paid .fig b { color:var(--muted) }
.fig { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap }
.fig b { display:block; font-weight:700 }
.fig small { display:block; font-size:var(--t-xs); color:var(--faint) }
/* Fixed width so amounts line up down the timeline whatever actions a row has */
.row-actions { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:var(--s-2) var(--s-3); width:15.5rem }
.row-actions .outline { min-height:28px }
.row-actions label { display:flex; align-items:center; gap:var(--s-2); font-size:var(--t-sm) }
.row-actions input { width:auto }
/* Secondary actions stay out of the way until the row is pointed at or focused */
.quiet { display:inline-flex; gap:var(--s-3); opacity:0; transition:opacity .15s var(--ease) }
.steps li:hover .quiet, .steps li:focus-within .quiet { opacity:1 }
@media (hover:none) { .quiet { opacity:1 } }

/* Forms */
.panel { margin:var(--s-4) 0 0; padding:var(--s-4); border-radius:var(--r-lg); background:var(--rail) }
.grid-form { display:grid; grid-template-columns:repeat(auto-fit,minmax(11rem,1fr)); gap:var(--s-3); align-items:end }
.amount-field { display:grid; gap:6px }
.quick { display:flex; flex-wrap:wrap; gap:4px }
.quick button { padding:2px 8px; border-radius:999px; border:1px solid var(--line-strong); background:var(--sheet); font-size:var(--t-xs); font-weight:600; color:var(--ink-2); font-variant-numeric:tabular-nums }
.quick button:hover { border-color:var(--faint) }
.quick button[aria-pressed="true"] { border-color:var(--marker); color:var(--marker-ink); background:var(--marker-soft) }
.form-actions { display:flex; gap:var(--s-3); align-items:center }
.add { display:inline-flex; align-items:center; gap:6px; margin-top:var(--s-3) }

@media (prefers-reduced-motion: reduce) { .seg, .preset, .quiet { transition:none } }
@media(max-width:760px) {
  .presets { grid-template-columns:1fr }
  .steps li { grid-template-columns:24px minmax(0,1fr) auto }
  .row-actions { grid-column:2 / -1; justify-content:flex-start; width:auto }
  .row-actions:empty { display:none }
}
</style>
