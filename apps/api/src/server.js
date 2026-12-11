// Clarys API — © 2026 IDEAL Consulting. Tous droits réservés.
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { currentJams, bulletin, mergeTarget, TTL_MIN } from './traffic.js'
import { bestRoutes } from './router.js'
import { geocode } from './places.js'
import { inCoverage } from './africa.js'
import { startLandmarks, STATUS as LANDMARKS_STATUS, LANDMARKS } from './landmarks.js'
import { zoneStatus, departureAdvice, composeAnswer, rephrase, canTranscribe, transcribe, alertText } from './assistant.js'
import { initPush, cleanSlots, tick } from './push.js'
import { relay } from './radio.js'
import { initMetrics, startMetrics, record, isClientEvent, snapshot, saveKV, isOwner, durable, METRICS } from './metrics.js'
import { ZENO_GABON, zenoStream } from './zeno.js'
import { runAgent, defaultDeps, agentReady } from './agent.js'
import { trafficTile, ttStatus } from './tomtom.js'
import { poisMerged, comparePois } from './poi.js'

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
const validLL = (lat, lng) => inCoverage(lng, lat)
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
// Vie privée : l'adresse IP (anti-abus) est effacée au bout de 24 h, les signalements au bout de 7 jours
const purge = () => {
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString()
  db.prepare(`UPDATE reports SET ip = NULL WHERE ip IS NOT NULL AND created_at < ?`).run(ago(24))
  db.prepare(`DELETE FROM reports WHERE COALESCE(updated_at, created_at) < ?`).run(ago(24 * 7))
}
purge(); setInterval(purge, 3600000).unref()

// Tronçon envoyé par le GPS : 2 à 200 points, tous dans le Grand Libreville
const validPath = (p) => Array.isArray(p) && p.length >= 2 && p.length <= 200 &&
  p.every((x) => Array.isArray(x) && x.length === 2 && validLL(x[1], x[0]))

// Anti-abus simple : 1 action / 20 s par IP
const lastHit = new Map()
const tooFast = (ip) => { const t = lastHit.get(ip) ?? 0; lastHit.set(ip, Date.now()); return Date.now() - t < 20000 }
// Voix : 1 transcription toutes les 3 s par appareil (protège le quota gratuit)
const lastVoice = new Map()
const tooFastVoice = (ip) => { const t = lastVoice.get(ip) ?? 0; lastVoice.set(ip, Date.now()); return Date.now() - t < 3000 }
const ipOf = (c) => c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local'

const VAPID_PUBLIC = initPush(db)
initMetrics(db)

const app = new Hono().basePath('/api')

app.get('/health', (c) => c.json({ ok: true, product: 'Clarys', by: 'IDEAL Consulting' }))

// Repères positionnés depuis OpenStreetMap (transparence : ce qui est trouvé, ce qui ne l'est pas)
app.get('/landmarks', (c) => c.json({ total: LANDMARKS.length, status: LANDMARKS_STATUS }))

app.get('/traffic', (c) => {
  const bbox = parseBbox(c.req.query('bbox'))
  const jams = currentJams(activeReports()).filter((j) => inBbox(j, bbox))
  return c.json({ updatedAt: new Date().toISOString(), jams, bulletin: bulletin(jams) })
})

app.post('/reports', async (c) => {
  const { lat, lng, level, place, path, kind } = await c.req.json()
  if (![1, 2, 3].includes(level)) return c.json({ error: 'Signalement invalide' }, 400)
  if (!validLL(lat, lng)) return c.json({ error: 'Clarys couvre l’Afrique et la France' }, 400)
  if (path != null && !validPath(path)) return c.json({ error: 'Tronçon invalide' }, 400)
  if (tooFast(ipOf(c))) return c.json({ error: 'Patientez quelques secondes' }, 429)
  const now = new Date().toISOString()
  const src = kind === 'gps' ? 'gps' : 'user'
  record(src === 'gps' ? 'gps_jam' : 'report')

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
    return c.json({ error: 'Clarys couvre l’Afrique et la France : départ et arrivée doivent y être' }, 400)
  const jams = currentJams(activeReports())
  try {
    const routes = await bestRoutes(from, to, jams)
    record('route')
    return c.json({ routes, computedAt: new Date().toISOString() })
  } catch (e) {
    return c.json({ error: e.message }, 502)
  }
})

