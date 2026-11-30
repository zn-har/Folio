export function day(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate()+offset)
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}
export function formatDate(value) {
  if (!value) return ''
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(value) ? value + 'T12:00' : value)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

export function formatWhen(value) {
  return formatDate(value) + ' · ' + new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

export function due(date, agreed = false) {
  return date ? (agreed ? 'Agreed due date ' : 'Due ') + formatDate(date) : 'No due date'
}
export function requestDue(request) {
  const label = due(request.date, request.agreed)
  return request.date && !request.agreed && !request.booking && !request.personal && !request.done
    ? label + ' · Not yet agreed' : label
}
export const statusLabel = { requested: 'Requested', agreed: 'Agreed', submitted: 'Submitted for review',
  changes_requested: 'Changes requested', done: 'Completed' }

export function emptyDesk() {
  return {clients:[], archived:[], requests:[], meetings:[], history:[], deals:{}, contacts:{}, notes:[], payments:[], proposals:[], bookingUrl:'', canEmail:false}
}

export const CURRENCIES = ['INR','USD','EUR','GBP','AED','AUD','CAD','SGD']

// Minor units (paise, cents) -> "₹25,000" / "$1,250.50".
export function formatMoney(minor, currency = 'INR') {
  if (minor == null) return ''
  const fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })
  return fmt.format(minor / 100)
}

// Minor units -> value for a text input ("25000" or "25000.5").
export function moneyInput(minor) {
  return minor == null ? '' : String(minor / 100)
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

// "25,000.50" -> 2500050 minor units; blank or invalid -> 0.
export function toMinor(value) {
  const n = Number(String(value ?? '').replace(/[,\s]/g, ''))
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0
}

// Payment schedule presets for proposals. Percentages split the total; the last
// payment takes any rounding remainder so the plan always adds up exactly.
export const PAYMENT_PRESETS = {
  half: { label: '50% advance, 50% on completion', phases: [
    { label: 'Advance', pct: 50, onAccept: true },
    { label: 'Final payment', pct: 50, milestone: 'On completion', atEnd: true }] },
  full: { label: 'Full payment upfront', phases: [{ label: 'Full payment', pct: 100, onAccept: true }] },
  thirds: { label: '30% advance, 40% midway, 30% on completion', phases: [
    { label: 'Advance', pct: 30, onAccept: true },
    { label: 'Midway payment', pct: 40, milestone: 'At the midway review' },
    { label: 'Final payment', pct: 30, milestone: 'On completion', atEnd: true }] },
  completion: { label: 'Full payment on completion', phases: [{ label: 'Payment', pct: 100, milestone: 'On completion', atEnd: true }] },
}

export function splitPayments(preset, total, end = '') {
  const phases = PAYMENT_PRESETS[preset]?.phases || []
  let left = total
  return phases.map((phase, i) => {
    const amount = i === phases.length - 1 ? left : Math.floor(total * phase.pct / 100)
    left -= amount
    return { label: phase.label, amount: moneyInput(amount), onAccept: !!phase.onAccept,
      due: phase.atEnd ? end : '', milestone: phase.milestone || '' }
  })
}

export const proposalStatus = { draft: 'Draft', sent: 'Waiting on reply', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn' }
