// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Clarys « agent » : le modèle de langue comprend la demande, choisit des outils et agit.
// - Outils SERVEUR (exécutés ici) : chercher un lieu, calculer un itinéraire, conseiller l'heure de départ,
//   état d'une zone, lieu utile le plus proche.
// - Actions TÉLÉPHONE (renvoyées à l'appli) : afficher un trajet, démarrer/arrêter le GPS, lancer une radio,
//   couper la musique, appeler, prévenir de son arrivée, afficher des lieux, signaler un bouchon, voix.
// Aucun chiffre n'est inventé : le modèle doit s'appuyer sur les résultats des outils.
import { allHotspots } from './hotspots.js'
import { inCoverage } from './africa.js'
import { bestRoutes } from './router.js'
import { zoneStatus, departureAdvice } from './assistant.js'
import { currentJams } from './traffic.js'
import { poisMerged, CATEGORIES } from './poi.js'
import { ttSearch } from './tomtom.js'

const LLM_URL = process.env.LLM_BASE_URL
const LLM_KEY = process.env.LLM_API_KEY
const LLM_MODEL = process.env.AGENT_MODEL ?? process.env.LLM_MODEL ?? 'auto'
const LLM_EFFORT = process.env.LLM_REASONING_EFFORT ?? (LLM_URL?.includes('googleapis.com') ? 'low' : undefined)
export const agentReady = () => Boolean(LLM_URL)

const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } })
const placeArg = { type: 'object', description: 'Lieu retourné par chercher_lieu (nom, lat, lng)', properties: { name: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' } }, required: ['name', 'lat', 'lng'] }

export const SERVER_TOOLS = {
  chercher_lieu: fn('chercher_lieu', 'Trouve un lieu (quartier, rue, commerce, ville) en Afrique ou en France et renvoie ses coordonnées. À appeler avant tout itinéraire vers un lieu nommé.', { nom: { type: 'string' } }, ['nom']),
  itineraire: fn('itineraire', 'Calcule les meilleurs itinéraires depuis la position de l’utilisateur (ou un départ donné) en tenant compte des bouchons. Renvoie durée, distance et points chauds traversés.', { destination: placeArg, depart: { ...placeArg, description: 'Optionnel : départ si différent de la position actuelle' } }, ['destination']),
  conseil_depart: fn('conseil_depart', 'Dit s’il vaut mieux partir maintenant ou plus tard (prévision sur 2 h) pour aller à une destination.', { destination: placeArg }, ['destination']),
  etat_zone: fn('etat_zone', 'Situation du trafic dans une zone (bouchons, tendance).', { lieu: placeArg }, ['lieu']),
  lieu_proche: fn('lieu_proche', 'Trouve les lieux utiles les plus proches de l’utilisateur : station-service (fuel), supermarché (market), hôtel (hotel), banque (bank), GAB (atm).', { categorie: { type: 'string', enum: Object.keys(CATEGORIES) } }, ['categorie']),
}
export const PHONE_ACTIONS = {
  afficher_itineraire: fn('afficher_itineraire', 'Affiche sur la carte le trajet vers une destination (lieu obtenu par chercher_lieu ou lieu_proche).', { destination: placeArg }, ['destination']),
  demarrer_gps: fn('demarrer_gps', 'Démarre le guidage GPS sur le trajet affiché (après afficher_itineraire si besoin).'),
  arreter_gps: fn('arreter_gps', 'Arrête le guidage GPS.'),
  lancer_radio: fn('lancer_radio', 'Lance une radio en direct dans Clarys (ex. « Top FM », « Urban FM », « Hit Radio Gabon », « NRJ 241 »).', { nom: { type: 'string' } }, ['nom']),
  arreter_musique: fn('arreter_musique', 'Arrête la radio ou la musique.'),
  appeler: fn('appeler', 'Prépare un appel vers un contact du téléphone (par son nom) ou un numéro.', { contact: { type: 'string' }, canal: { type: 'string', enum: ['telephone', 'whatsapp'] } }, ['contact']),
  prevenir_arrivee: fn('prevenir_arrivee', 'Prépare un message WhatsApp avec l’heure d’arrivée pour un contact (pendant un guidage).', { contact: { type: 'string' } }, ['contact']),
  afficher_lieux: fn('afficher_lieux', 'Affiche sur la carte des catégories de lieux utiles.', { categories: { type: 'array', items: { type: 'string', enum: Object.keys(CATEGORIES) } } }, ['categories']),
  signaler_bouchon: fn('signaler_bouchon', 'Signale un bouchon à la position actuelle (1 dense, 2 bouché, 3 bloqué).', { niveau: { type: 'integer', enum: [1, 2, 3] } }, ['niveau']),
  voix: fn('voix', 'Active ou coupe les annonces vocales du GPS.', { active: { type: 'boolean' } }, ['active']),
}

// ── Outils serveur ───────────────────────────────────────────────────────────
const norm = (s) => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
const validPlace = (p) => p && Number.isFinite(+p.lat) && Number.isFinite(+p.lng) && inCoverage(+p.lng, +p.lat)
const mins = (s) => Math.max(1, Math.round(s / 60))
const okTz = (tz) => { try { new Intl.DateTimeFormat('fr-FR', { timeZone: tz }); return tz } catch { return 'Africa/Libreville' } }
const hhmm = (iso, tz) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: okTz(tz ?? 'Africa/Libreville') })

