// Clarys — © 2026 IDEAL Consulting. Zones couvertes : le continent africain et ses îles, la France métropolitaine.
// Contour simplifié [lng, lat] qui suit la Méditerranée, le canal de Suez, la mer Rouge et le golfe d'Aden
// (exclut l'Europe du Sud, la péninsule Arabique et le Moyen-Orient), et englobe Cap-Vert, Canaries,
// São Tomé, Madagascar, Comores, Seychelles, Maurice.
export const AFRICA: [number, number][] = [
  [-26, 12], [-26, 19], [-19, 30], [-11, 35.6], [-5.6, 35.95], [-2, 35.4], [3, 37], [10, 37.6], [11.6, 37.2],
  [11.5, 34.5], [15, 33], [20, 32.9], [25, 32.3], [29.5, 31.6], [32.5, 31.7], [34.25, 31.3], [34.9, 29.45],
  [35.5, 24], [37.5, 20], [40.5, 15.5], [43.4, 12.3], [45, 11.3], [51.6, 12.1], [52.5, 8], [57.6, -3.5],
  [60, -20], [52, -27], [33, -35.8], [17, -35.8], [11, -20], [7.5, -2], [5, 2.5], [-10, 3.2], [-17, 9], [-26, 12],
]

// France métropolitaine (diaspora gabonaise) : contour simplifié, un peu large aux frontières
export const FRANCE: [number, number][] = [
  [-4.95, 48.7], [-3.5, 48.95], [-1.95, 49.75], [0.2, 49.75], [1.55, 50.3], [2.5, 51.15], [4.25, 49.95], [5.85, 49.55],
  [8.25, 49.0], [7.55, 47.55], [6.85, 47.4], [6.05, 46.15], [7.05, 45.9], [6.95, 44.2], [7.6, 43.85], [6.3, 42.95],
  [4.3, 43.35], [3.15, 42.35], [1.7, 42.4], [-0.6, 42.75], [-1.85, 43.35], [-1.35, 44.6], [-1.3, 46.05], [-2.6, 47.05],
  [-4.85, 47.7], [-4.95, 48.7],
]
export const CORSE: [number, number][] = [[8.5, 41.3], [9.65, 41.3], [9.65, 43.1], [8.5, 43.1], [8.5, 41.3]]
/** Zones couvertes par Clarys : l'Afrique, la France métropolitaine et la Corse */
export const ZONES = [AFRICA, FRANCE, CORSE]

// Point dans le polygone (lancer de rayon)
export function inAfrica(lng: number, lat: number): boolean {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false
  let inside = false
  for (let i = 0, j = AFRICA.length - 1; i < AFRICA.length; j = i++) {
    const [xi, yi] = AFRICA[i], [xj, yj] = AFRICA[j]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function inRing(ring: [number, number][], lng: number, lat: number): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
/** Le point est-il dans une zone couverte par Clarys (Afrique ou France) ? */
export const inCoverage = (lng: number, lat: number): boolean => Number.isFinite(lng) && Number.isFinite(lat) && ZONES.some((z) => inRing(z, lng, lat))
