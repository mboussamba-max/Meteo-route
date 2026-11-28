// Météo-Route — © 2026 IDEAL Consulting. Calcul d'itinéraire tenant compte des embouteillages.
// Moteur : Valhalla auto-hébergé (OSM Gabon) — sait EXCLURE des zones (exclude_polygons).
// Repli : OSRM (alternatives + pénalités), utile en développement.
import { decodePolyline, distanceToLine, ring } from './geo.js'
import { DELAY_S, RADIUS_M } from './traffic.js'

const ENGINE = process.env.ROUTER_ENGINE ?? 'valhalla'
const VALHALLA_URL = process.env.VALHALLA_URL ?? 'http://valhalla:8002'
const OSRM_URL = process.env.OSRM_URL ?? 'https://router.project-osrm.org'
const UA = 'Meteo-Route/1.0 (IDEAL Consulting, Libreville)'

async function valhalla(from, to, excludeJams = []) {
  const body = {
    locations: [{ lon: from[0], lat: from[1] }, { lon: to[0], lat: to[1] }],
    costing: 'auto',
    alternates: 2,
    units: 'kilometers',
    language: 'fr-FR',
    directions_options: { language: 'fr-FR' },
    exclude_polygons: excludeJams.map((j) => ring([j.lng, j.lat], RADIUS_M[j.level])),
  }
  const res = await fetch(`${VALHALLA_URL}/route`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`Valhalla ${res.status}`)
  const data = await res.json()
  return [data, ...(data.alternates ?? [])].map(({ trip }) => ({
    geometry: trip.legs.flatMap((l) => decodePolyline(l.shape)),
    duration: trip.summary.time,
    distance: trip.summary.length * 1000,
    steps: trip.legs.flatMap((l) => l.maneuvers.map((m) => m.instruction)).slice(0, 40),
  }))
}

async function osrm(from, to) {
  const url = `${OSRM_URL}/route/v1/driving/${from.join(',')};${to.join(',')}?alternatives=3&overview=full&geometries=geojson`
  const res = await fetch(url, { headers: { 'user-agent': UA } })
  if (!res.ok) throw new Error(`OSRM ${res.status}`)
  const data = await res.json()
  return data.routes.map((r) => ({
    geometry: r.geometry.coordinates, duration: r.duration, distance: r.distance, steps: [],
  }))
}

// Score d'un itinéraire = durée libre + retards des points chauds traversés
export function scoreRoute(route, jams) {
  const crossed = jams.filter((j) => distanceToLine([j.lng, j.lat], route.geometry) <= RADIUS_M[j.level])
  const delay = crossed.reduce((s, j) => s + DELAY_S[j.level], 0)
  return { ...route, delay, eta: route.duration + delay, crossed: crossed.map(({ id, name, level, source }) => ({ id, name, level, source })) }
}

export async function bestRoutes(from, to, jams) {
  let candidates = []
  if (ENGINE === 'valhalla') {
    const severe = jams.filter((j) => j.level >= 2)
    const tries = await Promise.allSettled([valhalla(from, to), severe.length ? valhalla(from, to, severe) : Promise.resolve([])])
    candidates = tries.flatMap((t) => (t.status === 'fulfilled' ? t.value : []))
    if (!candidates.length) throw new Error('Moteur de routage indisponible')
  } else {
    candidates = await osrm(from, to)
  }
  const scored = candidates.map((r) => scoreRoute(r, jams))
  // Dédoublonnage (mêmes durée/distance à 1 % près)
  const unique = scored.filter((r, i) =>
    scored.findIndex((o) => Math.abs(o.distance - r.distance) / r.distance < 0.01 && Math.abs(o.duration - r.duration) < 30) === i)
  return unique.sort((a, b) => a.eta - b.eta).slice(0, 3)
}
