// Météo-Route — © 2026 IDEAL Consulting. Géocodage : lieux usuels de Libreville + Nominatim (OSM).
import { HOTSPOTS } from './hotspots.js'

const LOCAL = [
  ...HOTSPOTS.map(({ name, lat, lng }) => ({ name, lat, lng })),
  { name: 'Akanda', lat: 0.4990, lng: 9.4300 },
  { name: 'Angondjé', lat: 0.5180, lng: 9.4120 },
  { name: 'Louis', lat: 0.4130, lng: 9.4400 },
  { name: 'Glass', lat: 0.3780, lng: 9.4520 },
  { name: 'Akébé', lat: 0.3790, lng: 9.4640 },
  { name: 'Nkembo', lat: 0.4020, lng: 9.4560 },
  { name: 'Okala', lat: 0.4600, lng: 9.4300 },
  { name: 'Université Omar Bongo', lat: 0.4140, lng: 9.4670 },
  { name: 'Port d\'Owendo', lat: 0.2930, lng: 9.4990 },
]
const norm = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

// Repères locaux uniquement : la recherche OSM (Photon + Nominatim) se fait depuis le téléphone,
// ce qui évite le blocage des serveurs partagés et répartit les quotas entre utilisateurs.
export async function geocode(q) {
  return LOCAL.filter((p) => norm(p.name).includes(norm(q))).slice(0, 5).map((p) => ({ ...p, source: 'local' }))
}
