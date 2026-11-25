export default defineEventHandler(event=>{owner(event);setHeader(event,'Cache-Control','no-store');return readDesk()})