export async function findPlace(q, near, fetcher = fetch) {
  const n = norm(q)
  const local = allHotspots().filter((h) => norm(h.name).includes(n)).map(({ name, lat, lng }) => ({ name, lat, lng, detail: 'repère Clarys' }))
  const bias = near && validPlace(near) ? near : { lat: 0.4162, lng: 9.4673 } // Libreville par défaut
  const out = [...local]
  const UA = { 'User-Agent': 'Clarys/1.0 (IDEAL Consulting; +https://meteo-route.onrender.com)', 'Accept-Language': 'fr' }
  // 1) Photon (tolère les fautes) ; s'il échoue ou ne trouve rien dans la zone, relais ci-dessous
  try {
    const r = await fetcher(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=fr&lat=${bias.lat}&lon=${bias.lng}`, { headers: UA, signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw new Error(`Photon HTTP ${r.status}`)
    for (const f of (await r.json()).features ?? []) {
      const [lng, lat] = f.geometry.coordinates, p = f.properties ?? {}
      if (!inCoverage(lng, lat)) continue
      const detail = [p.street, p.district ?? p.locality, p.city, p.country].filter(Boolean).join(', ')
      out.push({ name: p.name ?? p.street ?? q, lat: +lat.toFixed(6), lng: +lng.toFixed(6), detail })
    }
  } catch (e) { console.warn('[agent] recherche Photon :', e.message) }
  // 2) TomTom (très bon en France), 3) Nominatim
  if (out.length === local.length) {
    try { for (const p of await ttSearch(q, bias, { fetcher })) if (inCoverage(p.lng, p.lat)) out.push(p) } catch (e) { console.warn('[agent] recherche TomTom :', e.message) }
  }
  if (out.length === local.length) {
    try {
      const vb = `${bias.lng - 1},${bias.lat + 1},${bias.lng + 1},${bias.lat - 1}`
      const r = await fetcher(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=6&viewbox=${vb}&bounded=0`, { headers: UA, signal: AbortSignal.timeout(8000) })
      if (!r.ok) throw new Error(`Nominatim HTTP ${r.status}`)
      for (const d of await r.json()) {
        const lat = +d.lat, lng = +d.lon
        if (!inCoverage(lng, lat)) continue
        const parts = String(d.display_name ?? '').split(',').map((x) => x.trim())
        out.push({ name: d.name || parts[0] || q, lat: +lat.toFixed(6), lng: +lng.toFixed(6), detail: parts.slice(1, 4).join(', ') })
      }
    } catch (e) { console.warn('[agent] recherche Nominatim :', e.message) }
  }
  // Le plus proche de l'utilisateur d'abord, à pertinence égale
  const d = (p) => Math.hypot(p.lat - bias.lat, p.lng - bias.lng)
  // Repères Clarys d'abord, puis l'ordre de pertinence du moteur (la distance ne départage que les repères locaux)
  const rank = (p, i) => (i < local.length ? 0 : 2) - Number(norm(p.name).startsWith(n))
  return out.map((p, i) => ({ p, i, k: rank(p, i) })).sort((a, b) => a.k - b.k || (a.i < local.length && b.i < local.length ? d(a.p) - d(b.p) : a.i - b.i)).map(({ p }) => p).slice(0, 4)
}

