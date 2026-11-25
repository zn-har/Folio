<script setup>
import {requestBookingUrl} from '#shared/desk.js'
const props=defineProps({token:String})
const portal=ref(null),message=ref(''),links=reactive({})
const headers={Authorization:'Bearer '+props.token}
async function refresh(){try{portal.value=await $fetch('/api/portal',{headers})}catch{message.value='This portal is unavailable. Ask your freelancer for a new link.'}}
async function update(id,action){try{await $fetch('/api/portal',{method:'POST',headers,body:{id,action,link:links[id]}});message.value='Saved';await refresh()}catch{message.value='Unable to save. Check the link or reload this portal.'}}
async function upload(id,input){
  const file=input.files[0]
  if(!file)return
  if(file.size>5*1024*1024){message.value='Choose a file up to 5 MB.';return}
  const body=new FormData();body.set('id',id);body.set('file',file)
  try{await $fetch('/api/upload',{method:'POST',headers,body});message.value='File submitted';await refresh()}
  catch{message.value='Upload failed. Please try again.'}
}
onMounted(refresh)
</script><template><main class="portal"><div class="brand">Folio.</div><p role="status">{{message}}</p><template v-if="portal"><h1>{{portal.client}}</h1><section><h2>Your requests</h2><article v-for="r in portal.requests" class="event"><h3>{{r.title}}</h3><p>{{r.done?'Completed':r.owner==='You'?'With your freelancer':(r.agreed?'Agreed deadline · ':'Requested by · ')+r.date}}</p><template v-if="!r.done&&r.owner==='Client'"><button v-if="!r.agreed" class="outline" @click="update(r.id,'agree')">Agree to date</button><a v-if="r.booking&&portal.bookingUrl" :href="requestBookingUrl(portal.bookingUrl,r.id)" target="_blank" rel="noopener">Choose a meeting time</a><form v-if="!r.booking" @submit.prevent="update(r.id,'submit')"><label>Deliverable link <input required type="url" v-model="links[r.id]" placeholder="https://"></label><button class="primary">Submit for review</button></form><label v-if="!r.booking">Upload a file (up to 5 MB) <input type="file" @change="upload(r.id,$event.target)"></label></template></article></section><section><h2>Meetings</h2><p v-for="m in portal.meetings">{{m.title}} · {{m.canceled?'Canceled':new Date(m.when).toLocaleString()}}</p></section></template></main></template>
