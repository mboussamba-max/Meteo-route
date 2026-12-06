// Clarys — © 2026 IDEAL Consulting. Mode GPS : suivi, guidage vocal, recalcul, détection auto des bouchons.
import { useCallback, useEffect, useRef, useState } from 'react'
import { music } from './music'
import { handleCall, loadContacts, parseCall, pendingCall } from './contacts'
import { askAgent, runActions } from './agent'
import { keepAwake } from './native'
import maplibregl from 'maplibre-gl'
import { api, LEVEL_LABEL, type Jam, type Level, type Place, type Route, type Traffic } from './api'
import { bearing, BUFFER_S, cumulative, detectJam, dist, fmtDist, snap, type Sample } from './nav'
import { reachOf } from './traffic-lines'
import { navIntent, NAV_HELP } from './navIntents'
import { parseQuestion } from './ask'
import { searchPlaces } from './geocode'

type P = [number, number]
type Fix = { pos: P; heading: number | null; speed: number | null; ts: number; accuracy: number }
const DELAY_S: Record<Level, number> = { 1: 180, 2: 480, 3: 900 }
const DRIVING_MS = 6       // ≈ 20 km/h : preuve qu'on roulait vraiment avant de ralentir
const DRIVEN_WITHIN_S = 300 // …dans les 5 minutes précédant le ralentissement
const MIN_ACCURACY_M = 30  // position GPS assez précise
const OFF_ROUTE_M = 50
const REROUTE_EVERY_S = 180

export type NavView = {
  active: boolean; arrived: boolean
  step?: { text: string; icon: string; dist: number }; then?: string
  remaining: number; etaSec: number; speedKmh: number
  jamAhead?: { name: string; level: Level; dist: number }
  follow: boolean; muted: boolean; rerouting: boolean
}
const IDLE: NavView = { active: false, arrived: false, remaining: 0, etaSec: 0, speedKmh: 0, follow: true, muted: false, rerouting: false }

type Opts = { map: React.RefObject<maplibregl.Map | null>; traffic: Traffic | null; to: Place | null; onRoute: (r: Route) => void; onEvent: (msg: string) => void; refreshTraffic: () => void }

