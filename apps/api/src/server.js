// Météo-Route API — © 2026 IDEAL Consulting. Tous droits réservés.
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { currentJams, bulletin, REPORT_TTL_MIN } from './traffic.js'
import { bestRoutes } from './router.js'
import { geocode } from './places.js'

const DATA_DIR = process.env.DATA_DIR ?? './data'
mkdirSync(DATA_DIR, { recursive: true })
const db = new DatabaseSync(`${DATA_DIR}/meteo-route.db`)
db.exec(`CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, lat REAL NOT NULL, lng REAL NOT NULL, level INTEGER NOT NULL,
  place TEXT, created_at TEXT NOT NULL, confirms INTEGER DEFAULT 0, clears INTEGER DEFAULT 0, ip TEXT)`)

const inLibreville = (lat, lng) => lat > 0.2 && lat < 0.65 && lng > 9.25 && lng < 9.7
const activeReports = () =>
  db.prepare(`SELECT * FROM reports WHERE created_at > ?`).all(new Date(Date.now() - REPORT_TTL_MIN * 60000).toISOString())

// Anti-abus simple : 1 action / 20 s par IP
const lastHit = new Map()
const tooFast = (ip) => { const t = lastHit.get(ip) ?? 0; lastHit.set(ip, Date.now()); return Date.now() - t < 20000 }
const ipOf = (c) => c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local'

const app = new Hono().basePath('/api')

app.get('/health', (c) => c.json({ ok: true, product: 'Météo-Route', by: 'IDEAL Consulting' }))

app.get('/traffic', (c) => {
  const jams = currentJams(activeReports())
  return c.json({ updatedAt: new Date().toISOString(), jams, bulletin: bulletin(jams) })
})

app.post('/reports', async (c) => {
  const { lat, lng, level, place } = await c.req.json()
  if (![1, 2, 3].includes(level) || !inLibreville(lat, lng)) return c.json({ error: 'Signalement invalide' }, 400)
  if (tooFast(ipOf(c))) return c.json({ error: 'Patientez quelques secondes' }, 429)
  const id = randomUUID()
  db.prepare(`INSERT INTO reports (id, lat, lng, level, place, created_at, ip) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, lat, lng, level, String(place ?? '').slice(0, 80) || null, new Date().toISOString(), ipOf(c))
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
  if (!from || !to || !inLibreville(from[1], from[0]) || !inLibreville(to[1], to[0]))
    return c.json({ error: 'Départ et arrivée doivent être dans le Grand Libreville' }, 400)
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
