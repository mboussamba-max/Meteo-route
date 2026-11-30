// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Musique dans Clarys : radios en direct (annuaire libre Radio Browser), musiques du téléphone,
// et raccourcis vers les applis de streaming. La voix du GPS baisse la musique quand elle parle.

export type Track = { title: string; url: string; kind: 'radio' | 'file'; logo?: string }
export type Station = { name: string; url: string; logo?: string; country: string; tags: string }
export type MusicState = { track: Track | null; playing: boolean; loading: boolean; error: string; queue: Track[] }

// Serveurs miroirs de l'annuaire communautaire radio-browser.info (gratuit, sans clé)
const RB = ['https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info', 'https://de1.api.radio-browser.info']

async function rb(path: string): Promise<Station[]> {
  let last: unknown
  for (const host of RB) {
    try {
      const res = await fetch(`${host}/json/${path}`, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(String(res.status))
      const rows = await res.json() as { name: string; url_resolved: string; favicon: string; countrycode: string; tags: string; lastcheckok: number }[]
      // Uniquement les flux https qui fonctionnent (un site https ne peut pas lire un flux http)
      const seen = new Set<string>()
      return rows.filter((r) => r.lastcheckok && r.url_resolved?.startsWith('https://'))
        .filter((r) => { const k = r.name.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
        .map((r) => ({ name: r.name.trim(), url: r.url_resolved, logo: r.favicon?.startsWith('https://') ? r.favicon : undefined, country: r.countrycode, tags: r.tags }))
    } catch (e) { last = e }
  }
  throw last
}
const q = 'hidebroken=true&order=clickcount&reverse=true'
/** Radios d'un pays (par défaut le Gabon), les plus écoutées d'abord */
export const radiosOf = (cc = 'GA') => rb(`stations/bycountrycodeexact/${cc}?${q}&limit=60`)
/** Recherche d'une radio par nom, dans toute l'Afrique et au-delà */
export const searchRadios = (name: string) => rb(`stations/byname/${encodeURIComponent(name)}?${q}&limit=30`)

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
