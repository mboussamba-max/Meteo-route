// Météo-Route — © 2026 IDEAL Consulting. Recherche de lieux en Afrique.
// Interrogée depuis le téléphone : Photon (tolère les fautes) + Nominatim (OSM) + repères locaux + noms visibles sur la carte.
import type { Place } from './api'
import { inAfrica } from './africa'

// Centre de la carte affichée : les résultats proches passent en premier (Libreville par défaut)
let center = { lng: 9.4673, lat: 0.4162 }
export const setSearchCenter = (lng: number, lat: number) => { center = { lng, lat } }
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

type Ph = { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> }

async function photon(q: string, signal: AbortSignal): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=fr&lat=${center.lat}&lon=${center.lng}&location_bias_scale=0.4`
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
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=6&accept-language=fr&viewbox=${center.lng - 1},${center.lat + 1},${center.lng + 1},${center.lat - 1}&bounded=0`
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

  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((p) => p.name && inAfrica(p.lng, p.lat))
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

// Nom d'un point choisi sur la carte (géocodage inverse OSM) ; à défaut, ses coordonnées
export async function reverseName(lng: number, lat: number): Promise<string> {
  const fallback = `Point ${lat.toFixed(5)}, ${lng.toFixed(5)}`
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=fr&limit=1`, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) return fallback
    const p = ((await res.json()) as { features: Ph[] }).features[0]?.properties
    if (!p) return fallback
    const main = p.name ?? (p.street ? `${p.housenumber ? p.housenumber + ' ' : ''}${p.street}` : '')
    const where = [p.district, p.city].find((x) => x && norm(x) !== norm(main ?? '')) ?? ''
    const label = [main, where].filter(Boolean).join(', ')
    return label ? `Près de ${label}` : fallback
  } catch {
    return fallback
  }
}
