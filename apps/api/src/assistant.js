// Clarys — © 2026 IDEAL Consulting. Assistant trafic : situation d'une zone, tendance, meilleur moment de départ.
// Tout est calculé à partir des données réelles (signalements, détection GPS, profil horaire, itinéraires) ;
// un modèle de langue, s'il est configuré, ne fait que reformuler — il n'invente aucun chiffre.
import { HOTSPOTS, allHotspots, estimatedLevel, rushFactor } from './hotspots.js'
import { currentJams } from './traffic.js'
import { bestRoutes, scoreRoute } from './router.js'
import { haversine } from './geo.js'

export const OFFSETS_MIN = [0, 15, 30, 45, 60, 90, 120]
const ZONE_RADIUS_M = 2500
const LEVEL_WORD = { 1: 'circulation dense', 2: 'bouchon', 3: 'bloqué' }

/**
 * Projette les bouchons dans `offsetMin` minutes.
 * - Estimations (points chauds) : niveau prévu par le profil horaire à cette heure-là.
 * - Constats en direct : ils suivent la courbe des heures de pointe (un bouchon constaté à 7 h 45
 *   se résorbe quand la pointe retombe, et persiste si la pointe continue). On ne suppose jamais
 *   qu'un bouchon constaté disparaît simplement parce que son signalement expire.
 */
export function projectJams(reports, now = new Date(), offsetMin = 0) {
  const jamsNow = currentJams(reports, now)
  if (offsetMin === 0) return jamsNow
  const at = new Date(+now + offsetMin * 60000)
  const ratio = rushFactor(at) / Math.max(rushFactor(now), 0.15)
  const live = jamsNow.filter((j) => j.source === 'live')
    .map((j) => ({ ...j, level: Math.min(3, Math.round(j.level * Math.min(ratio, 1.5))) }))
  const estimated = allHotspots()
    .filter((h) => !live.some((l) => haversine([h.lng, h.lat], [l.lng, l.lat]) < 250))
    .map((h) => ({ id: h.id, source: 'estimé', name: h.name, lat: h.lat, lng: h.lng, level: estimatedLevel(h, at), ...(h.path ? { path: h.path } : {}) }))
  return [...live, ...estimated].filter((j) => j.level > 0)
}

const near = (place, radius) => (j) => haversine([j.lng, j.lat], [place.lng, place.lat]) <= radius
const load = (jams) => jams.reduce((s, j) => s + j.level, 0)

/** Situation et tendance autour d'un lieu */
export function zoneStatus(reports, place, now = new Date()) {
  const inZone = near(place, ZONE_RADIUS_M)
  const jams = projectJams(reports, now, 0).filter(inZone)
  const l0 = load(jams)
  const l30 = load(projectJams(reports, now, 30).filter(inZone))
  const l60 = load(projectJams(reports, now, 60).filter(inZone))
  // Élan des 15 dernières minutes : de nouveaux signalements dans la zone = ça se dégrade
  const age = (r) => (now - new Date(r.updated_at ?? r.created_at)) / 60000
  const zoneReports = reports.filter(inZone)
  const recent = zoneReports.filter((r) => age(r) < 15).length
  const before = zoneReports.filter((r) => age(r) >= 15 && age(r) < 30).length
  let trend = l30 > l0 ? 'hausse' : l30 < l0 ? 'baisse' : 'stable'
  if (recent >= 2 && recent > before && trend !== 'hausse') trend = 'hausse'
  const state = l0 === 0 ? 'fluide' : l0 <= 2 ? 'quelques ralentissements' : l0 <= 5 ? 'chargée' : 'très chargée'
  return {
    place, state, trend, load: l0, load30: l30, load60: l60,
    live: jams.filter((j) => j.source === 'live').length,
    jams: jams.sort((a, b) => b.level - a.level).slice(0, 5).map(({ id, name, level, source }) => ({ id, name, level, source })),
  }
}

/** Temps de trajet pour un départ maintenant, puis dans 15…120 min ; conseil du meilleur moment */
export async function departureAdvice(reports, from, to, now = new Date()) {
  const routes = await bestRoutes([from.lng, from.lat], [to.lng, to.lat], projectJams(reports, now, 0))
  if (!routes.length) throw new Error('Aucun itinéraire trouvé')
  const forecast = OFFSETS_MIN.map((offset) => {
    const jams = projectJams(reports, now, offset)
    const scored = routes.map((r, i) => ({ ...scoreRoute(r, jams), i })).sort((a, b) => a.eta - b.eta)[0]
    const departAt = new Date(+now + offset * 60000)
    return { offset, departAt: departAt.toISOString(), arriveAt: new Date(+departAt + scored.eta * 1000).toISOString(),
      eta: Math.round(scored.eta), delay: Math.round(scored.delay), routeIndex: scored.i, crossed: scored.crossed }
  })
  const nowF = forecast[0]
  // Meilleur départ : le trajet le plus court ; à égalité (± 2 min), le plus tôt
  const best = forecast.reduce((b, f) => (f.eta < b.eta - 120 ? f : b), nowF)
  const gainMin = Math.round((nowF.eta - best.eta) / 60)
  const verdict = best.offset === 0 || gainMin < 5 ? 'maintenant' : 'attendre'
  return { verdict, best, now: nowF, gainMin, forecast, route: routes[best.routeIndex] }
}

