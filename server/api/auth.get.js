export default defineEventHandler(async event=>{
  setHeader(event,'Cache-Control','no-store')
  return {user:await account(event)||null,setup:!(await queryDesk('SELECT email FROM folio.accounts WHERE client IS NULL')).length}
})
