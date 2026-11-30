// Météo-Route — © 2026 IDEAL Consulting. Saisie vocale de l'assistant.
// 1. Dictée du navigateur (Chrome, Safari, Edge) : instantanée, texte affiché pendant qu'on parle.
// 2. Secours : enregistrement du micro transcrit par le serveur (Gemini) — Firefox, navigateurs intégrés,
//    ou quand la dictée échoue (réseau, service indisponible).

type SRResult = { isFinal: boolean; 0: { transcript: string } }
type SR = {
  lang: string; interimResults: boolean; continuous: boolean
  start: () => void; stop: () => void; abort: () => void
  onresult: ((e: { resultIndex: number; results: ArrayLike<SRResult> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }
const Dictation = W.SpeechRecognition ?? W.webkitSpeechRecognition

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
export const voiceSupported = () => !!Dictation || canRecord()

export type VoiceEvents = {
  onPartial: (text: string) => void      // texte provisoire pendant qu'on parle
  onFinal: (text: string) => void        // question complète
  onState: (s: 'idle' | 'listening' | 'recording' | 'transcribing') => void
  onError: (message: string) => void
}

const MESSAGES: Record<string, string> = {
  'not-allowed': 'Le micro est bloqué. Autorisez-le : touchez le cadenas à côté de l’adresse du site › Autorisations › Micro.',
  'service-not-allowed': 'La dictée est désactivée sur cet appareil. J’essaie l’enregistrement à la place.',
  'audio-capture': 'Aucun micro détecté sur cet appareil.',
  'no-speech': 'Je n’ai rien entendu. Touchez le micro et parlez juste après le signal.',
}

export class Voice {
  private rec: SR | null = null
  private media: MediaRecorder | null = null
  private stopTimer = 0
  private useRecorder = !Dictation
  private ev: VoiceEvents
  constructor(ev: VoiceEvents) { this.ev = ev }

  get active() { return !!this.rec || !!this.media }

  start() {
    if (this.useRecorder) return this.record()
    try { this.dictate() } catch { this.useRecorder = true; this.record() }
  }

  stop() {
    this.rec?.stop()
    if (this.media && this.media.state !== 'inactive') this.media.stop()
  }

  // ---- 1. Dictée du navigateur
  private dictate() {
    const r = new Dictation!()
    this.rec = r
    r.lang = 'fr-FR'; r.interimResults = true; r.continuous = false
    let finalText = '', gotFinal = false, failed = false
    r.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript
        if (e.results[i].isFinal) finalText += t; else interim += t
      }
      this.ev.onPartial((finalText + interim).trim())
      if (finalText) gotFinal = true
    }
    r.onerror = (e) => {
      failed = true
      // Service de dictée injoignable ou refusé : on bascule sur l'enregistrement
      if (['network', 'service-not-allowed', 'language-not-supported'].includes(e.error) && canRecord()) {
        this.useRecorder = true
        if (e.error === 'service-not-allowed') this.ev.onError(MESSAGES['service-not-allowed'])
        this.rec = null
        this.record()
        return
      }
      if (e.error !== 'aborted') this.ev.onError(MESSAGES[e.error] ?? `La dictée a échoué (${e.error}).`)
    }
    r.onend = () => {
      if (this.rec !== r) return
      this.rec = null
      if (!failed) this.ev.onState('idle')
      if (!failed && gotFinal) this.ev.onFinal(finalText.trim())
      else if (!failed && !gotFinal) this.ev.onError(MESSAGES['no-speech'])
      if (failed && !this.media) this.ev.onState('idle')
    }
    this.ev.onState('listening')
    r.start()
  }

  // ---- 2. Enregistrement + transcription serveur
  private async record() {
    if (!canRecord()) { this.ev.onError('La saisie vocale n’est pas disponible sur ce navigateur.'); this.ev.onState('idle'); return }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (err) {
      const name = (err as DOMException).name
      this.ev.onError(name === 'NotAllowedError' ? MESSAGES['not-allowed'] : name === 'NotFoundError' ? MESSAGES['audio-capture'] : 'Impossible d’accéder au micro.')
      this.ev.onState('idle'); return
    }
    const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? ''
    const media = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    this.media = media
    const chunks: Blob[] = []
    media.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    media.onstop = async () => {
      window.clearTimeout(this.stopTimer)
      stream.getTracks().forEach((t) => t.stop())
      this.media = null
      const blob = new Blob(chunks, { type: (media.mimeType || type || 'audio/webm').split(';')[0] })
      if (blob.size < 2000) { this.ev.onError(MESSAGES['no-speech']); this.ev.onState('idle'); return }
      this.ev.onState('transcribing')
      try {
        const res = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': blob.type }, body: blob })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? 'Transcription impossible')
        if (data.text) { this.ev.onPartial(data.text); this.ev.onFinal(data.text) }
        else this.ev.onError(MESSAGES['no-speech'])
      } catch (e) {
        this.ev.onError((e as Error).message)
      } finally { this.ev.onState('idle') }
    }
    media.start()
    this.ev.onState('recording')
    this.stopTimer = window.setTimeout(() => this.stop(), 12000) // 12 s maximum
  }
}
