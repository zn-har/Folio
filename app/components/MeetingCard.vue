<script setup>
import { formatDate } from '#shared/desk.js'
const props = defineProps({ meeting: Object, blocker: String })
defineEmits(['details'])
const date = computed(() => new Date(props.meeting.when))
</script>

<template>
  <button class="meeting" @click="$emit('details')">
    <span class="calendar">{{ formatDate(date) }}</span>
    <span>
      <strong>{{ meeting.title }}</strong>
      <small>{{ meeting.client }}</small>
      <small>{{ date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) }}</small>
      <small v-if="blocker" class="urgent">{{ blocker }} pending</small>
    </span>
  </button>
</template>
