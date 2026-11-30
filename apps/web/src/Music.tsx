// Clarys — © 2026 IDEAL Consulting. Écran Musique + mini-lecteur.
import { useEffect, useRef, useState } from 'react'
import { GABON_TOP, MUSIC_APPS, gabonRadios, pinStations, music, searchRadios, tracksFromFiles, type MusicState, type PinnedRadio, type Station, type Track } from './music'

export function useMusic() {
  const [st, setSt] = useState<MusicState>(music.state)
  useEffect(() => music.subscribe(setSt), [])
  return st
}

const Note = () => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 18V6l11-2v12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /><circle cx="6.5" cy="18" r="2.7" fill="currentColor" /><circle cx="17.5" cy="16" r="2.7" fill="currentColor" /></svg>
const PlayIcon = ({ on }: { on: boolean }) => on
  ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
  : <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" /></svg>

/** Bouton d'ouverture + mini-lecteur (visible aussi pendant le GPS) */
export function MusicBar({ onOpen, compact }: { onOpen: () => void; compact?: boolean }) {
  const m = useMusic()
  // Lecteur réduit : une simple pastille qui libère la carte (choix gardé d'une fois sur l'autre)
  const [small, setSmall] = useState(() => { try { return localStorage.getItem('clarys.player.small') === '1' } catch { return false } })
  const reduce = (v: boolean) => { setSmall(v); try { localStorage.setItem('clarys.player.small', v ? '1' : '0') } catch { /* sans stockage */ } }
  if (!m.track) return (
    <button className={`music-fab ${compact ? 'compact' : ''}`} onClick={onOpen} aria-label="Musique"><Note /><span>Musique</span></button>
  )
  if (small && !compact) return (
    <button className={`music-pill ${m.playing ? 'on' : ''}`} onClick={() => reduce(false)} aria-label={`${m.track.title} — agrandir le lecteur`} title={m.track.title}>
      {m.playing ? <span className="eq" aria-hidden="true"><i /><i /><i /></span> : <Note />}
    </button>
  )
  return (
    <div className={`music-mini ${compact ? 'compact' : ''}`}>
      <button className="mm-play" onClick={() => music.toggle()} aria-label={m.playing ? 'Pause' : 'Lecture'}>{m.loading ? <i className="mm-spin" /> : <PlayIcon on={m.playing} />}</button>
      <button className="mm-title" onClick={onOpen}><small>{m.track.kind === 'radio' ? 'Radio en direct' : 'Ma musique'}</small><span>{m.track.title}</span></button>
      <button className="mm-reduce" onClick={() => reduce(true)} aria-label="Réduire le lecteur" title="Réduire"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
      <button className="mm-close" onClick={() => music.stop()} aria-label="Arrêter la musique">×</button>
    </div>
  )
}

