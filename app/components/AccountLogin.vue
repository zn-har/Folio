<script setup>
const props=defineProps({setupNeeded:Boolean,token:String})
const email=ref(''),password=ref(''),error=ref(''),busy=ref(false)
const action=computed(()=>props.token?'accept':props.setupNeeded?'setup':'login')
const title=computed(()=>({setup:'Create your freelancer account',accept:'Accept your invitation',login:'Sign in'})[action.value])
async function submit(){
  busy.value=true
  try{
    await $fetch('/api/auth',{method:'POST',body:{action:action.value,email:email.value,password:password.value,token:props.token}})
    location.replace(location.pathname)
  }catch(e){error.value=e.data?.statusMessage||'Unable to sign in. Please check your details.'}
  finally{busy.value=false}
}
</script>
<template><main class="auth"><div class="brand">Folio.</div><h2>{{title}}</h2><form @submit.prevent="submit"><label>{{action==='accept'?'Email':'Email or username'}}<input :type="action==='accept'?'email':'text'" autocomplete="username" required v-model="email"></label><label>Password<input type="password" :autocomplete="action==='login'?'current-password':'new-password'" :minlength="action==='login'?1:action==='setup'?8:12" required v-model="password"></label><small v-if="action!=='login'">Use at least {{action==='setup'?8:12}} characters.</small><p role="alert" v-if="error">{{error}}</p><button class="primary" :disabled="busy">{{title}}</button></form></main></template>
