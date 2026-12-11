// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
import { useCallback, useEffect, useRef, useState } from 'react'
import { MusicBar, MusicPanel } from './Music'
import { music } from './music'
import { ev } from './telemetry'
import { POI_CATS, POI_MIN_ZOOM, loadPoiPrefs, poiGeo, savePoiPrefs, type Poi, type PoiCat } from './pois'
import { ContactsPanel, PhoneIcon } from './Contacts'
import { forgetTrips, loadTrips, plans as alertPlans, recordTrip, suggest, type AlertPlan, type Suggestion } from './habits'
import { alertSupport, alertsWanted, checkNow, disableAlerts, enableAlerts, registerWorker, syncAlerts, testAlert } from './alerts'
import maplibregl from 'maplibre-gl'
import type { GeoJSONSource, MapLayerMouseEvent, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { api, fmtKm, fmtMin, LEVEL_COLOR, LEVEL_LABEL, type Jam, type Level, type Place, type Route, type Traffic } from './api'
import { PlaceInput } from './PlaceInput'
import { reverseName, setSearchCenter } from './geocode'
import { ZONES, inCoverage } from './africa'
import { roadTraffic, routeTraffic } from './traffic-lines'
import { useNavigation } from './useNavigation'
import { NavHUD } from './NavHUD'
import { Assistant } from './Assistant'
import { bridge } from './agent'
import { LocationGate, type LocState } from './LocationGate'

const LIBREVILLE: [number, number] = [9.4673, 0.4162]
const STYLE = 'https://tiles.openfreemap.org/styles/liberty' // OpenFreeMap : gratuit, sans clé
const TRAFFIC_EVERY = 60_000
const REROUTE_EVERY = 120_000
const EMPTY = { type: 'FeatureCollection' as const, features: [] }

const jamsGeo = (jams: Jam[]) => ({
  type: 'FeatureCollection' as const,
  features: jams.map((j) => ({ type: 'Feature' as const, properties: { ...j, color: LEVEL_COLOR[j.level] }, geometry: { type: 'Point' as const, coordinates: [j.lng, j.lat] } })),
})
const routesGeo = (routes: Route[], sel: number) => ({
  type: 'FeatureCollection' as const,
  features: routes.map((r, i) => ({ type: 'Feature' as const, properties: { best: i === sel ? 1 : 0 }, geometry: { type: 'LineString' as const, coordinates: r.geometry } }))
    .sort((a, b) => a.properties.best - b.properties.best),
})

export default function App() {
  const mapEl = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const pins = useRef<maplibregl.Marker[]>([])
  const [ready, setReady] = useState(false)
  const [traffic, setTraffic] = useState<Traffic | null>(null)
  const [from, setFrom] = useState<Place | null>(null)
  const [to, setTo] = useState<Place | null>(null)
  const [routes, setRoutes] = useState<Route[]>([])
  const [sel, setSel] = useState(0)
  const [computedAt, setComputedAt] = useState<Date | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [reporting, setReporting] = useState<Level | null>(null)
  const [picked, setPicked] = useState<Jam | null>(null)
  // Téléphone : panneau réduit pour laisser la carte visible (replié automatiquement dès qu'un trajet est prêt)
  const [sheetSmall, setSheetSmall] = useState(false)
  const [ttOn, setTtOn] = useState(false)
  // Lieux utiles : stations, supermarchés, hôtels, banques, GAB
  const [poiCats, setPoiCats] = useState<PoiCat[]>(loadPoiPrefs)
  const [poiOpen, setPoiOpen] = useState(false)
  const [pois, setPois] = useState<Poi[]>([])
  const [poiPicked, setPoiPicked] = useState<Poi | null>(null)
  const [poiZoomHint, setPoiZoomHint] = useState(false)
  const poiCatsRef = useRef(poiCats); poiCatsRef.current = poiCats
  const reportingRef = useRef(reporting)
  reportingRef.current = reporting
  // Choix d'un point sur la carte (quand le nom du lieu est introuvable)
  const [pick, setPick] = useState<null | 'from' | 'to'>(null)
  const pickRef = useRef(pick)
  pickRef.current = pick
  const choosePoint = useRef<(which: 'from' | 'to', lng: number, lat: number) => void>(() => {})

  const trafficRef = useRef<Traffic | null>(null)
  const roadsKey = useRef('')
  // Colorie en rouge/orange les routes réelles autour des bouchons
  function paintRoads(force = false) {
    const m = map.current, t = trafficRef.current
    if (!m || !t || !m.getSource('road-traffic')) return
    const vector = Object.entries(m.getStyle().sources).find(([, s]) => s.type === 'vector')?.[0]
    if (!vector) return
    const roads = m.querySourceFeatures(vector, { sourceLayer: 'transportation' })
    const key = `${t.updatedAt}|${roads.length}`
    if (!force && key === roadsKey.current) return
    roadsKey.current = key
    ;(m.getSource('road-traffic') as GeoJSONSource).setData(roadTraffic(roads, t.jams))
  }

  // Noms visibles sur la carte (quartiers, lieux-dits, points d'intérêt, rues)
  const mapNames = useCallback((q: string): Place[] => {
    const m = map.current
    if (!m || !m.isStyleLoaded()) return []
    const vector = Object.entries(m.getStyle().sources).find(([, src]) => src.type === 'vector')?.[0]
    if (!vector) return []
    const nq = q.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    const out: Place[] = []
    for (const layer of ['place', 'poi', 'transportation_name']) {
      for (const f of m.querySourceFeatures(vector, { sourceLayer: layer })) {
        const name = String(f.properties?.['name:fr'] ?? f.properties?.name ?? '')
        if (!name || !name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().includes(nq)) continue
        const g = f.geometry
        const c = g.type === 'Point' ? g.coordinates : g.type === 'LineString' ? g.coordinates[Math.floor(g.coordinates.length / 2)] : g.type === 'MultiLineString' ? g.coordinates[0][0] : null
        if (c && inCoverage(c[0], c[1]) && !out.some((o) => o.name === name)) out.push({ name, lng: c[0], lat: c[1], source: 'carte' })
        if (out.length >= 4) return out
      }
    }
    return out
  }, [])

  // Trafic de la zone affichée (la carte peut être n'importe où dans le monde)
  const lastTraffic = useRef(0)
  const loadTraffic = useCallback(async (force = true) => {
    if (!force && Date.now() - lastTraffic.current < 10_000) return // au plus toutes les 10 s quand la carte bouge
    lastTraffic.current = Date.now()
    const b = map.current?.getBounds()
    const bbox = b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((x) => x.toFixed(4)).join(',') : undefined
    try { setTraffic(await api.traffic(bbox)) } catch { setMsg('Trafic momentanément indisponible') }
  }, [])

  // Carte
  useEffect(() => {
    const m = new maplibregl.Map({ container: mapEl.current!, style: STYLE, center: LIBREVILLE, zoom: 11.6, maxBounds: [[-35, -42], [68, 56]], minZoom: 2.5, attributionControl: { compact: true } })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    m.on('load', () => {
      // Voile gris hors des zones couvertes (Afrique, France)
      m.addSource('outside', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon',
        coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ...ZONES.map((z) => [...z].reverse())] } } })
      m.addLayer({ id: 'outside', type: 'fill', source: 'outside', paint: { 'fill-color': '#5b6670', 'fill-opacity': 0.35 } })
      // Routes bouchées du réseau (sous l'itinéraire)
      // Trafic réel TomTom (France, Égypte, Kenya, Maroc, Nigeria, Afrique du Sud…) — activé si le serveur a une clé
      fetch('/api/tt/status').then((r) => r.json()).then((st: { enabled: boolean }) => {
        if (!st.enabled || m.getSource('tt-flow')) return
        m.addSource('tt-flow', { type: 'raster', tiles: [`${location.origin}/api/tt/{z}/{x}/{y}.png`], tileSize: 256, minzoom: 6, maxzoom: 18, attribution: 'Trafic © TomTom' })
        m.addLayer({ id: 'tt-flow', type: 'raster', source: 'tt-flow', minzoom: 6, paint: { 'raster-opacity': 0.8 } }, 'road-traffic-est')
        setTtOn(true)
      }).catch(() => {})
      m.addSource('road-traffic', { type: 'geojson', data: EMPTY })
      // Estimations horaires : pointillés discrets (probable, pas constaté)
      m.addLayer({ id: 'road-traffic-est', type: 'line', source: 'road-traffic', filter: ['!', ['get', 'live']], layout: { 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.6, 'line-dasharray': [1.2, 1.2], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 15, 6] } })
      // Bouchons constatés (usagers, GPS) : trait plein
      m.addLayer({ id: 'road-traffic', type: 'line', source: 'road-traffic', filter: ['get', 'live'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 15, 9] } })
      m.addSource('routes', { type: 'geojson', data: routesGeo([], 0) })
      m.addLayer({ id: 'route-casing', type: 'line', source: 'routes', paint: { 'line-color': '#ffffff', 'line-width': ['case', ['==', ['get', 'best'], 1], 10, 7] }, layout: { 'line-cap': 'round', 'line-join': 'round' } })
      m.addLayer({ id: 'route-line', type: 'line', source: 'routes', paint: { 'line-color': ['case', ['==', ['get', 'best'], 1], '#0b6e4f', '#8a9aa6'], 'line-width': ['case', ['==', ['get', 'best'], 1], 6, 4] }, layout: { 'line-cap': 'round', 'line-join': 'round' } })
      // Tronçons bouchés de l'itinéraire choisi (par-dessus le vert)
      m.addSource('route-traffic', { type: 'geojson', data: EMPTY })
      m.addLayer({ id: 'route-traffic', type: 'line', source: 'route-traffic', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 7, 'line-opacity': ['case', ['get', 'live'], 1, 0.7] } })
      m.addSource('jams', { type: 'geojson', data: jamsGeo([]) })
      m.addLayer({ id: 'jam-halo', type: 'circle', source: 'jams', paint: { 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['==', ['get', 'source'], 'live'], 0.25, 0.1], 'circle-blur': 0.4, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['*', 6, ['get', 'level']], 15, ['*', 22, ['get', 'level']]] } })
      m.addLayer({ id: 'jam-dot', type: 'circle', source: 'jams', paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 15, 10], 'circle-stroke-color': '#fff', 'circle-stroke-width': ['case', ['==', ['get', 'source'], 'live'], 3, 1.5], 'circle-opacity': ['case', ['==', ['get', 'source'], 'live'], 1, 0.7] } })
      m.on('click', 'jam-dot', (e: MapLayerMouseEvent) => { const p = e.features?.[0]?.properties; if (p) setPicked(p as unknown as Jam) })
      m.addSource('pois', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'poi-dot', type: 'circle', source: 'pois', paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 7, 16, 11], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      m.addLayer({ id: 'poi-letter', type: 'symbol', source: 'pois', layout: { 'text-field': ['get', 'letter'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 9, 16, 12], 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } })
      m.addLayer({ id: 'poi-name', type: 'symbol', source: 'pois', minzoom: 15, layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-max-width': 10 }, paint: { 'text-color': '#1f2937', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } })
      m.on('click', 'poi-dot', (e: MapLayerMouseEvent) => { const p = e.features?.[0]?.properties; if (p) setPoiPicked({ ...(p as unknown as Poi), atm: p.atm === true || p.atm === 'true' }) })
      for (const l of ['poi-dot', 'jam-dot']) { m.on('mouseenter', l, () => { m.getCanvas().style.cursor = 'pointer' }); m.on('mouseleave', l, () => { m.getCanvas().style.cursor = '' }) }
      m.on('mouseenter', 'jam-dot', () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', 'jam-dot', () => (m.getCanvas().style.cursor = ''))
      setReady(true)
    })
    // Recolorie les routes quand de nouvelles tuiles sont chargées (déplacement, zoom)
    // Appui long (téléphone) ou clic droit (ordinateur) : « Aller ici / Partir d'ici »
    let pressTimer = 0
    let menu: maplibregl.Popup | null = null
    const openMenu = (lng: number, lat: number) => {
      menu?.remove()
      const el = document.createElement('div')
      el.className = 'point-menu'
      const go = document.createElement('button'); go.textContent = 'Aller ici'; go.className = 'primary'
      const start = document.createElement('button'); start.textContent = 'Partir d’ici'
      go.onclick = () => { menu?.remove(); choosePoint.current('to', lng, lat) }
      start.onclick = () => { menu?.remove(); choosePoint.current('from', lng, lat) }
      el.append(go, start)
      menu = new maplibregl.Popup({ closeButton: false, offset: 12, className: 'point-popup' }).setLngLat([lng, lat]).setDOMContent(el).addTo(m)
    }
    m.on('contextmenu', (e: MapMouseEvent) => openMenu(e.lngLat.lng, e.lngLat.lat))
    m.on('touchstart', (e) => {
      if (e.originalEvent.touches.length !== 1) return
      const { lng, lat } = e.lngLat
      pressTimer = window.setTimeout(() => { navigator.vibrate?.(20); openMenu(lng, lat) }, 550)
    })
    for (const ev of ['touchend', 'touchmove', 'touchcancel', 'dragstart'] as const) m.on(ev, () => window.clearTimeout(pressTimer))

    m.on('idle', () => paintRoads())
    // Déplacement de la carte : on recharge le trafic de la nouvelle zone et on recentre la recherche
    let moveTimer = 0
    m.on('moveend', () => {
      const c = m.getCenter(); setSearchCenter(c.lng, c.lat)
      window.clearTimeout(moveTimer); moveTimer = window.setTimeout(() => { loadTraffic(false); loadPois.current() }, 700)
    })
    m.on('click', async (e: MapMouseEvent) => {
      if (pickRef.current) { const w = pickRef.current; setPick(null); choosePoint.current(w, e.lngLat.lng, e.lngLat.lat); return }
      const level = reportingRef.current
      if (!level) return
      setReporting(null)
      try { await api.report(e.lngLat.lat, e.lngLat.lng, level); setMsg('Merci ! Signalement visible par tous pendant 45 min.'); loadTraffic() }
      catch (err) { setMsg((err as Error).message) }
    })
    map.current = m
    return () => m.remove()
  }, [loadTraffic])

  // Trafic : chargement + rafraîchissement
  useEffect(() => { loadTraffic(); const t = setInterval(() => loadTraffic(), TRAFFIC_EVERY); return () => clearInterval(t) }, [loadTraffic])
  useEffect(() => { if (ready && traffic) (map.current!.getSource('jams') as GeoJSONSource).setData(jamsGeo(traffic.jams)) }, [ready, traffic])
  useEffect(() => { if (ready) (map.current!.getSource('routes') as GeoJSONSource).setData(routesGeo(routes, sel)) }, [ready, routes, sel])
  useEffect(() => {
    if (!ready) return
    const g = routes[sel]?.geometry
    ;(map.current!.getSource('route-traffic') as GeoJSONSource).setData(g && traffic ? routeTraffic(g, traffic.jams) : EMPTY)
  }, [ready, routes, sel, traffic])
  useEffect(() => { trafficRef.current = traffic; if (ready) paintRoads(true) }, [ready, traffic])

  // ===== Position : demande explicite d'activation =====
  const [loc, setLoc] = useState<LocState>('unknown')
  const [gate, setGate] = useState<null | 'start' | 'gps'>(null)
  const [locBusy, setLocBusy] = useState(false)
  const afterLocate = useRef<(() => void) | null>(null)

  const applyFix = (lat: number, lng: number, fly: boolean) => {
    if (!inCoverage(lng, lat)) { setMsg('Vous êtes hors de la zone Clarys : elle couvre l’Afrique et la France'); return }
    setFrom((cur) => (cur && cur.name !== 'Ma position' ? cur : { name: 'Ma position', lat, lng }))
    if (fly) map.current?.flyTo({ center: [lng, lat], zoom: 14 })
  }

  // Demande la position (doit partir d'un geste de l'utilisateur pour que le navigateur affiche sa fenêtre)
  const requestLocation = () => {
    if (!navigator.geolocation) { setLoc('unavailable'); return }
    setLocBusy(true)
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocBusy(false); setLoc('granted'); setGate(null)
        applyFix(p.coords.latitude, p.coords.longitude, true)
        afterLocate.current?.(); afterLocate.current = null
      },
      (e) => {
        setLocBusy(false)
        if (e.code === 1) setLoc('denied')
        else setMsg('Signal GPS introuvable : sortez à découvert ou réessayez')
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 })
  }

  // À l'ouverture : position directe si déjà autorisée, sinon on propose de l'activer
  useEffect(() => {
    if (!navigator.geolocation) { setLoc('unavailable'); return }
    let status: PermissionStatus | undefined
    const apply = (st: PermissionState) => {
      setLoc(st)
      if (st === 'granted') navigator.geolocation.getCurrentPosition((p) => applyFix(p.coords.latitude, p.coords.longitude, true), () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 })
      else setGate((g) => g ?? 'start')
    }
    navigator.permissions?.query({ name: 'geolocation' })
      .then((p) => { status = p; apply(p.state); p.onchange = () => apply(p.state) })
      .catch(() => { setLoc('prompt'); setGate('start') }) // navigateur sans l'API Permissions
    return () => { if (status) status.onchange = null }
  }, [])

  // Point choisi sur la carte → devient le départ ou la destination, nommé d'après le lieu le plus proche
  choosePoint.current = (which, lng, lat) => {
    if (!inCoverage(lng, lat)) { setMsg('Clarys couvre l’Afrique et la France'); return }
    const set = which === 'from' ? setFrom : setTo
    const place: Place = { name: 'Point choisi sur la carte…', lat, lng, source: 'point' }
    set(place)
    setRoutes([])
    reverseName(lng, lat).then((name) => set((cur) => (cur && cur.lat === lat && cur.lng === lng ? { ...cur, name } : cur)))
  }


  const compute = useCallback(async (silent = false) => {
    if (!from || !to) return
    if (!silent) setBusy(true)
    try {
      const r = await api.route(from, to)
      setRoutes(r.routes); setSel(0); setComputedAt(new Date())
      if (!silent) recordTrip(from, to) // trajets habituels (gardés sur le téléphone)
      if (!silent && r.routes[0]) {
        const mobile = window.innerWidth <= 760
        if (mobile) setSheetSmall(true)
        const b = r.routes[0].geometry.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(r.routes[0].geometry[0], r.routes[0].geometry[0]))
        map.current!.fitBounds(b, { padding: { top: 80, bottom: mobile ? 190 : 80, left: window.innerWidth > 900 ? 420 : 40, right: 60 }, duration: 800 })
      }
      setMsg(r.routes.length ? '' : 'Aucun itinéraire trouvé')
    } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }, [from, to])

  // Échap : annule le choix d'un point sur la carte ou le mode signalement
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPick(null); setReporting(null); setPicked(null) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ===== Clarys, l’assistante trafic =====
  const [chatOpen, setChatOpen] = useState(false)
  const pendingRoute = useRef(false)
  const showRouteTo = (place: Place) => {
    setChatOpen(false); setTo(place); pendingRoute.current = true
    if (!from) setMsg('Indiquez votre départ (ou activez votre position) pour calculer le trajet')
  }
  useEffect(() => {
    if (pendingRoute.current && from && to) { pendingRoute.current = false; compute() }
  }, [from, to, compute])

  // Efface le trajet affiché (garde le départ)
  const clearTrip = () => {
    setSheetSmall(false)
    setTo(null); setRoutes([]); setSel(0); setComputedAt(null); setPick(null)
  }

  // Actualise : trafic de la zone + recalcul du trajet affiché
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      await loadTraffic(true)
      if (from && to && routes.length) await compute(true)
      setMsg(`Carte à jour à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`)
    } finally { setRefreshing(false) }
  }

  // Les messages s'effacent seuls
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 6000); return () => clearTimeout(t) }, [msg])

  const onNavRoute = useCallback((r: Route) => { setRoutes([r]); setSel(0) }, [])
  const nav = useNavigation({ map, traffic, to, onRoute: onNavRoute, onEvent: setMsg, refreshTraffic: loadTraffic })
  // Km réellement guidés (pour la cagnotte) : distance parcourue entre le début et la fin du guidage
  const navKm = useRef<{ start: number; last: number } | null>(null)
  useEffect(() => {
    if (nav.view.active) {
      if (!navKm.current && nav.view.remaining > 0) navKm.current = { start: nav.view.remaining, last: nav.view.remaining }
      else if (navKm.current) navKm.current.last = nav.view.remaining
    } else if (navKm.current) {
      const km = Math.max(0, (navKm.current.start - navKm.current.last) / 1000)
      if (km >= 0.2) ev('gps_km', Math.round(km * 10) / 10)
      navKm.current = null
    }
  }, [nav.view.active, nav.view.remaining])

  // Marqueurs départ / arrivée, déplaçables pour ajuster l'emplacement exact
  useEffect(() => {
    pins.current.forEach((p) => p.remove())
    pins.current = ([[from, '#1d4ed8', 'from'], [to, '#0b6e4f', 'to']] as const).filter(([p]) => p).map(([p, color, which]) => {
      const mk = new maplibregl.Marker({ color, draggable: !nav.view.active }).setLngLat([p!.lng, p!.lat]).addTo(map.current!)
      mk.on('dragend', () => { const { lng, lat } = mk.getLngLat(); choosePoint.current(which, lng, lat) })
      return mk
    })
  }, [from, to, nav.view.active])

  // Temps réel : recalcul automatique tant qu'un trajet est affiché (le GPS gère le sien)
  useEffect(() => { if (!routes.length || nav.view.active) return; const t = setInterval(() => compute(true), REROUTE_EVERY); return () => clearInterval(t) }, [routes.length, compute, nav.view.active])

  const locate = () => {
    if (loc === 'granted') requestLocation()
    else setGate('start')
  }

  // Le GPS exige la position : on la demande d'abord si besoin
  const startGps = (r: Route) => {
    if (from && to) recordTrip(from, to)
    ev('gps_start')
    if (loc === 'granted') return nav.start(r)
    afterLocate.current = () => nav.start(r)
    setGate('gps')
  }

  // Bouton retour Android : ferme ce qui est ouvert, du plus récent au plus ancien
  const backRef = useRef<() => boolean>(() => false)
  backRef.current = () => {
    if (chatOpen) { setChatOpen(false); return true }
    if (contactsOpen) { setContactsOpen(false); return true }
    if (musicOpen) { setMusicOpen(false); return true }
    if (poiPicked) { setPoiPicked(null); return true }
    if (poiOpen) { setPoiOpen(false); return true }
    if (picked) { setPicked(null); return true }
    if (pick || reporting) { setPick(null); setReporting(null); return true }
    if (!nav.view.active && routes.length) { clearTrip(); return true }
    return false
  }
  useEffect(() => { const on = (e: Event) => { if (backRef.current()) e.preventDefault() }; window.addEventListener('clarys:back', on); return () => window.removeEventListener('clarys:back', on) }, [])

  // ===== Actions demandées à Clarys (agent) =====
  const autoGps = useRef(false)
  useEffect(() => { // trajet calculé à la demande de Clarys avec « on y va » : le GPS démarre seul
    if (autoGps.current && routes.length && !busy && !nav.view.active) { autoGps.current = false; startGps(routes[0]) }
  }, [routes, busy]) // eslint-disable-line react-hooks/exhaustive-deps
  const radioTitle = useRef<string | null>(null)
  useEffect(() => music.subscribe((st) => { radioTitle.current = st.track?.kind === 'radio' && st.playing ? st.track.title : null }), [])
  bridge.h = {
    ctx: () => {
      const p = nav.position(), eta = nav.remaining()
      return {
        position: p ? { lat: p[1], lng: p[0] } : from?.name === 'Ma position' ? { lat: from.lat, lng: from.lng } : null,
        navigating: nav.view.active, to: to ? { name: to.name.split(',')[0] } : null, radio: radioTitle.current,
        eta: nav.view.active && eta != null ? new Date(Date.now() + eta * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null,
      }
    },
    route: (place, { start }) => {
      const p = nav.position()
      if (nav.view.active) { nav.stop(); if (p) setFrom({ name: 'Ma position', lat: p[1], lng: p[0] }) }
      setRoutes([]); autoGps.current = start; showRouteTo(place)
    },
    startGps: () => { const r = routes[sel] ?? routes[0]; if (!r) return false; setChatOpen(false); startGps(r); return true },
    stopGps: () => nav.stop(),
    showPois: (cats) => { setPoiCats((cur) => [...new Set([...cur, ...cats])]); setChatOpen(false); if ((map.current?.getZoom() ?? 0) < POI_MIN_ZOOM) map.current?.easeTo({ zoom: 14 }) },
    report: (level) => new Promise<void>((ok, ko) => {
      const p = nav.position()
      const send = async (lat: number, lng: number) => { try { await api.report(lat, lng, level); loadTraffic(); ok() } catch (e) { ko(e) } }
      if (p) send(p[1], p[0])
      else navigator.geolocation?.getCurrentPosition((g) => send(g.coords.latitude, g.coords.longitude), () => ko(new Error('Position indisponible : impossible de signaler.')))
    }),
    voice: (on) => nav.setMuted(!on),
    eta: () => { const e = nav.remaining(); return e == null ? null : { arriveAt: new Date(Date.now() + e * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), minutes: Math.max(1, Math.round(e / 60)), dest: to?.name.split(',')[0] } },
  }

  const reportHere = (level: Level) => navigator.geolocation?.getCurrentPosition(
    async (p) => { try { await api.report(p.coords.latitude, p.coords.longitude, level); setReporting(null); setMsg('Merci ! Bouchon signalé à votre position.'); loadTraffic() } catch (e) { setMsg((e as Error).message) } },
    () => { setMsg('Position indisponible : touchez la carte à l’endroit du bouchon'); if (loc !== 'granted') setGate('start') })

  const vote = async (v: 'confirm' | 'clear') => {
    if (!picked) return
    try { await api.vote(picked.id, v); setPicked(null); setMsg(v === 'confirm' ? 'Bouchon confirmé, merci.' : 'Merci, le point va disparaître.'); loadTraffic() } catch (e) { setMsg((e as Error).message) }
  }

  // ===== Lieux utiles : chargement par zone visible (zoom suffisant), cache côté serveur =====
  const loadPois = useRef<() => void>(() => {})
  loadPois.current = async () => {
    const m = map.current
    if (!m || !poiCatsRef.current.length) return
    if (m.getZoom() < POI_MIN_ZOOM) { setPoiZoomHint(true); return }
    setPoiZoomHint(false)
    const b = m.getBounds()
    try {
      const r = await fetch(`/api/poi?bbox=${[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((x) => x.toFixed(4)).join(',')}`)
      const j = await r.json()
      if (Array.isArray(j.items)) setPois((old) => { const byId = new Map(old.map((p) => [p.id, p])); for (const p of j.items) byId.set(p.id, p); return [...byId.values()].slice(-3000) })
    } catch { /* hors ligne : on garde l'affichage */ }
  }
  useEffect(() => { if (ready) (map.current!.getSource('pois') as GeoJSONSource | undefined)?.setData(poiGeo(pois, poiCats)) }, [ready, pois, poiCats])
  useEffect(() => { savePoiPrefs(poiCats); if (ready && poiCats.length) loadPois.current() }, [ready, poiCats])
  const togglePoi = (c: PoiCat) => setPoiCats((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]))

  // ===== Écran d'accueil : le logo Clarys s'efface quand la carte est prête (1,2 s minimum) =====
  useEffect(() => {
    if (!ready) return
    const t = setTimeout(() => {
      const el = document.getElementById('splash')
      if (!el) return
      el.className = 'out'; setTimeout(() => el.remove(), 600)
    }, Math.max(0, 4000 - performance.now()))
    return () => clearTimeout(t)
  }, [ready])

  // ===== Musique =====
  const [musicOpen, setMusicOpen] = useState(false)
  const [contactsOpen, setContactsOpen] = useState(false)

  // ===== Trajets habituels : suggestions selon le jour et l'heure =====
  const [tick, setTick] = useState(0)
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(t) }, [])
  const here = from?.name === 'Ma position' ? from : null
  const [ideas, setIdeas] = useState<Suggestion[]>([])
  useEffect(() => { setIdeas(suggest(loadTrips(), Date.now(), here)) }, [tick, here?.lat, here?.lng, routes.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // ===== Alertes avant départ (trajets habituels → notification 20 min avant) =====
  const [plans, setPlans] = useState<AlertPlan[]>([])
  const [alertsOn, setAlertsOn] = useState(() => alertsWanted() && 'Notification' in window && Notification.permission === 'granted')
  const [alertsBusy, setAlertsBusy] = useState(false)
  useEffect(() => { registerWorker(); ev('open') }, [])
  useEffect(() => { // à l'ouverture et après chaque nouveau trajet : alertes à jour
    const trips = loadTrips()
    setPlans(alertPlans(trips))
    if (alertsOn) syncAlerts(trips).catch(() => {})
  }, [alertsOn, routes.length])
  useEffect(() => { if (alertsOn) checkNow() }, [tick, alertsOn]) // appli ouverte : vérifie chaque minute
  // Toucher une alerte : Clarys s'ouvre avec la destination prête
  const goRef = useRef<(p: { name: string; lat: number; lng: number }) => void>(() => {})
  goRef.current = showRouteTo
  useEffect(() => {
    const q = new URLSearchParams(location.search), go = q.get('go')?.split(',').map(Number)
    if (go?.length === 2 && go.every(Number.isFinite)) {
      history.replaceState(null, '', '/')
      setTimeout(() => goRef.current({ name: q.get('name') || 'Destination', lat: go[0], lng: go[1] }), 300)
    }
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'go' && e.data.to) goRef.current(e.data.to) }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [])
  const toggleAlerts = async () => {
    setAlertsBusy(true)
    try {
      if (alertsOn) { await disableAlerts(); setAlertsOn(false); setMsg('Alertes avant départ désactivées'); return }
      const r = await enableAlerts(loadTrips())
      if (r === 'ok') { setAlertsOn(true); setMsg('Alertes activées : Clarys vous préviendra 20 min avant vos départs habituels') }
      else if (r === 'denied') setMsg('Notifications refusées : autorisez-les pour Clarys dans les réglages du téléphone')
      else if (r === 'ios-install') setMsg('Sur iPhone : touchez Partager → « Sur l’écran d’accueil », ouvrez Clarys depuis l’icône, puis activez les alertes')
      else setMsg('Ce navigateur ne permet pas les notifications. Essayez Chrome.')
    } catch { setMsg('Activation impossible pour le moment, réessayez') } finally { setAlertsBusy(false) }
  }
  const DAYS = (we: boolean) => (we ? 'Sam.–dim.' : 'Lun.–ven.')
  const hh = (t: string) => t.replace(/^0/, '').replace(':', ' h ')

  const b = traffic?.bulletin
  const best = routes[sel]
  const gain = routes.length > 1 ? Math.max(...routes.map((r) => r.eta)) - routes[0].eta : 0

  return (
    <div className={`app ${nav.view.active ? 'navigating' : ''} ${pick ? 'picking' : ''} ${sheetSmall ? 'sheet-small' : ''}`}>
      <div ref={mapEl} className="map" />

      {!nav.view.active && (<>
        <button className={`poi-btn ${poiCats.length ? 'on' : ''}`} onClick={() => setPoiOpen((v) => !v)} aria-expanded={poiOpen} aria-label="Afficher des lieux utiles">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor" /></svg>
          <span>Lieux{poiCats.length ? ` · ${poiCats.length}` : ''}</span>
        </button>
        {poiOpen && (
          <div className="poi-menu" role="group" aria-label="Lieux à afficher">
            {(Object.keys(POI_CATS) as PoiCat[]).map((c) => (
              <button key={c} className={poiCats.includes(c) ? 'on' : ''} onClick={() => togglePoi(c)} aria-pressed={poiCats.includes(c)}>
                <i style={{ background: POI_CATS[c].color }}>{POI_CATS[c].letter}</i>{POI_CATS[c].label}
              </button>
            ))}
            {poiZoomHint && <small>Zoomez sur un quartier pour voir les lieux.</small>}
            <small>Données OpenStreetMap : un lieu peut manquer ou être mal placé.</small>
          </div>
        )}
        <button className={`refresh ${refreshing ? 'spin' : ''}`} onClick={refresh} disabled={refreshing} aria-label="Actualiser la carte" title="Actualiser le trafic et le trajet">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>{refreshing ? 'Mise à jour…' : 'Actualiser'}</span>
        </button>
      </>)}
      <aside className={`panel ${nav.view.active ? 'hidden' : ''}`}>
        <button className="sheet-handle" onClick={() => setSheetSmall((v) => !v)} aria-label={sheetSmall ? 'Agrandir le panneau' : 'Réduire le panneau pour voir la carte'} aria-expanded={!sheetSmall}><i /></button>
        <div className="peek">
          {best ? (<>
            <button className="peek-sum" onClick={() => setSheetSmall(false)}>
              <strong>{fmtMin(best.eta)}</strong>
              <span>{to?.name ? `vers ${to.name.split(',')[0]} · ` : ''}{fmtKm(best.distance)}{best.crossed.length ? ` · ${best.crossed.length} point${best.crossed.length > 1 ? 's' : ''} chaud${best.crossed.length > 1 ? 's' : ''}` : ' · aucun bouchon connu'}</span>
            </button>
            <button className="primary" onClick={() => startGps(best)}>Démarrer le GPS</button>
          </>) : (
            <button className="peek-sum" onClick={() => setSheetSmall(false)}><strong>Où allez-vous ?</strong><span>{b ? `${b.sky} · ${traffic!.jams.filter((j) => j.level >= 2).length} zones rouges` : 'Touchez pour chercher une destination'}</span></button>
          )}
        </div>
        <header className="brand">
          <img src="/logo.svg" alt="" width="52" height="52" />
          <h1>Clarys</h1>
          <p>Le bulletin trafic de l’Afrique et de la France</p>
          <button className="contacts-btn" onClick={() => setContactsOpen(true)} aria-label="Contacts et appels" title="Contacts et appels"><PhoneIcon /><span>Contacts</span></button>
        </header>

        {b && (
          <section className={`bulletin sky-${b.sky.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')}`}>
            <div className="sky">{b.sky}</div>
            <div>
              <strong>{traffic!.jams.filter((j) => j.level >= 2).length} zones rouges</strong>
              <span>{b.worst.join(' · ') || 'Aucun bouchon signalé dans la zone'}</span>
              <small>Mis à jour à {new Date(traffic!.updatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</small>
            </div>
          </section>
        )}

 {!to && ideas.length > 0 && (
          <section className="ideas" aria-label="Vos trajets habituels">
            {ideas.map((i) => (
              <button key={`${i.place.lat},${i.place.lng}`} onClick={() => showRouteTo(i.place)}>
                <span className={`ico ${i.kind}`} aria-hidden="true">{i.kind === 'home' ? '⌂' : i.kind === 'work' ? '◼' : '★'}</span>
                <span><strong>{i.label}</strong><small>D’habitude vers {i.usualTime}{i.kind !== 'usual' ? ` · ${i.place.name}` : ''}</small></span>
              </button>
            ))}
            <button className="ghost-text forget" onClick={() => { forgetTrips(); setIdeas([]); setMsg('Trajets habituels effacés de ce téléphone') }}>Oublier mes trajets</button>
          </section>
        )}

        {!to && plans.length > 0 && (
          <section className="alerts" aria-label="Alertes avant départ">
            <div className="alerts-head">
              <span aria-hidden="true">🔔</span>
              <div><strong>Alertes avant départ</strong><small>{alertsOn ? 'Activées · 20 min avant vos départs habituels' : 'Clarys vous prévient 20 min avant, avec le trafic du moment'}</small></div>
              <button className={alertsOn ? 'ghost-text' : 'primary small'} disabled={alertsBusy} onClick={toggleAlerts}>{alertsBusy ? '…' : alertsOn ? 'Désactiver' : 'Activer'}</button>
            </div>
            <ul>
              {plans.map((p) => (
                <li key={p.id}>
                  <span><strong>{DAYS(p.we)} {hh(p.alertAt)}</strong> · {p.label.replace(/\s*\?$/, '')}<small>départ habituel {hh(p.usual)}</small></span>
                  {alertsOn && <button className="ghost-text" onClick={() => { testAlert(p.id); setMsg('Alerte de test envoyée : regardez vos notifications') }}>Tester</button>}
                </li>
              ))}
            </ul>
            {alertSupport() === 'ios-install' && !alertsOn && <p className="fine">Sur iPhone, ajoutez d’abord Clarys à l’écran d’accueil.</p>}
          </section>
        )}

        <form className="trip" onSubmit={(e) => { e.preventDefault(); compute() }}>
          <PlaceInput label="Départ" value={from} onChange={setFrom} mapNames={mapNames} onPick={() => setPick('from')} onClear={() => { setRoutes([]); setComputedAt(null) }} placeholder="Ma position, quartier, lieu…" onLocate={locate} />
          <PlaceInput label="Où allez-vous ?" value={to} onChange={setTo} mapNames={mapNames} onPick={() => setPick('to')} onClear={clearTrip} placeholder="Ex. PK8, Akanda, Glass…" />
          <button className="primary" disabled={!from || !to || busy}>{busy ? 'Calcul…' : 'Trouver le meilleur trajet'}</button>
        </form>

        {best && (
          <section className="results">
            {routes.map((r, i) => (
              <button key={i} className={`route ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)}>
                <span className="eta">{fmtMin(r.eta)}</span>
                <span className="meta">{fmtKm(r.distance)} · {r.crossed.length ? `${r.crossed.length} point${r.crossed.length > 1 ? 's' : ''} chaud${r.crossed.length > 1 ? 's' : ''} (+${fmtMin(r.delay)})` : 'aucun bouchon connu'}</span>
                {i === 0 && <span className="tag">Recommandé{gain >= 120 ? ` · ${fmtMin(gain)} gagnées` : ''}</span>}
              </button>
            ))}
            <div className="go">
              <button className="primary" onClick={() => startGps(best)}>Démarrer le GPS</button>
              <button className="ghost-text" onClick={clearTrip}>Effacer le trajet</button>
            </div>
            {best.crossed.length > 0 && <p className="crossed">Traverse : {best.crossed.map((c) => `${c.name} (${LEVEL_LABEL[c.level]})`).join(', ')}</p>}
            {best.provider === 'tomtom' && <p className="fine">Durée calculée avec le trafic réel TomTom{best.trafficDelay && best.trafficDelay >= 60 ? ` (dont ${fmtMin(best.trafficDelay)} de ralentissements)` : ''}.</p>}
            {computedAt && <p className="fine">Recalcul automatique toutes les 2 min · dernier à {computedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>}
          </section>
        )}

        <section className="report">
          <h2>Vous êtes dans un bouchon ?</h2>
          <div className="levels">
            {([1, 2, 3] as Level[]).map((l) => (
              <button key={l} className={reporting === l ? 'on' : ''} style={{ ['--c' as string]: LEVEL_COLOR[l] }} onClick={() => setReporting(reporting === l ? null : l)}>{LEVEL_LABEL[l]}</button>
            ))}
          </div>
          {reporting && <div className="report-how"><button className="primary" onClick={() => reportHere(reporting)}>Signaler à ma position</button><span>ou touchez la carte</span></div>}
        </section>

        <p className="legend"><i className="bar" /> constaté en direct (usagers, GPS) <i className="bar est" /> probable (heure de pointe)</p>
        {ttOn && <p className="legend">Trafic réel TomTom en France, en Égypte, au Kenya, au Lesotho, au Maroc, au Mozambique, au Nigeria, à La Réunion et en Afrique du Sud (vert fluide → rouge bouché).</p>}
        <footer>© {new Date().getFullYear()} IDEAL Consulting · Libreville, Gabon<br /><small>Clarys mesure son usage de façon anonyme (aucune position, aucun trajet, aucun contact transmis). <a href="/confidentialite.html" target="_blank" rel="noopener">Confidentialité</a></small></footer>
      </aside>

      {poiPicked && (
        <div className="sheet poi-sheet" role="dialog" aria-label={poiPicked.name}>
          <button className="close" onClick={() => setPoiPicked(null)} aria-label="Fermer">×</button>
          <p className="fine"><i className="poi-chip" style={{ background: POI_CATS[poiPicked.cat].color }}>{POI_CATS[poiPicked.cat].letter}</i> {POI_CATS[poiPicked.cat].label.replace(/s$/, '').replace('Stations-service', 'Station-service')}</p>
          <h3>{poiPicked.name}</h3>
          {poiPicked.brand && <p className="fine">{poiPicked.brand}</p>}
          {poiPicked.atm && <p className="fine">GAB sur place</p>}
          {poiPicked.hours && <p className="fine">Horaires : {poiPicked.hours}</p>}
          {poiPicked.phone && <p className="fine"><a href={`tel:${poiPicked.phone.replace(/\s/g, '')}`}>{poiPicked.phone}</a></p>}
          <p className="fine">Source : {poiPicked.src === 'tomtom' ? 'TomTom' : 'OpenStreetMap'}</p>
          <button className="primary" onClick={() => { const p = poiPicked; setPoiPicked(null); showRouteTo({ name: p.name, lat: p.lat, lng: p.lng }) }}>Y aller</button>
        </div>
      )}
      {picked && (
        <div className="sheet" role="dialog">
          <button className="close" onClick={() => setPicked(null)} aria-label="Fermer">×</button>
          <strong style={{ color: LEVEL_COLOR[picked.level] }}>{LEVEL_LABEL[picked.level]}</strong>
          <h3>{picked.name}</h3>
          <p>{picked.source === 'live' ? `${String(picked.name).includes('GPS') ? 'Détecté automatiquement : un conducteur en mode GPS roulait au pas ici' : 'Signalé par un usager'} il y a ${picked.ageMin} min · ${picked.confirms ?? 0} confirmation(s)` : 'Estimation selon l’heure — pas encore de signalement en direct'}</p>
          {picked.source === 'live'
            ? <div className="levels"><button onClick={() => vote('confirm')}>Toujours bouché</button><button onClick={() => vote('clear')}>C’est dégagé</button></div>
            : <button className="primary" onClick={() => { setReporting(picked.level); setPicked(null) }}>Confirmer en direct</button>}
        </div>
      )}

      {gate && loc !== 'granted' && (
        <LocationGate state={loc} busy={locBusy} reason={gate} onAllow={requestLocation}
          onLater={() => { setGate(null); afterLocate.current = null }} />
      )}
      {!nav.view.active && !chatOpen && (
        <button className="ask-fab" onClick={() => setChatOpen(true)} aria-label="Demander à Clarys">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="currentColor" /><circle cx="9" cy="10.5" r="1.3" fill="#0b6e4f" /><circle cx="12" cy="10.5" r="1.3" fill="#0b6e4f" /><circle cx="15" cy="10.5" r="1.3" fill="#0b6e4f" /></svg>
          <span>Clarys</span>
        </button>
      )}
      <Assistant open={chatOpen && !nav.view.active} onClose={() => setChatOpen(false)} from={from} to={to} mapNames={mapNames}
        onShowRoute={showRouteTo} onPick={() => { setChatOpen(false); setPick('to') }}
        onAgentDone={(text, byVoice) => { setMsg(text); if (byVoice && 'speechSynthesis' in window) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; speechSynthesis.speak(u) } }} />
      {!chatOpen && !musicOpen && !contactsOpen && <MusicBar compact={nav.view.active} onOpen={() => setMusicOpen(true)} />}
      <MusicPanel open={musicOpen} onClose={() => setMusicOpen(false)} />
      <ContactsPanel open={contactsOpen} driving={nav.view.active} onClose={() => setContactsOpen(false)} />
      {nav.view.active && <NavHUD v={nav.view} onStop={nav.stop} onRecenter={nav.recenter} onMute={nav.toggleMute} onTalk={nav.talk} onContacts={() => setContactsOpen(true)} />}
      {msg && <div className="toast" onClick={() => setMsg('')}>{msg}</div>}
      {reporting && <div className="hint">Touchez la carte à l’endroit du bouchon</div>}
      {pick && (
        <div className="hint pick">
          Touchez la carte à l’endroit {pick === 'to' ? 'où vous allez' : 'd’où vous partez'}
          <button onClick={() => setPick(null)}>Annuler</button>
        </div>
      )}
    </div>
  )
}
