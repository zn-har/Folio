<script setup>
import { formatDate, formatMoney } from '#shared/desk.js'

// Public proposal page: anyone with the link can read it and accept or decline. No sign-in needed.
const props = defineProps({ token: { type: String, required: true } })
const proposal = ref(null), failure = ref(''), error = ref(''), busy = ref(false)
const name = ref(''), agree = ref(false), declining = ref(false), reason = ref(''), result = ref(null)

const noun = computed(() => proposal.value?.kind === 'quote' ? 'quote' : 'proposal')
const money = minor => formatMoney(minor, proposal.value.currency)
const open = computed(() => proposal.value?.status === 'sent' && !proposal.value.expired)
const paragraphs = text => text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
const dueLabel = p => p.onAccept ? 'On acceptance' : [p.milestone, p.due && formatDate(p.due)].filter(Boolean).join(' · ') || 'To be agreed'

async function load() {
  try {
    proposal.value = await $fetch('/api/proposal', { query: { token: props.token } })
    document.title = proposal.value.title + ' · ' + proposal.value.sender
  } catch (e) {
    failure.value = e.statusCode === 429 ? 'Too many requests. Wait a few minutes and reload.' : 'This link is no longer available. Ask the sender for a new one.'
  }
}

async function respond(action) {
  busy.value = true; error.value = ''
  try {
    result.value = await $fetch('/api/proposal', { method: 'POST', body: {
      token: props.token, action, version: proposal.value.sentAt, name: name.value, agree: agree.value, reason: reason.value,
    } })
    result.value.action = action
    await load()
  } catch (e) {
    error.value = e.data?.statusMessage || 'Could not save your answer. Check your connection and try again.'
    if (e.statusCode === 409) await load()
  } finally {
    busy.value = false
  }
}

function setUpPortal() {
  const params = new URLSearchParams({ invite: result.value.invite, email: result.value.email })
  location.replace('/#' + params)
  location.reload()
}
onMounted(load)
</script>

<template>
  <div class="proposal-shell">
    <header class="portal-bar"><div class="brand">Folio<span>.</span></div></header>
    <p v-if="proposal?.preview" class="preview">Preview of what your client sees. Open the link in a private window to try accepting it.</p>

    <main class="doc">
      <p v-if="failure" class="empty">{{ failure }}</p>
      <template v-else-if="proposal">
        <header class="doc-head">
          <p class="eyebrow">{{ noun === 'quote' ? 'Quote' : 'Proposal' }} from {{ proposal.sender }}</p>
          <h1>{{ proposal.title }}</h1>
          <p class="muted">
            Prepared for {{ [proposal.contactName, proposal.company || proposal.client].filter(Boolean).join(', ') }}
            · {{ formatDate(proposal.sentAt) }}<template v-if="proposal.validUntil"> · Valid until {{ formatDate(proposal.validUntil) }}</template>
          </p>
        </header>

        <section v-if="proposal.intro" class="intro">
          <p v-for="(p, i) in paragraphs(proposal.intro)" :key="i">{{ p }}</p>
        </section>

        <section>
          <h2>{{ noun === 'quote' ? 'Items' : 'Scope and price' }}</h2>
          <ul class="items">
            <li v-for="(item, i) in proposal.items" :key="i">
              <div>
                <strong>{{ item.title }}</strong>
                <small v-if="item.detail">{{ item.detail }}</small>
                <small v-if="item.due">Delivered by {{ formatDate(item.due) }}</small>
              </div>
              <span class="amount">{{ item.amount ? money(item.amount) : 'Included' }}</span>
            </li>
          </ul>
          <p class="total"><span>Total</span><strong>{{ money(proposal.total) }}</strong></p>
          <p v-if="proposal.start || proposal.end" class="muted timeline">
            Timeline: {{ proposal.start ? 'starts ' + formatDate(proposal.start) : 'start to be agreed' }}{{ proposal.end ? ', complete by ' + formatDate(proposal.end) : '' }}
          </p>
        </section>

        <section v-if="proposal.schedule.length">
          <h2>Payment plan</h2>
          <ul class="items">
            <li v-for="(p, i) in proposal.schedule" :key="i">
              <div><strong>{{ p.label }}</strong><small>{{ dueLabel(p) }}</small></div>
              <span class="amount">{{ money(p.amount) }}</span>
            </li>
          </ul>
        </section>

        <section v-if="proposal.terms">
          <h2>Terms</h2>
          <p v-for="(p, i) in paragraphs(proposal.terms)" :key="i" class="terms">{{ p }}</p>
        </section>

        <section class="answer" aria-live="polite">
          <template v-if="proposal.status === 'accepted'">
            <h2>Accepted</h2>
            <p>{{ proposal.acceptedName }} accepted this {{ noun }} on {{ formatDate(proposal.respondedAt) }}.</p>
            <template v-if="result?.action === 'accept'">
              <template v-if="result.invite">
                <p>Next, set a password for your client portal. That's where you'll share files, agree dates and book meetings with {{ proposal.sender }}.</p>
                <button class="primary big" @click="setUpPortal">Set up your portal</button>
              </template>
              <p v-else-if="result.hasAccount">Sign in to your client portal to see the project. <a href="/">Go to your portal</a></p>
              <p v-else>{{ proposal.sender }} will be in touch with the next steps.</p>
            </template>
          </template>
          <template v-else-if="proposal.status === 'declined'">
            <h2>Declined</h2>
            <p>This {{ noun }} was declined. {{ result?.action === 'decline' ? 'Thanks for letting ' + proposal.sender + ' know.' : '' }}</p>
          </template>
          <p v-else-if="proposal.expired" class="empty">This {{ noun }} expired on {{ formatDate(proposal.validUntil) }}. Ask {{ proposal.sender }} for an updated one.</p>

          <template v-else-if="open && !declining">
            <h2>Accept this {{ noun }}</h2>
            <form class="accept" @submit.prevent="respond('accept')">
              <label>Your full name<input v-model="name" required maxlength="120" autocomplete="name" :disabled="proposal.preview"></label>
              <label class="check"><input v-model="agree" type="checkbox" required :disabled="proposal.preview"> I accept the scope, price and payment plan above.</label>
              <p v-if="error" role="alert" class="urgent">{{ error }}</p>
              <div class="buttons">
                <button class="primary big" :disabled="busy || proposal.preview">{{ busy ? 'One moment…' : 'Accept ' + noun }}</button>
                <button type="button" class="link" :disabled="proposal.preview" @click="declining = true; error = ''">Decline</button>
              </div>
            </form>
          </template>
          <template v-else-if="open">
            <h2>Decline this {{ noun }}</h2>
            <form class="accept" @submit.prevent="respond('decline')">
              <label>Anything {{ proposal.sender }} should know? (optional)<textarea v-model="reason" rows="3" maxlength="500"></textarea></label>
              <p v-if="error" role="alert" class="urgent">{{ error }}</p>
              <div class="buttons">
                <button class="outline" :disabled="busy">Decline {{ noun }}</button>
                <button type="button" class="link" @click="declining = false">Back</button>
              </div>
            </form>
          </template>
        </section>
      </template>
      <p v-else class="empty">Opening…</p>
    </main>
  </div>
