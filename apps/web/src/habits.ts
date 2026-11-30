// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Trajets habituels : Clarys retient vos trajets SUR LE TÉLÉPHONE (jamais envoyés au serveur)
// et propose, selon le jour et l'heure, « Rentrer à la maison ? », « Aller au travail ? », « Aller à Akanda ? »…

export type Spot = { name: string; lat: number; lng: number }
export type Trip = { t: number; from: Spot; to: Spot }
export type Suggestion = { place: Spot; label: string; kind: 'home' | 'work' | 'usual'; count: number; usualTime: string }

const KEY = 'clarys.trips.v1'
const MAX = 300
const SAME_M = 300          // deux arrivées à moins de 300 m = même lieu
const WINDOW_H = 1.5        // même créneau : ± 1 h 30
const KEEP_DAYS = 90

const R = 6371000, rad = (d: number) => (d * Math.PI) / 180
export function dist(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}
// Heure locale de Libreville (UTC+1), indépendante du fuseau du téléphone
const local = (t: number) => { const d = new Date(t + 3600000); return { h: d.getUTCHours() + d.getUTCMinutes() / 60, day: d.getUTCDay() } }
const weekend = (day: number) => day === 0 || day === 6
const hourGap = (a: number, b: number) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d) }
const generic = (n: string) => !n || /^(ma position|près de|point|\d)/i.test(n)

// ── Stockage local ──────────────────────────────────────────────────────────
export function loadTrips(): Trip[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
export function forgetTrips() { try { localStorage.removeItem(KEY) } catch { /* rien à faire */ } }

/** Ajoute un trajet (le même trajet relancé dans les 30 min ne compte qu'une fois) */
export function addTrip(trips: Trip[], trip: Trip): Trip[] {
  const dup = trips.some((p) => trip.t - p.t < 30 * 60000 && dist(p.to, trip.to) < SAME_M)
  if (dup || dist(trip.from, trip.to) < 500) return trips
  const keep = trips.filter((p) => trip.t - p.t < KEEP_DAYS * 86400000)
  return [...keep, trip].slice(-MAX)
}
export function recordTrip(from: Spot, to: Spot, t = Date.now()) {
  const next = addTrip(loadTrips(), { t, from: round(from), to: round(to) })
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* stockage plein : non bloquant */ }
}
const round = (s: Spot): Spot => ({ name: s.name, lat: +s.lat.toFixed(5), lng: +s.lng.toFixed(5) })

// ── Analyse ─────────────────────────────────────────────────────────────────
type Cluster = { at: Spot; names: Map<string, number>; arrivals: Trip[] }

function clusters(trips: Trip[]): Cluster[] {
  const out: Cluster[] = []
  for (const tr of trips) {
    const c = out.find((x) => dist(x.at, tr.to) < SAME_M)
    if (c) { c.arrivals.push(tr); c.names.set(tr.to.name, (c.names.get(tr.to.name) ?? 0) + 1) }
    else out.push({ at: tr.to, names: new Map([[tr.to.name, 1]]), arrivals: [tr] })
  }
  for (const c of out) { // nom le plus utilisé (un vrai nom plutôt que « Ma position »)
    const best = [...c.names.entries()].sort((a, b) => Number(generic(a[0])) - Number(generic(b[0])) || b[1] - a[1])[0][0]
    c.at = { ...c.arrivals[c.arrivals.length - 1].to, name: best }
  }
  return out
}

/** Maison : lieu où l'on arrive le soir et d'où l'on part le matin. Travail : arrivées en semaine le matin. */
export function roles(trips: Trip[]) {
  const cs = clusters(trips)
  const homeScore = (c: Cluster) =>
    c.arrivals.filter((t) => { const { h } = local(t.t); return h >= 17 || h < 2 }).length +
    trips.filter((t) => { const { h } = local(t.t); return h >= 5 && h < 10 && dist(t.from, c.at) < SAME_M }).length
  const home = cs.map((c) => ({ c, s: homeScore(c) })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s)[0]?.c ?? null
  const workScore = (c: Cluster) => c.arrivals.filter((t) => { const { h, day } = local(t.t); return !weekend(day) && h >= 6 && h < 10 }).length
  const work = cs.filter((c) => c !== home).map((c) => ({ c, s: workScore(c) })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s)[0]?.c ?? null
  return { clusters: cs, home, work }
}

