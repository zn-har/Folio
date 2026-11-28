export default defineEventHandler(async event=>{
 const client=await portalClient(event),{data}=await readDesk();setHeader(event,'Cache-Control','no-store')
 return {client,bookingUrl:data.bookingUrl,requests:data.requests.filter(r=>r.client===client).map(({id,title,date,done,owner,agreed,booking,submission})=>({id,title,date,done,owner,agreed,booking,submission})),meetings:data.meetings.filter(m=>m.client===client)}
})
