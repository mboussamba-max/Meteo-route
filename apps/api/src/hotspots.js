// Météo-Route — © 2026 IDEAL Consulting. Tous droits réservés.
// Points chauds connus de Libreville. Positions INDICATIVES : à calibrer sur le terrain
// (le signalement des usagers corrige et complète ce socle en temps réel).
// base : intensité en heure de pointe (1 = dense, 2 = bouchon, 3 = bloqué)

export const HOTSPOTS = [
  { id: 'h-leon-mba', name: 'Carrefour Léon Mba', lat: 0.3921, lng: 9.4541, base: 2 },
  { id: 'h-mont-bouet', name: 'Mont-Bouët (Grand marché)', lat: 0.3942, lng: 9.4598, base: 3 },
  { id: 'h-rio', name: 'Carrefour Rio', lat: 0.4062, lng: 9.4632, base: 2 },
  { id: 'h-gros-bouquet', name: 'Gros Bouquet', lat: 0.3928, lng: 9.4702, base: 2 },
  { id: 'h-nzeng-ayong', name: 'Échangeur de Nzeng-Ayong', lat: 0.4139, lng: 9.4898, base: 3 },
  { id: 'h-iai', name: 'Carrefour IAI', lat: 0.4283, lng: 9.4702, base: 2 },
  { id: 'h-pk5', name: 'PK5', lat: 0.3762, lng: 9.4881, base: 2 },
  { id: 'h-pk8', name: 'PK8', lat: 0.3851, lng: 9.5162, base: 3 },
  { id: 'h-pk12', name: 'PK12', lat: 0.3998, lng: 9.5489, base: 2 },
  { id: 'h-lalala', name: 'Lalala', lat: 0.3651, lng: 9.4708, base: 2 },
  { id: 'h-owendo', name: 'Carrefour d\'Owendo', lat: 0.3012, lng: 9.4979, base: 2 },
  { id: 'h-sni', name: 'Carrefour SNI / Charbonnages', lat: 0.4251, lng: 9.4402, base: 1 },
  { id: 'h-bord-de-mer', name: 'Boulevard Triomphal / Bord de mer', lat: 0.3992, lng: 9.4431, base: 1 },
  { id: 'h-aeroport', name: 'Carrefour Aéroport Léon Mba', lat: 0.4497, lng: 9.4128, base: 1 },
]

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
