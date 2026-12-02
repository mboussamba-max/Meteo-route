// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Pont entre l'agent Clarys (serveur) et l'appli : la conversation, l'état envoyé, et l'exécution des actions.
// Les contacts ne quittent jamais le téléphone : le serveur renvoie un nom, le téléphone le cherche localement.
import { GABON_TOP, music, searchRadios, type Pin } from './music.ts'
import { handleCall, loadContacts, type CallAction } from './contacts.ts'
import type { PoiCat } from './pois'
import type { Level, Place } from './api'

export type AgentAction = { name: string; args: Record<string, unknown> }
export type AgentCtx = { position?: { lat: number; lng: number } | null; navigating?: boolean; to?: { name: string } | null; eta?: string | null; radio?: string | null; tz?: string }
export type AgentReply = { reply: string; actions: AgentAction[] }

/** Ce que l'appli sait faire à la demande de Clarys (branché par App) */
export type Handlers = {
  ctx: () => AgentCtx
  route: (place: Place, opts: { start: boolean }) => void
  startGps: () => boolean
  stopGps: () => void
  showPois: (cats: PoiCat[]) => void
  report: (level: Level) => Promise<void>
  voice: (on: boolean) => void
  eta: () => { arriveAt: string; minutes: number; dest?: string } | null
}
export const bridge: { h: Handlers | null } = { h: null }

// Mémoire courte de la conversation (partagée entre la fenêtre Clarys et le GPS), jamais stockée
const history: { role: 'user' | 'assistant'; content: string }[] = []
const remember = (role: 'user' | 'assistant', content: string) => { history.push({ role, content }); history.splice(0, Math.max(0, history.length - 8)) }

export async function askAgent(text: string, fetcher: typeof fetch = fetch): Promise<AgentReply | null> {
  const ctx = { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(bridge.h?.ctx() ?? {}) }
  remember('user', text)
  try {
    const res = await fetcher('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: history, ctx }) })
    if (!res.ok) { history.pop(); return null } // agent indisponible : l'ancien assistant prend le relais
    const data = await res.json() as AgentReply
    if (data.reply) remember('assistant', data.reply)
    return { reply: data.reply ?? '', actions: Array.isArray(data.actions) ? data.actions : [] }
  } catch { history.pop(); return null }
}

// ── Radios : « Top FM 105.5 », « Radio Gabon », « Urban », « la 104.5 » ──
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
export function pinFor(name: string): Pin | null {
  const n = norm(name), freq = n.match(/\b(\d{2,3})[.,](\d)\b/)
  return GABON_TOP.find((p) => p.match.test(name) || p.match.test(n))
    ?? (freq ? GABON_TOP.find((p) => p.freq === `${freq[1]}.${freq[2]}`) : undefined)
    ?? GABON_TOP.find((p) => norm(p.name).includes(n.replace(/^radio\s+/, ''))) ?? null
}

export async function playRadio(name: string, fetcher: typeof fetch = fetch): Promise<string> {
  const pin = pinFor(name)
  let url = pin?.stream ?? null, title = pin?.name ?? name
  if (!url && pin?.zeno) { try { const r = await fetcher(`/api/zeno/${pin.zeno}`); if (r.ok) url = (await r.json()).url ?? null } catch { /* hors ligne */ } }
  if (!url) {
    try { const st = (await searchRadios(pin?.name ?? name))[0]; if (st) { url = st.url; title = st.name } } catch { /* annuaire indisponible */ }
  }
  if (!url) return pin?.freq ? `${pin.name} n’a pas de flux Internet : écoutez-la sur ${pin.freq} FM.` : `Je n’ai pas trouvé la radio « ${name} ».`
  music.play({ title, url, kind: 'radio' })
  return ''
}

const CATS: PoiCat[] = ['fuel', 'market', 'hotel', 'bank', 'atm']
const asPlace = (v: unknown): Place | null => {
  const p = v as Place | undefined
  return p && Number.isFinite(+p.lat) && Number.isFinite(+p.lng) ? { name: String(p.name ?? 'Destination'), lat: +p.lat, lng: +p.lng } : null
}

/**
 * Exécute les actions dans l'ordre. Renvoie les remarques à ajouter à la réponse (radio sans flux…)
 * et le bouton d'appel éventuel (le téléphone exige un geste pour ouvrir le composeur ou WhatsApp).
 */
export async function runActions(actions: AgentAction[], h: Handlers | null = bridge.h): Promise<{ notes: string[]; call: CallAction | null; closesChat: boolean }> {
  const notes: string[] = []
  let call: CallAction | null = null, closesChat = false
  if (!h) return { notes, call, closesChat }
  const wantsGps = actions.some((a) => a.name === 'demarrer_gps')
  for (const { name, args } of actions) {
    switch (name) {
      case 'afficher_itineraire': { const p = asPlace(args.destination); if (p) { h.route(p, { start: wantsGps || !!h.ctx().navigating }); closesChat = true } break }
      case 'demarrer_gps': if (!actions.some((a) => a.name === 'afficher_itineraire')) { if (h.startGps()) closesChat = true; else notes.push('Choisissez d’abord une destination.') } break
      case 'arreter_gps': h.stopGps(); break
      case 'lancer_radio': { const n = await playRadio(String(args.nom ?? '')); if (n) notes.push(n); break }
      case 'arreter_musique': music.stop(); break
      case 'appeler': case 'prevenir_arrivee': {
        const share = name === 'prevenir_arrivee'
        const r = handleCall({ who: String(args.contact ?? ''), channel: share ? 'share' : args.canal === 'whatsapp' ? 'whatsapp' : 'phone' }, loadContacts(), share ? h.eta() : null)
        call = r.action; if (!r.action) notes.push(r.text)
        break
      }
      case 'afficher_lieux': { const c = (Array.isArray(args.categories) ? args.categories : []).filter((x): x is PoiCat => CATS.includes(x as PoiCat)); if (c.length) { h.showPois(c); closesChat = true } break }
      case 'signaler_bouchon': { const l = Number(args.niveau); try { await h.report((l === 1 || l === 3 ? l : 2) as Level) } catch (e) { notes.push((e as Error).message) } break }
      case 'voix': h.voice(args.active !== false); break
    }
  }
  return { notes, call, closesChat }
}
