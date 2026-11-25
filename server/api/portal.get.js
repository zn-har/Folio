export default defineEventHandler(event=>{
 if(!process.env.FOLIO_OWNER_KEY)throw createError({statusCode:503})
 const client=portalClient(event),{data}=readDesk();setHeader(event,'Cache-Control','no-store')
 return {client,bookingUrl:data.bookingUrl,requests:data.requests.filter(r=>r.client===client).map(({id,title,date,done,owner,agreed,booking,submission})=>({id,title,date,done,owner,agreed,booking,submission})),meetings:data.meetings.filter(m=>m.client===client)}
})
