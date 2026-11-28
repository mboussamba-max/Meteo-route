// Météo-Route — © 2026 IDEAL Consulting. Recherche de lieux (Grand Libreville).
// Interrogée depuis le téléphone : Photon (tolère les fautes) + Nominatim (OSM) + repères locaux + noms visibles sur la carte.
import type { Place } from './api'

const BBOX = { w: 9.25, s: 0.2, e: 9.7, n: 0.65 }
const inBox = (p: Place) => p.lng > BBOX.w && p.lng < BBOX.e && p.lat > BBOX.s && p.lat < BBOX.n
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

type Ph = { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> }

async function photon(q: string, signal: AbortSignal): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=fr&lat=0.42&lon=9.46&bbox=${BBOX.w},${BBOX.s},${BBOX.e},${BBOX.n}`
  const res = await fetch(url, { signal })
  if (!res.ok) return []
  const { features } = (await res.json()) as { features: Ph[] }
  return features.map(({ geometry, properties: p }) => {
    const main = p.name ?? p.street ?? ''
    // Précision (rue, quartier ou ville) différente du nom lui-même
    const where = [p.street, p.district, p.city].find((x) => x && norm(x) !== norm(main)) ?? ''
    return { name: [main, where].filter(Boolean).join(', '), lng: geometry.coordinates[0], lat: geometry.coordinates[1], source: 'osm' }
  })
}

async function nominatim(q: string, signal: AbortSignal): Promise<Place[]> {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&countrycodes=ga&limit=6&accept-language=fr&viewbox=${BBOX.w},${BBOX.n},${BBOX.e},${BBOX.s}&bounded=1`
  const res = await fetch(url, { signal })
  if (!res.ok) return []
  const data = (await res.json()) as { display_name: string; lat: string; lon: string }[]
  return data.map((d) => ({ name: d.display_name.split(',').slice(0, 2).join(','), lat: +d.lat, lng: +d.lon, source: 'osm' }))
}

async function local(q: string, signal: AbortSignal): Promise<Place[]> {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { signal })
  return res.ok ? res.json() : []
}

// Noms affichés sur la carte (quartiers, lieux, rues) déjà chargés
export type MapNames = (q: string) => Place[]

let ctrl: AbortController | null = null

export async function searchPlaces(q: string, mapNames?: MapNames): Promise<Place[]> {
  ctrl?.abort()
  ctrl = new AbortController()
  const { signal } = ctrl
  const timeout = setTimeout(() => ctrl?.abort(), 6000)
  const results = await Promise.allSettled([local(q, signal), Promise.resolve(mapNames?.(q) ?? []), photon(q, signal), nominatim(q, signal)])
  clearTimeout(timeout)
  if (signal.aborted && results.every((r) => r.status === 'rejected')) throw new Error('aborted')

  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((p) => p.name && inBox(p))
  const nq = norm(q)
  // Classement : commence par la recherche > la contient > le reste ; dédoublonnage (même nom à moins de 300 m)
  const score = (p: Place) => { const n = norm(p.name); return n.startsWith(nq) ? 0 : n.includes(nq) ? 1 : 2 }
  const out: Place[] = []
  for (const p of all.sort((a, b) => score(a) - score(b))) {
    const dup = out.some((o) => norm(o.name.split(',')[0]) === norm(p.name.split(',')[0]) && Math.abs(o.lat - p.lat) < 0.003 && Math.abs(o.lng - p.lng) < 0.003)
    if (!dup) out.push(p)
    if (out.length >= 8) break
  }
  return out
}
