import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { initialDesk } from '#shared/desk.js'
let database
export function db(){
  if (!database){
    mkdirSync('.data',{recursive:true})
    database=new DatabaseSync('.data/folio.sqlite')
    database.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY, bytes BLOB NOT NULL); CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS portals(hash TEXT PRIMARY KEY, client TEXT NOT NULL UNIQUE)')
    database.prepare('INSERT OR IGNORE INTO workspace VALUES(1,0,?)').run(JSON.stringify(initialDesk()))
  }
  return database
}
function digest(value){return createHash('sha256').update(value).digest()}
export function owner(event){
  if(!process.env.FOLIO_OWNER_KEY)throw createError({statusCode:503,statusMessage:'Shared workspace disabled'})
  if(!timingSafeEqual(digest(getHeader(event,'authorization')||''),digest('Bearer '+process.env.FOLIO_OWNER_KEY)))throw createError({statusCode:401,statusMessage:'Workspace key required'})
}
export function readDesk(){const row=db().prepare('SELECT version,data FROM workspace WHERE id=1').get();return {version:row.version,data:JSON.parse(row.data)}}
export function writeDesk(version,data){
  if(!db().prepare('UPDATE workspace SET version=version+1,data=? WHERE id=1 AND version=?').run(JSON.stringify(data),version).changes)throw createError({statusCode:409,statusMessage:'Workspace changed. Reload before retrying.'})
  return version+1
}
export function issueLink(client){const token=randomBytes(32).toString('hex');db().prepare('INSERT OR REPLACE INTO portals VALUES(?,?)').run(digest(token).toString('hex'),client);return token}
export function portalClient(event){
  const token=(getHeader(event,'authorization')||'').replace(/^Bearer /,'')
  const row=db().prepare('SELECT client FROM portals WHERE hash=?').get(digest(token).toString('hex'))
  if(!row)throw createError({statusCode:403,statusMessage:'This client link is invalid or expired'})
  return row.client
}
