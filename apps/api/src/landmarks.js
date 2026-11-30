// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Points chauds supplémentaires positionnés par OpenStreetMap au démarrage du serveur (Overpass).
// Rien n'est saisi à la main : un lieu introuvable dans OSM n'est simplement pas affiché.
// État consultable sur /api/landmarks.
import { haversine } from './geo.js'

// Grand Libreville (sud, ouest, nord, est)
const BBOX = '0.30,9.38,0.56,9.62'
const ENDPOINTS = (process.env.OVERPASS_URLS ?? 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',')
const MAJOR = '^(motorway|trunk|primary|secondary|tertiary)(_link)?$'

export const LANDMARKS = [
  {
    id: 'h-pont-nomba', name: 'Pont Nomba', base: 3,
    // Route principale qui franchit la rivière Nomba (pont), sinon route principale qui la touche
    query: `way["waterway"]["name"~"Nomba",i](${BBOX})->.r;
      way(around.r:15)["highway"~"${MAJOR}"]["bridge"](${BBOX})->.b;
      way(around.r:5)["highway"~"${MAJOR}"](${BBOX})->.x;
      (.b;.x;);out tags geom;`,
    pick: (els) => centerOf(preferTag(els.filter(isWay), 'bridge')),
  },
  {
    id: 'h-affaires-etrangeres', name: 'Feux des Affaires étrangères', base: 2,
    // Intersection Boulevard Triomphal × Boulevard de l'Indépendance (bord de mer)
    query: `way["highway"]["name"~"Triomphal",i](${BBOX})->.a;
      way["highway"]["name"~"Ind[ée]pendance|Bord de mer",i](${BBOX})->.b;
      node(w.a)(w.b);out;`,
    pick: (els) => meanOf(els.filter((e) => e.type === 'node')),
  },
  {
    id: 'h-bord-de-mer', name: 'Bord de mer (Poste centrale → Sainte-Marie)', base: 3,
    query: `way["highway"]["name"~"Ind[ée]pendance|Bord de mer",i](${BBOX});out geom;
      nwr["amenity"="post_office"]["name"~"centrale|principale",i](${BBOX});out center;
      nwr["name"~"Sainte[- ]Marie",i]["amenity"~"place_of_worship|pharmacy"](${BBOX});out center;`,
    pick: (els) => corridor(els),
  },
  {
    id: 'h-acae', name: 'Carrefour Acaé', base: 3,
    query: `nwr["name"~"Aca[ée]|Aveyra",i](${BBOX});out tags center;`,
    pick: (els) => centerOf(preferTag(els.filter((e) => !/plage/i.test(e.tags?.name ?? '')), 'junction', 'highway', 'place')),
  },
  {
    id: 'h-cite-des-ailes', name: 'Rond-point de la Cité des Ailes', base: 3,
    // Le quartier, puis le giratoire le plus proche (< 700 m)
    query: `nwr["name"~"Cit[ée] des Ailes",i](${BBOX})->.c;
      .c out center;
      way["junction"="roundabout"](around.c:700);out geom;`,
    pick: (els) => nearestRoundabout(els),
  },
  {
    id: 'h-sobraga', name: 'Carrefour Ancienne Sobraga', base: 2,
    query: `nwr["name"~"Sobraga",i](${BBOX});out tags center;`,
    pick: (els) => centerOf(preferTag(els, 'junction', 'highway', 'place')),
  },
]

// ── Sélection des géométries (fonctions pures, testées) ─────────────────────
const isWay = (e) => e.type === 'way' && Array.isArray(e.geometry)
const ptsOf = (e) => (isWay(e) ? e.geometry.map((g) => [g.lon, g.lat])
  : e.center ? [[e.center.lon, e.center.lat]] : e.lat != null ? [[e.lon, e.lat]] : [])

function preferTag(els, ...tags) {
  for (const t of tags) { const hit = els.filter((e) => e.tags?.[t]); if (hit.length) return hit }
  return els
}
function meanOf(els) {
  const pts = els.flatMap(ptsOf)
  if (!pts.length) return null
  return { lng: pts.reduce((s, p) => s + p[0], 0) / pts.length, lat: pts.reduce((s, p) => s + p[1], 0) / pts.length }
}
// Premier élément trouvé : centre de sa géométrie (les éléments suivants sont souvent des doublons)
function centerOf(els) {
  if (!els.length) return null
  const first = els[0]
  const near = els.filter((e) => ptsOf(e).some((p) => ptsOf(first).some((q) => haversine(p, q) < 150)))
  return meanOf(near)
}
function nearestRoundabout(els) {
  const quarter = els.find((e) => e.tags?.name && !e.tags?.junction)
  const rounds = els.filter((e) => e.tags?.junction === 'roundabout' && isWay(e))
  if (!quarter || !rounds.length) return null
  const c = ptsOf(quarter)[0]
  const best = rounds.map((r) => ({ r, d: Math.min(...ptsOf(r).map((p) => haversine(p, c))) })).sort((a, b) => a.d - b.d)[0]
  return meanOf([best.r])
}

