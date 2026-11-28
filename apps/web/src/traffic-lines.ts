// Météo-Route — © 2026 IDEAL Consulting
// Traduit les points chauds en tronçons de route colorés (carte + itinéraire).
import type { Feature, FeatureCollection, LineString, Position } from 'geojson'
import { LEVEL_COLOR, type Jam, type Level } from './api'

// Rayon d'influence visuel d'un bouchon, en mètres
export const JAM_REACH: Record<Level, number> = { 1: 250, 2: 350, 3: 450 }
const ROAD_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'])

const R = 6371000
const rad = (d: number) => (d * Math.PI) / 180
const xy = ([lng, lat]: Position, lat0: number) => [R * rad(lng) * Math.cos(rad(lat0)), R * rad(lat)]

// Distance (m) d'un point au segment [a, b]
function segDist(p: Position, a: Position, b: Position) {
  const [px, py] = xy(p, p[1]), [ax, ay] = xy(a, p[1]), [bx, by] = xy(b, p[1])
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

// Pire niveau de bouchon qui touche le segment (0 = fluide)
function levelAt(a: Position, b: Position, jams: Jam[]): number {
  let worst = 0
  for (const j of jams) {
    if (j.level > worst && segDist([j.lng, j.lat], a, b) <= JAM_REACH[j.level]) worst = j.level
  }
  return worst
}

// Découpe une ligne en tronçons continus de même niveau (> 0)
function congested(coords: Position[], jams: Jam[]): Feature<LineString>[] {
  const out: Feature<LineString>[] = []
  let cur: Position[] = [], curLevel = 0
  const flush = () => {
    if (curLevel > 0 && cur.length > 1)
      out.push({ type: 'Feature', properties: { level: curLevel, color: LEVEL_COLOR[curLevel as Level] }, geometry: { type: 'LineString', coordinates: cur } })
    cur = []
  }
  for (let i = 0; i < coords.length - 1; i++) {
    const lvl = levelAt(coords[i], coords[i + 1], jams)
    if (lvl !== curLevel) { flush(); curLevel = lvl; if (lvl) cur = [coords[i]] }
    if (lvl) cur.push(coords[i + 1])
  }
  flush()
  return out
}

// Tronçons bouchés d'un itinéraire
export function routeTraffic(geometry: Position[], jams: Jam[]): FeatureCollection<LineString> {
  return { type: 'FeatureCollection', features: congested(geometry, jams) }
}

// Tronçons bouchés du réseau routier visible (tuiles OpenMapTiles chargées)
export function roadTraffic(roads: { geometry: GeoJSON.Geometry; properties: Record<string, unknown> | null }[], jams: Jam[]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = []
  const active = jams.filter((j) => j.level > 0)
  if (!active.length) return { type: 'FeatureCollection', features }
  for (const f of roads) {
    if (!ROAD_CLASSES.has(String(f.properties?.class))) continue
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates]
      : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []
    for (const line of lines) {
      // Filtre rapide : ignorer les lignes loin de tout bouchon
      if (!line.some((p) => active.some((j) => Math.abs(p[0] - j.lng) < 0.006 && Math.abs(p[1] - j.lat) < 0.006))) continue
      features.push(...congested(line, active))
    }
  }
  return { type: 'FeatureCollection', features }
}
