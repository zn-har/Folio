import {randomBytes} from 'node:crypto'
export default defineEventHandler(async event=>{
  await owner(event)
  const {client,email:raw}=await readBody(event)
  const email=String(raw||'').trim().toLowerCase()
  if(!/^\S+@\S+\.\S+$/.test(email)||!(await readDesk()).data.clients.includes(client))throw createError({statusCode:400})
  if((await queryDesk('SELECT email FROM folio.accounts WHERE email=$1',[email])).length)throw createError({statusCode:409,statusMessage:'Email already registered'})
  const token=randomBytes(32).toString('hex')
  await queryDesk("INSERT INTO folio.invites VALUES($1,$2,$3,now()+interval '2 days') ON CONFLICT(email) DO UPDATE SET hash=excluded.hash,client=excluded.client,expires=excluded.expires",[tokenHash(token),email,client])
  return {token}
})
