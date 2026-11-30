// Clarys — © 2026 IDEAL Consulting
// Traduit les bouchons en tronçons de route colorés (carte + itinéraire).
// Trois niveaux de précision, du plus sûr au moins sûr :
//  1. Tronçon GPS : le trajet exact parcouru au pas par un conducteur → tracé tel quel.
//  2. Signalement ponctuel d'un usager → routes à moins de 120–200 m.
//  3. Estimation horaire d'un point chaud → seulement les grands axes, en pointillés.
import type { Feature, FeatureCollection, LineString, Position } from 'geojson'
import { LEVEL_COLOR, type Jam, type Level } from './api'

const REACH_LIVE: Record<Level, number> = { 1: 120, 2: 160, 3: 200 }
const REACH_EST: Record<Level, number> = { 1: 150, 2: 200, 3: 250 }
const PATH_TOL = 25 // m : une route « suit » un tronçon GPS si elle passe à moins de 25 m
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary'])
const ALL_ROADS = new Set([...MAJOR, 'tertiary', 'minor'])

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
const lineDist = (p: Position, line: Position[]) => {
  let d = Infinity
  for (let i = 0; i < line.length - 1; i++) d = Math.min(d, segDist(p, line[i], line[i + 1]))
  return d
}

/** Rayon d'influence d'un bouchon (sans tronçon) */
export const reachOf = (j: Jam) => (j.source === 'live' ? REACH_LIVE : REACH_EST)[j.level]

/** Le segment [a, b] est-il dans le bouchon ? (tronçon GPS : le segment doit longer le tronçon) */
export function touches(a: Position, b: Position, j: Jam): boolean {
  if (j.path && j.path.length > 1) {
    const mid: Position = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    return lineDist(mid, j.path) <= PATH_TOL && lineDist(a, j.path) <= PATH_TOL * 2 && lineDist(b, j.path) <= PATH_TOL * 2
  }
  return segDist([j.lng, j.lat], a, b) <= reachOf(j)
}

// Pire niveau qui touche le segment ; « live » si au moins un bouchon réel le touche
function levelAt(a: Position, b: Position, jams: Jam[]) {
  let level = 0, live = false
  for (const j of jams) {
    if (j.level >= level && touches(a, b, j)) {
      if (j.level > level) live = false
      level = j.level; live ||= j.source === 'live'
    }
  }
  return { level, live }
}

// Découpe une ligne en tronçons continus de même niveau (> 0)
function congested(coords: Position[], jams: Jam[]): Feature<LineString>[] {
  const out: Feature<LineString>[] = []
  let cur: Position[] = [], key = ''
  let curLevel = 0, curLive = false
  const flush = () => {
    if (curLevel > 0 && cur.length > 1)
      out.push({ type: 'Feature', properties: { level: curLevel, live: curLive, color: LEVEL_COLOR[curLevel as Level] }, geometry: { type: 'LineString', coordinates: cur } })
    cur = []
  }
  for (let i = 0; i < coords.length - 1; i++) {
    const { level, live } = levelAt(coords[i], coords[i + 1], jams)
    const k = `${level}|${live}`
    if (k !== key) { flush(); key = k; curLevel = level; curLive = live; if (level) cur = [coords[i]] }
    if (level) cur.push(coords[i + 1])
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

  // 1. Tronçons (GPS, ou corridor connu comme le bord de mer) : tracés exactement, sans deviner la route
  for (const j of active) {
    if (j.path && j.path.length > 1)
      features.push({ type: 'Feature', properties: { level: j.level, live: j.source === 'live', color: LEVEL_COLOR[j.level] }, geometry: { type: 'LineString', coordinates: j.path } })
  }
  // 2 et 3. Points (signalements, estimations) : routes réelles autour, filtrées par importance
  const points = active.filter((j) => !j.path || j.path.length < 2)
  for (const f of roads) {
    const cls = String(f.properties?.class)
    if (!ALL_ROADS.has(cls)) continue
    const relevant = points.filter((j) => j.source === 'live' || MAJOR.has(cls))
    if (!relevant.length) continue
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates]
      : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []
    for (const line of lines) {
      if (!line.some((p) => relevant.some((j) => Math.abs(p[0] - j.lng) < 0.004 && Math.abs(p[1] - j.lat) < 0.004))) continue
      features.push(...congested(line, relevant))
    }
  }
  return { type: 'FeatureCollection', features }
}
