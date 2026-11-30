function bad(message) {
  return createError({ statusCode: 400, statusMessage: message })
}

export function text(value, label, { max = 120, required = true } = {}) {
  const v = String(value ?? '').trim().replace(/\s+/g, ' ')
  if (required && !v) throw bad(`Enter ${label}.`)
  if (v.length > max) throw bad(`Keep ${label} under ${max} characters.`)
  return v
}

export function date(value, label, { required = false } = {}) {
  if (!value) {
    if (required) throw bad(`Enter ${label}.`)
    return null
  }
  const v = String(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw bad(`Enter a valid ${label}.`)
  return v
}

export function instant(value, label, { future = false } = {}) {
  const time = Date.parse(String(value ?? ''))
  if (!Number.isFinite(time)) throw bad(`Enter a valid ${label}.`)
  if (future && time <= Date.now()) throw bad(`Choose a future ${label}.`)
  return new Date(time).toISOString()
}

export function email(value, { required = true } = {}) {
  const v = String(value ?? '').trim().toLowerCase()
  if (!v && !required) return null
  if (!/^\S+@\S+\.\S+$/.test(v) || v.length > 254) throw bad('Enter a valid email address.')
  return v
}

// "25,000.50" -> 2500050 (minor units). Returns null when empty and not required.
export function money(value, label, { required = true } = {}) {
  const v = String(value ?? '').trim().replace(/[,\s]/g, '')
  if (!v) {
    if (required) throw bad(`Enter ${label}.`)
    return null
  }
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(v)) throw bad(`Enter ${label} as a number, like 25000 or 25000.50.`)
  const [whole, fraction = ''] = v.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function oneOf(value, options, label) {
  if (!options.includes(value)) throw bad(`Choose a valid ${label}.`)
  return value
}
