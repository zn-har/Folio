// Cloudflare Pages shows a top-level 404.html for unknown paths. Folio is a single-page app whose
// client portals live at /<client name>, so remove it and let Pages fall back to index.html instead.
import { rmSync } from 'node:fs'

rmSync(new URL('../.output/public/404.html', import.meta.url), { force: true })
console.log('Prepared .output/public for Cloudflare Pages')
