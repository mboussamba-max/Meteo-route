// Météo-Route — © 2026 IDEAL Consulting. Écran de guidage GPS.
import { LEVEL_COLOR, LEVEL_LABEL, fmtMin } from './api'
import { fmtDist } from './nav'
import type { NavView } from './useNavigation'

function Maneuver({ icon }: { icon: string }) {
  if (icon === 'arrive') return <svg viewBox="0 0 48 48" className="mnv"><path d="M24 4c-8 0-14 6-14 14 0 10 14 26 14 26s14-16 14-26c0-8-6-14-14-14z" fill="currentColor" /><circle cx="24" cy="18" r="5" fill="#0b6e4f" /></svg>
  if (icon === 'roundabout') return <svg viewBox="0 0 48 48" className="mnv"><circle cx="24" cy="26" r="9" fill="none" stroke="currentColor" strokeWidth="5" /><path d="M24 4v13M17 10l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg>
  const a = Number(icon) || 0
  return (
    <svg viewBox="0 0 48 48" className="mnv">
      <g transform={`rotate(${a} 24 30)`}>
        <path d="M24 44V14M13 24l11-11 11 11" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

type Props = { v: NavView; onStop: () => void; onRecenter: () => void; onMute: () => void }

export function NavHUD({ v, onStop, onRecenter, onMute }: Props) {
  const arrival = new Date(Date.now() + v.etaSec * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <div className="nav-top">
        {v.step && (
          <div className="nav-step">
            <Maneuver icon={v.step.icon} />
            <div>
              <div className="nav-dist">{v.arrived ? 'Arrivé' : fmtDist(v.step.dist)}</div>
              <div className="nav-text">{v.arrived ? 'Vous êtes à destination' : v.step.text}</div>
            </div>
          </div>
        )}
        {v.then && <div className="nav-then">Puis : {v.then}</div>}
        {v.jamAhead && !v.arrived && (
          <div className="nav-jam" style={{ background: LEVEL_COLOR[v.jamAhead.level] }}>
            {LEVEL_LABEL[v.jamAhead.level]} dans {fmtDist(v.jamAhead.dist)} · {v.jamAhead.name}
          </div>
        )}
        {v.rerouting && <div className="nav-then">Recalcul de l'itinéraire…</div>}
        {v.simulated && <div className="nav-sim">Simulation</div>}
      </div>

      <div className="nav-bottom">
        <div className="nav-eta">
          <strong>{v.arrived ? '—' : fmtMin(v.etaSec)}</strong>
          <span>{fmtDist(v.remaining)} · arrivée {arrival}</span>
        </div>
        <div className="nav-speed"><b>{v.speedKmh}</b><small>km/h</small></div>
        <div className="nav-actions">
          {!v.follow && <button onClick={onRecenter}>Recentrer</button>}
          <button onClick={onMute} aria-pressed={v.muted}>{v.muted ? 'Voix off' : 'Voix on'}</button>
          <button className="stop" onClick={onStop}>{v.arrived ? 'Terminer' : 'Arrêter'}</button>
        </div>
      </div>
    </>
  )
}