// Assistant : « Quelle est la situation côté Akanda ? », « Je pars maintenant ou plus tard pour PK8 ? »
// Le téléphone comprend la question et localise le lieu ; le serveur analyse et conseille.
app.post('/assistant', async (c) => {
  const { question, place, from, wantsTiming, tz } = await c.req.json()
  if (!place || !validLL(place.lat, place.lng)) return c.json({ error: 'Je n’ai pas trouvé ce lieu. Précisez le quartier ou placez un point sur la carte.' }, 400)
  const reports = activeReports()
  const zone = zoneStatus(reports, place)
  let advice = null, adviceError = null
  if (from && validLL(from.lat, from.lng) && wantsTiming !== false) {
    try { advice = await departureAdvice(reports, from, place) } catch (e) { adviceError = e.message }
  }
  const placeName = String(place.name ?? 'ce lieu').split(',')[0].replace(/^Près de /, '').slice(0, 60)
  let draft = composeAnswer({ zone, advice, placeName, tz })
  if (adviceError) draft += ' Je n’ai pas pu calculer le trajet pour l’instant : réessayez dans un moment.'
  else if (!from && wantsTiming) draft += ' Activez votre position (ou indiquez votre départ) pour que je vous dise quand partir.'
  const facts = { lieu: placeName, zone: { etat: zone.state, tendance: zone.trend, bouchons: zone.jams }, conseil: advice && {
    verdict: advice.verdict, gain_min: advice.gainMin, maintenant_min: Math.round(advice.now.eta / 60), meilleur_depart: advice.best.departAt, meilleur_min: Math.round(advice.best.eta / 60) } }
  record('ask')
  const answer = (await rephrase(String(question ?? '').slice(0, 300), draft, facts)) ?? draft
  return c.json({
    answer, draft, place, zone, adviceError,
    advice: advice && { verdict: advice.verdict, gainMin: advice.gainMin, best: advice.best, now: advice.now,
      forecast: advice.forecast.map(({ offset, departAt, eta, arriveAt }) => ({ offset, departAt, eta, arriveAt })), route: advice.route },
  })
})

// Agent Clarys : comprend la demande, utilise ses outils (lieux, itinéraires, trafic, lieux utiles)
// et renvoie au téléphone les actions à exécuter (radio, GPS, appel…). Les contacts restent sur le téléphone.
const lastAgent = new Map()
app.post('/agent', async (c) => {
  if (!agentReady()) return c.json({ error: 'Assistant indisponible' }, 503)
  const ip = ipOf(c), t = lastAgent.get(ip) ?? 0
  if (Date.now() - t < 1500) return c.json({ error: 'Patientez un instant' }, 429)
  lastAgent.set(ip, Date.now())
  const { messages, ctx = {} } = await c.req.json().catch(() => ({}))
  if (!Array.isArray(messages) || !messages.length) return c.json({ error: 'Question manquante' }, 400)
  const pos = ctx.position && validLL(ctx.position.lat, ctx.position.lng) ? { lat: +ctx.position.lat, lng: +ctx.position.lng } : null
  const safeCtx = { position: pos, navigating: Boolean(ctx.navigating), to: ctx.to?.name ? { name: String(ctx.to.name).slice(0, 80) } : null,
    eta: ctx.eta ? String(ctx.eta).slice(0, 10) : null, radio: ctx.radio ? String(ctx.radio).slice(0, 60) : null, tz: typeof ctx.tz === 'string' ? ctx.tz.slice(0, 40) : 'Africa/Libreville' }
  try {
    const out = await runAgent(messages, safeCtx, defaultDeps(activeReports))
    record('ask')
    return c.json(out)
  } catch (e) {
    return c.json({ error: String(e.message ?? e).slice(0, 200) }, 502)
  }
})

