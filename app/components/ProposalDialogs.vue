<script setup>
import { day, formatDate, formatMoney, moneyInput, toMinor, CURRENCIES, PAYMENT_PRESETS, splitPayments, proposalStatus } from '#shared/desk.js'

// Owner side of proposals and quotes: the editor, and the details dialog with the share link.
const { desk, page, client, modal, form, error, notice, busy, activeClients, act, show, refresh } = useDesk()
const editing = computed(() => modal.value === 'New proposal' || modal.value === 'Edit proposal')
const NEW = '\u0000new'

const blankItem = () => ({ title: '', detail: '', amount: '', due: '', task: true })

// show() fills request-style defaults; add the proposal ones the first time the editor opens.
watch(modal, type => {
  if (type !== 'New proposal' || form.value.items) return
  const f = form.value
  const picked = client.value && activeClients.value.includes(client.value)
  Object.assign(f, {
    kind: 'proposal', title: '', sender: desk.value.proposals?.[0]?.sender || '',
    clientChoice: picked ? client.value : NEW, newClient: '',
    contactName: '', contactEmail: '', company: '', intro: '', terms: '', currency: 'INR',
    items: [blankItem()], preset: 'half', schedule: [], start: '', end: '', validUntil: day(14), emailIt: desk.value.canEmail,
  })
  if (picked) fillFromClient(client.value)
}, { flush: 'sync' })

function fillFromClient(name) {
  const f = form.value, contact = desk.value.contacts[name] || {}, deal = desk.value.deals[name]
  f.contactName = contact.name || f.contactName
  f.contactEmail = contact.email || f.contactEmail
  f.company = contact.company || f.company
  if (deal) f.currency = deal.currency || f.currency
}

// A client already billed in one currency stays in it.
const lockedCurrency = computed(() => {
  const name = form.value.clientChoice
  if (!name || name === NEW) return ''
  const billed = desk.value.deals[name]?.fee != null || desk.value.payments.some(p => p.client === name)
  return billed ? desk.value.deals[name]?.currency : ''
})
const clientOptions = computed(() => {
  const chosen = form.value.clientChoice
  return chosen && chosen !== NEW && !activeClients.value.includes(chosen) ? [chosen, ...activeClients.value] : activeClients.value
})
function chooseClient() {
  if (form.value.clientChoice !== NEW) fillFromClient(form.value.clientChoice)
  else Object.assign(form.value, { contactName: '', contactEmail: '', company: '' })
}

const total = computed(() => (form.value.items || []).reduce((sum, i) => sum + toMinor(i.amount), 0))
const scheduled = computed(() => (form.value.schedule || []).reduce((sum, p) => sum + toMinor(p.amount), 0))
const money = minor => formatMoney(minor, form.value.currency || 'INR')

// Presets recalculate as prices change; editing a payment by hand switches to Custom.
watch(() => editing.value && [total.value, form.value.preset, form.value.end], () => {
  const f = form.value
  if (!editing.value || !PAYMENT_PRESETS[f.preset]) return
  f.schedule = total.value ? splitPayments(f.preset, total.value, f.end) : []
})
function choosePreset() {
  if (form.value.preset === 'custom' && !form.value.schedule.length)
    form.value.schedule = [{ label: 'Advance', amount: moneyInput(total.value), onAccept: true, due: '', milestone: '' }]
}
const customise = () => { form.value.preset = 'custom' }
function addPayment() {
  customise()
  form.value.schedule.push({ label: 'Payment ' + (form.value.schedule.length + 1), amount: moneyInput(Math.max(total.value - scheduled.value, 0)), onAccept: false, due: '', milestone: '' })
}
function removePayment(i) { customise(); form.value.schedule.splice(i, 1) }

function payload() {
  const f = form.value
  const isNew = f.clientChoice === NEW
  return {
    kind: f.kind, title: f.title, sender: f.sender,
    client: isNew ? '' : f.clientChoice, newClient: isNew ? f.newClient : '',
    contactName: f.contactName, contactEmail: f.contactEmail, company: f.company,
    intro: f.kind === 'proposal' ? f.intro : '', terms: f.terms, currency: lockedCurrency.value || f.currency,
    items: f.items.filter(i => i.title.trim() || i.amount).map(({ title, detail, amount, due, task }) => ({ title, detail, amount, due, task })),
    schedule: f.preset === 'none' ? [] : f.schedule.map(p => ({ ...p, due: p.onAccept ? '' : p.due })),
    start: f.start, end: f.end, validUntil: f.validUntil,
  }
}

