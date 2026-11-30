// Clarys — © 2026 IDEAL Consulting. Fusion trafic : socle estimé + signalements live.
import { allHotspots, estimatedLevel } from './hotspots.js'
import { haversine, distanceToLine } from './geo.js'

export const REPORT_TTL_MIN = Number(process.env.REPORT_TTL_MIN ?? 45)
// Durée de vie selon l'origine : un signalement manuel 45 min, une détection GPS 20 min
// (un bouchon détecté par le GPS est rafraîchi tant que des conducteurs y roulent au pas)
export const TTL_MIN = { user: REPORT_TTL_MIN, gps: Number(process.env.GPS_TTL_MIN ?? 20) }
const MERGE_M = 200

const ageMinOf = (r, now) => (now - new Date(r.updated_at ?? r.created_at)) / 60000
const pathOf = (r) => { try { const p = JSON.parse(r.path ?? 'null'); return Array.isArray(p) && p.length > 1 ? p : null } catch { return null } }

// Distance (m) entre une position et un signalement (son tronçon s'il en a un)
function distanceTo(r, lng, lat) {
  const path = pathOf(r)
  return path ? distanceToLine([lng, lat], path) : haversine([r.lng, r.lat], [lng, lat])
}

/** Signalement actif le plus proche (< 200 m) avec lequel fusionner un nouveau signalement */
export function mergeTarget(reports, lat, lng, now = new Date()) {
  let best = null, bestD = MERGE_M
  for (const r of reports) {
    if (ageMinOf(r, now) >= (TTL_MIN[r.kind] ?? TTL_MIN.user)) continue
    const d = distanceTo(r, lng, lat)
    if (d < bestD) { best = r; bestD = d }
  }
  return best
}
export const LEVELS = { 1: 'Dense', 2: 'Bouchon', 3: 'Bloqué' }
// Retard ajouté (secondes) quand un itinéraire traverse un point de ce niveau
export const DELAY_S = { 1: 180, 2: 480, 3: 900 }
export const RADIUS_M = { 1: 120, 2: 160, 3: 220 }

/**
 * Construit la liste des points chauds courants.
 * Un signalement live (non expiré) à < 250 m d'un point connu remplace son estimation.
 */
export function currentJams(reports, now = new Date()) {
  const live = reports
    .filter((r) => ageMinOf(r, now) < (TTL_MIN[r.kind] ?? TTL_MIN.user))
    .map((r) => {
      const ageMin = ageMinOf(r, now)
      // Confiance : votes "confirmé" moins votes "dégagé", décroît avec l'âge
      const score = 1 + r.confirms - 2 * r.clears
      return { ...r, ageMin, score }
    })
    .filter((r) => r.score > 0)
    .map((r) => ({
      id: r.id, source: 'live', kind: r.kind ?? 'user',
      name: r.place || (r.kind === 'gps' ? 'Bouchon détecté par GPS' : 'Signalement usager'),
      lat: r.lat, lng: r.lng, level: r.level, path: pathOf(r),
      confirms: r.confirms, ageMin: Math.round(r.ageMin),
    }))

  const estimated = allHotspots().map((h) => {
    const nearLive = live.find((l) => (h.path ? distanceToLine([l.lng, l.lat], h.path) : haversine([h.lng, h.lat], [l.lng, l.lat])) < 250)
    if (nearLive) { nearLive.name = h.name; return null }
    const level = estimatedLevel(h, now)
    return level > 0 ? { id: h.id, source: 'estimé', name: h.name, lat: h.lat, lng: h.lng, level, ...(h.path ? { path: h.path } : {}) } : null
  }).filter(Boolean)

  return [...live, ...estimated]
}

/** Distance (m) d'un bouchon à un itinéraire : par son tronçon s'il en a un (corridor), sinon par son point */
export function jamToLine(j, line) {
  if (!j.path || j.path.length < 2) return distanceToLine([j.lng, j.lat], line)
  let d = Infinity
  for (const p of j.path) d = Math.min(d, distanceToLine(p, line))
  for (const p of line) d = Math.min(d, distanceToLine(p, j.path))
  return d
}

// Indice global façon bulletin météo
export function bulletin(jams) {
  const load = jams.reduce((s, j) => s + j.level, 0)
  const worst = [...jams].sort((a, b) => b.level - a.level).slice(0, 3).map((j) => j.name)
  const sky = load >= 22 ? 'Orageux' : load >= 12 ? 'Chargé' : load >= 5 ? 'Nuageux' : 'Dégagé'
  return { sky, load, worst }
}
