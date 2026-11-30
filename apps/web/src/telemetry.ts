// Clarys — © 2026 IDEAL Consulting. Compteurs d'usage anonymes (cagnotte Clarys).
// Identifiant d'appareil aléatoire, sans lien avec la personne ; aucune position, aucun trajet, aucun contact n'est envoyé.
const KEY = 'clarys.device'
function device() {
  try {
    let id = localStorage.getItem(KEY)
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id) }
    return id
  } catch { return null }
}
export function ev(e: 'open' | 'gps_start' | 'gps_km' | 'radio' | 'call', n = 1) {
  try {
    const body = JSON.stringify({ e, n, d: device() })
    if (!navigator.sendBeacon?.('/api/ev', new Blob([body], { type: 'application/json' })))
      fetch('/api/ev', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {})
  } catch { /* les compteurs ne bloquent jamais l'appli */ }
}