// ===== Formulation en français (sans modèle de langue) =====
let TZ = 'Africa/Libreville'
const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) } catch { return new Date(iso).toISOString().slice(11, 16) } }
const mins = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` }
const TREND = { hausse: 'ça va se charger dans la prochaine demi-heure', baisse: 'ça devrait se dégager dans la prochaine demi-heure', stable: 'pas d’évolution notable attendue dans la prochaine demi-heure' }

export function composeAnswer({ zone, advice, placeName, tz }) {
  TZ = typeof tz === 'string' && /^[A-Za-z_]+\/[A-Za-z_\-]+$/.test(tz) ? tz : 'Africa/Libreville'
  const parts = []
  if (zone) {
    const where = `Côté ${placeName}`
    if (zone.state === 'fluide') parts.push(`${where}, la circulation est fluide : aucun bouchon connu dans un rayon de 2,5 km.`)
    else {
      const top = zone.jams.slice(0, 3).map((j) => `${j.name} (${LEVEL_WORD[j.level]}${j.source === 'live' ? ', constaté' : ', probable'})`).join(', ')
      parts.push(`${where}, la circulation est ${zone.state} : ${top}.`)
    }
    parts.push(`Tendance : ${TREND[zone.trend]}.`)
    if (!zone.live) parts.push('Aucun conducteur n’a signalé la zone récemment : la tendance repose sur les habitudes aux heures de pointe.')
  }
  if (advice) {
    const n = advice.now
    if (advice.verdict === 'maintenant') {
      parts.push(`Mon conseil : partez maintenant. Trajet estimé ${mins(n.eta)}, arrivée vers ${hhmm(n.arriveAt)}${n.crossed.length ? `, en passant par ${n.crossed.map((c) => c.name).join(', ')}` : ', sans bouchon connu'}.`)
      const later = advice.forecast.find((f) => f.offset >= 30 && f.eta > n.eta + 300)
      if (later) parts.push(`Si vous attendez ${later.offset} min, comptez plutôt ${mins(later.eta)}.`)
    } else {
      const b = advice.best
      parts.push(`Mon conseil : attendez et partez vers ${hhmm(b.departAt)}. Le trajet passera de ${mins(n.eta)} à ${mins(b.eta)} (${advice.gainMin} min gagnées), arrivée vers ${hhmm(b.arriveAt)}.`)
      if (new Date(b.arriveAt) > new Date(n.arriveAt)) parts.push(`En partant tout de suite, vous arriveriez quand même plus tôt (vers ${hhmm(n.arriveAt)}), mais en passant plus de temps dans les bouchons.`)
    }
  }
  return parts.join(' ')
}

// ===== Reformulation optionnelle par un modèle de langue (passerelle compatible OpenAI, ex. OmniRoute) =====
const LLM_URL = process.env.LLM_BASE_URL // ex. http://omniroute:20128/v1
const LLM_KEY = process.env.LLM_API_KEY
const LLM_MODEL = process.env.LLM_MODEL ?? 'auto'
// Gemini (et d'autres) « réfléchissent » avant de répondre : on limite cette réflexion pour une réponse rapide
const LLM_EFFORT = process.env.LLM_REASONING_EFFORT ?? (LLM_URL?.includes('googleapis.com') ? 'low' : undefined)

export async function rephrase(question, draft, facts) {
  if (!LLM_URL) return null
  const messages = [
    { role: 'system', content: 'Tu es Clarys, l’assistante trafic de l’application Clarys (Libreville, Afrique et France). Réponds en français, en 2 à 4 phrases, avec le vouvoiement, sur un ton courtois, clair et professionnel : pas de salutation, pas de familiarité, pas de point d’exclamation. Commence directement par l’information. Utilise UNIQUEMENT les faits fournis : ne change aucun chiffre, aucune heure, aucun nom de lieu, n’ajoute aucune information, ne devine rien. Garde tous les éléments utiles de la réponse de référence : état de la zone, tendance, conseil de départ avec son heure et la durée, et toute mise en garde (par exemple une arrivée plus tôt en partant tout de suite).' },
    { role: 'user', content: `Question : ${question}\n\nFaits (JSON) : ${JSON.stringify(facts)}\n\nRéponse de référence à reformuler : ${draft}` },
  ]
  const call = async (effort) => {
    const res = await fetch(`${LLM_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(LLM_KEY ? { authorization: `Bearer ${LLM_KEY}` } : {}) },
      signal: AbortSignal.timeout(Number(process.env.LLM_TIMEOUT_MS ?? 20000)),
      body: JSON.stringify({ model: LLM_MODEL, temperature: 0.3, max_tokens: 1200, messages, ...(effort ? { reasoning_effort: effort } : {}) }),
    })
    return { res, body: res.ok ? await res.json() : await res.text() }
  }
  try {
    let { res, body } = await call(LLM_EFFORT)
    // Réglage de réflexion refusé par ce modèle : on réessaie une fois sans
    if (!res.ok && res.status === 400 && LLM_EFFORT && /think|reasoning/i.test(String(body))) ({ res, body } = await call(undefined))
    if (!res.ok) {
      // Diagnostic dans les journaux du serveur (jamais la clé) ; l'utilisateur reçoit la réponse calculée
      console.warn(`[assistant] modèle de langue indisponible : HTTP ${res.status} ${String(body).slice(0, 300)}`)
      return null
    }
    const text = body?.choices?.[0]?.message?.content?.trim()
    if (!text) console.warn(`[assistant] réponse vide du modèle (${body?.choices?.[0]?.finish_reason ?? 'raison inconnue'})`)
    return text || null
  } catch (e) {
    console.warn(`[assistant] appel au modèle de langue échoué : ${e.message}`)
    return null
  }
}

