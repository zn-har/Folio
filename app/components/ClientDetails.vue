<script setup>
import { formatDate } from '#shared/desk.js'

const props = defineProps({ client: { type: String, required: true } })
const { desk, act, busy } = useDesk()
const contact = computed(() => desk.value.contacts[props.client])
const notes = computed(() => desk.value.notes.filter(n => n.client === props.client))
const fields = { name: 'Contact name', email: 'Email', phone: 'Phone', company: 'Company' }
const hasContact = computed(() => Object.values(contact.value || {}).some(Boolean))
const draft = ref(null), note = ref(''), writing = ref(false)
const editing = ref(null)
function editNote(entry) {
  editing.value = { noteId: entry.id, note: entry.body, revision: entry.history.length }
}
async function saveNote() {
  if (await act('PATCH', '/api/clients', { name: props.client, ...editing.value }, 'Note updated')) editing.value = null
}
async function saveContact() {
  if (await act('PATCH', '/api/clients', { name: props.client, contact: draft.value }, 'Contact details saved')) draft.value = null
}
async function addNote() {
  if (await act('PATCH', '/api/clients', { name: props.client, note: note.value }, 'Note added')) note.value = ''
}
</script>

<template>
  <section class="details">
    <div class="loghead"><h2>Contact</h2><button v-if="!draft && hasContact" class="link" @click="draft = { ...contact }">Edit details</button></div>
    <form v-if="draft" class="stack" @submit.prevent="saveContact">
      <label v-for="(label, key) in fields" :key="key">{{ label }}
        <input v-model="draft[key]" :type="key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'" :maxlength="key === 'email' ? 254 : 120">
      </label>
      <div class="btns"><button class="primary" :disabled="busy">Save details</button><button type="button" class="link" @click="draft = null">Cancel</button></div>
    </form>
    <dl v-else-if="hasContact" class="contact">
      <template v-for="(label, key) in fields" :key="key">
        <dt v-if="contact[key]">{{ label }}</dt><dd v-if="contact[key]">
          <a v-if="key === 'email'" :href="'mailto:' + contact[key]">{{ contact[key] }}</a>
          <a v-else-if="key === 'phone'" :href="'tel:' + contact[key]">{{ contact[key] }}</a>
          <template v-else>{{ contact[key] }}</template>
        </dd>
      </template>
    </dl>
    <button v-else class="link add-contact" @click="draft = { ...contact }">Add contact details</button>

    <div class="loghead notes-head"><h2>Private notes</h2><span class="count">{{ notes.length }}</span></div>
    <article v-for="entry in notes" :key="entry.id" class="note">
      <form v-if="editing?.noteId === entry.id" class="stack" @submit.prevent="saveNote">
        <label>Edit private note<textarea v-model="editing.note" required maxlength="5000" rows="3"></textarea></label>
        <div class="btns"><button class="primary" :disabled="busy || !editing.note.trim()">Save note</button>
          <button type="button" class="link" @click="editing = null">Cancel</button></div>
      </form>
      <template v-else>
        <p>{{ entry.body }}</p>
        <div class="meta">
          <small>{{ formatDate(entry.createdAt) }}<template v-if="entry.updatedAt"> · Edited {{ formatDate(entry.updatedAt) }}</template></small>
          <button class="link" :disabled="busy || !!editing" @click="editNote(entry)">Edit</button>
        </div>
      </template>
      <details v-if="entry.history.length">
        <summary>Previous versions ({{ entry.history.length }})</summary>
        <div v-for="version in entry.history" :key="version.revision" class="version">
          <small>{{ formatDate(version.savedAt) }}</small>
          <p>{{ version.body }}</p>
        </div>
      </details>
    </article>
    <form class="stack add" @submit.prevent="addNote">
      <label><span class="sr">Add a private note</span>
        <textarea v-model="note" required maxlength="5000" :rows="writing || note ? 3 : 1" placeholder="Add a private note…"
          @focus="writing = true" @blur="writing = false"></textarea>
      </label>
      <button v-if="note.trim()" class="outline" :disabled="busy">Add note</button>
    </form>
  </section>
</template>

<style scoped>
.loghead { align-items:center }
.stack { display:grid; gap:var(--s-3); margin-top:var(--s-3); justify-items:start }
.stack label { width:100% }
.btns { display:flex; align-items:center; gap:var(--s-3) }
.contact { display:grid; grid-template-columns:auto minmax(0,1fr); gap:6px var(--s-4); padding-top:var(--s-3); font-size:var(--t-sm) }
.contact dt { color:var(--muted) }
.contact dd { overflow-wrap:anywhere }
.none { padding-top:var(--s-3); color:var(--muted); font-size:var(--t-sm) }
.notes-head { margin-top:var(--s-6) }
.note { padding:10px 0; border-bottom:1px solid var(--line) }
.note p { white-space:pre-wrap; overflow-wrap:anywhere }
.meta { display:flex; align-items:center; justify-content:space-between; gap:var(--s-3); margin-top:4px }
.meta small, .version small { color:var(--muted) }
summary { cursor:pointer; font-size:var(--t-sm); color:var(--muted); margin-top:4px }
summary:hover { color:var(--ink) }
.version { margin-top:var(--s-2); padding-left:var(--s-3); border-left:1px solid var(--line-strong) }
.version p { color:var(--ink-2) }
.add { margin-top:var(--s-3) }
.add textarea { min-height:0; resize:vertical }
.add-contact { margin-top:var(--s-3) }
</style>
