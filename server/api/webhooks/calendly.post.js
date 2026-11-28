import {createHmac,timingSafeEqual} from 'node:crypto'
export default defineEventHandler(async event=>{
  const secret=process.env.CALENDLY_WEBHOOK_SECRET
  if(!secret)throw createError({statusCode:503})
  const raw=await readRawBody(event)
  const parts=Object.fromEntries((getHeader(event,'calendly-webhook-signature')||'').split(',').map(s=>s.trim().split('=')))
  const time=Number(parts.t)
  const signature=Buffer.from(parts.v1||'','hex')
  const expected=createHmac('sha256',secret).update(parts.t+'.'+raw).digest()
  if(!Number.isFinite(time)||Math.abs(Date.now()/1000-time)>180||signature.length!==expected.length||!timingSafeEqual(signature,expected))throw createError({statusCode:401})
  const {event:type,payload:p,created_at}=JSON.parse(raw)
  if(!['invitee.created','invitee.canceled'].includes(type)||!p?.uri)return {ignored:true}
  if(type==='invitee.canceled'&&p.rescheduled)return {ignored:true}
  const {data,version}=await readDesk()
  const existing=data.meetings.find(m=>m.providerId===p.uri||m.providerId===p.old_invitee)
  const request=data.requests.find(r=>r.booking&&r.id===(existing?.requestId||p.tracking?.utm_content))
  if(!request)return {ignored:true}
  const stamp=Date.parse(p.updated_at||created_at)
  if(!Number.isFinite(stamp)||stamp<=(existing?.providerTimestamp||0))return {ignored:true}
  const start=p.scheduled_event?.start_time||existing?.when
  if(!start)throw createError({statusCode:422,statusMessage:'Scheduled event start time missing'})
  const meeting=existing||{id:crypto.randomUUID(),client:request.client,requestId:request.id}
  const previous=meeting.when
  Object.assign(meeting,{title:p.scheduled_event?.name||request.title,when:new Date(start).toISOString(),providerId:p.uri,providerTimestamp:stamp,canceled:type==='invitee.canceled'})
  if(!existing)data.meetings.push(meeting)
  request.done=!meeting.canceled
  data.history.unshift({id:crypto.randomUUID(),time:new Date(stamp).toISOString(),client:request.client,message:(meeting.canceled?'Canceled ':previous?'Rescheduled ':'Booked ')+meeting.title+(previous&&previous!==meeting.when?' from '+previous:'')+' · '+meeting.when+(p.cancellation?.reason?' · '+p.cancellation.reason:'')})
  await writeDesk(version,data)
  return {ok:true}
})