const linkFor = p => location.origin + '/#proposal=' + p.token
function openDetails(id) {
  const p = desk.value.proposals.find(x => x.id === id)
  if (p) show('Proposal details', p)
}

async function saveProposal(sendIt) {
  const f = form.value, emailIt = sendIt && f.emailIt && desk.value.canEmail && !!f.contactEmail
  if (f.preset !== 'none' && total.value && scheduled.value !== total.value) {
    error.value = `The payment schedule adds up to ${money(scheduled.value)}, but the total is ${money(total.value)}.`
    return
  }
  const result = f.id
    ? await act('PATCH', '/api/proposals/' + f.id, { action: 'edit', ...payload() }, 'Draft saved')
    : await act('POST', '/api/proposals', payload(), 'Draft saved')
  if (!result) return
  const id = f.id || result.id
  if (sendIt) await sendProposal(id, emailIt)
  else openDetails(id)
}

async function sendProposal(id, emailIt) {
  const ok = await act('PATCH', '/api/proposals/' + id, { action: 'send', email: emailIt },
    emailIt ? 'Sent by email. Folio will remind you to follow up in 3 days.' : 'Ready to share. Copy the link and send it to your client.')
  if (!ok) await refresh()
  openDetails(id)
  if (!ok) error.value = notice.value
}

