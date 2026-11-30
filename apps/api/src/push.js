// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Alertes avant départ. Confidentialité par construction :
//  - le serveur ne connaît QUE des heures de réveil (« semaine 17:45 ») et l'adresse technique de notification ;
//  - aucun lieu, aucun trajet n'est stocké ici : à l'heure dite, il envoie un simple « réveil » vide ;
//  - c'est le téléphone qui sait où vous allez, demande l'état du trafic (/api/alert, non conservé) et affiche l'alerte.
import webpush from 'web-push'
import { record } from './metrics.js'

const LOCAL_OFFSET_MIN = 60 // Libreville, UTC+1 toute l'année
const WINDOW_MIN = 10       // un réveil en retard (serveur endormi) part encore jusqu'à 10 min après l'heure

export function initPush(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, sub TEXT NOT NULL, slots TEXT NOT NULL, sent TEXT DEFAULT '{}', updated_at TEXT)`)
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`)
  // Clés VAPID : variables d'environnement si fournies (stables), sinon générées et gardées en base
  let pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) {
    const row = db.prepare(`SELECT v FROM meta WHERE k = 'vapid'`).get()
    const keys = row ? JSON.parse(row.v) : webpush.generateVAPIDKeys()
    if (!row) db.prepare(`INSERT INTO meta (k, v) VALUES ('vapid', ?)`).run(JSON.stringify(keys))
    pub = keys.publicKey; priv = keys.privateKey
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:contact@ideal-consulting.ga', pub, priv)
  return pub
}

/** Créneaux valides : 1 à 12, { we: bool, at: "HH:MM" } — rien d'autre n'est accepté */
export function cleanSlots(slots) {
  if (!Array.isArray(slots)) return null
  const out = slots.filter((s) => s && typeof s.we === 'boolean' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.at)).map((s) => ({ we: s.we, at: s.at }))
  return out.length && out.length <= 12 ? out : null
}

const local = (now) => { const d = new Date(+now + LOCAL_OFFSET_MIN * 60000); return { min: d.getUTCHours() * 60 + d.getUTCMinutes(), day: d.getUTCDay(), date: d.toISOString().slice(0, 10) } }

/** Créneaux à réveiller maintenant (pas encore envoyés aujourd'hui) */
export function dueSlots(slots, sent, now = new Date()) {
  const { min, day, date } = local(now)
  const we = day === 0 || day === 6
  return slots.filter((s) => {
    const [h, m] = s.at.split(':').map(Number)
    const late = min - (h * 60 + m)
    return s.we === we && late >= 0 && late < WINDOW_MIN && sent[`${s.we ? 'we' : 'wk'}-${s.at}`] !== date
  })
}

let running = false
export async function tick(db, { now = new Date(), send = webpush.sendNotification } = {}) {
  if (running) return 0
  running = true
  let n = 0
  try {
    for (const row of db.prepare(`SELECT * FROM push_subs`).all()) {
      const slots = JSON.parse(row.slots), sent = JSON.parse(row.sent || '{}')
      const due = dueSlots(slots, sent, now)
      if (!due.length) continue
      const { date } = local(now)
      for (const s of due) sent[`${s.we ? 'we' : 'wk'}-${s.at}`] = date
      db.prepare(`UPDATE push_subs SET sent = ? WHERE endpoint = ?`).run(JSON.stringify(sent), row.endpoint)
      try {
        await send(JSON.parse(row.sub), JSON.stringify({ type: 'wake', at: due[0].at }), { TTL: 600, urgency: 'high' })
        n++; record('alert')
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) db.prepare(`DELETE FROM push_subs WHERE endpoint = ?`).run(row.endpoint)
      }
    }
  } finally { running = false }
  return n
}
