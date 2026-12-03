// Cloudflare Pages Function: forwards every /api/* request to the Folio backend.
// The browser only ever talks to this site, so the sign-in cookie stays same-origin.
// Set BACKEND_ORIGIN (for example https://api.example.com) in the Pages project settings.
const unavailable = message => Response.json({ statusCode: 503, statusMessage: message }, { status: 503, headers: { 'cache-control': 'no-store' } })

export async function onRequest({ request, env }) {
  if (!env.BACKEND_ORIGIN) return unavailable('The Folio server is not connected yet.')
  const incoming = new URL(request.url)
  let target
  try { target = new URL(incoming.pathname + incoming.search, env.BACKEND_ORIGIN) } catch { return unavailable('The Folio server address is not valid.') }

  const headers = new Headers(request.headers)
  headers.set('x-forwarded-host', incoming.host)
  headers.set('x-forwarded-proto', 'https')
  const visitor = request.headers.get('cf-connecting-ip')
  if (visitor) headers.set('x-forwarded-for', visitor)
  // The backend believes the visitor address only when it comes with the shared secret.
  headers.delete('x-folio-client-ip')
  headers.delete('x-folio-proxy-secret')
  if (env.FOLIO_PROXY_SECRET && visitor) {
    headers.set('x-folio-client-ip', visitor)
    headers.set('x-folio-proxy-secret', env.FOLIO_PROXY_SECRET)
  }
  headers.delete('host')
  try {
    return await fetch(new Request(target, new Request(request, { headers, redirect: 'manual' })))
  } catch {
    return unavailable('Folio could not reach its server. Please try again in a moment.')
  }
}
