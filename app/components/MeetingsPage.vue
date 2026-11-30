<script setup>
import { formatWhen } from '#shared/desk.js'
const { desk, upcoming, show } = useDesk()
const past = computed(() => desk.value.meetings
  .filter(m => m.canceled || new Date(m.when) < new Date())
  .sort((a, b) => b.when.localeCompare(a.when)))
</script>

<template>
  <section class="meetings">
    <div class="bar">
      <p class="muted">Ask a client to pick a time from your booking page, or add a meeting from New.</p>
      <button class="outline" @click="show('Ask client to book a time', { title: 'Choose a meeting time' })">Ask client to book a time</button>
    </div>
    <div class="loghead"><h2>Upcoming</h2><span class="count">{{ upcoming.length }}</span></div>
    <DeskRow v-for="m in upcoming" :key="m.id" :sig="signifier(m)" :title="m.title" :subtitle="m.client"
      :status="formatWhen(m.when)" @click="show('Meeting details', m)" />
    <p v-if="!upcoming.length" class="empty">No upcoming meetings.</p>
    <template v-if="past.length">
      <div class="loghead later"><h2>Past and canceled</h2><span class="count">{{ past.length }}</span></div>
      <DeskRow v-for="m in past" :key="m.id" :sig="signifier(m)" :title="m.title" :subtitle="m.client"
        :status="m.canceled ? 'Canceled' : formatWhen(m.when)" @click="show('Meeting details', m)" />
    </template>
  </section>
</template>

<style scoped>
.bar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:var(--s-3); margin-bottom:var(--s-5) }
.bar p { font-size:var(--t-sm) }
.later { margin-top:var(--s-6) }
</style>
