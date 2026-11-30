// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Musique dans Clarys : radios en direct (annuaire libre Radio Browser), musiques du téléphone,
// et raccourcis vers les applis de streaming. La voix du GPS baisse la musique quand elle parle.

import { ev } from './telemetry.ts'

export type Track = { title: string; url: string; kind: 'radio' | 'file'; logo?: string }
export type Station = { name: string; url: string; logo?: string; country: string; tags: string; uuid?: string; relayed?: boolean }
export type MusicState = { track: Track | null; playing: boolean; loading: boolean; error: string; queue: Track[] }

// Serveurs miroirs de l'annuaire communautaire radio-browser.info (gratuit, sans clé)
const RB = ['https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info', 'https://de1.api.radio-browser.info']

async function rb(path: string): Promise<Station[]> {
  let last: unknown
  for (const host of RB) {
    try {
      const res = await fetch(`${host}/json/${path}`, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(String(res.status))
      const rows = await res.json() as { stationuuid: string; name: string; url_resolved: string; favicon: string; countrycode: string; tags: string; lastcheckok: number }[]
      return toStations(rows)
    } catch (e) { last = e }
  }
  throw last
}
type Row = { stationuuid: string; name: string; url_resolved: string; favicon: string; countrycode: string; tags: string; lastcheckok: number }
/**
 * Flux https : lus directement. Flux http (fréquents en Afrique) : le navigateur les refuse dans une page
 * https, ils passent donc par le relais du serveur Clarys (/api/radio/<identifiant>).
 */
export function toStations(rows: Row[]): Station[] {
  const seen = new Set<string>()
  return rows.filter((r) => r.lastcheckok && /^https?:\/\//.test(r.url_resolved ?? ''))
    .filter((r) => { const k = r.name.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
    .map((r) => {
      const https = r.url_resolved.startsWith('https://')
      return { name: r.name.trim(), url: https ? r.url_resolved : `/api/radio/${r.stationuuid}`, relayed: !https, uuid: r.stationuuid,
        logo: r.favicon?.startsWith('https://') ? r.favicon : undefined, country: r.countrycode, tags: r.tags }
    })
}
const q = 'hidebroken=true&order=clickcount&reverse=true'
/** Radios d'un pays (par défaut le Gabon), les plus écoutées d'abord */
export const radiosOf = (cc = 'GA') => rb(`stations/bycountrycodeexact/${cc}?${q}&limit=60`)
/** Recherche d'une radio par nom, dans toute l'Afrique et au-delà */
export const searchRadios = (name: string) => rb(`stations/byname/${encodeURIComponent(name)}?${q}&limit=30`)

// ── Radios gabonaises en tête ───────────────────────────────────────────────
// Flux en direct vérifiés le 30/11/2026 (lecture réelle de chaque flux) ; Radio Gabon n'a pas de flux public actif.
// Fréquences FM de Libreville (relevés publics worldradiomap.com / radioscope.fr).
// Le flux en ligne est retrouvé dans l'annuaire, uniquement parmi les radios déclarées au Gabon :
// pas de flux trouvé → la radio reste affichée avec sa fréquence, pour l'autoradio.
export type Pin = { name: string; freq?: string; match: RegExp; zeno?: string; stream?: string }
export const GABON_TOP: Pin[] = [
  { name: 'Radio Gabon', freq: '88.7', zeno: 'radio-gabon', match: /radio gabon(?! ?2)|rtg ?1|rtg cha[iî]ne 1|gabon ?1\b/i },
  { name: 'Radio Gabon 2', freq: '89.9', match: /radio gabon ?2|rtg ?2|cha[iî]ne 2/i },
  { name: 'Africa N°1', freq: '94.5', match: /africa ?(n°|no|n|num[eé]ro)? ?1|afrique num[eé]ro un|africa radio/i },
  { name: 'Urban FM', freq: '104.5', zeno: 'urban-fm-104-5', stream: 'https://studio.webradio.solutions:7013/stream', match: /urban ?fm/i },
  { name: 'Top FM', freq: '105.5', zeno: 'top-fm-105-5', stream: 'https://stream.zeno.fm/827yduy4rchvv', match: /top ?fm/i },
  { name: 'Hit Radio Gabon', freq: '98.5', zeno: 'hit-radio-gabon', stream: 'https://hr-gabon.ice.infomaniak.ch/hr-gabon-64.aac', match: /hit ?radio/i },
  { name: 'La Voix de la Cité', freq: '88.0', match: /voix de la cit/i },
  { name: 'Radio Océan', freq: '97.0', match: /radio oc[eé]an/i },
  { name: 'Radio Génération Nouvelle', freq: '97.4', match: /g[eé]n[eé]ration nouvelle/i },
  { name: 'Radio Jet 7', freq: '103.5', match: /jet ?7/i },
  { name: 'Black FM', freq: '102.0', match: /black ?fm/i },
  { name: 'Radio Mandarine', freq: '102.2', match: /mandarine/i },
  { name: 'Street 103', freq: '103.0', match: /street ?103/i },
  { name: 'Radio Sainte-Marie', freq: '99.0', match: /sainte?[- ]marie/i },
  { name: 'Gabonews FM', freq: '93.5', match: /gabonews/i },
  { name: 'NRJ 241', zeno: 'nrj-241', stream: 'https://stream.zeno.fm/pty9ss0nxrhvv', match: /nrj ?241/i },
  { name: 'Radio Ndougou (Gamba)', zeno: 'radio-ndougou', stream: 'https://listen.radioking.com/radio/773216/stream/840551', match: /ndougou/i },
  { name: 'Radio GabaO ReVolution', zeno: 'radio-gabao-revolution', stream: 'https://stream.zeno.fm/2i3rymsgrbyvv', match: /gabao/i },
  { name: 'Radio Les Sambas Professionnels', zeno: 'radio-sambas-professionnels', stream: 'https://stream.zeno.fm/p8h4f321xuhvv', match: /sambas/i },
  { name: 'Radio Mimongo', zeno: 'radio-mimongo', stream: 'https://stream.zeno.fm/ka6k832gtuhvv', match: /mimongo/i },
]
export type PinnedRadio = Pin & { station: Station | null }

/** Associe chaque radio de la liste à un flux de l'annuaire (pur, testé) */
export function pinStations(pins: Pin[], stations: Station[]) {
  const used = new Set<string>(stations.filter((s) => pins.some((p) => p.stream && p.match.test(s.name))).map((s) => s.url))
  const pinned: PinnedRadio[] = pins.map((p) => {
    const st = p.stream ? { name: p.name, url: p.stream, country: 'GA', tags: 'Direct' }
      : stations.find((s) => !used.has(s.url) && p.match.test(s.name)) ?? null
    if (st) used.add(st.url)
    return { ...p, station: st }
  })
  // Radios avec flux d'abord (jouables), dans l'ordre de la liste ; puis celles à écouter en FM
  pinned.sort((a, b) => Number(!a.station) - Number(!b.station))
  return { pinned, others: stations.filter((s) => !used.has(s.url)) }
}

/** Radios gabonaises : liste épinglée + autres radios du Gabon trouvées dans l'annuaire */
export async function gabonRadios() {
  const ga = await radiosOf('GA').catch(() => [] as Station[])
  const first = pinStations(GABON_TOP, ga)
  // Radios épinglées absentes de la liste du pays : recherche par nom, toujours limitée au Gabon
  const missing = first.pinned.filter((p) => !p.station)
  const extra = (await Promise.all(missing.map((p) => searchRadios(p.name).catch(() => [] as Station[])))).flat().filter((s) => s.country === 'GA')
  const result = pinStations(GABON_TOP, [...ga, ...extra.filter((s) => !ga.some((g) => g.url === s.url))])
  // Flux web des radios gabonaises sur Zeno.fm, retrouvés par le serveur Clarys
  await Promise.all(result.pinned.filter((p) => !p.station && p.zeno).map(async (p) => {
    try {
      const r = await fetch(`/api/zeno/${p.zeno}`, { signal: AbortSignal.timeout(12000) })
      if (r.ok) { const { url } = await r.json(); p.station = { name: p.name, url, country: 'GA', tags: 'Zeno.fm' } }
    } catch { /* reste en FM */ }
  }))
  result.pinned.sort((a, b) => Number(!a.station) - Number(!b.station))
  if (!ga.length && !extra.length && !result.pinned.some((p) => p.station)) throw new Error('annuaire injoignable')
  return result
}

// Applis de musique : liens universels (ouvrent l'appli si elle est installée, sinon le site)
export const MUSIC_APPS = [
  { name: 'Spotify', url: 'https://open.spotify.com/' },
  { name: 'YouTube Music', url: 'https://music.youtube.com/' },
  { name: 'Deezer', url: 'https://www.deezer.com/' },
  { name: 'Boomplay', url: 'https://www.boomplay.com/' },
  { name: 'Audiomack', url: 'https://audiomack.com/' },
  { name: 'Apple Music', url: 'https://music.apple.com/' },
]

// ── Lecteur unique pour toute l'application ─────────────────────────────────
class Player {
  private audio = typeof Audio !== 'undefined' ? new Audio() : null
  private listeners = new Set<(s: MusicState) => void>()
  private ducks = new Set<symbol>()
  private volume = 1
  state: MusicState = { track: null, playing: false, loading: false, error: '', queue: [] }

  constructor() {
    const a = this.audio
    if (!a) return
    a.preload = 'none'
    a.addEventListener('playing', () => this.set({ playing: true, loading: false, error: '' }))
    a.addEventListener('pause', () => this.set({ playing: false }))
    a.addEventListener('waiting', () => this.set({ loading: true }))
    a.addEventListener('error', () => this.set({ playing: false, loading: false, error: this.state.track?.kind === 'radio' ? 'Cette radio ne répond pas, essayez-en une autre' : 'Fichier illisible' }))
    a.addEventListener('ended', () => this.next())
    const ms = navigator.mediaSession
    if (ms) {
      ms.setActionHandler('play', () => this.resume())
      ms.setActionHandler('pause', () => this.pause())
      try { ms.setActionHandler('nexttrack', () => this.next()) } catch { /* non pris en charge */ }
    }
  }
  subscribe(fn: (s: MusicState) => void) { this.listeners.add(fn); fn(this.state); return () => { this.listeners.delete(fn) } }
  private set(p: Partial<MusicState>) { this.state = { ...this.state, ...p }; this.listeners.forEach((f) => f(this.state)) }

  play(track: Track, queue: Track[] = []) {
    const a = this.audio
    if (!a) return
    a.src = track.url
    if (track.kind === 'radio') ev('radio')
    this.applyVolume()
    this.set({ track, queue, loading: true, error: '' })
    a.play().catch(() => this.set({ loading: false, playing: false, error: 'Lecture refusée : touchez ▶ pour démarrer' }))
    if (navigator.mediaSession) navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.kind === 'radio' ? 'Radio en direct' : 'Ma musique', album: 'Clarys', artwork: [{ src: track.logo ?? '/icon-512.png', sizes: '512x512' }] })
  }
  resume() { this.audio?.play().catch(() => {}) }
  pause() { this.audio?.pause() }
  toggle() { if (this.state.playing) this.pause(); else this.resume() }
  stop() { if (!this.audio) return; this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load(); this.set({ track: null, playing: false, loading: false, queue: [] }) }
  next() {
    const { queue, track } = this.state
    if (track?.kind !== 'file' || !queue.length) return
    const i = queue.findIndex((t) => t.url === track.url)
    const nxt = queue[(i + 1) % queue.length]
    if (nxt && nxt !== track) this.play(nxt, queue)
  }
  /**
   * Baisse la musique pendant que Clarys parle ou écoute. Renvoie la fonction qui la remonte ;
   * par sécurité, elle remonte seule au bout de `maxMs` (une voix coupée ne prévient pas toujours).
   */
  duck(maxMs = 20000) {
    const k = Symbol('duck'); this.ducks.add(k); this.applyVolume()
    const release = () => { if (this.ducks.delete(k)) this.applyVolume() }
    setTimeout(release, maxMs)
    return release
  }
  setVolume(v: number) { this.volume = v; this.applyVolume() }
  private applyVolume() { if (this.audio) this.audio.volume = this.ducks.size ? Math.min(0.15, this.volume) : this.volume }
}

export const music = new Player()

/** Musiques choisies sur le téléphone : lues localement, rien n'est envoyé sur Internet */
export function tracksFromFiles(files: FileList | File[]): Track[] {
  return [...files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(f.name))
    .map((f) => ({ title: f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' '), url: URL.createObjectURL(f), kind: 'file' as const }))
}
