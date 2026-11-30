<script setup>
const props = defineProps({ setupNeeded: Boolean, token: String, email: String })
const email = ref(props.email || ''), password = ref(''), setupKey = ref(''), error = ref(''), busy = ref(false)
const action = computed(() => props.token ? 'accept' : props.setupNeeded ? 'setup' : 'login')
const title = computed(() => ({ setup: 'Create your freelancer account', accept: 'Accept your invitation', login: 'Sign in' })[action.value])
const lead = computed(() => ({
  setup: 'Set up the one owner account for this workspace.',
  accept: 'Choose a password to open your client portal.',
  login: 'Your client workspace.',
})[action.value])
async function submit() {
  busy.value = true; error.value = ''
  try {
    await $fetch('/api/auth', { method: 'POST', body: { action: action.value, email: email.value, password: password.value, token: props.token, setupKey: setupKey.value } })
    location.replace(location.pathname)
  } catch (e) { error.value = e.data?.statusMessage || 'Unable to sign in. Please check your details.' }
  finally { busy.value = false }
}
</script>

<template>
  <main class="auth">
    <div class="brand">Folio<span>.</span></div>
    <h2>{{ title }}</h2>
    <p class="lead">{{ lead }}</p>
    <form @submit.prevent="submit">
      <label v-if="action === 'setup'">Setup key<input v-model="setupKey" type="password" autocomplete="off"></label>
      <label>{{ action === 'accept' ? 'Email' : 'Email or username' }}<input v-model="email" :type="action === 'accept' ? 'email' : 'text'" autocomplete="username" required></label>
      <label>Password<input v-model="password" type="password" :autocomplete="action === 'login' ? 'current-password' : 'new-password'" :minlength="action === 'login' ? 1 : 12" required></label>
      <small v-if="action !== 'login'" class="muted">Use at least 12 characters.</small>
      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <button class="primary" :disabled="busy">{{ busy ? 'One moment…' : title }}</button>
    </form>
  </main>
</template>

<style scoped>
.auth h2 { margin-bottom:var(--s-1) }
.lead { color:var(--muted); margin-bottom:var(--s-5) }
</style>
