<script setup>
const props=defineProps({title:String})
const emit=defineEmits(['close'])
const dialog=ref()
onMounted(()=>dialog.value.showModal())
</script><template><dialog ref="dialog" @cancel.prevent="emit('close')" :aria-label="title"><header><h2>{{title}}</h2><button class="close" aria-label="Close dialog" @click="emit('close')">×</button></header><slot/></dialog></template>