// Relais des radios diffusées seulement en http (fréquent pour les radios africaines)
// Lieux utiles (stations, supermarchés, hôtels, banques, GAB) — OpenStreetMap, cache partagé
app.get('/poi', async (c) => {
  const b = (c.req.query('bbox') ?? '').split(',').map(Number)
  if (b.length !== 4 || !b.every(Number.isFinite) || b[2] <= b[0] || b[3] <= b[1]) return c.json({ error: 'Zone invalide' }, 400)
  if (!validLL((b[1] + b[3]) / 2, (b[0] + b[2]) / 2)) return c.json({ items: [] })
  try { return c.json(await poisMerged(b)) } catch { return c.json({ items: [], partial: true }) }
})
// Diagnostic : OpenStreetMap vs TomTom autour d'un point (par défaut le centre de Libreville)
const cmpCache = new Map()
app.get('/poi/compare', async (c) => {
  const lat = Number(c.req.query('lat') ?? 0.3925), lng = Number(c.req.query('lng') ?? 9.4537), r = Math.min(5000, Math.max(500, Number(c.req.query('r') ?? 3000)))
  if (!validLL(lat, lng)) return c.json({ error: 'Point hors de la zone Clarys (Afrique, France)' }, 400)
  const k = `${lat.toFixed(3)},${lng.toFixed(3)},${r}`, hit = cmpCache.get(k)
  if (hit && Date.now() - hit.at < 3600000) return c.json(hit.v)
  const v = await comparePois(lat, lng, r)
  cmpCache.set(k, { at: Date.now(), v })
  return c.json(v)
})

// Trafic réel TomTom (pays africains couverts) : la clé reste sur le serveur
app.get('/tt/status', (c) => c.json(ttStatus()))
app.get('/tt/:z/:x/:y', (c) => trafficTile(c.req.param('z'), c.req.param('x'), c.req.param('y').replace(/\.png$/, '')))

// Flux Zeno.fm des radios gabonaises (liste fermée) ; /api/zeno donne l'état de toutes
app.get('/zeno', async (c) => c.json(Object.fromEntries(await Promise.all(Object.entries(ZENO_GABON).map(async ([slug, name]) => [slug, { name, url: await zenoStream(slug) }])))))
app.get('/zeno/:slug', async (c) => {
  const url = await zenoStream(c.req.param('slug'))
  return url ? c.json({ url }) : c.json({ error: 'Flux introuvable' }, 404)
})
app.get('/radio/:uuid', (c) => relay(c.req.param('uuid'), ipOf(c), c.req.raw.signal))

// ===== Cagnotte Clarys : compteurs d'usage anonymes =====
// Événements envoyés par l'appli (ouverture, GPS, km guidés, radio, appels) ; identifiant d'appareil aléatoire, jamais stocké tel quel
const lastEv = new Map()
app.post('/ev', async (c) => {
  const { e, n, d } = await c.req.json().catch(() => ({}))
  if (!isClientEvent(e)) return c.json({ ok: false }, 400)
  const ip = ipOf(c), k = `${ip}|${e}`, now = Date.now()
  if (now - (lastEv.get(k) ?? 0) < (e === 'open' ? 60000 : 3000)) return c.json({ ok: true }) // anti-gonflage
  lastEv.set(k, now)
  record(e, e === 'gps_km' ? Number(n) : 1, typeof d === 'string' ? d : null)
  return c.json({ ok: true })
})
// Tableau de bord propriétaire (jeton ADMIN_TOKEN) : usage, hypothèses de monétisation, revenus réels
app.get('/valeur', async (c) => {
  if (!process.env.ADMIN_TOKEN) return c.json({ error: 'Définissez ADMIN_TOKEN dans Render pour ouvrir la cagnotte' }, 503)
  if (!isOwner(c.req.header('x-clarys-cle'))) return c.json({ error: 'Clé incorrecte' }, 401)
  return c.json({ ...(await snapshot(30)), labels: METRICS })
})
app.post('/valeur', async (c) => {
  if (!isOwner(c.req.header('x-clarys-cle'))) return c.json({ error: 'Clé incorrecte' }, 401)
  const { hyp, revenus } = await c.req.json().catch(() => ({}))
  if (hyp && typeof hyp === 'object') await saveKV('hyp', Object.fromEntries(Object.entries(hyp).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k.slice(0, 30), Number(v)])))
  if (Array.isArray(revenus)) await saveKV('revenus', revenus.slice(0, 500).map((r) => ({ date: String(r.date).slice(0, 10), label: String(r.label ?? '').slice(0, 80), montant: Number(r.montant) || 0 })))
  return c.json({ ok: true, durable: durable() })
})

