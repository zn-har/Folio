import { createHash } from 'node:crypto'
import { day } from '#shared/desk.js'
export default defineNitroPlugin(nitro=>{
  if(!process.env.FOLIO_OWNER_KEY||!process.env.RESEND_API_KEY||!process.env.FOLIO_FROM_EMAIL)return
  let running=false
  async function deliver(){
    if(running)return
    running=true
    try{
      const today=day()
      const records=readDesk().data.requests.filter(r=>!r.done)
      for(const r of records){
        const emails=[]
        if((r.follow && r.follow<=today)||(r.owner==='You'&&r.date<=today)){
          if(process.env.FOLIO_OWNER_EMAIL)emails.push([process.env.FOLIO_OWNER_EMAIL,r.follow||r.date,'Follow up'])
        }
        if(r.owner==='Client'&&r.agreed&&r.reminderEmail&&r.date<=today)emails.push([r.reminderEmail,r.date,'Request due'])
        for(const [recipient,date,label] of emails){
          const id=createHash('sha256').update(JSON.stringify([r.id,recipient,date,label])).digest('hex')
          if(db().prepare('SELECT id FROM reminders WHERE id=?').get(id))continue
          const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':id},body:JSON.stringify({from:process.env.FOLIO_FROM_EMAIL,to:[recipient],subject:label+' · '+r.title,text:r.client+' — '+r.title+'\nAssigned to: '+r.owner+'\nDue: '+r.date})})
          if(result.ok)db().prepare('INSERT OR IGNORE INTO reminders VALUES(?)').run(id)
        }
      }
    }catch{console.error('Folio reminder check could not finish. It will retry.')}
    finally{running=false}
  }
  const timer=setInterval(deliver,60000)
  timer.unref?.()
  nitro.hooks.hook('close',()=>clearInterval(timer))
})