/**
 * Corridor du bord de mer : la route est orientée nord-sud le long de la côte.
 * Les deux chaussées sont fusionnées en une ligne médiane (tranches de ~55 m de latitude),
 * puis coupée entre la Poste centrale et Sainte-Marie si ces repères sont dans OSM
 * (sinon 1,5 km de part et d'autre du centre de la route).
 */
export function corridor(els) {
  const ways = els.filter(isWay)
  if (!ways.length) return null
  const STEP = 0.0005
  const buckets = new Map()
  for (const [lng, lat] of ways.flatMap(ptsOf)) {
    const k = Math.round(lat / STEP)
    const b = buckets.get(k) ?? []; b.push(lng); buckets.set(k, b)
  }
  let line = [...buckets.entries()].sort((a, b) => a[0] - b[0])
    .map(([k, lngs]) => [lngs.reduce((s, x) => s + x, 0) / lngs.length, k * STEP])
  const marks = els.filter((e) => !isWay(e)).map((e) => ptsOf(e)[0]).filter(Boolean)
    .filter((p) => line.some((q) => haversine(p, q) < 400)) // repère réellement au bord de la route
  let lo, hi
  if (marks.length >= 2) {
    const lats = marks.map((p) => p[1]); lo = Math.min(...lats); hi = Math.max(...lats)
  } else {
    const mid = line[Math.floor(line.length / 2)][1]; lo = mid - 0.0135; hi = mid + 0.0135
  }
  line = line.filter(([, lat]) => lat >= lo - STEP && lat <= hi + STEP)
  if (line.length < 2) return null
  const m = line[Math.floor(line.length / 2)]
  return { lng: m[0], lat: m[1], path: line.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]) }
}

// ── Résolution réseau ────────────────────────────────────────────────────────
export const RESOLVED = []      // points chauds prêts, ajoutés au socle par hotspots.js
export const STATUS = {}        // id → { ok, at, error? } pour /api/landmarks

async function overpass(query) {
  let last
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST', body: new URLSearchParams({ data: `[out:json][timeout:25];${query}` }),
        headers: { 'User-Agent': 'Clarys/1.0 (IDEAL Consulting, Libreville)' }, signal: AbortSignal.timeout(30000),
      })
      if (!res.ok) throw new Error(`Overpass ${res.status}`)
      return (await res.json()).elements ?? []
    } catch (e) { last = e }
  }
  throw last
}

export async function resolveLandmarks({ fetcher = overpass, log = console.log } = {}) {
  for (const lm of LANDMARKS) {
    if (RESOLVED.some((r) => r.id === lm.id)) continue
    try {
      const spot = lm.pick(await fetcher(lm.query))
      if (!spot) { STATUS[lm.id] = { name: lm.name, ok: false, error: 'introuvable dans OSM' }; continue }
      RESOLVED.push({ id: lm.id, name: lm.name, base: lm.base, lat: +spot.lat.toFixed(5), lng: +spot.lng.toFixed(5), ...(spot.path ? { path: spot.path } : {}), osm: true })
      STATUS[lm.id] = { name: lm.name, ok: true, lat: spot.lat, lng: spot.lng, points: spot.path?.length ?? 1, at: new Date().toISOString() }
    } catch (e) {
      STATUS[lm.id] = { name: lm.name, ok: false, error: String(e.message ?? e) }
    }
    await new Promise((r) => setTimeout(r, 1500)) // politesse envers le serveur Overpass
  }
  log(`Clarys · repères OSM : ${RESOLVED.length}/${LANDMARKS.length} positionnés`)
  return RESOLVED.length
}

/** Résout au démarrage puis réessaie les manquants (réseau, Overpass saturé) jusqu'à 6 fois */
export function startLandmarks() {
  let tries = 0
  const run = async () => {
    tries++
    await resolveLandmarks().catch(() => {})
    if (RESOLVED.length < LANDMARKS.length && tries < 6) setTimeout(run, tries * 5 * 60000).unref?.()
  }
  run()
}
