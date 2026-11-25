export default defineEventHandler(async event=>{owner(event);const {version,data}=await readBody(event);return {version:writeDesk(version,data)}})
