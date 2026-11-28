export default defineEventHandler(async event=>{await owner(event);const {version,data}=await readBody(event);return {version:await writeDesk(version,data)}})
