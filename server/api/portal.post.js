export default defineEventHandler(async event=>{
 if(!process.env.FOLIO_OWNER_KEY)throw createError({statusCode:503})
 const client=portalClient(event),input=await readBody(event),{data,version}=readDesk()
 const r=data.requests.find(r=>r.id===input.id && r.client===client && !r.done && r.owner==='Client')
 if(!r)throw createError({statusCode:409,statusMessage:'This request is no longer open'})
 let message
 if(input.action==='agree'){r.agreed=true;message='Client agreed to '+r.date+' for '+r.title}
 else if(input.action==='submit'){
   let url;try{url=new URL(input.link)}catch{}
   if(!url||url.protocol!=='https:'||url.username||url.password)throw createError({statusCode:400,statusMessage:'Enter an HTTPS deliverable link'})
   r.submission=url.href;r.owner='You';r.follow='';message='Client submitted '+r.title+' for review'
 }else throw createError({statusCode:400})
 data.history.unshift({id:crypto.randomUUID(),time:new Date().toISOString(),client,message})
 writeDesk(version,data);return {ok:true}
})
