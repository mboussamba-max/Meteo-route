// Météo-Route — © 2026 IDEAL Consulting
import { useEffect, useRef, useState } from 'react'
import { api, type Place } from './api'

type Props = { label: string; value: Place | null; onChange: (p: Place | null) => void; placeholder: string; onLocate?: () => void }

export function PlaceInput({ label, value, onChange, placeholder, onLocate }: Props) {
  const [q, setQ] = useState(value?.name ?? '')
  const [items, setItems] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const timer = useRef<number>(undefined)

  useEffect(() => setQ(value?.name ?? ''), [value])

  const search = (text: string) => {
    setQ(text)
    onChange(null)
    window.clearTimeout(timer.current)
    if (text.trim().length < 2) return setItems([])
    timer.current = window.setTimeout(async () => {
      try { setItems(await api.geocode(text)); setOpen(true) } catch { setItems([]) }
    }, 350)
  }

  return (
    <div className="field">
      <label>{label}</label>
      <div className="field-row">
        <input value={q} placeholder={placeholder} onChange={(e) => search(e.target.value)}
          onFocus={() => items.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
        {onLocate && <button type="button" className="ghost" onClick={onLocate} title="Utiliser ma position">◎</button>}
      </div>
      {open && items.length > 0 && (
        <ul className="suggest">
          {items.map((p, i) => (
            <li key={i}><button type="button" onMouseDown={() => { onChange(p); setOpen(false) }}>
              {p.name}{p.source === 'local' && <small> · repère</small>}
            </button></li>
          ))}
        </ul>
      )}
    </div>
  )
}
