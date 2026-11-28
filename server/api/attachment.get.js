export default defineEventHandler(async event=>{
  await owner(event)
  const id=getQuery(event).id
  if(typeof id!=='string')throw createError({statusCode:400})
  const row=(await queryDesk('SELECT bytes FROM folio.attachments WHERE id=$1',[id]))[0]
  if(!row)throw createError({statusCode:404})
  setHeaders(event,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
  return Buffer.from(row.bytes)
})