// ===== Transcription de la voix (secours quand la dictée du navigateur ne marche pas) =====
// Gemini comprend l'audio : on lui envoie l'enregistrement du micro, il renvoie le texte.
const PLACE_HINTS = [...HOTSPOTS.map((h) => h.name), 'Akanda', 'Angondjé', 'Avorbam', 'Owendo', 'Glass', 'Louis', 'Akébé', 'Nkembo', 'Okala', 'Sibang', 'Lalala', 'Charbonnages', 'Bord de mer', 'Pont Nomba', 'Acaé', 'Cité des Ailes', 'Affaires étrangères', 'Sobraga', 'Ntoum', 'Port-Gentil', 'Franceville', 'Oyem', 'Lambaréné'].join(', ')
export const canTranscribe = () => Boolean(LLM_KEY && LLM_URL?.includes('googleapis.com'))

export async function transcribe(audio, mimeType) {
  const model = process.env.TRANSCRIBE_MODEL ?? LLM_MODEL
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': LLM_KEY },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      contents: [{ parts: [
        { text: `Transcris exactement, en français, ce que dit la personne dans cet enregistrement : une question sur la circulation, un lieu ou un trajet, le plus souvent au Gabon. Lieux fréquents (privilégie ces orthographes si le son s’en approche) : ${PLACE_HINTS}. Réponds uniquement par la transcription, sans guillemets ni commentaire. Si rien n’est audible, réponds exactement : [inaudible]` },
        { inline_data: { mime_type: mimeType, data: Buffer.from(audio).toString('base64') } },
      ] }],
      generationConfig: { temperature: 0, maxOutputTokens: 200 },
    }),
  })
  if (!res.ok) {
    console.warn(`[voix] transcription refusée : HTTP ${res.status} ${(await res.text()).slice(0, 300)}`)
    throw new Error('transcription indisponible')
  }
  const data = await res.json()
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim() ?? ''
  return text === '[inaudible]' ? '' : text
}

/**
 * Texte d'une alerte avant départ, court comme une notification :
 * « Bord de mer bouché : partez maintenant (25 min) ou après 19:00 (18 min) ».
 */
export function alertText(advice, label = 'Votre trajet', tz = 'Africa/Libreville') {
  TZ = tz
  const n = advice.now, b = advice.best
  const worst = [...n.crossed].sort((x, y) => y.level - x.level)[0]
  const lead = !worst ? 'Route dégagée' : worst.level >= 3 ? `${worst.name} bloqué` : worst.level === 2 ? `${worst.name} bouché` : `Circulation dense à ${worst.name}`
  const body = advice.verdict === 'attendre'
    ? `${lead} : partez maintenant (${mins(n.eta)}) ou après ${hhmm(b.departAt)} (${mins(b.eta)}, ${advice.gainMin} min gagnées).`
    : `${lead} : partez maintenant, ${mins(n.eta)} de trajet, arrivée vers ${hhmm(n.arriveAt)}.`
  return { title: `${label.replace(/\s*\?$/, '')} · Clarys`, body, verdict: advice.verdict }
}
