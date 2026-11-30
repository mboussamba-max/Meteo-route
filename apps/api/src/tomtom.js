// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Trafic réel TomTom (tuiles « flow ») pour les pays africains couverts par TomTom.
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
    const res = await fetcher(`https://api.tomtom.com/traffic/map/4/tile/flow/${STYLE}/${z}/${x}/${y}.png?key=${encodeURIComponent(KEY())}&tileSize=256&thickness=8`, { signal: AbortSignal.timeout(8000) })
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

export const ttStatus = () => ({ enabled: ttEnabled(), countries: Object.keys(COVERAGE), usedToday: used, dailyCap: DAILY_CAP, lastError })
