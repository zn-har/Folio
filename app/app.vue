<script setup>
import {day,due,initialDesk,providerUrl,requestBookingUrl} from '#shared/desk.js'
const desk=ref(initialDesk()), page=ref('Today'), modal=ref(''), form=ref({}), error=ref(''), notice=ref(''), filter=ref('Open'), client=ref(''), ready=ref(false)
const shared=ref(false), portalToken=ref(''), key=ref(''), locked=ref(false), saving=ref(false)
let version=0, pending=null, restored=false
const headers=()=>({})
const setupNeeded=ref(false),inviteToken=ref(''),loading=ref(true)
async function logout(){await $fetch('/api/auth',{method:'POST',body:{action:'logout'}});location.reload()}
async function unlock(){
  try{
    const result=await $fetch('/api/workspace',{headers:headers()})
    restored=false;desk.value=result.data;version=result.version
    locked.value=false;ready.value=true;restored=true
  }catch{notice.value='Enter the workspace key to continue.'}
}
async function persist(){
  if(saving.value)return
  saving.value=true
  try{
    while(pending){
      const data=pending;pending=null
      const result=await $fetch('/api/workspace',{method:'PUT',headers:headers(),body:{version,data}})
      version=result.version
    }
  }catch{ready.value=false;notice.value='Changes were not saved. Reload to get the latest workspace.'}
  finally{saving.value=false}
}
onMounted(async()=>{
  sessionStorage.removeItem('folio.key')
  inviteToken.value=new URLSearchParams(location.hash.slice(1)).get('invite')||''
  try{shared.value=(await $fetch('/api/mode')).shared===true}catch{}
  if(shared.value){
    locked.value=true
    try{
      const auth=await $fetch('/api/auth')
      setupNeeded.value=auth.setup
      if(!inviteToken.value && auth.user){
        if(auth.user.client)portalToken.value=auth.user.client
        else await unlock()
      }
    }finally{loading.value=false}
    return
  }
  loading.value=false
  try{const saved=localStorage.getItem('folio.desk.v1');if(saved)desk.value=JSON.parse(saved);ready.value=true}
  catch{notice.value='Saved workspace could not be loaded.'}
})
watch(desk,()=>{
  if(!ready.value)return
  if(shared.value){if(restored){pending=JSON.parse(JSON.stringify(desk.value));void persist()}return}
  try{localStorage.setItem('folio.desk.v1',JSON.stringify(desk.value))}catch{notice.value='Browser storage is unavailable.'}
},{deep:true,flush:'sync'})
// Archived clients keep their data (and portal access) but are hidden from pickers and the list.
const activeClients=computed(()=>desk.value.clients.filter(c=>!(desk.value.archived||[]).includes(c)))
function archiveClient(name,archive){
  const list=desk.value.archived||(desk.value.archived=[])
  if(archive){if(!list.includes(name))list.push(name)}else desk.value.archived=list.filter(c=>c!==name)
  log(name,(archive?'Archived ':'Restored ')+name);notice.value=name+(archive?' archived':' restored')
}
const openRequests=computed(()=>desk.value.requests.filter(r=>!r.done))
const actions=computed(()=>openRequests.value.filter(r=>r.owner==='You'||(r.follow && r.follow<=day())).sort((a,b)=>(a.follow||a.date).localeCompare(b.follow||b.date)))
const waiting=computed(()=>openRequests.value.filter(r=>r.owner==='Client').sort((a,b)=>a.date.localeCompare(b.date)))
const upcoming=computed(()=>desk.value.meetings.filter(m=>!m.canceled && new Date(m.when)>=new Date()).sort((a,b)=>a.when.localeCompare(b.when)))
const blocker=m=>openRequests.value.find(r=>r.id===m.dependency)?.title
const booking=computed(()=>providerUrl(desk.value.bookingUrl))
const providerName = computed(() => booking.value ? new URL(booking.value).hostname : '')
async function downloadFile(file){
  try{
    const response=await fetch('/api/attachment?id='+encodeURIComponent(file.id),{headers:headers()})
    if(!response.ok)throw Error()
    const url=URL.createObjectURL(await response.blob()),link=document.createElement('a')
    link.href=url;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch{notice.value='Could not download the attachment.'}
}
function navigate(p){page.value=p;client.value='';notice.value=''}
function show(type,data={}) {
  error.value=''
  form.value={client:client.value||activeClients.value[0]||'',owner:'Client',date:page.value==='Calender' ? selectedDay.value : day(),follow:'',reason:'',when:day(1)+'T11:00',...data}
  modal.value=type
}
function log(client,message){desk.value.history.unshift({id:crypto.randomUUID(),client,message,time:new Date().toISOString()})}
function finish(){modal.value='';notice.value='Changes saved'}
function save(){
  const f=form.value
  if(modal.value==='Booking settings'){
    const url=providerUrl(f.url)
    if(!url){error.value='Enter a full HTTPS Cal.com or Calendly scheduling link.';return}
    desk.value.bookingUrl=url
  }else if(modal.value==='Add client'){
    const name=(f.title||'').trim().replace(/\s+/g,' ')
    if(!name){error.value='Enter a client name.';return}
    const existing=desk.value.clients.find(c=>c.toLowerCase()===name.toLowerCase())
    if(existing){error.value=(desk.value.archived||[]).includes(existing)?existing+' is archived. Restore them from the archived list instead.':existing+' already exists.';return}
    desk.value.clients.push(name);page.value='Clients';client.value=name
  }else if(!f.client||!desk.value.clients.includes(f.client)){
    error.value='Add a client first, then try again.';return
  }else if(modal.value==='New request'||modal.value==='Request a booking'){
    const title=f.title.trim()
    if(!title){error.value='Enter a request title.';return}
    desk.value.requests.push({...f,title,id:crypto.randomUUID(),booking:modal.value==='Request a booking'})
    log(f.client,'Requested '+title)
  }else if(modal.value==='Record meeting'||modal.value==='Reschedule meeting'){
    if(!f.title.trim()||new Date(f.when)<=new Date()){error.value='Enter a title and a future meeting time.';return}
    const existing=desk.value.meetings.find(m=>m.id===f.id)
    if(existing){
      log(f.client,f.actor+' moved '+f.title+' from '+existing.when.replace('T',' ')+' to '+f.when.replace('T',' ')+'. Reason: '+(f.reason.trim()||'Unrecorded'))
      Object.assign(existing,{when:f.when,dependency:f.dependency})
    }else{
      desk.value.meetings.push({...f,id:crypto.randomUUID()});log(f.client,'Booked '+f.title)
      if(f.requestId)desk.value.requests.find(r=>r.id===f.requestId).done=true
    }
  }
  finish()
}
function resolveRequest(f,follow=false){
  const r=desk.value.requests.find(r=>r.id===f.id)
  if(follow){r.follow=f.nextFollow||'';log(r.client,'Followed up on '+r.title)}
  else {r.done=true;log(r.client,'Completed '+r.title)}
  finish()
}
function cancelMeeting(f){desk.value.meetings.find(m=>m.id===f.id).canceled=true;log(f.client,'Canceled '+f.title+'. Reason: '+(f.reason.trim()||'Unrecorded'));finish()}
const selectedDay = ref(day())
const navigation=['Today','Calender','Clients','Requests','Meetings']
</script>
<template>
<main v-if="loading" class="auth">Opening Folio...</main><template v-else-if="portalToken"><button class="textbtn" @click="logout">Sign out</button><ClientPortal/></template><AccountLogin v-else-if="locked" :setup-needed="setupNeeded" :token="inviteToken"/><div v-else class="shell"><aside><div class="brand">Folio<span>.</span></div><nav><button v-for="p in navigation" :key="p" :class="{active:page===p}" @click="navigate(p)"><DeskIcon :name="p"/>{{p}}</button></nav><button class="settings" @click="show('Booking settings',{url:booking})"><DeskIcon name="settings"/>Booking settings</button><button v-if="shared" class="textbtn" @click="logout">Sign out</button></aside>
<main><header class="mast"><div><p class="date">{{new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})}}</p><h1>{{client||page}}</h1></div><button class="primary" @click="show(page==='Clients'&&!client?'Add client':page==='Meetings'?'Record meeting':'New request')">{{page==='Clients'&&!client?'Add client':page==='Meetings'?'Record meeting':'New request'}}</button></header>
<div v-if="notice" role="status" class="notice">{{notice}} <button aria-label="Dismiss" @click="notice=''">×</button></div>
<div v-if="page==='Today'" class="columns"><div class="tasks"><section><h2>Your next actions</h2><DeskRow v-for="r in actions" :key="r.id" icon="task" :title="r.owner==='Client'?'Follow up on '+r.title.toLowerCase():r.title" :subtitle="r.client" :status="due(r.owner==='Client'?r.follow:r.date)" @click="show('Request details',r)"/><p v-if="!actions.length">You're up to date.</p></section>
<section><h2>Waiting on clients</h2><DeskRow v-for="r in waiting" :key="r.id" :icon="r.booking?'Meetings':'file'" :title="r.title" :subtitle="r.client" :status="due(r.date)" :urgent="r.date<day()" @click="show('Request details',r)"/><p v-if="!waiting.length">No outstanding client requests.</p></section></div>
<section class="schedule"><h2>Upcoming meetings</h2><MeetingCard v-for="m in upcoming.slice(0,3)" :key="m.id" :meeting="m" :blocker="blocker(m)" @details="show('Meeting details',m)"/><p v-if="!upcoming.length">No upcoming meetings.</p><button class="outline wide" @click="show('Request a booking',{title:'Choose a meeting time'})">Request a booking</button><button class="provider" @click="show('Booking settings',{url:booking})">{{booking?'Scheduling via '+providerName:'Connect Cal.com or Calendly'}}</button></section></div>
<TaskCalendar v-else-if="page==='Calender'" v-model="selectedDay" :requests="openRequests" @details="show('Request details',$event)"/>
<ClientsPage v-else-if="page==='Clients'" v-model="client" :desk="desk" :shared="shared" @show="show" @archive="archiveClient"/>
<section v-else-if="page==='Requests'"><div class="tabs"><button v-for="s in ['Open','Completed']" :class="{selected:filter===s}" @click="filter=s">{{s}}</button></div><DeskRow v-for="r in desk.requests.filter(r=>Boolean(r.done)===(filter==='Completed'))" :key="r.id" :title="r.title" :subtitle="r.client+' · '+r.owner" :status="r.done?'Completed':due(r.date)" @click="show('Request details',r)"/><p v-if="!desk.requests.some(r=>Boolean(r.done)===(filter==='Completed'))">No {{filter.toLowerCase()}} requests.</p></section>
<section v-else><button class="outline" @click="show('Request a booking',{title:'Choose a meeting time'})">Request a booking</button><DeskRow v-for="m in desk.meetings" :key="m.id" icon="Meetings" :title="m.title" :subtitle="m.client" :status="m.canceled?'Canceled':new Date(m.when).toLocaleString()" @click="show('Meeting details',m)"/></section>
</main></div>
<DeskDialog v-if="modal" :key="modal" :title="modal" @close="modal=''">
<template v-if="modal==='Request details'"><h3>{{form.title}}</h3><p>{{form.client}} · Assigned to {{form.owner.toLowerCase()}}</p><p>{{form.agreed?'Agreed deadline':'Requested by'}} · {{form.date}}</p><button v-if="form.attachment" class="outline" @click="downloadFile(form.attachment)">Download {{form.attachment.name}}</button><a v-if="form.submission" :href="form.submission" target="_blank" rel="noopener">Review submitted deliverable</a><p v-if="form.follow">Follow up · {{form.follow}}</p><template v-if="!form.done"><template v-if="form.booking"><a v-if="booking" :href="requestBookingUrl(booking,form.id)" target="_blank" rel="noopener">Open booking page</a><button v-else class="outline" @click="show('Booking settings',{url:''})">Connect booking page</button><button class="outline" @click="show('Record meeting',{client:form.client,title:form.title,requestId:form.id})">Record confirmed booking</button></template><button class="primary" @click="resolveRequest(form)">Mark complete</button><form @submit.prevent="resolveRequest(form,true)"><label>Next follow-up (optional)<input type="date" v-model="form.nextFollow" :min="day(1)"></label><button class="outline">Log follow-up</button></form></template></template>
<template v-else-if="modal==='Meeting details'"><h3>{{form.title}}</h3><p>{{form.client}} · {{new Date(form.when).toLocaleString()}}</p><p v-if="blocker(form)" class="urgent">{{blocker(form)}} pending</p><template v-if="!form.canceled"><button class="primary" @click="show('Reschedule meeting',{...form,actor:'You',reason:''})">Reschedule</button><label>Cancellation reason<input v-model="form.reason"></label><button class="outline" @click="cancelMeeting(form)">Confirm cancellation</button></template><p v-else>Canceled</p></template>
<form v-else @submit.prevent="save"><label v-if="modal==='Booking settings'">Your Cal.com or Calendly booking link<input v-model="form.url" type="url" placeholder="https://cal.com/your-name/review" required></label>
<template v-else><label v-if="modal!=='Add client'">Client<select v-model="form.client" :disabled="modal==='Reschedule meeting'||!!form.requestId" @change="form.dependency=''"><option v-for="c in (activeClients.includes(form.client)||!form.client?activeClients:[form.client,...activeClients])" :key="c">{{c}}</option></select></label><label>{{modal==='Add client'?'Client name':'Title'}}<input required v-model="form.title" :readonly="modal==='Reschedule meeting'" maxlength="120"></label>
<template v-if="['Request a booking','New request'].includes(modal)"><label v-if="modal==='New request'">Who owns the next action?<select v-model="form.owner"><option>You</option><option>Client</option></select></label><label>Due date<input type="date" v-model="form.date" required></label><label class="inline"><input type="checkbox" v-model="form.agreed">Deadline agreed with client</label><label v-if="shared&&form.owner==='Client'&&form.agreed">Client reminder email (optional)<input type="email" v-model="form.reminderEmail"></label><label>Follow up on<input type="date" v-model="form.follow"></label></template>
<template v-if="['Record meeting','Reschedule meeting'].includes(modal)"><label>Local meeting time<input type="datetime-local" required v-model="form.when"></label><label>Required deliverable<select v-model="form.dependency"><option value="">None</option><option v-for="r in openRequests.filter(r=>r.client===form.client&&!r.booking)" :value="r.id">{{r.title}}</option></select></label><template v-if="modal==='Reschedule meeting'"><label>Requested change<select v-model="form.actor"><option>You</option><option>Client</option></select></label><label>Reason<input v-model="form.reason"></label></template></template></template>
<p role="alert" class="urgent" v-if="error">{{error}}</p><button class="primary">Save</button></form></DeskDialog></template>