</template>

<style scoped>
.portal-bar { display:flex; align-items:center; padding:var(--s-3) var(--s-5); border-bottom:1px dashed var(--line-strong) }
.portal-bar .brand { padding:0; font-size:1.1875rem }
.preview { padding:8px var(--s-5); background:var(--rail); color:var(--ink-2); font-size:var(--t-sm); text-align:center }
.doc { max-width:720px; margin:0 auto; padding:var(--s-6) var(--s-5) var(--s-7); display:grid; gap:var(--s-6) }
.doc-head { display:grid; gap:var(--s-2) }
.eyebrow { font-size:var(--t-sm); font-weight:650; color:var(--marker-ink) }
.doc-head h1 { font-size:var(--t-2xl); line-height:1.2; overflow-wrap:anywhere }
.doc-head .muted { font-size:var(--t-sm) }
.intro, section { display:grid; gap:var(--s-3) }
.intro p, .terms { max-width:62ch; line-height:1.6; white-space:pre-line }
h2 { font-size:var(--t-lg); padding-bottom:var(--s-2); border-bottom:1px solid var(--ink) }
.items { list-style:none; padding:0; margin:0 }
.items li { display:flex; justify-content:space-between; align-items:baseline; gap:var(--s-4); padding:var(--s-3) 0; border-bottom:1px dashed var(--line-strong) }
.items li div { display:grid; gap:2px; min-width:0 }
.items strong { font-weight:600; overflow-wrap:anywhere }
.items small { color:var(--muted); font-size:var(--t-sm) }
.amount { font-variant-numeric:tabular-nums; white-space:nowrap }
.total { display:flex; justify-content:space-between; align-items:baseline; font-size:var(--t-lg) }
.total strong { font-size:var(--t-xl); font-variant-numeric:tabular-nums }
.timeline { font-size:var(--t-sm) }
.answer { padding:var(--s-5); border-radius:var(--r-lg); background:var(--rail) }
.answer h2 { border:0; padding:0 }
.accept { display:grid; gap:var(--s-4); max-width:28rem }
.check { display:flex; align-items:flex-start; gap:var(--s-2); font-weight:500 }
.check input { margin-top:3px }
.buttons { display:flex; align-items:center; gap:var(--s-4) }
.big { min-height:40px; padding-inline:var(--s-5); justify-self:start }
@media (max-width:760px) {
  .portal-bar { padding:var(--s-3) var(--s-4) }
  .doc { padding:var(--s-5) var(--s-4) var(--s-6) }
  .answer { padding:var(--s-4) }
}
</style>
