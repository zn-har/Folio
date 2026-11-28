export default defineEventHandler(async event=>{
  const client=await portalClient(event)
  await assertBodySize(event,5*1024*1024+8192)
  const parts=await readMultipartFormData(event)
  const file=parts?.find(p=>p.name==='file'),id=parts?.find(p=>p.name==='id')?.data.toString()
  if(!file?.filename||!file.data.length||file.data.length>5*1024*1024)throw createError({statusCode:400,statusMessage:'Choose a file up to 5 MB'})
  const {data,version}=await readDesk(),r=data.requests.find(r=>r.id===id&&r.client===client&&!r.done&&r.owner==='Client'&&!r.booking)
  if(!r)throw createError({statusCode:409})
  const fileId=crypto.randomUUID()
  r.attachment={id:fileId,name:file.filename.slice(0,200)}
  r.owner='You';r.follow=''
  data.history.unshift({id:crypto.randomUUID(),time:new Date().toISOString(),client,message:'Client uploaded '+r.attachment.name+' for '+r.title})
  await (await db()).transaction(async run=>{
    await writeDesk(version,data,run)
    await run('INSERT INTO folio.attachments VALUES($1,$2)',[fileId,file.data])
  })
  return {ok:true}
})
