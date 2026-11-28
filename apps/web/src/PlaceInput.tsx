// Météo-Route — © 2026 IDEAL Consulting
import { useEffect, useRef, useState } from 'react'
import type { Place } from './api'
import { searchPlaces, type MapNames } from './geocode'

type Props = { label: string; value: Place | null; onChange: (p: Place | null) => void; placeholder: string; onLocate?: () => void; mapNames?: MapNames }

export function PlaceInput({ label, value, onChange, placeholder, onLocate, mapNames }: Props) {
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

  return (
    <div className="field">
      <label>{label}</label>
      <div className="field-row">
        <input value={q} placeholder={placeholder} onChange={(e) => search(e.target.value)}
          onFocus={() => items.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
        {onLocate && <button type="button" className="ghost" onClick={onLocate} title="Utiliser ma position">◎</button>}
      </div>
      {open && state === 'loading' && items.length === 0 && <div className="suggest suggest-note">Recherche…</div>}
      {open && state === 'empty' && <div className="suggest suggest-note">Aucun lieu trouvé dans le Grand Libreville</div>}
      {open && items.length > 0 && (
        <ul className="suggest">
          {items.map((p, i) => (
            <li key={i}><button type="button" onMouseDown={() => { onChange(p); setOpen(false) }}>
              {p.name}{p.source === 'local' && <small> · repère</small>}{p.source === 'carte' && <small> · sur la carte</small>}
            </button></li>
          ))}
        </ul>
      )}
    </div>
  )
}
