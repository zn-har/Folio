<script setup>
import { day, requestDue, statusLabel } from '#shared/desk.js'

const { desk, show } = useDesk()
const filter = ref('Open')
const list = computed(() => desk.value.requests
  .filter(r => r.done === (filter.value === 'Completed'))
  .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')))
</script>

<template>
  <section>
    <div class="bar">
      <div class="tabs" role="group" aria-label="Request status">
        <button v-for="s in ['Open', 'Completed']" :key="s" :class="{ selected: filter === s }" :aria-pressed="filter === s" @click="filter = s">{{ s }}</button>
      </div>
      <span class="count">{{ list.length }} {{ list.length === 1 ? 'request' : 'requests' }}</span>
    </div>
    <DeskRow v-for="r in list" :key="r.id" :sig="signifier(r)" :title="r.title" :subtitle="r.client + ' · ' + statusLabel[r.status] + (r.done ? '' : ' · Waiting on: ' + r.owner)"
      :status="requestDue(r)" :urgent="!r.done && !!r.date && r.date < day()" @click="show('Request details', r)" />
    <p v-if="!list.length" class="empty">{{ filter === 'Open' ? 'No open requests. Use New to ask a client for something or add your own task.' : 'No completed requests yet.' }}</p>
  </section>
</template>

<style scoped>
.bar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:var(--s-3); padding-bottom:var(--s-3); border-bottom:1px solid var(--ink) }
.count { font-size:var(--t-sm); color:var(--muted) }
</style>
