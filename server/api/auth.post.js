import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
const derive=promisify(scrypt)
export default defineEventHandler(async event=>{
  const {action,email:raw,password,token}=await readBody(event)
  if(action==='logout'){
    await queryDesk('DELETE FROM folio.sessions WHERE hash=$1',[tokenHash(getCookie(event,'folio_session')||'')])
    deleteCookie(event,'folio_session',{path:'/'})
    return {ok:true}
  }
  const email=String(raw||'').trim().toLowerCase()
  const validUsername=action!=='accept' && /^[a-z][a-z0-9_.-]{2,39}$/.test(email)
  if(!validUsername && !/^\S+@\S+\.\S+$/.test(email)||typeof password!=='string'||password.length>256)throw createError({statusCode:400})
  if(action==='login'){
    const [user]=await queryDesk('SELECT password FROM folio.accounts WHERE email=$1',[email])
    const [salt,hash]=(user?.password||'invalid:').split(':')
    const computed=await derive(password,salt,64)
    if(!user||!timingSafeEqual(computed,Buffer.from(hash,'hex')))throw createError({statusCode:401,statusMessage:'Incorrect email or password'})
  }else{
    if(password.length<(action==='setup'?8:12))throw createError({statusCode:400,statusMessage:'Password too short'})
    const salt=randomBytes(16).toString('hex'),hash=(await derive(password,salt,64)).toString('hex')
    await (await db()).transaction(async run=>{
      let client=null
      if(action==='setup'){
        if((await run('SELECT email FROM folio.accounts WHERE client IS NULL')).length)throw createError({statusCode:403,statusMessage:'Freelancer account already exists'})
      }else if(action==='accept'){
        const [invite]=await run('DELETE FROM folio.invites WHERE hash=$1 AND email=$2 AND expires>now() RETURNING client',[tokenHash(String(token)),email])
        if(!invite)throw createError({statusCode:403,statusMessage:'Check the invitation and invited email'})
        client=invite.client
      }else throw createError({statusCode:400})
      await run('INSERT INTO folio.accounts VALUES($1,$2,$3)',[email,salt+':'+hash,client])
    })
  }
  const session=randomBytes(32).toString('hex')
  await queryDesk("INSERT INTO folio.sessions VALUES($1,$2,now()+interval '7 days')",[tokenHash(session),email])
  setCookie(event,'folio_session',session,{httpOnly:true,sameSite:'strict',secure:getRequestURL(event).protocol==='https:',path:'/',maxAge:604800})
  return {ok:true}
})
