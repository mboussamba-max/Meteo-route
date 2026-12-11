// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Trafic réel TomTom (tuiles « flow ») pour les pays couverts par TomTom (Afrique, France).
// La clé reste sur le serveur : le téléphone demande /api/tt/{z}/{x}/{y}.png, le serveur relaie.
// Économie du quota gratuit : rien n'est demandé hors des pays couverts, cache court, plafond quotidien.

// Pays africains avec trafic temps réel chez TomTom (liste officielle « Traffic API Market Coverage »),
// encadrés largement : [ouest, sud, est, nord]
export const COVERAGE = {
  'Égypte': [24.6, 21.9, 37.0, 31.8],
  'Kenya': [33.8, -4.8, 42.0, 5.1],
  'Lesotho': [26.9, -30.8, 29.6, -28.5],
  'Maroc': [-17.2, 21.3, -0.9, 36.0],
  'Mozambique': [30.1, -27.0, 41.0, -10.4],
  'Nigeria': [2.6, 4.1, 14.8, 14.0],
  'La Réunion': [55.1, -21.5, 56.0, -20.8],
  'Afrique du Sud': [16.3, -35.0, 33.0, -22.0],
  // France métropolitaine et Corse : trafic TomTom complet
  'France': [-5.2, 42.3, 8.3, 51.2],
  'Corse': [8.5, 41.3, 9.7, 43.1],
}