// Details dialog
const status = computed(() => {
  const p = form.value
  if (p.status === 'sent') {
    if (p.validUntil && p.validUntil < day()) return 'Expired on ' + formatDate(p.validUntil)
    return 'Sent ' + formatDate(p.sentAt) + ' · ' + (p.viewedAt ? 'opened ' + formatDate(p.viewedAt) : 'not opened yet')
  }
  if (p.status === 'accepted') return 'Accepted by ' + p.acceptedName + ' on ' + formatDate(p.respondedAt)
  if (p.status === 'declined') return 'Declined ' + formatDate(p.respondedAt)
  if (p.status === 'withdrawn') return 'Withdrawn ' + formatDate(p.respondedAt)
  return 'Draft · not sent'
})
const copied = ref(false)
async function copyLink() {
  try {
    await navigator.clipboard.writeText(linkFor(form.value))
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch {
    error.value = 'Copy failed. Select the link and copy it.'
  }
}
const emailAgain = () => act('PATCH', '/api/proposals/' + form.value.id, { action: 'email', email: true }, 'Emailed to ' + form.value.contactEmail)
const logFollow = () => act('PATCH', '/api/proposals/' + form.value.id, { action: 'follow', follow: form.value.nextFollow || '' }, 'Follow-up logged')
function withdraw() {
  if (confirm(`Withdraw “${form.value.title}”? The link will stop working.`))
    act('PATCH', '/api/proposals/' + form.value.id, { action: 'withdraw' }, 'Proposal withdrawn')
}
function remove() {
  if (confirm(`Delete the draft “${form.value.title}”?`)) act('DELETE', '/api/proposals/' + form.value.id, undefined, 'Draft deleted')
}

// Turn a stored proposal back into editor fields, for editing a draft or reusing a past one.
function editorFields(p, copy) {
  const isClient = desk.value.clients.includes(p.client)
  return {
    id: copy ? '' : p.id, kind: p.kind, title: copy ? p.title + ' (copy)' : p.title, sender: p.sender,
    clientChoice: isClient ? p.client : NEW, newClient: isClient ? '' : p.client,
    contactName: p.contactName, contactEmail: p.contactEmail, company: p.company, intro: p.intro, terms: p.terms, currency: p.currency,
    items: p.items.map(i => ({ ...i, amount: moneyInput(i.amount) })),
    preset: p.schedule.length ? 'custom' : 'none', schedule: p.schedule.map(s => ({ ...s, amount: moneyInput(s.amount) })),
    start: p.start, end: p.end, validUntil: copy || p.validUntil < day() ? day(14) : p.validUntil, emailIt: desk.value.canEmail,
  }
}
const edit = () => show('Edit proposal', editorFields(form.value, false))
const duplicate = () => show('New proposal', editorFields(form.value, true))
function openClient(name) {
  modal.value = ''
  page.value = 'Clients'
  client.value = name
}
const dueLabel = p => p.onAccept ? 'On acceptance' : [p.milestone, p.due && formatDate(p.due)].filter(Boolean).join(' · ') || 'Date to be agreed'
</script>

<template>
  <DeskDialog v-if="editing" :key="modal" :title="modal === 'Edit proposal' ? 'Edit draft' : 'New proposal or quote'" class="wide" @close="modal = ''">
    <form class="editor" @submit.prevent="saveProposal(true)">
      <div class="segmented" role="group" aria-label="Type">
        <button v-for="k in ['proposal', 'quote']" :key="k" type="button" :aria-pressed="form.kind === k" @click="form.kind = k">{{ k === 'quote' ? 'Quote' : 'Proposal' }}</button>
      </div>
      <p class="muted hint">{{ form.kind === 'quote' ? 'A quote is a priced list of work.' : 'A proposal adds a summary of the project above the price.' }} Either way the client accepts online, and Folio sets them up.</p>

      <fieldset>
        <legend>Client</legend>
        <label>Client
          <select v-model="form.clientChoice" @change="chooseClient">
            <option :value="NEW">New client…</option>
            <option v-for="c in clientOptions" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <label v-if="form.clientChoice === NEW">New client name<input v-model="form.newClient" required maxlength="120" placeholder="How they'll appear in Folio"></label>
        <div class="pair">
          <label>Contact name<input v-model="form.contactName" maxlength="120"></label>
          <label>Contact email<input v-model="form.contactEmail" type="email" maxlength="254"></label>
        </div>
        <label>Company (optional)<input v-model="form.company" maxlength="120"></label>
        <p class="muted hint">When they accept, this email gets an invitation to their client portal.</p>
      </fieldset>

      <fieldset>
        <legend>{{ form.kind === 'quote' ? 'Quote' : 'Proposal' }}</legend>
        <label>Title<input v-model="form.title" required maxlength="120" placeholder="e.g. Website redesign"></label>
        <label>From<input v-model="form.sender" required maxlength="120" placeholder="Your name or business name"></label>
        <label v-if="form.kind === 'proposal'">Summary<textarea v-model="form.intro" rows="4" maxlength="5000" placeholder="The problem, what you'll do, and what the client gets."></textarea></label>
      </fieldset>

      <fieldset>
        <legend>Work and prices</legend>
        <div v-for="(item, i) in form.items" :key="i" class="item">
          <label class="grow">Item {{ i + 1 }}<input v-model="item.title" :required="i === 0" maxlength="120" placeholder="e.g. Homepage design"></label>
          <label class="price">Price<input v-model="item.amount" inputmode="decimal" placeholder="Included"></label>
          <label class="date">Due (optional)<input v-model="item.due" type="date"></label>
          <button v-if="form.items.length > 1" type="button" class="close" :aria-label="'Remove item ' + (i + 1)" @click="form.items.splice(i, 1)"><DeskIcon name="close" :size="16" /></button>
          <label class="detail">Details (optional)<input v-model="item.detail" maxlength="500"></label>
          <label class="check"><input v-model="item.task" type="checkbox"> Add to my tasks when accepted</label>
        </div>
        <div class="total-row">
          <button type="button" class="link" @click="form.items.push(blankItem())">Add item</button>
          <span>Total <strong>{{ money(total) }}</strong></span>
        </div>
        <div class="pair">
          <label>Currency
            <select v-model="form.currency" :disabled="!!lockedCurrency"><option v-for="c in CURRENCIES" :key="c">{{ c }}</option></select>
          </label>
          <label>Valid until<input v-model="form.validUntil" type="date" :min="day()"></label>
        </div>
        <p v-if="lockedCurrency" class="muted hint">{{ form.clientChoice }} is billed in {{ lockedCurrency }}.</p>
        <div class="pair">
          <label>Start date (optional)<input v-model="form.start" type="date"></label>
          <label>Complete by (optional)<input v-model="form.end" type="date" :min="form.start || undefined"></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Payment plan</legend>
        <label>Plan
          <select v-model="form.preset" @change="choosePreset">
            <option v-for="(p, key) in PAYMENT_PRESETS" :key="key" :value="key">{{ p.label }}</option>
            <option value="custom">Custom</option>
            <option value="none">No payment plan</option>
          </select>
        </label>
        <template v-if="form.preset !== 'none'">
          <div v-for="(p, i) in form.schedule" :key="i" class="phase" @input="customise">
            <label>Payment<input v-model="p.label" required maxlength="60"></label>
            <label>Amount<input v-model="p.amount" required inputmode="decimal"></label>
            <label>Due
              <select v-model="p.onAccept" @change="customise"><option :value="true">On acceptance</option><option :value="false">Later</option></select>
            </label>
            <button type="button" class="close" :aria-label="'Remove ' + p.label" @click="removePayment(i)"><DeskIcon name="close" :size="16" /></button>
            <template v-if="!p.onAccept">
              <label>Milestone (optional)<input v-model="p.milestone" maxlength="120" placeholder="e.g. On completion"></label>
              <label>Date (optional)<input v-model="p.due" type="date"></label>
            </template>
          </div>
          <div class="total-row">
            <button type="button" class="link" @click="addPayment">Add payment</button>
            <span :class="{ urgent: total && scheduled !== total }">Scheduled <strong>{{ money(scheduled) }}</strong> of {{ money(total) }}</span>
          </div>
        </template>
      </fieldset>

      <label>Terms and notes (optional)<textarea v-model="form.terms" rows="3" maxlength="3000" placeholder="Revisions included, what's out of scope, payment method…"></textarea></label>
      <label v-if="desk.canEmail" class="check"><input v-model="form.emailIt" type="checkbox" :disabled="!form.contactEmail"> Email the link to {{ form.contactEmail || 'the contact' }} when I send it</label>

      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <div class="submit">
        <button type="button" class="outline" @click="modal = ''">Cancel</button>
        <button type="button" class="outline" :disabled="busy" @click="saveProposal(false)">Save draft</button>
        <button class="primary" :disabled="busy">{{ busy ? 'Saving…' : 'Save and send' }}</button>
      </div>
    </form>
  </DeskDialog>

  <DeskDialog v-else-if="modal === 'Proposal details'" :key="modal + form.id" :title="form.kind === 'quote' ? 'Quote' : 'Proposal'" class="wide" @close="modal = ''">
    <div class="subject">
      <h3>{{ form.title }}</h3>
      <p class="muted">{{ form.client }}{{ form.newClient ? ' · new client' : '' }} · {{ formatMoney(form.total, form.currency) }}</p>
    </div>
    <dl class="facts">
      <dt>Status</dt><dd>{{ proposalStatus[form.status] }} · {{ status }}</dd>
      <template v-if="form.validUntil && form.status === 'sent'"><dt>Valid until</dt><dd>{{ formatDate(form.validUntil) }}</dd></template>
      <template v-if="form.follow"><dt>Follow up</dt><dd :class="{ urgent: form.follow <= day() }">{{ formatDate(form.follow) }}</dd></template>
      <template v-if="form.declineReason"><dt>Reason</dt><dd>{{ form.declineReason }}</dd></template>
      <template v-if="form.contactEmail"><dt>Contact</dt><dd>{{ [form.contactName, form.contactEmail].filter(Boolean).join(' · ') }}</dd></template>
    </dl>

    <div v-if="form.status !== 'draft' && form.status !== 'withdrawn'" class="share">
      <label>Client link<input :value="linkFor(form)" readonly @focus="$event.target.select()"></label>
      <div class="act">
        <button class="primary" @click="copyLink"><DeskIcon name="copy" :size="16" />{{ copied ? 'Copied' : 'Copy link' }}</button>
        <a class="outline" :href="linkFor(form)" target="_blank" rel="noopener">Preview</a>
        <button v-if="form.status === 'sent' && desk.canEmail && form.contactEmail" class="outline" :disabled="busy" @click="emailAgain">Email to client</button>
      </div>
    </div>

    <ul class="lines">
      <li v-for="(item, i) in form.items" :key="i"><span>{{ item.title }}<small v-if="item.due"> · due {{ formatDate(item.due) }}</small></span><b>{{ item.amount ? formatMoney(item.amount, form.currency) : 'Included' }}</b></li>
      <li v-for="(p, i) in form.schedule" :key="'p' + i" class="pay"><span>{{ p.label }}<small> · {{ dueLabel(p) }}</small></span><b>{{ formatMoney(p.amount, form.currency) }}</b></li>
    </ul>

    <div v-if="form.status === 'draft'" class="act">
      <button class="primary" :disabled="busy" @click="sendProposal(form.id, false)">Send · get link</button>
      <button v-if="desk.canEmail && form.contactEmail" class="outline" :disabled="busy" @click="sendProposal(form.id, true)">Send by email</button>
      <button class="outline" @click="edit">Edit</button>
    </div>
    <form v-if="form.status === 'sent'" class="panel" @submit.prevent="logFollow">
      <label>Followed up? Next follow-up (optional)<input v-model="form.nextFollow" type="date" :min="day(1)"></label>
      <button class="outline" :disabled="busy">Log follow-up</button>
    </form>
    <div v-if="form.status === 'accepted'" class="act">
      <button class="primary" @click="openClient(form.client)">Open {{ form.client }}</button>
    </div>

    <p v-if="error" role="alert" class="urgent">{{ error }}</p>
    <div class="footer">
      <button class="link" @click="duplicate">Duplicate as new draft</button>
      <button v-if="form.status === 'sent'" class="link danger" :disabled="busy" @click="withdraw">Withdraw</button>
      <button v-if="form.status === 'draft'" class="link danger" :disabled="busy" @click="remove">Delete draft</button>
    </div>
  </DeskDialog>
</template>

<style scoped>
dialog.wide { width:min(680px, calc(100vw - 32px)); max-height:min(92vh, 900px) }
.editor { display:grid; gap:var(--s-4) }
.hint { font-size:var(--t-sm); margin-top:calc(var(--s-2) * -1) }
fieldset { display:grid; gap:var(--s-3); border:0; padding:0; margin:0; padding-top:var(--s-3); border-top:1px solid var(--line) }
legend { padding:0 0 var(--s-1); font-weight:700; font-size:var(--t-md) }
fieldset .hint { margin-top:calc(var(--s-1) * -1) }
.pair { display:grid; grid-template-columns:1fr 1fr; gap:var(--s-3) }
.item, .phase { display:grid; gap:var(--s-2) var(--s-3); align-items:end; padding:var(--s-3); border-radius:var(--r); background:var(--rail) }
.item { grid-template-columns:minmax(0,1fr) 7.5rem 9.5rem 30px }
.item .detail { grid-column:1 / 4 }
.item .check { grid-column:1 / -1 }
.phase { grid-template-columns:minmax(0,1fr) 7.5rem 9rem 30px }
.phase > label:nth-of-type(4) { grid-column:1 / 2 }
.phase > label:nth-of-type(5) { grid-column:2 / 4 }
.item .close, .phase .close { margin-bottom:1px }
.check { display:flex; align-items:center; gap:var(--s-2); font-weight:500 }
.total-row { display:flex; justify-content:space-between; align-items:center; gap:var(--s-3); font-size:var(--t-sm) }
.total-row strong { font-size:var(--t-md); font-variant-numeric:tabular-nums }
.submit { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:var(--s-2); padding-top:var(--s-2); border-top:1px solid var(--line) }
.subject h3 { font-size:var(--t-lg); font-weight:700; overflow-wrap:anywhere }
.subject p { font-size:var(--t-sm); margin-top:2px }
.facts { display:grid; grid-template-columns:auto minmax(0,1fr); gap:6px var(--s-4); padding:var(--s-3) 0; border-block:1px solid var(--line); font-size:var(--t-sm) }
.facts dt { color:var(--muted) }
.facts dd { overflow-wrap:anywhere }
.share { display:grid; gap:var(--s-2) }
.share input { font-size:var(--t-sm) }
.act { display:flex; flex-wrap:wrap; gap:var(--s-2) }
.act a, .act button { display:inline-flex; align-items:center; gap:6px; text-decoration:none }
.lines { list-style:none; padding:0; margin:0; font-size:var(--t-sm) }
.lines li { display:flex; justify-content:space-between; gap:var(--s-3); padding:6px 0; border-bottom:1px dashed var(--line-strong) }
.lines li.pay { color:var(--ink-2) }
.lines li.pay:first-of-type, .lines li:not(.pay) + .pay { border-top:1px solid var(--ink); margin-top:var(--s-2) }
.lines small { color:var(--muted) }
.lines b { font-weight:650; font-variant-numeric:tabular-nums; white-space:nowrap }
.panel { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:var(--s-2); align-items:end; padding:var(--s-3); background:var(--rail); border-radius:var(--r) }
.footer { display:flex; flex-wrap:wrap; justify-content:space-between; gap:var(--s-3); padding-top:var(--s-3); border-top:1px solid var(--line) }
.link.danger { color:var(--problem) }
@media (max-width:560px) {
  .pair, .panel { grid-template-columns:1fr }
  .item, .phase { grid-template-columns:minmax(0,1fr) 7rem 30px }
  .item .date { grid-column:1 / 3 }
  .item .detail { grid-column:1 / -1 }
  .phase > label:nth-of-type(3) { grid-column:1 / 3 }
  .phase > label:nth-of-type(4), .phase > label:nth-of-type(5) { grid-column:1 / -1 }
}
</style>
