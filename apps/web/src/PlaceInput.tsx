// Clarys — © 2026 IDEAL Consulting
import { useEffect, useRef, useState } from 'react'
import type { Place } from './api'
import { searchPlaces, type MapNames } from './geocode'

type Props = { label: string; value: Place | null; onChange: (p: Place | null) => void; placeholder: string; onLocate?: () => void; mapNames?: MapNames; onPick?: () => void; onClear?: () => void }

export function PlaceInput({ label, value, onChange, placeholder, onLocate, mapNames, onPick, onClear }: Props) {
  const [q, setQ] = useState(value?.name ?? '')
  const [items, setItems] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const timer = useRef<number>(undefined)
  const reqId = useRef(0)
  const [state, setState] = useState<'idle' | 'loading' | 'empty'>('idle')

  useEffect(() => setQ(value?.name ?? ''), [value])

  const search = (text: string) => {
    setQ(text)
    onChange(null)
    window.clearTimeout(timer.current)
    if (text.trim().length < 2) { setItems([]); setState('idle'); return }
    timer.current = window.setTimeout(async () => {
      const id = ++reqId.current
      setState('loading'); setOpen(true)
      try {
        const res = await searchPlaces(text.trim(), mapNames)
        if (id !== reqId.current) return // une recherche plus récente a pris le relais
        setItems(res); setState(res.length ? 'idle' : 'empty')
      } catch { if (id === reqId.current) setState('idle') }
    }, 300)
  }

  // Annule la recherche : vide le champ, les suggestions et la sélection
  const clear = () => {
    window.clearTimeout(timer.current); reqId.current++
    setQ(''); setItems([]); setState('idle'); setOpen(false)
    onChange(null); onClear?.()
  }

  return (
    <div className="field">
      <label>{label}</label>
      <div className="field-row">
        <div className="input-wrap">
          <input value={q} placeholder={placeholder} onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') clear() }}
            onFocus={() => items.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
          {q && <button type="button" className="clear" onClick={clear} aria-label={`Effacer ${label.toLowerCase()}`} title="Effacer">×</button>}
        </div>
        {onLocate && <button type="button" className="ghost" onClick={onLocate} title="Utiliser ma position" aria-label="Utiliser ma position">◎</button>}
        {onPick && (
          <button type="button" className="ghost" onClick={onPick} title="Choisir un point sur la carte" aria-label="Choisir un point sur la carte">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z" fill="currentColor" /><circle cx="12" cy="9" r="2.6" fill="var(--bg)" /></svg>
          </button>
        )}
      </div>
      {open && state === 'loading' && items.length === 0 && <div className="suggest suggest-note">Recherche…</div>}
      {open && state === 'empty' && (
        <div className="suggest suggest-note">
          Aucun lieu trouvé en Afrique ni en France.
          {onPick && <button type="button" className="pick-link" onMouseDown={() => { setOpen(false); onPick() }}>Placer un point sur la carte</button>}
        </div>
      )}
      {open && items.length > 0 && (
        <ul className="suggest">
          {items.map((p, i) => (
            <li key={i}><button type="button" onMouseDown={() => { onChange(p); setOpen(false) }}>
              {p.name}{p.source === 'local' && <small> · repère</small>}{p.source === 'carte' && <small> · sur la carte</small>}
            </button></li>
          ))}
          {onPick && <li><button type="button" className="pick-link" onMouseDown={() => { setOpen(false); onPick() }}>Pas dans la liste ? Placer un point sur la carte</button></li>}
        </ul>
      )}
    </div>
  )
}