async function runServerTool(name, args, ctx, deps) {
  const here = ctx.position && validPlace(ctx.position) ? ctx.position : null
  switch (name) {
    case 'chercher_lieu': {
      const res = await findPlace(String(args.nom ?? '').slice(0, 80), here, deps.fetcher)
      return res.length ? { lieux: res } : { erreur: 'Lieu introuvable en Afrique ou en France. Demandez un quartier ou un repère plus précis.' }
    }
    case 'itineraire': {
      const from = validPlace(args.depart) ? args.depart : here
      if (!from) return { erreur: 'Position de l’utilisateur inconnue : il doit activer sa position ou donner un point de départ.' }
      if (!validPlace(args.destination)) return { erreur: 'Destination invalide : utilisez chercher_lieu d’abord.' }
      const routes = await deps.bestRoutes([+from.lng, +from.lat], [+args.destination.lng, +args.destination.lat], currentJams(deps.reports()))
      return { destination: args.destination.name, itineraires: routes.slice(0, 3).map((r, i) => ({
        option: i + 1, duree_min: mins(r.eta), distance_km: +(r.distance / 1000).toFixed(1), retard_bouchons_min: Math.round((r.delay ?? 0) / 60),
        points_chauds: r.crossed.map((c) => c.name), trafic_reel_tomtom: r.provider === 'tomtom' })) }
    }
    case 'conseil_depart': {
      if (!here) return { erreur: 'Position de l’utilisateur inconnue.' }
      if (!validPlace(args.destination)) return { erreur: 'Destination invalide : utilisez chercher_lieu d’abord.' }
      const a = await deps.departureAdvice(deps.reports(), here, args.destination)
      return { verdict: a.verdict, maintenant: { duree_min: mins(a.now.eta), arrivee: hhmm(a.now.arriveAt, ctx.tz) },
        meilleur: { depart: hhmm(a.best.departAt, ctx.tz), duree_min: mins(a.best.eta), arrivee: hhmm(a.best.arriveAt, ctx.tz) }, gain_min: a.gainMin }
    }
    case 'etat_zone': {
      if (!validPlace(args.lieu)) return { erreur: 'Lieu invalide.' }
      const z = zoneStatus(deps.reports(), args.lieu)
      return { lieu: args.lieu.name, etat: z.state, tendance: z.trend, bouchons: z.jams?.map?.((j) => ({ nom: j.name, niveau: j.level, source: j.source })) ?? z.jams }
    }
    case 'lieu_proche': {
      if (!here) return { erreur: 'Position de l’utilisateur inconnue.' }
      const dd = 0.03
      const { items } = await deps.pois([here.lng - dd, here.lat - dd, here.lng + dd, here.lat + dd])
      const cat = args.categorie
      const list = items.filter((p) => p.cat === cat || (cat === 'atm' && p.cat === 'bank' && p.atm))
        .map((p) => ({ name: p.name, lat: p.lat, lng: p.lng, distance_m: Math.round(Math.hypot(p.lat - here.lat, (p.lng - here.lng) * Math.cos(here.lat * Math.PI / 180)) * 111320) }))
        .sort((a, b) => a.distance_m - b.distance_m).slice(0, 3)
      return list.length ? { categorie: CATEGORIES[cat], lieux: list } : { erreur: `Aucun lieu « ${CATEGORIES[cat]} » connu à moins de 3 km.` }
    }
  }
  return { erreur: 'Outil inconnu' }
}

// ── Boucle agent ─────────────────────────────────────────────────────────────
function systemPrompt(ctx) {
  const now = new Date().toLocaleString('fr-FR', { timeZone: okTz(ctx.tz ?? 'Africa/Libreville'), weekday: 'long', hour: '2-digit', minute: '2-digit' })
  return `Tu es Clarys, l’assistante de conduite et de trafic de l’application Clarys (IDEAL Consulting), à Libreville, en Afrique et en France (pour les Gabonais de l’étranger).
Tu AGIS avec tes outils au lieu de décrire ce que l’utilisateur pourrait faire :
- « je veux aller à X », « meilleur itinéraire pour X » : chercher_lieu → itineraire → afficher_itineraire. Si l’utilisateur dit « on y va », « lance le GPS », ou s’il conduit déjà : demarrer_gps aussi.
- « lance Top FM » / « mets la radio » : lancer_radio. « coupe la musique » : arreter_musique.
- « appelle Maman », « appelle Paul sur WhatsApp » : appeler. « préviens Paul que j’arrive » : prevenir_arrivee.
- « station la plus proche », « un GAB » : lieu_proche, puis afficher_itineraire vers le premier si l’utilisateur veut y aller.
- « quand partir », « maintenant ou plus tard » : chercher_lieu → conseil_depart.
- « ça bouche à X ? » : chercher_lieu → etat_zone.
Si plusieurs lieux correspondent et que le contexte ne permet pas de choisir, prends le plus proche et dis lequel.
Si aucun lieu trouvé ne correspond vraiment à la demande (autre nom, autre ville), ne l’utilise pas : dis que tu ne l’as pas trouvé et demande une précision. N’annonce JAMAIS une action (trajet affiché, GPS lancé, radio lancée, appel) que tu n’as pas réellement exécutée avec l’outil correspondant.
Règles de réponse : français, vouvoiement, ton courtois et professionnel, 1 à 3 phrases courtes (la réponse est lue à voix haute en voiture), sans salutation ni point d’exclamation, sans liste ni markdown. N’invente JAMAIS une durée, une distance, une heure ou un bouchon : utilise seulement les résultats des outils. Si un outil renvoie une erreur, dis-le simplement et propose la suite.
Contexte : nous sommes ${now} (heure locale de l’utilisateur, fuseau ${okTz(ctx.tz ?? 'Africa/Libreville')}). État de l’application : ${JSON.stringify({ position_connue: Boolean(ctx.position), guidage_en_cours: Boolean(ctx.navigating), destination_actuelle: ctx.to?.name ?? null, arrivee_prevue: ctx.eta ?? null, radio_en_cours: ctx.radio ?? null })}`
}