export function MusicPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const m = useMusic()
  const [tab, setTab] = useState<'radio' | 'files' | 'apps'>('radio')
  const [stations, setStations] = useState<Station[] | null>(null)
  const [pinned, setPinned] = useState<PinnedRadio[]>(() => pinStations(GABON_TOP, []).pinned)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [err, setErr] = useState('')
  const [files, setFiles] = useState<Track[]>([])
  const fileInput = useRef<HTMLInputElement>(null)

  const load = async (name?: string) => {
    setStations(null); setErr(''); setSearching(!!name)
    try {
      if (name) setStations(await searchRadios(name))
      else { const r = await gabonRadios(); setPinned(r.pinned); setStations(r.others) }
    } catch { setStations([]); setErr('Annuaire des radios injoignable : les fréquences FM restent affichées.') }
  }
  const row = (key: string, title: string, sub: string, st: Station | null) => {
    const on = !!st && m.track?.url === st.url
    return (
      <li key={key}>
        <button className={`${on ? 'on' : ''} ${st ? '' : 'fm-only'}`} disabled={!st}
          onClick={() => st && (on ? music.toggle() : music.play({ title, url: st.url, kind: 'radio', logo: st.logo }))}>
          {st?.logo ? <img src={st.logo} alt="" width="36" height="36" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} /> : <span className="ph"><Note /></span>}
          <span><strong>{title}</strong><small>{sub}</small></span>
          {st ? <PlayIcon on={on && m.playing} /> : <span className="fm-tag">FM</span>}
        </button>
      </li>
    )
  }
  useEffect(() => { if (open && tab === 'radio' && stations === null) load() }, [open, tab]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null
  return (
    <div className="music" role="dialog" aria-label="Musique">
      <header className="chat-head">
        <Note />
        <div><strong>Musique</strong><small>La voix de Clarys baisse le son quand elle parle</small></div>
        <button className="chat-close" onClick={onClose} aria-label="Fermer">×</button>
      </header>
      <nav className="music-tabs">
        {([['radio', 'Radios'], ['files', 'Mes musiques'], ['apps', 'Applis']] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>

      <div className="music-body">
        {tab === 'radio' && (<>
          <form className="music-search" onSubmit={(e) => { e.preventDefault(); load(query.trim() || undefined) }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher une radio (ex. RFI, Africa N°1)" />
            <button>OK</button>
          </form>
          {err && <p className="music-err">{err}</p>}
          {!searching && (<>
            <h3 className="music-h">🇬🇦 Radios gabonaises</h3>
            <ul className="music-list">
              {pinned.map((p) => row(`pin-${p.name}`, p.name,
                [p.freq && `${p.freq} FM Libreville`, p.station ? 'En direct sur Clarys' : err ? '' : stations === null ? 'Recherche du flux…' : p.freq ? 'Écoute en FM uniquement' : 'Flux indisponible pour le moment'].filter(Boolean).join(' · '), p.station))}
            </ul>
            {!!stations?.length && <h3 className="music-h">Autres radios du Gabon</h3>}
          </>)}
          {searching && <p className="fine">Résultats de recherche · <button type="button" className="ghost-text" onClick={() => { setQuery(''); load() }}>Revenir aux radios gabonaises</button></p>}
          {stations === null && searching && <p className="fine">Chargement…</p>}
          {searching && stations?.length === 0 && !err && <p className="fine">Aucune radio trouvée. Essayez un autre nom.</p>}
          <ul className="music-list">
            {stations?.map((s) => row(s.url, s.name, [s.country, s.tags.split(',').slice(0, 2).join(' · ')].filter(Boolean).join(' · '), s))}
          </ul>
        </>)}

        {tab === 'files' && (<>
          <input ref={fileInput} type="file" accept="audio/*" multiple hidden
            onChange={(e) => { if (e.target.files?.length) { const t = tracksFromFiles(e.target.files); setFiles(t); if (t[0]) music.play(t[0], t) } }} />
          <button className="primary" onClick={() => fileInput.current?.click()}>Choisir des musiques sur le téléphone</button>
          <p className="fine">Lues directement sur votre téléphone, rien n’est envoyé sur Internet. Fonctionne sans connexion.</p>
          <ul className="music-list">
            {files.map((t) => {
              const on = m.track?.url === t.url
              return <li key={t.url}><button className={on ? 'on' : ''} onClick={() => on ? music.toggle() : music.play(t, files)}><span className="ph"><Note /></span><span><strong>{t.title}</strong></span><PlayIcon on={on && m.playing} /></button></li>
            })}
          </ul>
        </>)}

        {tab === 'apps' && (<>
          <p className="fine">Ouvre votre appli de musique. Revenez ensuite sur Clarys : le guidage vocal continue par-dessus votre musique.</p>
          <div className="music-apps">
            {MUSIC_APPS.map((a) => <a key={a.name} href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a>)}
          </div>
        </>)}

        {m.error && <p className="music-err">{m.error}</p>}
      </div>
      <footer className="music-foot">Radios : annuaire libre radio-browser.info · © {new Date().getFullYear()} IDEAL Consulting</footer>
    </div>
  )
}