// ===== Alertes avant départ =====
// Calcul ponctuel demandé par le téléphone au moment de l'alerte : rien n'est enregistré.
app.post('/alert', async (c) => {
  const { from, to, label } = await c.req.json().catch(() => ({}))
  if (!from || !to || !validLL(from.lat, from.lng) || !validLL(to.lat, to.lng)) return c.json({ error: 'Trajet invalide' }, 400)
  try {
    const advice = await departureAdvice(activeReports(), from, to)
    return c.json(alertText(advice, String(label ?? 'Votre trajet').slice(0, 60)))
  } catch (e) { return c.json({ error: e.message }, 502) }
})
app.get('/push/key', (c) => c.json({ publicKey: VAPID_PUBLIC }))
// Abonnement : adresse technique de notification + heures de réveil, sans aucun lieu
app.post('/push/subscribe', async (c) => {
  const { subscription: sub, slots } = await c.req.json().catch(() => ({}))
  const clean = cleanSlots(slots)
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth || !clean) return c.json({ error: 'Abonnement invalide' }, 400)
  db.prepare(`INSERT INTO push_subs (endpoint, sub, slots, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET sub = excluded.sub, slots = excluded.slots, updated_at = excluded.updated_at`)
    .run(sub.endpoint, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }), JSON.stringify(clean), new Date().toISOString())
  return c.json({ ok: true, slots: clean.length })
})
app.post('/push/unsubscribe', async (c) => {
  const { endpoint } = await c.req.json().catch(() => ({}))
  db.prepare(`DELETE FROM push_subs WHERE endpoint = ?`).run(String(endpoint ?? ''))
  return c.json({ ok: true })
})
// Appelé chaque minute en interne, et par un réveil externe (le plan gratuit de Render s'endort)
app.get('/push/tick', async (c) => c.json({ sent: await tick(db) }))

// Voix → texte (secours) : enregistrement du micro (≤ 2 Mo, ≈ 1 min) transcrit par Gemini
const AUDIO_TYPES = /^audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|m4a|x-m4a|flac)/
app.get('/transcribe', (c) => c.json({ available: canTranscribe() }))
app.post('/transcribe', async (c) => {
  if (!canTranscribe()) return c.json({ error: 'Transcription non configurée' }, 503)
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim()
  if (!AUDIO_TYPES.test(type)) return c.json({ error: 'Format audio non pris en charge' }, 415)
  const buf = await c.req.arrayBuffer()
  if (!buf.byteLength || buf.byteLength > 2_000_000) return c.json({ error: 'Enregistrement vide ou trop long' }, 413)
  if (tooFastVoice(ipOf(c))) return c.json({ error: 'Patientez quelques secondes' }, 429)
  try { return c.json({ text: await transcribe(buf, type) }) }
  catch { return c.json({ error: 'Je n’ai pas pu transcrire votre voix pour le moment' }, 502) }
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
if (process.env.LANDMARKS !== 'off') startLandmarks()
startMetrics()
setInterval(() => tick(db).catch(() => {}), 60000).unref()
serve({ fetch: root.fetch, port }, () => console.log(`Clarys API · port ${port}`))