async function chat(messages, tools) {
  const call = async (effort) => {
    const res = await fetch(`${LLM_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(LLM_KEY ? { authorization: `Bearer ${LLM_KEY}` } : {}) },
      signal: AbortSignal.timeout(Number(process.env.LLM_TIMEOUT_MS ?? 25000)),
      body: JSON.stringify({ model: LLM_MODEL, temperature: 0.2, max_tokens: 1500, messages, tools, tool_choice: 'auto', ...(effort ? { reasoning_effort: effort } : {}) }),
    })
    return { res, body: res.ok ? await res.json() : await res.text() }
  }
  let { res, body } = await call(LLM_EFFORT)
  if (!res.ok && res.status === 400 && LLM_EFFORT && /think|reasoning/i.test(String(body))) ({ res, body } = await call(undefined))
  // Modèle surchargé (503/429) : une seconde tentative après une courte pause
  if (!res.ok && (res.status === 503 || res.status === 429)) { await new Promise((r) => setTimeout(r, 1200)); ({ res, body } = await call(LLM_EFFORT)) }
  if (!res.ok) throw new Error(`modèle de langue HTTP ${res.status} ${String(body).slice(0, 200)}`)
  return body.choices?.[0]?.message ?? {}
}

/**
 * history : [{ role: 'user'|'assistant', content }] (les derniers échanges), ctx : état de l'appli.
 * Renvoie { reply, actions: [{ name, args }], steps }.
 */
export async function runAgent(history, ctx, deps) {
  const llm = deps.chat ?? chat
  const tools = [...Object.values(SERVER_TOOLS), ...Object.values(PHONE_ACTIONS)]
  const messages = [{ role: 'system', content: systemPrompt(ctx) }, ...history.slice(-8).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content ?? '').slice(0, 600) }))]
  const actions = [], steps = []
  for (let turn = 0; turn < 6; turn++) {
    const msg = await llm(messages, tools)
    const calls = msg.tool_calls ?? []
    if (!calls.length) return { reply: String(msg.content ?? '').trim(), actions, steps }
    messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: calls })
    for (const tc of calls) {
      const name = tc.function?.name
      let args = {}
      try { args = JSON.parse(tc.function?.arguments || '{}') } catch { /* arguments illisibles */ }
      let result
      if (SERVER_TOOLS[name]) {
        try { result = await runServerTool(name, args, ctx, deps) } catch (e) { result = { erreur: String(e.message ?? e).slice(0, 160) } }
      } else if (PHONE_ACTIONS[name]) {
        actions.push({ name, args }); result = { statut: 'action envoyée au téléphone de l’utilisateur' }
      } else result = { erreur: 'outil inconnu' }
      steps.push({ outil: name, args, resultat: result })
      messages.push({ role: 'tool', tool_call_id: tc.id, name, content: JSON.stringify(result).slice(0, 4000) })
    }
  }
  return { reply: 'Je n’ai pas réussi à terminer cette demande. Pouvez-vous la reformuler plus simplement ?', actions, steps }
}

export const defaultDeps = (reports) => ({ reports, bestRoutes, departureAdvice: (r, f, t) => departureAdvice(r, f, t), pois: (b) => poisMerged(b) })
