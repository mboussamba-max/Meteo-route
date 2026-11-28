// Météo-Route — © 2026 IDEAL Consulting. Fusion trafic : socle estimé + signalements live.
import { HOTSPOTS, estimatedLevel } from './hotspots.js'
import { haversine } from './geo.js'

export const REPORT_TTL_MIN = Number(process.env.REPORT_TTL_MIN ?? 45)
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
    .filter((r) => now - new Date(r.created_at) < REPORT_TTL_MIN * 60000)
    .map((r) => {
      const ageMin = (now - new Date(r.created_at)) / 60000
      // Confiance : votes "confirmé" moins votes "dégagé", décroît avec l'âge
      const score = 1 + r.confirms - 2 * r.clears
      return { ...r, ageMin, score }
    })
    .filter((r) => r.score > 0)
    .map((r) => ({
      id: r.id, source: 'live', name: r.place || 'Signalement usager',
      lat: r.lat, lng: r.lng, level: r.level,
      confirms: r.confirms, ageMin: Math.round(r.ageMin),
    }))

  const estimated = HOTSPOTS.map((h) => {
    const nearLive = live.find((l) => haversine([h.lng, h.lat], [l.lng, l.lat]) < 250)
    if (nearLive) { nearLive.name = h.name; return null }
    const level = estimatedLevel(h, now)
    return level > 0 ? { id: h.id, source: 'estimé', name: h.name, lat: h.lat, lng: h.lng, level } : null
  }).filter(Boolean)

  return [...live, ...estimated]
}

// Indice global façon bulletin météo
export function bulletin(jams) {
  const load = jams.reduce((s, j) => s + j.level, 0)
  const worst = [...jams].sort((a, b) => b.level - a.level).slice(0, 3).map((j) => j.name)
  const sky = load >= 22 ? 'Orageux' : load >= 12 ? 'Chargé' : load >= 5 ? 'Nuageux' : 'Dégagé'
  return { sky, load, worst }
}
