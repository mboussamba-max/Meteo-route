// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Lieux utiles sur la carte : stations-service, supermarchés / hypermarchés, hôtels, banques et GAB.
// Source : OpenStreetMap (Overpass), par cases de 0,05° (~5,5 km) mises en cache 24 h et partagées entre utilisateurs.

export const CATEGORIES = { fuel: 'Station-service', market: 'Supermarché', hotel: 'Hôtel', bank: 'Banque', atm: 'GAB' }
const CELL = 0.05
const TTL = 24 * 3600000
const ENDPOINTS = (process.env.OVERPASS_URLS ?? 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',')
const cache = new Map() // "lat,lng" → { at, items }
const pending = new Map()

/** Catégorie Clarys d'un élément OSM (pur, testé) */
export function categoryOf(tags = {}) {
  if (tags.amenity === 'fuel') return 'fuel'
  if (tags.amenity === 'atm') return 'atm'
  if (tags.amenity === 'bank') return 'bank'
  if (['supermarket', 'hypermarket', 'mall', 'department_store', 'wholesale'].includes(tags.shop)) return 'market'
  if (['hotel', 'motel', 'guest_house', 'apartment'].includes(tags.tourism)) return 'hotel'
  return null
}

export function toPoi(e) {
  const cat = categoryOf(e.tags)
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon
  if (!cat || lat == null || lng == null) return null
  const t = e.tags ?? {}
  const name = t.name || t.brand || t.operator || (cat === 'atm' && t.operator) || CATEGORIES[cat]
  return {
    id: `${e.type[0]}${e.id}`, cat, name: String(name).slice(0, 80), lat: +lat.toFixed(6), lng: +lng.toFixed(6),
    ...(t.brand && t.brand !== name ? { brand: t.brand } : {}),
    ...(t.opening_hours ? { hours: String(t.opening_hours).slice(0, 80) } : {}),
    ...(cat === 'bank' && t.atm === 'yes' ? { atm: true } : {}),
    ...(t.stars ? { stars: Number(t.stars) || undefined } : {}),
    ...(t.phone || t['contact:phone'] ? { phone: String(t.phone || t['contact:phone']).slice(0, 30) } : {}),
  }
}

/** Cases couvrant une emprise (plafonnées pour protéger Overpass) */
export function cellsFor([w, s, e, n], max = 16) {
  const out = []
  for (let la = Math.floor(s / CELL); la <= Math.floor(n / CELL); la++)
    for (let lo = Math.floor(w / CELL); lo <= Math.floor(e / CELL); lo++) out.push([la, lo])
  return out.length > max ? null : out
}

async function overpass(q) {
  let last
  for (const url of ENDPOINTS) {
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': 'Clarys/1.0 (IDEAL Consulting)' }, signal: AbortSignal.timeout(25000) })
      if (!r.ok) throw new Error(`Overpass ${r.status}`)
      return (await r.json()).elements ?? []
    } catch (err) { last = err }
  }
  throw last
}