export function useNavigation({ map, traffic, to, onRoute, onEvent, refreshTraffic }: Opts) {
  const [view, setView] = useState<NavView>(IDLE)
  const s = useRef({
    route: null as Route | null, line: [] as P[], cum: [] as number[], stepAlong: [] as number[],
    seg: 0, said: new Set<string>(), off: 0, drivingAt: 0, samples: [] as Sample[], lastAuto: null as P | null, lastAutoTs: 0, fastIn: new Map<string, number>(), cleared: new Set<string>(),
    lastFix: null as Fix | null, watch: 0, lastReroute: 0, rerouting: false,
    marker: null as maplibregl.Marker | null, wake: null as WakeLockSentinel | null, follow: true, muted: false, active: false, lastSaid: '', last: null as null | { remaining: number; etaSec: number; speed: number; step?: { text: string; dist: number }; jam?: { name: string; level: Level; dist: number } },
  })
  const trafficRef = useRef(traffic)
  trafficRef.current = traffic

  const say = useCallback((text: string, force = false) => {
    s.current.lastSaid = text
    if ((s.current.muted && !force) || !('speechSynthesis' in window)) return
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'fr-FR'; u.rate = 1.05
    const release = music.duck() // la musique baisse pendant que Clarys parle
    u.onend = u.onerror = () => release()
    speechSynthesis.speak(u)
  }, [])

  const load = useCallback((r: Route) => {
    const st = s.current
    st.route = r; st.line = r.geometry; st.cum = cumulative(r.geometry); st.seg = 0; st.said.clear(); st.off = 0
    st.stepAlong = r.steps.map((x) => snap(x.at, st.line, st.cum, 0).along)
  }, [])

  // Bouchons situés sur l'itinéraire, avec leur position le long du trajet
  const jamsOnRoute = useCallback((): { jam: Jam; along: number }[] => {
    const st = s.current, t = trafficRef.current
    if (!t || !st.line.length) return []
    return t.jams.flatMap((j) => {
      // Tronçon GPS : sur l'itinéraire seulement si le trajet longe vraiment ce tronçon
      if (j.path && j.path.length > 1) {
        const snaps = j.path.map((p) => snap(p, st.line, st.cum, 0)).filter((x) => x.offset <= 30)
        return snaps.length >= Math.ceil(j.path.length / 2) ? [{ jam: j, along: Math.min(...snaps.map((x) => x.along)) }] : []
      }
      const sn = snap([j.lng, j.lat], st.line, st.cum, 0)
      return sn.offset <= reachOf(j) ? [{ jam: j, along: sn.along }] : []
    })
  }, [])

  const reroute = useCallback(async (pos: P, reason: 'off' | 'better'): Promise<'switched' | 'same' | 'error'> => {
    const st = s.current
    if (!to || st.rerouting) return 'error'
    st.rerouting = true; st.lastReroute = Date.now(); setView((v) => ({ ...v, rerouting: true }))
    try {
      const { routes } = await api.routeFrom(pos[0], pos[1], to)
      const best = routes[0]
      if (!best) return 'error'
      const total = st.cum[st.cum.length - 1] ?? 0
      const currentLeft = st.route ? (total - snap(pos, st.line, st.cum, st.seg).along) * (st.route.duration / st.route.distance) : Infinity
      if (reason === 'off' || best.eta < currentLeft - 120) {
        load(best); onRoute(best)
        say(reason === 'off' ? 'Nouvel itinéraire calculé' : `Itinéraire plus rapide trouvé, ${Math.round((currentLeft - best.eta) / 60)} minutes gagnées`)
        return 'switched'
      }
      return 'same'
    } catch { return 'error' /* on garde l'itinéraire actuel */ } finally { st.rerouting = false; setView((v) => ({ ...v, rerouting: false })) }
  }, [to, load, onRoute, say])

  const onFix = useCallback((fix: Fix) => {
    const st = s.current, m = map.current
    if (!st.active || !st.route || !m) return
    const prev = st.lastFix
    const speed = fix.speed ?? (prev ? dist(prev.pos, fix.pos) / Math.max(0.5, (fix.ts - prev.ts) / 1000) : 0)
    st.lastFix = fix

    const sn = snap(fix.pos, st.line, st.cum, st.seg)
    st.seg = sn.seg
    const total = st.cum[st.cum.length - 1]
    const remaining = Math.max(0, total - sn.along)

    // Hors trajet → recalcul
    if (sn.offset > OFF_ROUTE_M) { if (++st.off >= 3) { st.off = 0; reroute(fix.pos, 'off') } } else st.off = 0
    // Recalcul périodique : un meilleur trajet est-il apparu ?
    if (Date.now() - st.lastReroute > REROUTE_EVERY_S * 1000) reroute(fix.pos, 'better')

    // Prochaine manœuvre
    const i = st.stepAlong.findIndex((a, k) => k > 0 && a > sn.along + 8)
    const step = i >= 0 ? st.route.steps[i] : undefined
    const stepDist = i >= 0 ? st.stepAlong[i] - sn.along : remaining
    if (step) {
      if (stepDist < 400 && stepDist > 120 && !st.said.has(`${i}f`)) { st.said.add(`${i}f`); say(`Dans ${fmtDist(stepDist)}, ${step.text.charAt(0).toLowerCase() + step.text.slice(1)}`) }
      if (stepDist <= 60 && !st.said.has(`${i}n`)) { st.said.add(`${i}n`); say(step.text) }
    }

    // Bouchon devant
    const ahead = jamsOnRoute().filter((x) => x.along > sn.along - 30).sort((a, b) => a.along - b.along)
    const next = ahead[0]
    const jamDist = next ? Math.max(0, next.along - sn.along) : Infinity
    if (next && jamDist < 1500 && !st.said.has(`j${next.jam.id}`)) {
      st.said.add(`j${next.jam.id}`)
      say(`Attention, ${LEVEL_LABEL[next.jam.level].toLowerCase()} à ${fmtDist(jamDist)}, ${next.jam.name}`)
    }

    // Détection automatique d'un bouchon (le conducteur devient capteur).
    // Garde-fous contre les fausses alertes : avoir réellement roulé (≥ 20 km/h) dans les 5 min,
    // être sur l'itinéraire avec un GPS précis, ni au départ ni à l'arrivée.
    // Vitesse fournie par la puce GPS, ou calculée seulement si la position est très précise
    // (un téléphone immobile « saute » de quelques mètres : ça ne doit pas compter comme rouler)
    const trustedSpeed = fix.speed ?? (fix.accuracy <= 15 ? speed : 0)
    if (trustedSpeed >= DRIVING_MS) st.drivingAt = fix.ts
    const wasDriving = st.drivingAt > 0 && fix.ts - st.drivingAt < DRIVEN_WITHIN_S * 1000
    const reliable = fix.accuracy <= MIN_ACCURACY_M && sn.offset < 30 && sn.along > 300 && remaining > 300
    st.samples.push({ ts: fix.ts, along: sn.along, point: sn.point, ok: wasDriving && reliable })
    st.samples = st.samples.filter((x) => fix.ts - x.ts <= BUFFER_S * 1000)
    const det = detectJam(st.samples, fix.ts)
    const canReport = !st.lastAuto || dist(st.lastAuto, det?.at ?? fix.pos) > 300 || fix.ts - st.lastAutoTs > 4 * 60000
    if (det && canReport) {
      st.lastAuto = det.at; st.lastAutoTs = fix.ts
      st.samples = st.samples.slice(-1) // repart d'une fenêtre neuve
      api.report(det.at[1], det.at[0], det.level, undefined, { kind: 'gps', path: det.path.length > 1 ? det.path : undefined })
        .then((r) => {
          onEvent(r.merged ? `Bouchon confirmé par votre GPS (${det.kmh} km/h de moyenne)` : `Bouchon détecté et partagé (${det.kmh} km/h de moyenne)`)
          refreshTraffic()
        }).catch(() => {})
    }

    // Levée automatique : on traverse franchement (> 30 km/h, 3 positions de suite, GPS précis) un bouchon signalé
    for (const j of trafficRef.current?.jams ?? []) {
      if (j.source !== 'live' || st.cleared.has(j.id)) continue
      const inside = j.path && j.path.length > 1
        ? Math.min(...j.path.map((p) => dist(p, fix.pos))) < 40
        : dist([j.lng, j.lat], fix.pos) < 80
      const n = inside && trustedSpeed > 8.3 && fix.accuracy <= MIN_ACCURACY_M ? (st.fastIn.get(j.id) ?? 0) + 1 : 0
      st.fastIn.set(j.id, n)
      if (n >= 3) {
        st.cleared.add(j.id)
        api.vote(j.id, 'clear').then(() => { onEvent(`Ça roule à ${j.name} : signalement levé`); refreshTraffic() }).catch(() => {})
      }
    }

    // ETA : temps restant au rythme de l'itinéraire + retards des bouchons devant
    const spm = st.route.duration / st.route.distance
    const etaSec = remaining * spm + ahead.reduce((acc, x) => acc + DELAY_S[x.jam.level], 0)

    // Caméra et véhicule
    const onRoad = sn.offset < 30
    const head = fix.heading != null && speed > 1 ? fix.heading : bearing(st.line[sn.seg], st.line[Math.min(sn.seg + 1, st.line.length - 1)])
    const at: P = onRoad ? sn.point : fix.pos
    st.marker?.setLngLat(at).setRotation(head)
    if (st.follow) m.easeTo({ center: at, bearing: head, pitch: 55, zoom: 16.8, duration: 900, padding: { top: 160, bottom: 40, left: 0, right: 0 } })

    const arrived = remaining < 30
    if (arrived && !st.said.has('arrive')) { st.said.add('arrive'); say('Vous êtes arrivé à destination') }
    const nextIdx = i >= 0 ? st.route.steps.findIndex((_, k) => k > i && st.stepAlong[k] > st.stepAlong[i] + 5) : -1

    st.last = { remaining, etaSec, speed, step: step ? { text: step.text, dist: stepDist } : undefined,
      jam: next && jamDist < 5000 ? { name: next.jam.name, level: next.jam.level, dist: jamDist } : undefined }
    setView((v) => ({
      ...v, arrived, remaining, etaSec, speedKmh: Math.round(speed * 3.6),
      step: step ? { text: step.text, icon: step.icon, dist: stepDist } : { text: 'Arrivée', icon: 'arrive', dist: remaining },
      then: nextIdx > 0 && st.stepAlong[nextIdx] - (st.stepAlong[i] ?? 0) < 150 ? st.route!.steps[nextIdx].text : undefined,
      jamAhead: next && jamDist < 3000 ? { name: next.jam.name, level: next.jam.level, dist: jamDist } : undefined,
    }))
  }, [map, reroute, say, jamsOnRoute, onEvent, refreshTraffic])

  const stop = useCallback(() => {
    const st = s.current
    st.active = false
    if (st.watch) navigator.geolocation.clearWatch(st.watch)
    st.watch = 0
    st.marker?.remove(); st.marker = null
    st.wake?.release().catch(() => {}); st.wake = null; keepAwake(false)
    if ('speechSynthesis' in window) speechSynthesis.cancel()
    map.current?.easeTo({ pitch: 0, bearing: 0, zoom: 13, duration: 800 })
    setView(IDLE)
  }, [map])

  const start = useCallback(async (route: Route) => {
    const st = s.current, m = map.current
    if (!m) return
    stop()
    load(route)
    Object.assign(st, { active: true, follow: true, lastFix: null, drivingAt: 0, samples: [], lastAuto: null, lastAutoTs: 0, lastReroute: Date.now() })
    st.cleared.clear(); st.fastIn.clear()
    const el = document.createElement('div')
    el.className = 'car'
    el.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#1d4ed8" stroke="#fff" stroke-width="3"/><path d="M20 8 L29 29 L20 24 L11 29 Z" fill="#fff"/></svg>'
    st.marker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(route.geometry[0]).addTo(m)
    keepAwake(true)
    try { st.wake = await navigator.wakeLock?.request('screen') } catch { /* écran : non bloquant */ }
    setView({ ...IDLE, active: true, muted: st.muted })
    say(route.steps[0]?.text ?? 'C’est parti')

    if (!navigator.geolocation) { onEvent('GPS indisponible sur cet appareil'); return }
    st.watch = navigator.geolocation.watchPosition(
      (p) => onFix({ pos: [p.coords.longitude, p.coords.latitude], heading: p.coords.heading, speed: p.coords.speed, ts: p.timestamp, accuracy: p.coords.accuracy }),
      (e) => onEvent(e.code === 1 ? 'Autorisez la localisation pour le guidage GPS' : 'Signal GPS faible…'),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 })
  }, [map, stop, load, say, onFix, onEvent])

  // Le conducteur déplace la carte → on arrête de suivre jusqu'à « Recentrer »
  useEffect(() => {
    const m = map.current
    if (!m) return
    const off = () => { if (s.current.active) { s.current.follow = false; setView((v) => ({ ...v, follow: false })) } }
    m.on('dragstart', off)
    return () => { m.off('dragstart', off) }
  }, [map, view.active])

  const recenter = () => { s.current.follow = true; setView((v) => ({ ...v, follow: true })); if (s.current.lastFix) onFix(s.current.lastFix) }
  const toggleMute = () => { s.current.muted = !s.current.muted; if (s.current.muted) speechSynthesis?.cancel(); setView((v) => ({ ...v, muted: s.current.muted })) }

  useEffect(() => () => stop(), [stop])
  // ===== Conversation vocale avec le GPS =====
  // Questions de conduite : réponse locale immédiate. Autres questions : l'assistant. Réponse toujours parlée.
  const talk = useCallback(async (text: string): Promise<string> => {
    const st = s.current, L = st.last, pos = st.lastFix?.pos
    const hhmm = (sec: number) => new Date(Date.now() + sec * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    const mins = (sec: number) => { const m = Math.max(1, Math.round(sec / 60)); return m < 60 ? `${m} minute${m > 1 ? 's' : ''}` : `${Math.floor(m / 60)} heure${m >= 120 ? 's' : ''} ${m % 60 ? String(m % 60).padStart(2, '0') : ''}`.trim() }
    const reply = (answer: string, opts: { force?: boolean } = {}) => { say(answer, opts.force ?? true); return answer }
    const noFix = 'Je cherche encore votre position GPS. Redemandez-moi dans un instant.'
    // « Clarys, appelle Maman », « …sur WhatsApp », « préviens Paul que j'arrive »
    const callReq = parseCall(text)
    if (callReq) {
      const eta = L ? { arriveAt: hhmm(L.etaSec), minutes: Math.max(1, Math.round(L.etaSec / 60)), dest: to?.name } : null
      const r = handleCall(callReq, loadContacts(), eta)
      pendingCall.set(r.action)
      return reply(r.text)
    }
    switch (navIntent(text)) {
      case 'time': return reply(L ? `Il vous reste environ ${mins(L.etaSec)}. Arrivée prévue vers ${hhmm(L.etaSec)}.` : noFix)
      case 'distance': return reply(L ? `Il reste ${fmtDist(L.remaining)} jusqu’à destination.` : noFix)
      case 'next': return reply(!L ? noFix : L.step ? `Dans ${fmtDist(L.step.dist)}, ${L.step.text.charAt(0).toLowerCase() + L.step.text.slice(1)}.` : 'Continuez tout droit jusqu’à destination.')
      case 'speed': return reply(L ? `Vous roulez à ${Math.round(L.speed * 3.6)} kilomètres heure.` : noFix)
      case 'jams': return reply(!L ? noFix : L.jam
        ? `Oui : ${LEVEL_LABEL[L.jam.level].toLowerCase()} à ${L.jam.name}, dans ${fmtDist(L.jam.dist)}. Dites « trouve un trajet plus rapide » si vous voulez l’éviter.`
        : 'Aucun bouchon connu sur la suite de votre trajet.')
      case 'better': {
        if (!pos) return reply(noFix)
        say('Je cherche un trajet plus rapide…', true)
        const r = await reroute(pos, 'better')
        return reply(r === 'switched' ? `C’est fait : je vous ai mis sur un trajet plus rapide.` : r === 'same' ? 'Votre trajet actuel reste le plus rapide.' : 'Je n’ai pas pu recalculer pour le moment.')
      }
      case 'report': {
        if (!pos) return reply(noFix)
        try { await api.report(pos[1], pos[0], 2); refreshTraffic(); return reply('C’est noté : bouchon signalé ici. Merci, les autres conducteurs sont prévenus.') }
        catch (e) { return reply((e as Error).message) }
      }
      case 'clear': {
        const j = pos && (trafficRef.current?.jams ?? []).find((x) => x.source === 'live' && dist([x.lng, x.lat], pos) < 250)
        if (!j) return reply('Aucun bouchon n’est signalé ici.')
        try { await api.vote(j.id, 'clear'); refreshTraffic(); return reply(`Merci, j’ai indiqué que ça roule à ${j.name}.`) } catch { return reply('Je n’ai pas pu le transmettre.') }
      }
      case 'mute': { const a = reply('D’accord, je ne parle plus que si vous me posez une question.'); st.muted = true; setView((v) => ({ ...v, muted: true })); return a }
      case 'unmute': st.muted = false; setView((v) => ({ ...v, muted: false })); return reply('C’est reparti, je vous guide à nouveau à voix haute.')
      case 'repeat': return reply(st.lastSaid || 'Je n’ai encore rien dit.')
      case 'stop': { const a = reply('Guidage arrêté. Bonne route.'); setTimeout(() => stop(), 1500); return a }
      case 'help': return reply(NAV_HELP)
      default: {
        // Clarys agent : radio, nouvelle destination, station la plus proche, appel… pendant le guidage
        const agent = await askAgent(text)
        if (agent) {
          const done = await runActions(agent.actions)
          if (done.call) pendingCall.set(done.call)
          return reply([agent.reply, ...done.notes].filter(Boolean).join(' ') || 'C’est fait.')
        }
        // Agent indisponible : ancien assistant, depuis la position actuelle
        const { placeText } = parseQuestion(text)
        try {
          const place = placeText ? (await searchPlaces(placeText))[0] : to
          if (!place) return reply('Je n’ai pas compris de quel endroit vous parlez. Dites par exemple : la situation à Owendo.')
          const res = await fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ question: text, place, from: pos ? { lat: pos[1], lng: pos[0] } : null, wantsTiming: false, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
          const data = await res.json()
          return reply(res.ok ? data.answer : data.error ?? 'Je n’ai pas pu analyser pour le moment.')
        } catch { return reply('Connexion impossible pour le moment.') }
      }
    }
  }, [say, reroute, refreshTraffic, stop, to])

  const setMuted = useCallback((m: boolean) => { s.current.muted = m; if (m) speechSynthesis?.cancel(); setView((v) => ({ ...v, muted: m })) }, [])
  const position = useCallback(() => s.current.lastFix?.pos ?? null, [])
  const remaining = useCallback(() => s.current.last?.etaSec ?? null, [])
  return { view, start, stop, recenter, toggleMute, setMuted, position, remaining, talk }
}
