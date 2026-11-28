// Météo-Route — © 2026 IDEAL Consulting. Zone couverte : le continent africain et ses îles.
// Contour simplifié [lng, lat] qui suit la Méditerranée, le canal de Suez, la mer Rouge et le golfe d'Aden
// (exclut l'Europe du Sud, la péninsule Arabique et le Moyen-Orient), et englobe Cap-Vert, Canaries,
// São Tomé, Madagascar, Comores, Seychelles, Maurice.
export const AFRICA: [number, number][] = [
  [-26, 12], [-26, 19], [-19, 30], [-11, 35.6], [-5.6, 35.95], [-2, 35.4], [3, 37], [10, 37.6], [11.6, 37.2],
  [11.5, 34.5], [15, 33], [20, 32.9], [25, 32.3], [29.5, 31.6], [32.5, 31.7], [34.25, 31.3], [34.9, 29.45],
  [35.5, 24], [37.5, 20], [40.5, 15.5], [43.4, 12.3], [45, 11.3], [51.6, 12.1], [52.5, 8], [57.6, -3.5],
  [60, -20], [52, -27], [33, -35.8], [17, -35.8], [11, -20], [7.5, -2], [5, 2.5], [-10, 3.2], [-17, 9], [-26, 12],
]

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
