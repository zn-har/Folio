<script setup>
const props = defineProps({ setupNeeded: Boolean, token: String, resetToken: String, email: String, canReset: Boolean, turnstileKey: String })
const email = ref(props.email || ''), password = ref(''), setupKey = ref(''), error = ref(''), busy = ref(false)
const forgetting = ref(false), sent = ref(false)
const passwordConfirmation = ref('')
const showPassword = ref(false)
const showPasswordConfirmation = ref(false)
const passwordId = useId()
const passwordConfirmationId = useId()
const action = computed(() => props.resetToken ? 'reset' : props.token ? 'accept' : props.setupNeeded ? 'setup' : forgetting.value ? 'forgot' : 'login')
watch(action, () => {
  showPassword.value = false
  showPasswordConfirmation.value = false
})
const title = computed(() => ({
  setup: 'Create your freelancer account', accept: 'Accept your invitation', login: 'Sign in',
  forgot: 'Reset your password', reset: 'Choose a new password',
})[action.value])
const lead = computed(() => ({
  setup: 'Set up the one owner account for this workspace.',
  accept: 'Use the email your invitation was sent to and choose a password for your client portal.',
  login: 'Your client workspace.',
  forgot: 'Enter your sign-in email and we will send you a link to choose a new password.',
  reset: 'Pick a new password. Every other device will be signed out.',
})[action.value])
const button = computed(() => action.value === 'forgot' ? 'Email me a reset link' : title.value)

// Cloudflare Turnstile, shown only when the server provides a site key. Each token works once.
const widget = ref(null), captcha = ref('')
let widgetId

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.onload = resolve
    script.onerror = () => { script.remove(); reject() }
    document.head.append(script)
  })
}

// The form comes and goes (reset link sent, back to sign in), so render whenever its slot appears.
watch(widget, async element => {
  if (widgetId !== undefined) window.turnstile.remove(widgetId)
  widgetId = undefined
  captcha.value = ''
  if (!element) return
  try { await loadTurnstile() }
  catch { error.value = 'The security check could not load. Check your connection and reload the page.'; return }
  if (widget.value !== element || widgetId !== undefined) return
  widgetId = window.turnstile.render(element, {
    sitekey: props.turnstileKey,
    action: 'sign-in',
    callback: value => { captcha.value = value },
    'expired-callback': () => { captcha.value = '' },
    'error-callback': () => { captcha.value = '' },
  })
}, { flush: 'post', immediate: true })
onBeforeUnmount(() => { if (widgetId !== undefined) window.turnstile.remove(widgetId) })

function toggleForgot(on) {
  forgetting.value = on
  sent.value = false
  error.value = ''
}

async function submit() {
  if (action.value === 'accept' && password.value !== passwordConfirmation.value) {
    error.value = 'Enter the same password twice.'
    return
  }
  busy.value = true; error.value = ''
  try {
    await $fetch('/api/auth', { method: 'POST', body: {
      action: action.value, email: email.value, password: password.value, token: props.resetToken || props.token, setupKey: setupKey.value,
      turnstileToken: captcha.value,
      passwordConfirmation: action.value === 'accept' ? passwordConfirmation.value : undefined,
    } })
    // Asking for a link doesn't sign anyone in; every other action does.
    if (action.value === 'forgot') sent.value = true
    else location.replace(location.pathname)
  } catch (e) { error.value = e.data?.statusMessage || 'Unable to sign in. Please check your details.' }
  finally {
    busy.value = false
    captcha.value = ''
    if (widgetId !== undefined) window.turnstile.reset(widgetId)
  }
}
</script>

<template>
  <main class="auth">
    <div class="brand">Folio<span>.</span></div>
    <h2>{{ title }}</h2>
    <p class="lead">{{ lead }}</p>
    <div v-if="sent" role="status">
      <p>If an account exists for <strong>{{ email }}</strong>, a reset link is on its way. It works once and expires in an hour.</p>
      <button type="button" class="link" @click="toggleForgot(false)">Back to sign in</button>
    </div>
    <form v-else @submit.prevent="submit">
      <label v-if="action === 'setup'">Setup key<input v-model="setupKey" type="password" autocomplete="off"></label>
      <label>{{ action === 'accept' ? 'Email' : 'Email or username' }}<input v-model="email" :type="action === 'accept' ? 'email' : 'text'" :readonly="action === 'reset' && !!props.email" autocomplete="username" required></label>
      <div v-if="action !== 'forgot'" class="password-field">
        <label :for="passwordId">{{ action === 'reset' ? 'New password' : 'Password' }}</label>
        <div class="password-control">
          <input :id="passwordId" v-model="password" :type="showPassword ? 'text' : 'password'" :autocomplete="action === 'login' ? 'current-password' : 'new-password'" :minlength="action === 'login' ? 1 : 12" required>
          <button type="button" :aria-controls="passwordId" :aria-label="showPassword ? 'Hide password' : 'Show password'" @click="showPassword = !showPassword">
            {{ showPassword ? 'Hide' : 'Show' }}
          </button>
        </div>
      </div>
      <small v-if="action !== 'login' && action !== 'forgot'" class="muted">Use at least 12 characters.</small>
      <div v-if="action === 'accept'" class="password-field">
        <label :for="passwordConfirmationId">Confirm password</label>
        <div class="password-control">
          <input :id="passwordConfirmationId" v-model="passwordConfirmation" :type="showPasswordConfirmation ? 'text' : 'password'" autocomplete="new-password" minlength="12" maxlength="256" required>
          <button type="button" :aria-controls="passwordConfirmationId" :aria-label="showPasswordConfirmation ? 'Hide password confirmation' : 'Show password confirmation'" @click="showPasswordConfirmation = !showPasswordConfirmation">
            {{ showPasswordConfirmation ? 'Hide' : 'Show' }}
          </button>
        </div>
      </div>
      <p v-if="error" role="alert" class="urgent">{{ error }}</p>
      <div v-if="turnstileKey" ref="widget"></div>
      <button class="primary" :disabled="busy || (!!turnstileKey && !captcha)">{{ busy ? 'One moment…' : button }}</button>
      <button v-if="action === 'login' && canReset" type="button" class="link" @click="toggleForgot(true)">Forgot your password?</button>
      <button v-else-if="action === 'forgot'" type="button" class="link" @click="toggleForgot(false)">Back to sign in</button>
    </form>
  </main>
</template>

<style scoped>
.auth h2 { margin-bottom:var(--s-1) }
.lead { color:var(--muted); margin-bottom:var(--s-5) }
.password-field { display:grid; gap:var(--s-1) }
.password-control { position:relative }
.password-field .password-control input[id] { padding-inline-end:5rem }
.password-control input::-ms-reveal { display:none }
.password-control button {
  position:absolute;
  inset-block:2px;
  inset-inline-end:3px;
  min-width:44px;
  padding-inline:var(--s-2);
  border-radius:var(--r);
  color:var(--ink-2);
  font-size:var(--t-sm);
  font-weight:600;
  text-align:center;
}
.password-control button:hover { background:var(--hover) }
.password-control button:focus-visible { outline-offset:-2px }
</style>