const hhmm = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`.replace(' h 00', ' h')

/**
 * Suggestions pour maintenant : lieux où vous allez d'habitude à cette heure-ci, le même type de jour
 * (semaine / week-end), au moins 2 fois. Le lieu où vous vous trouvez déjà est exclu.
 */
export function suggest(trips: Trip[], now = Date.now(), here?: { lat: number; lng: number } | null): Suggestion[] {
  const { clusters: cs, home, work } = roles(trips)
  const { h, day } = local(now)
  const out: Suggestion[] = []
  for (const c of cs) {
    if (here && dist(here, c.at) < 400) continue
    const match = c.arrivals.filter((t) => { const l = local(t.t); return weekend(l.day) === weekend(day) && hourGap(l.h, h) <= WINDOW_H })
    if (match.length < 2) continue
    const avgH = match.reduce((s, t) => s + local(t.t).h, 0) / match.length
    const kind = c === home ? 'home' : c === work ? 'work' : 'usual'
    const label = kind === 'home' ? 'Rentrer à la maison ?' : kind === 'work' ? 'Aller au travail ?' : `Aller à ${c.at.name} ?`
    out.push({ place: kind === 'home' ? { ...c.at, name: 'Maison' } : kind === 'work' ? { ...c.at, name: c.at.name || 'Travail' } : c.at, label, kind, count: match.length, usualTime: hhmm(avgH) })
  }
  return out.sort((a, b) => b.count - a.count).slice(0, 3)
}

// ── Alertes avant départ ───────────────────────────────────────────────────
export type AlertPlan = { id: string; label: string; kind: Suggestion['kind']; we: boolean; usual: string; alertAt: string; from: Spot; to: Spot }
export const LEAD_MIN = 20 // l'alerte arrive 20 min avant l'heure de départ habituelle
const clock = (h: number) => { const m = ((Math.round(h * 60) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }

/**
 * Une alerte par habitude : même destination, même type de jour, même créneau (± 1 h 30), au moins 2 fois.
 * Le départ retenu est celui du dernier trajet de l'habitude (le téléphone ne connaît pas encore votre position à l'heure de l'alerte).
 */
export function plans(trips: Trip[]): AlertPlan[] {
  const { clusters: cs, home, work } = roles(trips)
  const out: AlertPlan[] = []
  for (const c of cs) for (const we of [false, true]) {
    const list = c.arrivals.filter((t) => weekend(local(t.t).day) === we).sort((a, b) => local(a.t).h - local(b.t).h)
    const groups: Trip[][] = []
    for (const t of list) {
      const g = groups[groups.length - 1]
      if (g && hourGap(local(g[0].t).h, local(t.t).h) <= WINDOW_H) g.push(t); else groups.push([t])
    }
    for (const g of groups) {
      if (g.length < 2) continue
      const avg = g.reduce((s, t) => s + local(t.t).h, 0) / g.length
      const kind = c === home ? 'home' : c === work ? 'work' : 'usual'
      const label = kind === 'home' ? 'Rentrer à la maison ?' : kind === 'work' ? 'Aller au travail ?' : `Aller à ${c.at.name} ?`
      const last = [...g].sort((a, b) => b.t - a.t)[0]
      out.push({ id: `${c.at.lat.toFixed(3)},${c.at.lng.toFixed(3)}-${we ? 'we' : 'wk'}-${clock(avg)}`, label, kind, we,
        usual: clock(avg), alertAt: clock(avg - LEAD_MIN / 60), from: last.from, to: { ...c.at, name: kind === 'home' ? 'Maison' : c.at.name } })
    }
  }
  return out.sort((a, b) => Number(a.we) - Number(b.we) || a.alertAt.localeCompare(b.alertAt))
}
