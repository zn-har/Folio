<script setup>
defineProps({ title: String, subtitle: String, status: String, sig: { type: String, default: 'task' }, urgent: Boolean })
</script>

<template>
  <button class="row" type="button" :data-done="sig === 'done' || undefined">
    <span class="sig" :data-sig="sig"><DeskIcon :name="sig" :size="18" /><span class="sr">{{ signifierLabels[sig] }}:</span></span>
    <span class="rowtext"><strong>{{ title }}</strong><small v-if="subtitle">{{ subtitle }}</small></span>
    <span :class="['status', { urgent }]">{{ status }}</span>
  </button>
</template>
