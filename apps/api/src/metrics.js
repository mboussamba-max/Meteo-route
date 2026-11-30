// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Compteurs d'usage ANONYMES pour la « cagnotte Clarys » (valeur de l'application).
// - Aucune donnée personnelle : pas de position, pas de trajet, pas de contact.
// - Un appareil = un identifiant aléatoire, haché avec un sel du jour avant d'être compté
//   (on sait COMBIEN d'appareils ont utilisé Clarys, jamais LESQUELS).
// - Stockage durable : Upstash Redis (REST) si configuré, sinon base locale (effacée à chaque redéploiement).
// - Les écritures sont regroupées toutes les 5 min pour rester dans le quota gratuit d'Upstash.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const METRICS = {
  open: 'Ouvertures de Clarys',
  route: 'Itinéraires calculés',
  gps_start: 'Trajets guidés (GPS)',
  gps_km: 'Kilomètres guidés',
  report: 'Bouchons signalés',
  gps_jam: 'Bouchons détectés par GPS',
  ask: 'Questions à Clarys',
  alert: 'Alertes avant départ envoyées',
  radio: 'Écoutes radio',
  call: 'Appels lancés',
}
const CLIENT_EVENTS = new Set(['open', 'gps_start', 'gps_km', 'radio', 'call'])

