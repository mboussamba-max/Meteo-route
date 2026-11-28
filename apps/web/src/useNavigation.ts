// Météo-Route — © 2026 IDEAL Consulting. Mode GPS : suivi, guidage vocal, recalcul, détection auto des bouchons.
import { useCallback, useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { api, LEVEL_LABEL, type Jam, type Level, type Place, type Route, type Traffic } from './api'
import { bearing, cumulative, dist, fmtDist, pointAt, snap } from './nav'
import { JAM_REACH } from './traffic-lines'

type P = [number, number]
type Fix = { pos: P; heading: number | null; speed: number | null; ts: number }
const DELAY_S: Record<Level, number> = { 1: 180, 2: 480, 3: 900 }
const SLOW_MS = 2.5        // en dessous (≈ 9 km/h) on considère qu'on est bloqué
const SLOW_FOR_S = 90      // pendant au moins 90 s → bouchon détecté
const OFF_ROUTE_M = 50
const REROUTE_EVERY_S = 180

export type NavView = {
  active: boolean; simulated: boolean; arrived: boolean
  step?: { text: string; icon: string; dist: number }; then?: string
  remaining: number; etaSec: number; speedKmh: number
  jamAhead?: { name: string; level: Level; dist: number }
  follow: boolean; muted: boolean; rerouting: boolean
}
const IDLE: NavView = { active: false, simulated: false, arrived: false, remaining: 0, etaSec: 0, speedKmh: 0, follow: true, muted: false, rerouting: false }

type Opts = { map: React.RefObject<maplibregl.Map | null>; traffic: Traffic | null; to: Place | null; onRoute: (r: Route) => void; onEvent: (msg: string) => void; refreshTraffic: () => void }

export function useNavigation({ map, traffic, to, onRoute, onEvent, refreshTraffic }: Opts) {
  const [view, setView] = useState<NavView>(IDLE)
  const s = useRef({
    route: null as Route | null, line: [] as P[], cum: [] as number[], stepAlong: [] as number[],
    seg: 0, said: new Set<string>(), off: 0, slowSince: 0, slowMin: 99, lastAuto: null as P | null, cleared: new Set<string>(),
    lastFix: null as Fix | null, watch: 0, sim: 0, simAlong: 0, simTs: 0, lastReroute: 0, rerouting: false,
    marker: null as maplibregl.Marker | null, wake: null as WakeLockSentinel | null, follow: true, muted: false, active: false, simulated: false,
  })
  const trafficRef = useRef(traffic)
  trafficRef.current = traffic

  const say = useCallback((text: string) => {
    if (s.current.muted || !('speechSynthesis' in window)) return
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'fr-FR'; u.rate = 1.05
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
      const sn = snap([j.lng, j.lat], st.line, st.cum, 0)
      return sn.offset <= JAM_REACH[j.level] ? [{ jam: j, along: sn.along }] : []
    })
  }, [])

  const reroute = useCallback(async (pos: P, reason: 'off' | 'better') => {
    const st = s.current
    if (!to || st.rerouting) return
    st.rerouting = true; st.lastReroute = Date.now(); setView((v) => ({ ...v, rerouting: true }))
    try {
      const { routes } = await api.routeFrom(pos[0], pos[1], to)
      const best = routes[0]
      if (!best) return
      const total = st.cum[st.cum.length - 1] ?? 0
      const currentLeft = st.route ? (total - snap(pos, st.line, st.cum, st.seg).along) * (st.route.duration / st.route.distance) : Infinity
      if (reason === 'off' || best.eta < currentLeft - 120) {
        load(best); onRoute(best)
        say(reason === 'off' ? 'Nouvel itinéraire calculé' : `Itinéraire plus rapide trouvé, ${Math.round((currentLeft - best.eta) / 60)} minutes gagnées`)
      }
    } catch { /* on garde l'itinéraire actuel */ } finally { st.rerouting = false; setView((v) => ({ ...v, rerouting: false })) }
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
    if (sn.offset > OFF_ROUTE_M) { if (++st.off >= 3 && !st.simulated) { st.off = 0; reroute(fix.pos, 'off') } } else st.off = 0
    // Recalcul périodique : un meilleur trajet est-il apparu ?
    if (!st.simulated && Date.now() - st.lastReroute > REROUTE_EVERY_S * 1000) reroute(fix.pos, 'better')

    // Prochaine manœuvre
    const i = st.stepAlong.findIndex((a, k) => k > 0 && a > sn.along + 8)
    const step = i >= 0 ? st.route.steps[i] : undefined
    const stepDist = i >= 0 ? st.stepAlong[i] - sn.along : remaining
    if (step) {
      if (stepDist < 400 && stepDist > 120 && !st.said.has(`${i}f`)) { st.said.add(`${i}f`); say(`Dans ${fmtDist(stepDist)}, ${step.text}`) }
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

    // Détection automatique d'un bouchon (le conducteur devient capteur)
    if (speed < SLOW_MS && remaining > 300) {
      st.slowSince ||= fix.ts; st.slowMin = Math.min(st.slowMin, speed)
      const farFromLast = !st.lastAuto || dist(st.lastAuto, fix.pos) > 500
      if (fix.ts - st.slowSince > SLOW_FOR_S * 1000 && farFromLast) {
        const level: Level = st.slowMin < 1 ? 3 : 2
        st.lastAuto = fix.pos; st.slowSince = 0; st.slowMin = 99
        if (st.simulated) onEvent(`Bouchon détecté automatiquement (simulation, non envoyé)`)
        else api.report(fix.pos[1], fix.pos[0], level, 'Détection automatique GPS')
          .then(() => { onEvent('Bouchon détecté et partagé automatiquement'); refreshTraffic() }).catch(() => {})
      }
    } else { st.slowSince = 0; st.slowMin = 99 }

    // Levée automatique : on traverse vite un bouchon signalé
    if (speed > 8) for (const j of trafficRef.current?.jams ?? []) {
      if (j.source === 'live' && !st.cleared.has(j.id) && dist([j.lng, j.lat], fix.pos) < 120) {
        st.cleared.add(j.id)
        if (st.simulated) onEvent(`Ça roule à ${j.name} (simulation, non envoyé)`)
        else api.vote(j.id, 'clear').then(() => { onEvent(`Ça roule à ${j.name} : signalement levé`); refreshTraffic() }).catch(() => {})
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
    if (st.follow) m.easeTo({ center: at, bearing: head, pitch: 55, zoom: 16.8, duration: st.simulated ? 250 : 900, padding: { top: 160, bottom: 40, left: 0, right: 0 } })

    const arrived = remaining < 30
    if (arrived && !st.said.has('arrive')) { st.said.add('arrive'); say('Vous êtes arrivé à destination') }
    const nextIdx = i >= 0 ? st.route.steps.findIndex((_, k) => k > i && st.stepAlong[k] > st.stepAlong[i] + 5) : -1

    setView((v) => ({
      ...v, arrived, remaining, etaSec, speedKmh: Math.round(speed * 3.6),
      step: step ? { text: step.text, icon: step.icon, dist: stepDist } : { text: 'Arrivée', icon: 'arrive', dist: remaining },
      then: nextIdx > 0 && st.stepAlong[nextIdx] - (st.stepAlong[i] ?? 0) < 150 ? st.route!.steps[nextIdx].text : undefined,
      jamAhead: next && jamDist < 3000 ? { name: next.jam.name, level: next.jam.level, dist: jamDist } : undefined,
    }))
    if (arrived && st.simulated) window.clearInterval(st.sim)
  }, [map, reroute, say, jamsOnRoute, onEvent, refreshTraffic])

  const stop = useCallback(() => {
    const st = s.current
    st.active = false
    if (st.watch) navigator.geolocation.clearWatch(st.watch)
    window.clearInterval(st.sim)
    st.watch = 0; st.sim = 0
    st.marker?.remove(); st.marker = null
    st.wake?.release().catch(() => {}); st.wake = null
    if ('speechSynthesis' in window) speechSynthesis.cancel()
    map.current?.easeTo({ pitch: 0, bearing: 0, zoom: 13, duration: 800 })
    setView(IDLE)
  }, [map])

  const start = useCallback(async (route: Route, simulate = false) => {
    const st = s.current, m = map.current
    if (!m) return
    stop()
    load(route)
    Object.assign(st, { active: true, simulated: simulate, follow: true, lastFix: null, slowSince: 0, lastAuto: null, lastReroute: Date.now() })
    st.cleared.clear()
    const el = document.createElement('div')
    el.className = 'car'
    el.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#1d4ed8" stroke="#fff" stroke-width="3"/><path d="M20 8 L29 29 L20 24 L11 29 Z" fill="#fff"/></svg>'
    st.marker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(route.geometry[0]).addTo(m)
    try { st.wake = await navigator.wakeLock?.request('screen') } catch { /* écran : non bloquant */ }
    setView({ ...IDLE, active: true, simulated: simulate, muted: st.muted })
    say(route.steps[0]?.text ?? 'C’est parti')

    if (simulate) {
      // Démo : conduite le long du trajet (×4), au pas dans les bouchons
      st.simAlong = 0; st.simTs = Date.now()
      st.sim = window.setInterval(() => {
        const inJam = jamsOnRoute().some((x) => x.jam.level >= 2 && Math.abs(x.along - st.simAlong) < 150)
        const v = inJam ? 0.8 : 13
        st.simAlong += v; st.simTs += 1000
        const { point, heading } = pointAt(st.line, st.cum, st.simAlong)
        onFix({ pos: point, heading, speed: v, ts: st.simTs })
      }, 250)
    } else {
      if (!navigator.geolocation) { onEvent('GPS indisponible sur cet appareil'); return }
      st.watch = navigator.geolocation.watchPosition(
        (p) => onFix({ pos: [p.coords.longitude, p.coords.latitude], heading: p.coords.heading, speed: p.coords.speed, ts: p.timestamp }),
        (e) => onEvent(e.code === 1 ? 'Autorisez la localisation pour le guidage GPS' : 'Signal GPS faible…'),
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 })
    }
  }, [map, stop, load, say, onFix, jamsOnRoute, onEvent])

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
  return { view, start, stop, recenter, toggleMute }
}
