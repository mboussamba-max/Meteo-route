// Météo-Route API — © 2026 IDEAL Consulting. Tous droits réservés.
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { currentJams, bulletin, mergeTarget, TTL_MIN } from './traffic.js'
import { bestRoutes } from './router.js'
import { geocode } from './places.js'
import { inAfrica } from './africa.js'

const DATA_DIR = process.env.DATA_DIR ?? './data'
mkdirSync(DATA_DIR, { recursive: true })
const db = new DatabaseSync(`${DATA_DIR}/meteo-route.db`)
db.exec(`CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, lat REAL NOT NULL, lng REAL NOT NULL, level INTEGER NOT NULL,
  place TEXT, created_at TEXT NOT NULL, confirms INTEGER DEFAULT 0, clears INTEGER DEFAULT 0, ip TEXT)`)
// Migrations : origine (user|gps), tronçon bouché (JSON [[lng,lat],…]), date de dernière confirmation
for (const col of ['kind TEXT', 'path TEXT', 'updated_at TEXT']) {
  try { db.exec(`ALTER TABLE reports ADD COLUMN ${col}`) } catch { /* colonne déjà présente */ }
}

// Zone couverte : l'Afrique (continent et îles)
const validLL = (lat, lng) => inAfrica(lng, lat)
// Zone demandée : « ouest,sud,est,nord » (la carte affichée) ; sans zone, Libreville par défaut
function parseBbox(q) {
  const b = String(q ?? '').split(',').map(Number)
  return b.length === 4 && b.every(Number.isFinite) && b[0] < b[2] && b[1] < b[3] ? b : [9.25, 0.2, 9.7, 0.65]
}
// Un bouchon est dans la zone si son point ou un point de son tronçon y est (avec 10 % de marge)
function inBbox(j, [w, s, e, n]) {
  const mx = (e - w) * 0.1, my = (n - s) * 0.1
  const pts = j.path?.length ? j.path : [[j.lng, j.lat]]
  return pts.some(([x, y]) => x >= w - mx && x <= e + mx && y >= s - my && y <= n + my)
}
const MAX_TTL = Math.max(...Object.values(TTL_MIN))
const activeReports = () =>
  db.prepare(`SELECT * FROM reports WHERE COALESCE(updated_at, created_at) > ?`).all(new Date(Date.now() - MAX_TTL * 60000).toISOString())

// Tronçon envoyé par le GPS : 2 à 200 points, tous dans le Grand Libreville
const validPath = (p) => Array.isArray(p) && p.length >= 2 && p.length <= 200 &&
  p.every((x) => Array.isArray(x) && x.length === 2 && validLL(x[1], x[0]))

// Anti-abus simple : 1 action / 20 s par IP
const lastHit = new Map()
const tooFast = (ip) => { const t = lastHit.get(ip) ?? 0; lastHit.set(ip, Date.now()); return Date.now() - t < 20000 }
const ipOf = (c) => c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local'

const app = new Hono().basePath('/api')

app.get('/health', (c) => c.json({ ok: true, product: 'Météo-Route', by: 'IDEAL Consulting' }))

app.get('/traffic', (c) => {
  const bbox = parseBbox(c.req.query('bbox'))
  const jams = currentJams(activeReports()).filter((j) => inBbox(j, bbox))
  return c.json({ updatedAt: new Date().toISOString(), jams, bulletin: bulletin(jams) })
})

app.post('/reports', async (c) => {
  const { lat, lng, level, place, path, kind } = await c.req.json()
  if (![1, 2, 3].includes(level)) return c.json({ error: 'Signalement invalide' }, 400)
  if (!validLL(lat, lng)) return c.json({ error: 'Météo-Route couvre uniquement l’Afrique' }, 400)
  if (path != null && !validPath(path)) return c.json({ error: 'Tronçon invalide' }, 400)
  if (tooFast(ipOf(c))) return c.json({ error: 'Patientez quelques secondes' }, 429)
  const now = new Date().toISOString()
  const src = kind === 'gps' ? 'gps' : 'user'

  // Fusion : un bouchon déjà signalé à moins de 200 m est confirmé et mis à jour plutôt que dupliqué
  const target = mergeTarget(activeReports(), lat, lng)
  if (target) {
    const n = (target.confirms ?? 0) + 1
    const merged = Math.round((target.level * n + level) / (n + 1))
    const oldPath = target.path ? JSON.parse(target.path) : null
    const newPath = path && (!oldPath || path.length >= oldPath.length) ? JSON.stringify(path) : target.path
    db.prepare(`UPDATE reports SET level = ?, confirms = confirms + 1, clears = 0, updated_at = ?, path = ?,
      kind = CASE WHEN kind = 'user' THEN 'user' ELSE ? END WHERE id = ?`)
      .run(merged, now, newPath, src, target.id)
    return c.json({ id: target.id, merged: true })
  }

  const id = randomUUID()
  db.prepare(`INSERT INTO reports (id, lat, lng, level, place, created_at, updated_at, ip, kind, path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, lat, lng, level, src === 'gps' ? null : String(place ?? '').slice(0, 80) || null, now, now, ipOf(c), src, path ? JSON.stringify(path) : null)
  return c.json({ id }, 201)
})

app.post('/reports/:id/:vote{confirm|clear}', (c) => {
  if (tooFast(ipOf(c))) return c.json({ error: 'Patientez quelques secondes' }, 429)
  const col = c.req.param('vote') === 'confirm' ? 'confirms' : 'clears'
  const r = db.prepare(`UPDATE reports SET ${col} = ${col} + 1 WHERE id = ?`).run(c.req.param('id'))
  return r.changes ? c.json({ ok: true }) : c.json({ error: 'Introuvable' }, 404)
})

app.get('/geocode', async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  return c.json(q.length < 2 ? [] : await geocode(q))
})

app.post('/route', async (c) => {
  const { from, to } = await c.req.json()
  if (!from || !to || !validLL(from[1], from[0]) || !validLL(to[1], to[0]))
    return c.json({ error: 'Météo-Route couvre uniquement l’Afrique : départ et arrivée doivent y être' }, 400)
  const jams = currentJams(activeReports())
  try {
    return c.json({ routes: await bestRoutes(from, to, jams), computedAt: new Date().toISOString() })
  } catch (e) {
    return c.json({ error: e.message }, 502)
  }
})

// Interface web servie par la même application (déploiement en un seul service, ex. Render)
const root = new Hono()
root.route('/', app)
const STATIC_DIR = process.env.STATIC_DIR
if (STATIC_DIR) {
  root.use('/*', serveStatic({ root: STATIC_DIR }))
  root.get('*', serveStatic({ path: `${STATIC_DIR}/index.html` })) // repli SPA
}

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: root.fetch, port }, () => console.log(`Météo-Route API · port ${port}`))
