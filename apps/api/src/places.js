// Clarys — © 2026 IDEAL Consulting. Géocodage : lieux usuels de Libreville + Nominatim (OSM).
import { allHotspots } from './hotspots.js'

// Points chauds vérifiés sur OSM ; tous les autres lieux viennent de la recherche OSM côté téléphone
const norm = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

// Repères locaux uniquement : la recherche OSM (Photon + Nominatim) se fait depuis le téléphone,
// ce qui évite le blocage des serveurs partagés et répartit les quotas entre utilisateurs.
export async function geocode(q) {
  return allHotspots().map(({ name, lat, lng }) => ({ name, lat, lng })).filter((p) => norm(p.name).includes(norm(q))).slice(0, 5).map((p) => ({ ...p, source: 'local' }))
}
