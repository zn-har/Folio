<script setup>
import { day, formatDate, formatMoney } from '#shared/desk.js'

const { desk, show } = useDesk()
const filter = ref('Open')
const groups = { Open: ['draft', 'sent'], Accepted: ['accepted'], Closed: ['declined', 'withdrawn'] }
const list = computed(() => (desk.value.proposals || []).filter(p => groups[filter.value].includes(p.status)))
const expired = p => p.status === 'sent' && p.validUntil && p.validUntil < day()
const followDue = p => p.status === 'sent' && p.follow && p.follow <= day()

function sig(p) {
  if (p.status === 'draft') return 'task'
  if (p.status === 'sent') return followDue(p) ? 'follow' : 'waiting'
  return 'done'
}
function status(p) {
  if (p.status === 'draft') return 'Draft'
  if (p.status === 'sent') {
    if (expired(p)) return 'Expired ' + formatDate(p.validUntil)
    if (followDue(p)) return 'Follow up ' + formatDate(p.follow)
    return (p.viewedAt ? 'Opened ' + formatDate(p.viewedAt) : 'Sent ' + formatDate(p.sentAt)) + ' · not answered'
  }
  if (p.status === 'accepted') return 'Accepted ' + formatDate(p.respondedAt)
  return (p.status === 'declined' ? 'Declined ' : 'Withdrawn ') + formatDate(p.respondedAt)
}
const subtitle = p => [p.client + (p.newClient ? ' (new)' : ''), p.kind === 'quote' ? 'Quote' : 'Proposal', p.total ? formatMoney(p.total, p.currency) : '']
  .filter(Boolean).join(' · ')
</script>

<template>
  <section>
    <div class="bar">
      <div class="tabs" role="group" aria-label="Proposal status">
        <button v-for="s in Object.keys(groups)" :key="s" :class="{ selected: filter === s }" :aria-pressed="filter === s" @click="filter = s">{{ s }}</button>
      </div>
      <button class="outline" @click="show('New proposal')"><DeskIcon name="plus" :size="14" />New proposal</button>
    </div>
    <DeskRow v-for="p in list" :key="p.id" :sig="sig(p)" :title="p.title" :subtitle="subtitle(p)" :status="status(p)"
      :urgent="expired(p) || followDue(p)" @click="show('Proposal details', p)" />
    <div v-if="!list.length" class="empty">
      <template v-if="filter === 'Open'">
        <p><strong>No open proposals.</strong></p>
        <p>Send a proposal or quote as a link. When the client accepts, Folio adds the client, sets the fee, timeline and payment plan, creates your tasks and invites them to their portal.</p>
      </template>
      <p v-else-if="filter === 'Accepted'">Accepted proposals show up here.</p>
      <p v-else>Declined and withdrawn proposals show up here.</p>
    </div>
  </section>
</template>

<style scoped>
.bar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:var(--s-3); padding-bottom:var(--s-3); border-bottom:1px solid var(--ink) }
.bar .outline { display:inline-flex; align-items:center; gap:6px }
.empty p:last-child { max-width:38rem }
</style>
