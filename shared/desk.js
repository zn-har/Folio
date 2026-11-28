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
export function emptyDesk() {
  return {clients:[], archived:[], requests:[], meetings:[], history:[], bookingUrl:''}
}
// ISO timestamp -> value for <input type="datetime-local"> in the viewer's time zone.
export function localInput(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = n => String(n).padStart(2,'0')
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())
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
