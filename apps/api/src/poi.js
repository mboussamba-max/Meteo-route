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
