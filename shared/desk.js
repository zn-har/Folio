export function day(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate()+offset)
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}
export function due(date) {
  if (!date) return 'No due date'
  const days = Math.round((Date.parse(date)-Date.parse(day()))/86400000)
  if (days < 0) return Math.abs(days)+' '+(days === -1 ? 'day' : 'days')+' overdue'
  return days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : 'Due '+new Date(date+'T12:00').toLocaleDateString(undefined,{day:'numeric',month:'short'})
}
export function initialDesk() {
  return {clients:['North Studio','Linden Press','Alder House'], requests:[
    {id:'logo',client:'North Studio',title:'Logo files',owner:'Client',date:day(-1),follow:day(),agreed:true},
    {id:'copy',client:'Linden Press',title:'Review homepage copy',owner:'You',date:day()},
    {id:'slot',client:'Alder House',title:'Select a review time',owner:'Client',date:day(2),booking:true}
  ], meetings:[{id:'review',client:'North Studio',title:'Homepage review',when:day(1)+'T11:00',dependency:'logo'}], history:[], bookingUrl:''}
}
export function providerUrl(raw) {
  try {
    const u = new URL(raw)
    if(u.protocol==='https:' && !u.username && !u.password && ['cal.com','calendly.com','www.calendly.com','www.cal.com'].includes(u.hostname) && u.pathname.length>1) return u.href
  } catch {}
  return ''
}

export function requestBookingUrl(base,id){
  if(!providerUrl(base))return ''
  const url=new URL(base)
  url.searchParams.set(url.hostname.endsWith('cal.com')?'metadata[folioRequest]':'utm_content',id)
  return url.href
}
