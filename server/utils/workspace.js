import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import postgres from 'postgres'
import { PGlite } from '@electric-sql/pglite'
import { initialDesk } from '#shared/desk.js'

let connection
async function connect(){
  let query,transaction
  if(process.env.DATABASE_URL){
    const pool=postgres(process.env.DATABASE_URL,{prepare:false,max:4})
    const run=sql=>(text,args=[])=>sql.unsafe(text,args)
    query=run(pool)
    transaction=fn=>pool.begin(tx=>fn(run(tx)))
  }else{
    mkdirSync('.data',{recursive:true})
    const pg=new PGlite('.data/postgres')
    const run=client=>async(text,args=[])=>{
      const result=await client.query(text,args)
      return result.rows
    }
    query=run(pg)
    transaction=fn=>pg.transaction(tx=>fn(run(tx)))
  }
  await transaction(async run=>{
    await run('CREATE SCHEMA IF NOT EXISTS folio')
    await run('CREATE TABLE IF NOT EXISTS folio.accounts(email text PRIMARY KEY, password text NOT NULL, client text)')
    await run('CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON folio.accounts ((true)) WHERE client IS NULL')
    await run('CREATE TABLE IF NOT EXISTS folio.sessions(hash text PRIMARY KEY,email text REFERENCES folio.accounts,expires timestamptz NOT NULL)')
    await run('CREATE TABLE IF NOT EXISTS folio.invites(hash text PRIMARY KEY,email text UNIQUE,client text NOT NULL,expires timestamptz NOT NULL)')
    await run('CREATE TABLE IF NOT EXISTS folio.workspace(id integer PRIMARY KEY, version integer NOT NULL,data jsonb NOT NULL)')
    await run('CREATE TABLE IF NOT EXISTS folio.portals(hash text PRIMARY KEY,client text NOT NULL UNIQUE)')
    await run('CREATE TABLE IF NOT EXISTS folio.attachments(id text PRIMARY KEY,bytes bytea NOT NULL)')
    await run('CREATE TABLE IF NOT EXISTS folio.reminders(id text PRIMARY KEY)')
    await run('INSERT INTO folio.workspace VALUES(1,0,$1) ON CONFLICT DO NOTHING',[JSON.stringify(initialDesk())])
  })
  return {query,transaction}
}
export function db(){return connection??=connect().catch(err=>{connection=null;throw err})}
export async function queryDesk(text,args){return (await db()).query(text,args)}
function digest(value){return createHash('sha256').update(value).digest()}
export async function account(event){
  const [row]=await queryDesk('SELECT a.email,a.client FROM folio.accounts a JOIN folio.sessions s USING(email) WHERE s.hash=$1 AND s.expires>now()',[digest(getCookie(event,'folio_session')||'').toString('hex')])
  return row
}
export async function owner(event){
  const user=await account(event)
  if(!user||user.client!==null)throw createError({statusCode:403})
}
export async function readDesk(){return (await queryDesk('SELECT version,data FROM folio.workspace WHERE id=1'))[0]}
export async function writeDesk(version,data,run=queryDesk){
  const rows=await run('UPDATE folio.workspace SET version=version+1,data=$1 WHERE id=1 AND version=$2 RETURNING version',[JSON.stringify(data),version])
  if(!rows.length)throw createError({statusCode:409,statusMessage:'Reload the updated workspace'})
  return rows[0].version
}
export async function portalClient(event){
  const user=await account(event)
  if(!user?.client)throw createError({statusCode:403})
  return user.client
}
export function tokenHash(token){return digest(token).toString('hex')}
