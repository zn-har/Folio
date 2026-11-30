<script setup>
defineProps({ title: String })
const emit = defineEmits(['close'])
const dialog = ref()
let opener = null
onMounted(() => {
  // Remember what opened the dialog so keyboard focus can go back to it.
  opener = document.activeElement
  dialog.value.showModal()
})
onBeforeUnmount(() => {
  if (opener?.isConnected) opener.focus()
})
</script>

<template>
  <dialog ref="dialog" :aria-label="title" @cancel.prevent="emit('close')">
    <header>
      <h2>{{ title }}</h2>
      <button class="close" aria-label="Close dialog" @click="emit('close')"><DeskIcon name="close" :size="18" /></button>
    </header>
    <div class="dialog-body"><slot /></div>
  </dialog>
</template>
