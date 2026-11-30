// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Points chauds connus de Libreville, recalés le 28/11/2026 sur OpenStreetMap (Photon / Nominatim).
// Seuls les lieux dont la position OSM est sans ambiguïté sont gardés ; Owendo, l'aéroport et le
// Boulevard Triomphal (une route, pas un point) ont été retirés faute de position fiable.
// Les signalements des usagers et la détection GPS complètent ce socle en temps réel.
// Bord de mer, Pont Nomba, Acaé, Cité des Ailes, Affaires étrangères et Ancienne Sobraga sont
// positionnés automatiquement depuis OSM au démarrage (landmarks.js), jamais à la main.
// base : intensité en heure de pointe (1 = dense, 2 = bouchon, 3 = bloqué)

import { RESOLVED } from './landmarks.js'

export const HOTSPOTS = [
  { id: 'h-leon-mba', name: 'Carrefour Léon Mba', lat: 0.3999, lng: 9.4502, base: 2 },          // OSM : Pharmacie carrefour Léon Mba
  { id: 'h-mont-bouet', name: 'Mont-Bouët (Grand marché)', lat: 0.4013, lng: 9.4519, base: 3 },   // OSM : Marché Mont-Bouët
  { id: 'h-rio', name: 'Carrefour Rio', lat: 0.4057, lng: 9.4644, base: 2 },                      // OSM : RIO (PK5)
  { id: 'h-pk5', name: 'PK5', lat: 0.4066, lng: 9.4677, base: 2 },                                // OSM : quartier PK5
  { id: 'h-gros-bouquet', name: 'Carrefour Gros Bouquet', lat: 0.4198, lng: 9.4344, base: 2 },    // OSM : Carrefour Gros Bouquet
  { id: 'h-nzeng-ayong', name: 'Échangeur de Nzeng-Ayong', lat: 0.4212, lng: 9.4658, base: 3 },   // OSM : Echangeur de Nzeng Ayong
  { id: 'h-democratie', name: 'Rond-point de la Démocratie', lat: 0.4251, lng: 9.4554, base: 2 }, // OSM : Rond-Point de la Démocratie
  { id: 'h-charbonnages', name: 'Échangeur des Charbonnages', lat: 0.4365, lng: 9.4409, base: 1 }, // OSM : Echangeur des Charbonnages
  { id: 'h-iai', name: 'Échangeur IAI', lat: 0.3710, lng: 9.4765, base: 2 },                      // OSM : Echangeur IAI
  { id: 'h-lalala', name: 'Lalala', lat: 0.3690, lng: 9.4721, base: 1 },                          // OSM : Lalala-Gauche
  { id: 'h-pk8', name: 'PK8', lat: 0.4112, lng: 9.4942, base: 3 },                                // OSM : arrêt PK8
  { id: 'h-pk12', name: 'Rond-point PK12', lat: 0.4018, lng: 9.5228, base: 2 },                   // OSM : Rond-point PK12
]

/** Socle complet : points recalés + repères OSM résolus au démarrage */
export const allHotspots = () => [...HOTSPOTS, ...RESOLVED]

// Profil horaire Libreville (heure locale UTC+1) : pointes matin, midi, soir.
export function rushFactor(date = new Date()) {
  const local = new Date(date.getTime() + 60 * 60 * 1000) // UTC+1
  const h = local.getUTCHours() + local.getUTCMinutes() / 60
  const day = local.getUTCDay() // 0 = dimanche
  if (day === 0) return h >= 10 && h < 14 ? 0.35 : 0.15
  const weekend = day === 6
  if (h >= 6.5 && h < 9) return weekend ? 0.4 : 1
  if (h >= 12 && h < 14.5) return weekend ? 0.8 : 0.6
  if (h >= 16.5 && h < 19.5) return weekend ? 0.6 : 1
  if (h >= 9 && h < 16.5) return 0.35
  return 0.1
}

export function estimatedLevel(spot, date) {
  return Math.round(spot.base * rushFactor(date)) // 0..3
}
