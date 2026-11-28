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

export function oneOf(value, options, label) {
  if (!options.includes(value)) throw bad(`Choose a valid ${label}.`)
  return value
}
