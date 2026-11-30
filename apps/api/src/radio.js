// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Relais radio : beaucoup de radios africaines (dont gabonaises) ne diffusent qu'en http,
// que le navigateur refuse dans une page https. Le serveur relaie le flux en https.
// Sécurité : on ne relaie QUE des radios de l'annuaire radio-browser, désignées par leur identifiant
// (jamais une adresse libre), vers des hôtes publics, avec un nombre d'écoutes simultanées limité.

const RB = (process.env.RADIO_BROWSER_URLS ?? 'https://de2.api.radio-browser.info,https://fi1.api.radio-browser.info,https://de1.api.radio-browser.info').split(',')
const ALLOW_PRIVATE = process.env.RADIO_ALLOW_PRIVATE === '1' // tests locaux uniquement
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_TOTAL = Number(process.env.RADIO_MAX_STREAMS ?? 25)
const MAX_PER_IP = 2
const cache = new Map() // uuid → { url, name, at }
const live = new Map()  // ip → nombre d'écoutes
let total = 0

export const validUuid = (u) => UUID.test(String(u))

/** Hôte public uniquement (pas de réseau interne) */
export function publicHost(url) {
  let u
  try { u = new URL(url) } catch { return false }
  if (!/^https?:$/.test(u.protocol)) return false
  const h = u.hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '[::1]') return false
  if (/^(10|127|0)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false
  if (h.startsWith('[')) return false // IPv6 littérale : refusée par prudence
  return true
}

async function lookup(uuid) {
  const hit = cache.get(uuid)
  if (hit && Date.now() - hit.at < 3600000) return hit
  for (const host of RB) {
    try {
      const res = await fetch(`${host}/json/stations/byuuid/${uuid}`, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Clarys/1.0 (IDEAL Consulting)' } })
      if (!res.ok) continue
      const [st] = await res.json()
      if (!st?.url_resolved) return null
      const entry = { url: st.url_resolved, name: st.name, at: Date.now() }
      cache.set(uuid, entry)
      return entry
    } catch { /* miroir suivant */ }
  }
  return null
}

export async function relay(uuid, ip, signal) {
  if (!validUuid(uuid)) return new Response('Radio inconnue', { status: 400 })
  if (total >= MAX_TOTAL || (live.get(ip) ?? 0) >= MAX_PER_IP) return new Response('Trop d’écoutes en cours, réessayez', { status: 429 })
  const st = await lookup(uuid)
  if (!st || !(ALLOW_PRIVATE || publicHost(st.url))) return new Response('Radio introuvable', { status: 404 })
  let upstream
  try {
    upstream = await fetch(st.url, { signal, redirect: 'follow', headers: { 'User-Agent': 'Clarys/1.0 (IDEAL Consulting)', 'Icy-MetaData': '0' } })
  } catch { return new Response('Radio hors ligne', { status: 502 }) }
  const type = upstream.headers.get('content-type') ?? ''
  if (!upstream.ok || !upstream.body || !/audio|ogg|aac|octet-stream/i.test(type)) {
    upstream.body?.cancel().catch(() => {})
    return new Response('Flux radio illisible', { status: 502 })
  }
  total++; live.set(ip, (live.get(ip) ?? 0) + 1)
  let done = false
  const release = () => { if (done) return; done = true; total--; const n = (live.get(ip) ?? 1) - 1; n ? live.set(ip, n) : live.delete(ip) }
  signal?.addEventListener('abort', release)
  const reader = upstream.body.getReader()
  const body = new ReadableStream({
    async pull(ctrl) {
      try { const { value, done: end } = await reader.read(); if (end) { release(); ctrl.close() } else ctrl.enqueue(value) }
      catch (e) { release(); ctrl.error(e) }
    },
    cancel() { release(); reader.cancel().catch(() => {}) },
  })
  return new Response(body, { headers: { 'content-type': type.split(';')[0] || 'audio/mpeg', 'cache-control': 'no-store', 'x-radio': encodeURIComponent(st.name ?? '') } })
}
