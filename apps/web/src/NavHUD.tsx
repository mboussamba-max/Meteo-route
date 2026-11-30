// Clarys — © 2026 IDEAL Consulting. Écran de guidage GPS.
import { LEVEL_COLOR, LEVEL_LABEL, fmtMin } from './api'
import { fmtDist } from './nav'
import type { NavView } from './useNavigation'
import { useEffect, useRef, useState } from 'react'
import { Voice, voiceSupported } from './voice'
import { music } from './music'
import { PendingCall, PhoneIcon } from './Contacts'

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

type Props = { v: NavView; onStop: () => void; onRecenter: () => void; onMute: () => void; onTalk: (text: string) => Promise<string>; onContacts: () => void }

// Conversation vocale avec Clarys pendant la conduite : une touche, on parle, elle répond à voix haute
function TalkButton({ onTalk }: { onTalk: (text: string) => Promise<string> }) {
  const [state, setState] = useState<'idle' | 'listening' | 'recording' | 'transcribing' | 'thinking'>('idle')
  const [heard, setHeard] = useState('')
  const [answer, setAnswer] = useState('')
  const voice = useRef<Voice | null>(null)
  const hide = useRef(0)
  const talkRef = useRef(onTalk)
  talkRef.current = onTalk

  useEffect(() => () => { voice.current?.stop(); window.clearTimeout(hide.current) }, [])

  const show = (q: string, a: string) => {
    setHeard(q); setAnswer(a)
    window.clearTimeout(hide.current)
    hide.current = window.setTimeout(() => { setHeard(''); setAnswer('') }, 12000)
  }

  const unduck = useRef<() => void>(() => {})
  const press = () => {
    if (voice.current?.active) { voice.current.stop(); return }
    unduck.current(); unduck.current = music.duck(30000) // le micro n'entend pas la musique
    if ('speechSynthesis' in window) speechSynthesis.cancel() // Clarys se tait quand on lui parle
    voice.current ??= new Voice({
      onPartial: (t) => { setHeard(t); setAnswer('') },
      onFinal: async (t) => {
        setState('thinking'); show(t, '…')
        const a = await talkRef.current(t)
        show(t, a); setState('idle'); unduck.current()
      },
      onState: (st) => { if (st === 'idle') unduck.current(); setState((cur) => (cur === 'thinking' && st === 'idle' ? cur : st)) },
      onError: (m) => { unduck.current(); show('', m); if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(m); u.lang = 'fr-FR'; speechSynthesis.speak(u) } },
    })
    window.clearTimeout(hide.current); setHeard(''); setAnswer('')
    voice.current.start()
  }

  if (!voiceSupported()) return null
  const label = state === 'listening' ? 'Je vous écoute…' : state === 'recording' ? 'Parlez, touchez pour envoyer' : state === 'transcribing' || state === 'thinking' ? 'Clarys réfléchit…' : 'Parler à Clarys'
  return (
    <>
      {(heard || answer) && (
        <div className="talk-bubble" role="status" aria-live="polite">
          {heard && <p className="talk-q">« {heard} »</p>}
          {answer && <p className="talk-a"><b>Clarys</b> {answer}</p>}
        </div>
      )}
      <button className={`talk ${state !== 'idle' ? 'on' : ''}`} onClick={press} disabled={state === 'transcribing' || state === 'thinking'} aria-label={label}>
        <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        <span>{label}</span>
      </button>
    </>
  )
}

export function NavHUD({ v, onStop, onRecenter, onMute, onTalk, onContacts }: Props) {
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
      </div>

      <TalkButton onTalk={onTalk} />
      <PendingCall />
      <button className="nav-contacts" onClick={onContacts} aria-label="Contacts et appels"><PhoneIcon /></button>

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
