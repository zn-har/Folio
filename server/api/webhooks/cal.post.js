import { createHmac, timingSafeEqual } from 'node:crypto'
export default defineEventHandler(async event=>{
  const secret=process.env.CAL_WEBHOOK_SECRET
  if(!secret)throw createError({statusCode:503})
  const raw=await readRawBody(event,false)
  const actual=Buffer.from(getHeader(event,'x-cal-signature-256')||'','hex')
  const expected=createHmac('sha256',secret).update(raw).digest()
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw createError({statusCode:401})
  const {triggerEvent:type,payload:p,createdAt}=JSON.parse(raw)
  if(!['BOOKING_CREATED','BOOKING_RESCHEDULED','BOOKING_CANCELLED'].includes(type)||!p?.uid)return {ignored:true}
  const {data,version}=await readDesk()
  const meeting=data.meetings.find(m=>m.providerId===p.uid||m.providerId===p.rescheduleUid)
  const request=data.requests.find(r=>r.booking && r.id===(meeting?.requestId||p.metadata?.folioRequest))
  if(!request)return {ignored:true}
  const timestamp=Date.parse(createdAt)
  if(!Number.isFinite(timestamp)||timestamp<=(meeting?.providerTimestamp||0))return {ignored:true}
  const record=meeting||{id:crypto.randomUUID(),client:request.client,requestId:request.id}
  const before=record.when
  record.title=p.title||request.title
  record.when=new Date(p.startTime||before).toISOString()
  record.providerId=p.uid
  record.providerTimestamp=timestamp
  record.canceled=type==='BOOKING_CANCELLED'
  if(!meeting)data.meetings.push(record)
  request.done=!record.canceled
  const change=record.canceled?'Canceled':before?'Rescheduled':'Booked'
  data.history.unshift({id:crypto.randomUUID(),time:new Date(timestamp).toISOString(),client:request.client,message:change+' '+record.title+(before&&before!==record.when?' from '+before:'')+' · '+record.when+(p.rescheduleReason||p.cancellationReason?' · '+(p.rescheduleReason||p.cancellationReason):'')})
  await writeDesk(version,data)
  return {ok:true}
})
