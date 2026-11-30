export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.FOLIO_FROM_EMAIL)
}

export async function sendEmail({ to, subject, text, key }) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from: process.env.FOLIO_FROM_EMAIL, to: [to], subject, text }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null)
  return Boolean(result?.ok)
}
