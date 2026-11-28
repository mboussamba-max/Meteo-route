// Météo-Route — © 2026 IDEAL Consulting. Géométrie de navigation (fonctions pures).
type P = [number, number]
const R = 6371000
const rad = (d: number) => (d * Math.PI) / 180

export function dist(a: P, b: P) {
  const x = rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2))
  const y = rad(b[1] - a[1])
  return Math.hypot(x, y) * R
}

export function bearing(a: P, b: P) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]))
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

// Distances cumulées le long de la ligne
export function cumulative(line: P[]) {
  const c = [0]
  for (let i = 1; i < line.length; i++) c.push(c[i - 1] + dist(line[i - 1], line[i]))
  return c
}

export type Snap = { along: number; offset: number; point: P; seg: number }

// Projette une position sur l'itinéraire. `hint` = segment précédent (recherche locale, plus rapide et stable)
export function snap(pos: P, line: P[], cum: number[], hint = 0): Snap {
  let best: Snap = { along: 0, offset: Infinity, point: line[0], seg: 0 }
  const from = Math.max(0, hint - 5), to = Math.min(line.length - 1, hint + 400)
  const scan = (i0: number, i1: number) => {
    for (let i = i0; i < i1; i++) {
      const a = line[i], b = line[i + 1]
      const kx = Math.cos(rad(pos[1])) * R * (Math.PI / 180), ky = R * (Math.PI / 180)
      const ax = a[0] * kx, ay = a[1] * ky, bx = b[0] * kx, by = b[1] * ky, px = pos[0] * kx, py = pos[1] * ky
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
      const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
      if (d < best.offset) best = { offset: d, seg: i, along: cum[i] + t * (cum[i + 1] - cum[i]), point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] }
    }
  }
  scan(from, to)
  if (best.offset > 80) scan(0, line.length - 1) // perdu : recherche complète
  return best
}

// Point à une distance donnée le long de la ligne (simulation)
export function pointAt(line: P[], cum: number[], d: number): { point: P; heading: number } {
  const total = cum[cum.length - 1]
  const x = Math.max(0, Math.min(total, d))
  let i = cum.findIndex((c) => c > x) - 1
  if (i < 0) i = line.length - 2
  const seg = cum[i + 1] - cum[i] || 1
  const t = (x - cum[i]) / seg
  return { point: [line[i][0] + t * (line[i + 1][0] - line[i][0]), line[i][1] + t * (line[i + 1][1] - line[i][1])], heading: bearing(line[i], line[i + 1]) }
}

export const fmtDist = (m: number) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`)

// ===== Détection d'un bouchon par la progression réelle sur l'itinéraire =====
// On mesure l'avancée le long du trajet (et non la vitesse instantanée du GPS, trop bruitée) :
// « en 2 minutes, je n'ai avancé que de 150 m » est une preuve robuste de bouchon,
// alors qu'un feu rouge (arrêt ~1 min puis 40 km/h) donne une moyenne bien plus haute.
export type Sample = { ts: number; along: number; point: P; ok: boolean }
export type Detection = { level: 1 | 2 | 3; path: P[]; at: P; kmh: number }

const RULES = [
  { windowS: 120, maxMs: 1.4, level: 3 as const }, // < 5 km/h de moyenne sur 2 min → bloqué
  { windowS: 120, maxMs: 2.8, level: 2 as const }, // < 10 km/h sur 2 min → bouchon
  { windowS: 180, maxMs: 4.2, level: 1 as const }, // < 15 km/h sur 3 min → dense
]
export const BUFFER_S = 200

function windowOf(buf: Sample[], now: number, windowS: number) {
  const from = now - windowS * 1000
  const w = buf.filter((x) => x.ts >= from)
  if (w.length < 3) return null
  const span = (w[w.length - 1].ts - w[0].ts) / 1000
  if (span < windowS * 0.9 || !w.every((x) => x.ok)) return null // fenêtre incomplète ou GPS douteux
  return { w, v: (w[w.length - 1].along - w[0].along) / span }
}

export function detectJam(buf: Sample[], now: number): Detection | null {
  for (const r of RULES) {
    const win = windowOf(buf, now, r.windowS)
    if (!win || win.v >= r.maxMs) continue
    // Encore au pas maintenant ? (sinon c'était un arrêt ponctuel — feu, passage piéton — et on est reparti)
    const recent = win.w.filter((x) => x.ts >= now - 30000)
    const vNow = recent.length > 1 ? (recent[recent.length - 1].along - recent[0].along) / ((recent[recent.length - 1].ts - recent[0].ts) / 1000) : 0
    if (vNow >= r.maxMs * 2) continue
    // Tronçon réellement parcouru au pas, un point tous les ~15 m
    const path: P[] = []
    for (const x of win.w) if (!path.length || dist(path[path.length - 1], x.point) >= 15) path.push(x.point)
    const last = win.w[win.w.length - 1].point
    if (path.length && dist(path[path.length - 1], last) > 3) path.push(last)
    return { level: r.level, path, at: path[Math.floor(path.length / 2)] ?? last, kmh: Math.round(Math.max(0, win.v) * 3.6) }
  }
  return null
}
