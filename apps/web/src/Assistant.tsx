// Clarys — © 2026 IDEAL Consulting. Clarys, l’assistante trafic : on lui pose une question, elle analyse et conseille.
import { useEffect, useRef, useState } from 'react'
import { fmtMin, type Place } from './api'
import { parseQuestion, type AssistantReply } from './ask'
import { searchPlaces, type MapNames } from './geocode'
import { Voice, voiceSupported } from './voice'
import { handleCall, loadContacts, parseCall, type CallAction } from './contacts'
import { CallButton } from './Contacts'
import { askAgent, runActions } from './agent'

type Msg =
  | { who: 'me'; text: string }
  | { who: 'bot'; text: string; reply?: AssistantReply; pick?: boolean; action?: CallAction | null }
  | { who: 'wait' }

type Props = {
  open: boolean; onClose: () => void
  from: Place | null; to: Place | null; mapNames: MapNames
  onShowRoute: (place: Place) => void; onPick: () => void
  onAgentDone?: (text: string, byVoice: boolean) => void
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const TREND = { hausse: { label: 'En hausse', cls: 'up' }, baisse: { label: 'En baisse', cls: 'down' }, stable: { label: 'Stable', cls: 'flat' } }

function speak(text: string) {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; u.rate = 1.05
  speechSynthesis.speak(u)
}

// Petit graphique : durée du trajet selon l'heure de départ
function Forecast({ advice }: { advice: NonNullable<AssistantReply['advice']> }) {
  const max = Math.max(...advice.forecast.map((f) => f.eta))
  return (
    <div className="fc" aria-label="Durée du trajet selon l’heure de départ">
      {advice.forecast.map((f) => {
        const best = f.offset === advice.best.offset
        return (
          <div key={f.offset} className={`fc-row ${best ? 'best' : ''}`}>
            <span className="fc-when">{f.offset === 0 ? 'Maint.' : hhmm(f.departAt)}</span>
            <span className="fc-bar"><i style={{ width: `${Math.max(8, (f.eta / max) * 100)}%` }} /></span>
            <span className="fc-eta">{fmtMin(f.eta)}</span>
          </div>
        )
      })}
    </div>
  )
}

export function Assistant({ open, onClose, from, to, mapNames, onShowRoute, onPick, onAgentDone }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>([{ who: 'bot', text: 'Bonjour, je suis Clarys. Dites-moi où vous allez, ce que vous voulez écouter ou qui appeler : je m’en occupe. Par exemple : « Je veux aller à Glass, quel est le meilleur itinéraire ? » ou « Lance Top FM ».' }])
  const [text, setText] = useState('')
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'recording' | 'transcribing'>('idle')
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const voice = useRef<Voice | null>(null)

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs])
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 50) }, [open])

  const ask = async (question: string, byVoice = false) => {
    const q = question.trim()
    if (!q) return
    setText('')
    setMsgs((m) => [...m, { who: 'me', text: q }, { who: 'wait' }])
    const say = (msg: Msg) => setMsgs((m) => [...m.filter((x) => x.who !== 'wait'), msg])
    const callReq = parseCall(q)
    if (callReq) { const r = handleCall(callReq, loadContacts(), null); say({ who: 'bot', text: r.text, action: r.action }); return }

    // Clarys agent : comprend, agit (trajet, radio, GPS, appel, lieux utiles…) puis répond
    const agent = await askAgent(q)
    if (agent) {
      const done = await runActions(agent.actions)
      const text = [agent.reply, ...done.notes].filter(Boolean).join(' ') || 'C’est fait.'
      if (done.closesChat) onAgentDone?.(text, byVoice) // la carte reprend la main : la réponse s'affiche dessus
      say({ who: 'bot', text, action: done.call })
      if (byVoice && !done.closesChat) speak(text)
      return
    }

    const { placeText, wantsTiming } = parseQuestion(q)
    let place: Place | null = null
    if (placeText) {
      try { place = (await searchPlaces(placeText, mapNames))[0] ?? null } catch { place = null }
    } else if (to) place = to // « Je pars maintenant ? » : la destination déjà choisie

    if (!place) {
      say({ who: 'bot', pick: true, text: placeText
        ? `Je ne trouve pas « ${placeText} ». Essayez un nom de quartier voisin, ou placez un point sur la carte.`
        : 'De quel endroit parlez-vous ? Par exemple : « situation à PK8 » ou « je pars maintenant pour Owendo ? »' })
      return
    }
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q, place, from: from ? { lat: from.lat, lng: from.lng } : null, wantsTiming: wantsTiming || !!from, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      })
      const data = await res.json()
      if (!res.ok) { say({ who: 'bot', text: data.error ?? 'Je n’ai pas pu analyser pour le moment.', pick: true }); return }
      say({ who: 'bot', text: data.answer, reply: data })
      if (byVoice) speak(data.answer)
    } catch {
      say({ who: 'bot', text: 'Connexion impossible pour le moment. Vérifiez votre réseau et réessayez.' })
    }
  }

  const askRef = useRef(ask)
  askRef.current = ask

  // Micro : dictée du navigateur, ou enregistrement transcrit par le serveur en secours
  const listen = () => {
    if (voice.current?.active) { voice.current.stop(); return }
    speechSynthesis?.cancel()
    voice.current ??= new Voice({
      onPartial: (t) => setText(t),
      onFinal: (t) => askRef.current(t, true),
      onState: setVoiceState,
      onError: (m) => setMsgs((ms) => [...ms, { who: 'bot', text: m }]),
    })
    voice.current.start()
  }
  useEffect(() => () => voice.current?.stop(), [])

  const suggestions = [
    'Je veux aller à Glass, quel est le meilleur itinéraire ?',
    'Lance Top FM',
    to ? `Je pars maintenant ou plus tard pour ${to.name.split(',')[0]} ?` : 'Où est la station-service la plus proche ?',
    'Ça roule à Nzeng-Ayong ?',
  ]

  if (!open) return null
  return (
    <section className="chat" role="dialog" aria-label="Clarys, assistante trafic">
      <header className="chat-head">
        <img src="/logo.svg" alt="" width="34" height="34" />
        <div><strong>Clarys</strong><small>Votre assistante de route · elle agit pour vous</small></div>
        <button className="chat-close" onClick={onClose} aria-label="Fermer l’assistant">×</button>
      </header>

      <div className="chat-body">
        {msgs.map((m, i) => m.who === 'wait' ? (
          <div key={i} className="bubble bot wait"><i /><i /><i /></div>
        ) : m.who === 'me' ? (
          <div key={i} className="bubble me">{m.text}</div>
        ) : (
          <div key={i} className="bubble bot">
            <p>{m.text}</p>
            {m.action && <CallButton action={m.action} />}
            {m.reply && (
              <>
                <div className="chips">
                  <span className={`chip state`}>{m.reply.zone.state}</span>
                  <span className={`chip trend ${TREND[m.reply.zone.trend].cls}`}>{TREND[m.reply.zone.trend].label}</span>
                  {m.reply.advice && <span className={`chip verdict ${m.reply.advice.verdict}`}>{m.reply.advice.verdict === 'maintenant' ? 'Partez maintenant' : `Partez vers ${hhmm(m.reply.advice.best.departAt)}`}</span>}
                </div>
                {m.reply.advice && <Forecast advice={m.reply.advice} />}
                <button className="primary small" onClick={() => onShowRoute(m.reply!.place)}>Voir le trajet sur la carte</button>
              </>
            )}
            {m.pick && <button className="ghost-text" onClick={onPick}>Placer un point sur la carte</button>}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {msgs.length <= 1 && (
        <div className="chat-suggest">
          {suggestions.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}
        </div>
      )}

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); ask(text) }}>
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} aria-label="Votre question"
          placeholder={voiceState === 'listening' ? 'Je vous écoute…' : voiceState === 'recording' ? 'Parlez, puis touchez le micro pour envoyer' : voiceState === 'transcribing' ? 'Transcription en cours…' : 'Posez votre question…'} />
        {voiceSupported() && (
          <button type="button" className={`mic ${voiceState !== 'idle' ? 'on' : ''}`} onClick={listen} disabled={voiceState === 'transcribing'}
            aria-label={voiceState === 'idle' ? 'Poser la question à voix haute' : 'Arrêter et envoyer'}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        )}
        <button className="send primary" disabled={!text.trim()} aria-label="Envoyer">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 12l16-8-6 16-2-6-8-2z" fill="currentColor" /></svg>
        </button>
      </form>
      {!from && <p className="chat-note">Activez votre position pour recevoir un conseil d’heure de départ.</p>}
    </section>
  )
}
