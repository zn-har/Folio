export default defineEventHandler(async event=>{await owner(event);setHeader(event,'Cache-Control','no-store');return readDesk()})