// Les deux orthographes sont acceptées ; espaces et guillemets collés par erreur sont retirés
const KEY = () => (process.env.TOMTOM_API_KEY || process.env.TOM_TOM_API_KEY || '').trim().replace(/^["'\s]+|["'\s]+$/g, '')
const DAILY_CAP = Number(process.env.TOMTOM_DAILY_CAP ?? 6000) // ≈ 180 000 / mois, sous le quota gratuit
const STYLE = process.env.TOMTOM_FLOW_STYLE ?? 'relative0' // vert → rouge selon la vitesse habituelle
const MIN_Z = 6, MAX_Z = 18

export const ttEnabled = () => Boolean(KEY())

/** Emprise géographique d'une tuile [ouest, sud, est, nord] */
export function tileBounds(z, x, y) {
  const n = 2 ** z
  const lng = (i) => (i / n) * 360 - 180
  const lat = (j) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI
  return [lng(x), lat(y + 1), lng(x + 1), lat(y)]
}
/** La tuile touche-t-elle un pays couvert ? (pur, testé) */
export function covered(z, x, y) {
  if (z < MIN_Z || z > MAX_Z) return false
  const [w, s, e, n] = tileBounds(z, x, y)
  return Object.values(COVERAGE).some(([cw, cs, ce, cn]) => w < ce && e > cw && s < cn && n > cs)
}

// 1 pixel transparent : réponse gratuite hors couverture ou quota atteint
const EMPTY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const empty = () => new Response(EMPTY_PNG, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=300' } })

const cache = new Map() // "z/x/y" → { body, at }
let day = '', used = 0, lastError = null

export async function trafficTile(z, x, y, { fetcher = fetch, now = Date.now() } = {}) {
  ;[z, x, y] = [z, x, y].map(Number)
  if (!ttEnabled() || ![z, x, y].every(Number.isInteger) || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z || !covered(z, x, y)) return empty()
  const k = `${z}/${x}/${y}`
  const hit = cache.get(k)
  if (hit && now - hit.at < 60000) return new Response(hit.body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=60', 'x-cache': 'hit' } })
  const today = new Date(now).toISOString().slice(0, 10)
  if (today !== day) { day = today; used = 0 }
  if (used >= DAILY_CAP) return empty()
  used++
  try {
    const res = await fetcher(`https://api.tomtom.com/traffic/map/4/tile/flow/${STYLE}/${z}/${x}/${y}.png?key=${encodeURIComponent(KEY())}&tileSize=256`, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) {
      const txt = (await res.text().catch(() => '')).replace(/key=[^&\s"]+/g, 'key=***').slice(0, 200)
      lastError = { status: res.status, message: txt, at: new Date(now).toISOString() }
      return empty()
    }
    lastError = null
    const body = Buffer.from(await res.arrayBuffer())
    cache.set(k, { body, at: now })
    if (cache.size > 2000) cache.delete(cache.keys().next().value)
    return new Response(body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=60' } })
  } catch { return empty() }
}

export const ttStatus = () => ({ enabled: ttEnabled(), countries: Object.keys(COVERAGE), usedToday: used, dailyCap: DAILY_CAP, routesToday: rUsed, routeCap: ROUTE_CAP, lastError })

// ── Itinéraire avec le trafic réel (pays couverts) ───────────────────────────
// TomTom calcule le trajet en tenant compte des bouchons du moment et signale chaque ralentissement.
const ROUTE_CAP = Number(process.env.TOMTOM_ROUTE_CAP ?? 800) // calculs par jour (quota gratuit « non-tile »)
let rDay = '', rUsed = 0

const inBox = ([lng, lat]) => Object.values(COVERAGE).some(([w, s, e, n]) => lng >= w && lng <= e && lat >= s && lat <= n)
/** Les deux extrémités sont-elles dans un pays couvert par le trafic TomTom ? */
export const routeCovered = (from, to) => ttEnabled() && inBox(from) && inBox(to)

const TT_ICON = (m = '') => /ARRIVE/.test(m) ? 'arrive' : /ROUNDABOUT/.test(m) ? 'roundabout' : /UTURN/.test(m) ? '180'
  : /SHARP_LEFT/.test(m) ? '-135' : /SHARP_RIGHT/.test(m) ? '135' : /(BEAR|KEEP)_LEFT/.test(m) ? '-45' : /(BEAR|KEEP)_RIGHT/.test(m) ? '45'
  : /LEFT/.test(m) ? '-90' : /RIGHT/.test(m) ? '90' : '0'
const LEVEL_OF = (magnitude, delay) => (magnitude >= 3 || delay >= 600 ? 3 : magnitude >= 2 || delay >= 180 ? 2 : 1)
const mins = (s) => Math.max(1, Math.round(s / 60))

/** Transforme une réponse TomTom en itinéraires Clarys (pur, testé) */
export function fromTomTom(data) {
  return (data.routes ?? []).map((r, ri) => {
    const pts = r.legs.flatMap((l) => l.points).map((p) => [p.longitude, p.latitude])
    const ttCrossed = (r.sections ?? []).filter((s) => s.sectionType === 'TRAFFIC' && (s.delayInSeconds ?? 0) >= 60).map((s, i) => ({
      id: `tt-${ri}-${i}`, source: 'live', level: LEVEL_OF(s.magnitudeOfDelay ?? 0, s.delayInSeconds),
      name: s.simpleCategory === 'ROAD_CLOSURE' ? 'Route fermée (TomTom)' : s.simpleCategory === 'ROAD_WORK' ? `Travaux, +${mins(s.delayInSeconds)} min (TomTom)` : `Ralentissement, +${mins(s.delayInSeconds)} min (TomTom)`,
      at: pts[s.startPointIndex] ?? pts[0],
    }))
    const steps = (r.guidance?.instructions ?? []).filter((g) => g.message).map((g) => ({ text: g.message, at: [g.point.longitude, g.point.latitude], icon: TT_ICON(g.maneuver) }))
    return { geometry: pts, duration: r.summary.travelTimeInSeconds, distance: r.summary.lengthInMeters, steps, trafficDelay: r.summary.trafficDelayInSeconds ?? 0, ttCrossed, provider: 'tomtom' }
  })
}

export async function ttRoute(from, to, { fetcher = fetch, now = Date.now() } = {}) {
  const today = new Date(now).toISOString().slice(0, 10)
  if (today !== rDay) { rDay = today; rUsed = 0 }
  if (rUsed >= ROUTE_CAP) throw new Error('quota TomTom du jour atteint')
  rUsed++
  const url = `https://api.tomtom.com/routing/1/calculateRoute/${from[1]},${from[0]}:${to[1]},${to[0]}/json?key=${encodeURIComponent(KEY())}` +
    '&traffic=true&travelMode=car&routeType=fastest&maxAlternatives=2&sectionType=traffic&instructionsType=text&language=fr-FR'
  const res = await fetcher(url, { signal: AbortSignal.timeout(10000) })
  if (!res.ok) {
    lastError = { status: res.status, message: (await res.text().catch(() => '')).replace(/key=[^&\s"]+/g, 'key=***').slice(0, 200), at: new Date(now).toISOString(), api: 'routing' }
    throw new Error(`TomTom ${res.status}`)
  }
  return fromTomTom(await res.json())
}

// Recherche de lieux TomTom (relais quand Photon refuse le serveur) — plafond quotidien séparé
const SEARCH_CAP = Number(process.env.TOMTOM_SEARCH_CAP ?? 500)
let sDay = '', sUsed = 0
export async function ttSearch(q, near, { fetcher = fetch, now = Date.now() } = {}) {
  if (!ttEnabled()) return []
  const today = new Date(now).toISOString().slice(0, 10)
  if (today !== sDay) { sDay = today; sUsed = 0 }
  if (sUsed >= SEARCH_CAP) return []
  sUsed += 2
  // Deux recherches : près de l'utilisateur (commerces, rues) et dans tout le pays (monuments, gares, ambassades)
  const base = `https://api.tomtom.com/search/2/search/${encodeURIComponent(q)}.json?key=${encodeURIComponent(KEY())}&limit=6&language=fr-FR&typeahead=false`
  const country = near.lat > 41 && near.lng > -6 && near.lng < 10 ? 'FR' : near.lat > -4.5 && near.lat < 2.5 && near.lng > 8.5 && near.lng < 14.6 ? 'GA' : null
  const get = async (url) => {
    const res = await fetcher(url, { signal: AbortSignal.timeout(8000) })
    if (res.ok) return (await res.json()).results ?? []
    lastError = { status: res.status, message: (await res.text().catch(() => '')).replace(/key=[^&\s"]+/g, 'key=***').slice(0, 200), at: new Date(now).toISOString(), api: 'search' }
    return []
  }
  const [nearby, wide] = await Promise.all([get(`${base}&lat=${near.lat}&lon=${near.lng}`), country ? get(`${base}&countrySet=${country}`) : Promise.resolve([])])
  const LANDMARK = /tourist attraction|monument|tower|landmark|museum|stadium|airport|railway station|embassy|historic|important/i
  const nz = (x) => String(x ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const named = (r) => { const b = nz(q); return [r.poi?.name, r.address?.municipalitySubdivision, r.address?.municipality, r.address?.freeformAddress].some((x) => { const a = nz(x); return a && (a.includes(b) || b.includes(a)) }) }
  // Lieu connu = monument/gare/… ou ville, ET dont le nom correspond à la demande (sinon « Glass » donnerait « Libreville »)
  const weight = (r) => ((r.poi?.categories ?? []).some((c) => LANDMARK.test(c)) || r.type === 'Geography') && named(r) ? 0 : 1
  const seen = new Set()
  // Lieux connus : la recherche nationale d'abord (le vrai monument), puis les proches ; ensuite le reste, proches d'abord
  const tagged = [...wide.map((r, i) => ({ r, i, w: weight(r) === 0 ? 0 : 3 })), ...nearby.map((r, i) => ({ r, i, w: weight(r) === 0 ? 1 : 2 }))]
  const list = tagged.sort((x, y) => x.w - y.w || x.i - y.i).map(({ r }) => r)
    .filter((r) => { const k = `${(+r.position.lat).toFixed(3)},${(+r.position.lon).toFixed(3)}`; if (seen.has(k)) return false; seen.add(k); return true })
  return list.map((r) => ({
    name: r.poi?.name ?? (r.type === 'Geography' ? r.address?.municipalitySubdivision ?? r.address?.municipality : r.address?.streetName) ?? r.address?.freeformAddress ?? q,
    lat: +(+r.position.lat).toFixed(6), lng: +(+r.position.lon).toFixed(6),
    detail: [r.poi?.categories?.[0], r.address?.freeformAddress].filter(Boolean).join(' · '),
  }))
}