// Valeurs collées telles quelles depuis Upstash (guillemets, espaces) : nettoyées
const clean = (v) => String(v ?? '').trim().replace(/^["'\s]+|["'\s]+$/g, '')
// Noms acceptés : UPSTASH_REDIS_REST_URL / _TOKEN, ou REST_URL / REST_TOKEN (copie directe depuis Upstash)
const URL_ = () => clean(process.env.UPSTASH_REDIS_REST_URL || process.env.REST_URL).replace(/\/+$/, '')
const TOKEN = () => clean(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.REST_TOKEN)
export const durable = () => Boolean(URL_() && TOKEN())
// Sel stable d'un redémarrage à l'autre (sinon un même appareil serait compté deux fois le même jour)
const SECRET = process.env.METRICS_SALT || clean(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.REST_TOKEN) || process.env.ADMIN_TOKEN
const SALT = SECRET ? createHash('sha256').update(`clarys|${SECRET}`).digest('hex') : randomBytes(16).toString('hex')

const day = (t = Date.now()) => new Date(t + 3600000).toISOString().slice(0, 10) // jour de Libreville
const month = (t = Date.now()) => day(t).slice(0, 7)
export const anon = (id, d = day()) => createHash('sha256').update(`${SALT}|${d}|${id}`).digest('hex').slice(0, 20)
const anonLong = (id) => createHash('sha256').update(`${SALT}|ever|${id}`).digest('hex').slice(0, 20)

// ── Tampon mémoire ───────────────────────────────────────────────────────────
let buf = { counts: new Map(), dau: new Map(), mau: new Map(), ever: new Set() }
export function record(metric, n = 1, device = null, t = Date.now()) {
  if (!METRICS[metric] || !Number.isFinite(n) || n <= 0) return
  const d = day(t), k = `${d}|${metric}`
  buf.counts.set(k, (buf.counts.get(k) ?? 0) + Math.min(n, metric === 'gps_km' ? 500 : 50))
  if (device && /^[a-z0-9-]{8,64}$/i.test(device)) {
    if (!buf.dau.has(d)) buf.dau.set(d, new Set()); buf.dau.get(d).add(anon(device, d))
    const m = month(t); if (!buf.mau.has(m)) buf.mau.set(m, new Set()); buf.mau.get(m).add(anon(device, m))
    buf.ever.add(anonLong(device))
  }
}
export const isClientEvent = (e) => CLIENT_EVENTS.has(e)

// ── Stockage ─────────────────────────────────────────────────────────────────
async function redis(cmds) {
  const res = await fetch(`${URL_()}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN()}`, 'content-type': 'application/json' }, body: JSON.stringify(cmds), signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`Upstash ${res.status}`)
  return (await res.json()).map((r) => r.result)
}

let db = null
export function initMetrics(database) {
  db = database
  db.exec(`CREATE TABLE IF NOT EXISTS m_counts (day TEXT, metric TEXT, n REAL, PRIMARY KEY (day, metric));
    CREATE TABLE IF NOT EXISTS m_uniq (scope TEXT, h TEXT, PRIMARY KEY (scope, h));
    CREATE TABLE IF NOT EXISTS m_kv (k TEXT PRIMARY KEY, v TEXT)`)
}

export async function flush() {
  const b = buf; buf = { counts: new Map(), dau: new Map(), mau: new Map(), ever: new Set() }
  if (!b.counts.size && !b.dau.size && !b.ever.size) return 0
  try {
    if (durable()) {
      const cmds = []
      for (const [k, n] of b.counts) { const [d, m] = k.split('|'); cmds.push(['HINCRBYFLOAT', `clarys:day:${d}`, m, n], ['HINCRBYFLOAT', 'clarys:total', m, n]) }
      for (const [d, s] of b.dau) cmds.push(['PFADD', `clarys:dau:${d}`, ...s])
      for (const [m, s] of b.mau) cmds.push(['PFADD', `clarys:mau:${m}`, ...s])
      if (b.ever.size) cmds.push(['PFADD', 'clarys:users', ...b.ever])
      await redis(cmds)
      return cmds.length
    }
    const up = db.prepare(`INSERT INTO m_counts (day, metric, n) VALUES (?, ?, ?) ON CONFLICT(day, metric) DO UPDATE SET n = n + excluded.n`)
    const uq = db.prepare(`INSERT OR IGNORE INTO m_uniq (scope, h) VALUES (?, ?)`)
    for (const [k, n] of b.counts) { const [d, m] = k.split('|'); up.run(d, m, n); up.run('total', m, n) }
    for (const [d, s] of b.dau) for (const h of s) uq.run(`dau:${d}`, h)
    for (const [m, s] of b.mau) for (const h of s) uq.run(`mau:${m}`, h)
    for (const h of b.ever) uq.run('users', h)
    return b.counts.size
  } catch (e) {
    // Échec réseau : on remet les compteurs dans le tampon pour le prochain essai
    for (const [k, n] of b.counts) buf.counts.set(k, (buf.counts.get(k) ?? 0) + n)
    for (const [d, s] of b.dau) { if (!buf.dau.has(d)) buf.dau.set(d, new Set()); s.forEach((h) => buf.dau.get(d).add(h)) }
    for (const [m, s] of b.mau) { if (!buf.mau.has(m)) buf.mau.set(m, new Set()); s.forEach((h) => buf.mau.get(m).add(h)) }
    b.ever.forEach((h) => buf.ever.add(h))
    throw e
  }
}
export function startMetrics() {
  setInterval(() => flush().catch(() => {}), 5 * 60000).unref()
  const bye = () => flush().catch(() => {}).finally(() => process.exit(0))
  process.once('SIGTERM', bye); process.once('SIGINT', bye)
}

// ── Lecture (tableau de bord) ────────────────────────────────────────────────
export async function snapshot(days = 30, t = Date.now()) {
  await flush().catch(() => {})
  const list = Array.from({ length: days }, (_, i) => day(t - (days - 1 - i) * 86400000))
  const m = month(t)
  if (durable()) {
    const cmds = [['HGETALL', 'clarys:total'], ['PFCOUNT', 'clarys:users'], ['PFCOUNT', `clarys:mau:${m}`], ['GET', 'clarys:hyp'], ['GET', 'clarys:revenus'],
      ...list.flatMap((d) => [['HGETALL', `clarys:day:${d}`], ['PFCOUNT', `clarys:dau:${d}`]])]
    const r = await redis(cmds)
    const hash = (a) => { const o = {}; for (let i = 0; i < (a?.length ?? 0); i += 2) o[a[i]] = Number(a[i + 1]); return o }
    return {
      durable: true, total: hash(r[0]), users: r[1], mau: r[2], hyp: JSON.parse(r[3] ?? 'null'), revenus: JSON.parse(r[4] ?? '[]'),
      days: list.map((d, i) => ({ day: d, ...hash(r[5 + i * 2]), dau: r[6 + i * 2] })),
    }
  }
  const counts = (d) => Object.fromEntries(db.prepare(`SELECT metric, n FROM m_counts WHERE day = ?`).all(d).map((x) => [x.metric, x.n]))
  const uniq = (s) => db.prepare(`SELECT COUNT(*) n FROM m_uniq WHERE scope = ?`).get(s).n
  const kv = (k) => db.prepare(`SELECT v FROM m_kv WHERE k = ?`).get(k)?.v
  return {
    durable: false, total: counts('total'), users: uniq('users'), mau: uniq(`mau:${m}`), hyp: JSON.parse(kv('hyp') ?? 'null'), revenus: JSON.parse(kv('revenus') ?? '[]'),
    days: list.map((d) => ({ day: d, ...counts(d), dau: uniq(`dau:${d}`) })),
  }
}

export async function saveKV(k, v) {
  if (!['hyp', 'revenus'].includes(k)) return
  const s = JSON.stringify(v)
  if (durable()) await redis([['SET', `clarys:${k}`, s]])
  else db.prepare(`INSERT INTO m_kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(k, s)
}

/** Accès propriétaire : jeton ADMIN_TOKEN comparé en temps constant */
export function isOwner(given) {
  const want = process.env.ADMIN_TOKEN
  if (!want || !given) return false
  const a = Buffer.from(String(given)), b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b)
}