async function loadCell([la, lo], fetcher = overpass) {
  const key = `${la},${lo}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.items
  if (pending.has(key)) return pending.get(key)
  const b = `${(la * CELL).toFixed(3)},${(lo * CELL).toFixed(3)},${((la + 1) * CELL).toFixed(3)},${((lo + 1) * CELL).toFixed(3)}`
  const q = `[out:json][timeout:25];(nwr["amenity"~"^(fuel|bank|atm)$"](${b});nwr["shop"~"^(supermarket|hypermarket|mall|department_store|wholesale)$"](${b});nwr["tourism"~"^(hotel|motel|guest_house)$"](${b}););out center tags;`
  const p = fetcher(q).then((els) => {
    const items = els.map(toPoi).filter(Boolean)
    cache.set(key, { at: Date.now(), items })
    if (cache.size > 3000) cache.delete(cache.keys().next().value)
    return items
  }).finally(() => pending.delete(key))
  pending.set(key, p)
  return p
}

export async function poisIn(bbox, { fetcher } = {}) {
  const cells = cellsFor(bbox)
  if (!cells) return { items: [], tooWide: true }
  const res = await Promise.allSettled(cells.map((c) => loadCell(c, fetcher)))
  const items = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const seen = new Set()
  return { items: items.filter((p) => !seen.has(p.id) && seen.add(p.id)), partial: res.some((r) => r.status === 'rejected') }
}

// ── TomTom (recherche de lieux) : complète OpenStreetMap si la clé est présente ──────────────
// Catégories TomTom : 7311 station-service, 7397 distributeur (GAB), 7328 banque, 7314 hôtel/motel,
// 7373 centre commercial, 7332 marché / supermarché. La classification renvoyée décide de la catégorie Clarys.
const TT_KEY = () => (process.env.TOMTOM_API_KEY || process.env.TOM_TOM_API_KEY || '').trim().replace(/^["'\s]+|["'\s]+$/g, '')
const TT_CATS = '7311,7397,7328,7314,7373,7332'
const TT_CAP = Number(process.env.TOMTOM_POI_CAP ?? 1500) // recherches par jour (quota gratuit : 2 500)
let ttDay = '', ttUsed = 0

/** Catégorie Clarys d'un lieu TomTom (pur, testé) */
export function ttCategory(poi = {}) {
  const codes = (poi.classifications ?? []).map((c) => c.code).join(' ') + ' ' + (poi.categorySet ?? []).map((c) => c.id).join(' ')
  if (/PETROL_STATION|\b7311/.test(codes)) return 'fuel'
  if (/CASH_DISPENSER|\b7397/.test(codes)) return 'atm'
  if (/\bBANK\b|\b7328/.test(codes)) return 'bank'
  if (/HOTEL_MOTEL|\b7314/.test(codes)) return 'hotel'
  if (/SHOPPING_CENTER|MARKET|\b7373|\b7332/.test(codes)) return 'market'
  return null
}
export function fromTomTomPoi(r) {
  const cat = ttCategory(r.poi)
  if (!cat || !r.position) return null
  const brand = r.poi.brands?.[0]?.name
  return {
    id: `t${r.id}`, cat, name: String(r.poi.name || brand || CATEGORIES[cat]).slice(0, 80), lat: +r.position.lat.toFixed(6), lng: +r.position.lon.toFixed(6),
    ...(brand && brand !== r.poi.name ? { brand } : {}), ...(r.poi.phone ? { phone: String(r.poi.phone).slice(0, 30) } : {}), src: 'tomtom',
  }
}
const near = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111320
/** Fusion sans doublon : un lieu TomTom à moins de 60 m d'un lieu OSM de même catégorie est ignoré */
export function mergePois(osm, tt) {
  return [...osm, ...tt.filter((t) => !osm.some((o) => (o.cat === t.cat || (t.cat === 'atm' && o.cat === 'bank' && o.atm)) && near(o, t) < 60))]
}

async function ttNearby(lat, lng, radius, fetcher = fetch) {
  const today = new Date().toISOString().slice(0, 10)
  if (today !== ttDay) { ttDay = today; ttUsed = 0 }
  if (!TT_KEY() || ttUsed >= TT_CAP) return []
  ttUsed++
  const url = `https://api.tomtom.com/search/2/nearbySearch/.json?lat=${lat}&lon=${lng}&radius=${radius}&limit=100&categorySet=${TT_CATS}&language=fr-FR&key=${encodeURIComponent(TT_KEY())}`
  const r = await fetcher(url, { signal: AbortSignal.timeout(10000) })
  if (!r.ok) throw new Error(`TomTom ${r.status}`)
  return ((await r.json()).results ?? []).map(fromTomTomPoi).filter(Boolean)
}

const ttCache = new Map()
async function ttCell([la, lo], fetcher) {
  const key = `${la},${lo}`, hit = ttCache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.items
  const items = await ttNearby(((la + 0.5) * CELL).toFixed(5), ((lo + 0.5) * CELL).toFixed(5), 4000, fetcher)
  ttCache.set(key, { at: Date.now(), items })
  return items
}

/** Lieux OSM + TomTom fusionnés pour une emprise */
export async function poisMerged(bbox, opts = {}) {
  const base = await poisIn(bbox, opts)
  if (base.tooWide || !TT_KEY() || process.env.POI_TOMTOM === 'off') return base
  const cells = cellsFor(bbox)
  const tt = (await Promise.allSettled(cells.map((c) => ttCell(c, opts.ttFetcher)))).flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  return { ...base, items: mergePois(base.items, tt) }
}

/** Diagnostic : ce que chaque source connaît autour d'un point */
export async function comparePois(lat, lng, radius = 3000) {
  const d = radius / 111320
  const bbox = [lng - d, lat - d, lng + d, lat + d]
  const osm = (await poisIn(bbox).catch(() => ({ items: [] }))).items.filter((p) => near(p, { lat, lng }) <= radius)
  let tt = [], ttError = null
  try { tt = await ttNearby(lat, lng, radius) } catch (e) { ttError = String(e.message ?? e) }
  const count = (list) => Object.fromEntries(Object.keys(CATEGORIES).map((c) => [CATEGORIES[c], list.filter((p) => p.cat === c).length]))
  const merged = mergePois(osm, tt)
  return {
    zone: `${radius / 1000} km autour de ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    openstreetmap: { total: osm.length, ...count(osm), exemples: osm.slice(0, 8).map((p) => `${CATEGORIES[p.cat]} · ${p.name}`) },
    tomtom: TT_KEY() ? { total: tt.length, ...count(tt), exemples: tt.slice(0, 8).map((p) => `${CATEGORIES[p.cat]} · ${p.name}`), ...(ttError ? { erreur: ttError } : {}) } : { erreur: 'clé TomTom absente' },
    apresFusion: { total: merged.length, ajoutsTomTom: merged.length - osm.length },
  }
}
