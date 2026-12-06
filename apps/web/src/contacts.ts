// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Contacts et appels. Les contacts choisis restent SUR LE TÉLÉPHONE (jamais envoyés au serveur).
// Appel classique : lien tel: (le téléphone ouvre le composeur). WhatsApp : lien wa.me (ouvre la
// conversation ; on touche ensuite l'icône d'appel de WhatsApp — WhatsApp ne permet pas de lancer
// un appel directement depuis une autre application).
import { stripWake } from './navIntents.ts'

export type Contact = { id: string; name: string; tel: string } // tel au format international (+241…)
export type CallChannel = 'phone' | 'whatsapp' | 'share' | 'pick'
export type CallAction = { channel: CallChannel; contact: Contact; url: string; label: string; then?: CallChannel; text?: string }

const KEY = 'clarys.contacts.v1'

// ── Numéros ─────────────────────────────────────────────────────────────────
// Gabon : 9 chiffres en local (077 12 34 56) depuis 2024 ; en international +241 suivi des 8 chiffres
// sans le 0. Les anciens numéros à 8 chiffres sont convertis (07→077, 06→066, 05→065, 02→062, 04→074, 01→011).
const OLD_TO_NEW: Record<string, string> = { '1': '11', '2': '62', '4': '74', '5': '65', '6': '66', '7': '77' }

export function normalizeTel(raw: string): string | null {
  const t = String(raw ?? '').trim()
  let d = t.replace(/[^\d+]/g, '')
  if (d.startsWith('00')) d = '+' + d.slice(2)
  if (d.startsWith('+')) {
    const n = d.slice(1).replace(/\D/g, '')
    if (n.startsWith('2410') && n.length === 12) return '+241' + n.slice(4)                 // +241 077… → sans le 0
    if (n.startsWith('2410') && n.length === 11 && OLD_TO_NEW[n[4]]) return '+241' + OLD_TO_NEW[n[4]] + n.slice(5) // ancien +241 07 12 34 56
    if (n.startsWith('241') && n.length === 10 && OLD_TO_NEW[n[3]]) return '+241' + OLD_TO_NEW[n[3]] + n.slice(4) // ancien +241 07…
    return n.length >= 8 && n.length <= 15 ? '+' + n : null
  }
  if (/^0\d{8}$/.test(d)) return '+241' + d.slice(1)                                       // 077 12 34 56
  if (/^0\d{7}$/.test(d) && OLD_TO_NEW[d[1]]) return '+241' + OLD_TO_NEW[d[1]] + d.slice(2) // ancien 07 12 34 56
  if (/^[1-7]\d{7}$/.test(d)) return '+241' + d                                            // 77 12 34 56
  return null
}
export const fmtTel = (tel: string) => tel.startsWith('+241') && tel.length === 12
  ? `0${tel.slice(4, 6)} ${tel.slice(6, 8)} ${tel.slice(8, 10)} ${tel.slice(10)}` : tel

export const callUrl = (tel: string) => `tel:${tel}`
export const whatsappUrl = (tel: string, text?: string) => `https://wa.me/${tel.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`

// ── Stockage local ──────────────────────────────────────────────────────────
export function loadContacts(): Contact[] { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] } }
export function saveContacts(list: Contact[]) { try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* stockage plein */ } }
export function addContacts(list: Contact[], add: { name: string; tel: string }[]): Contact[] {
  const out = [...list]
  for (const a of add) {
    const tel = normalizeTel(a.tel)
    const name = a.name.trim().slice(0, 60)
    if (!tel || !name || out.some((c) => c.tel === tel)) continue
    out.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, tel })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

// ── Sélecteur de contacts du téléphone (Chrome Android) ─────────────────────
type PickerContact = { name?: string[]; tel?: string[] }
type Picker = { select: (props: string[], opts: { multiple: boolean }) => Promise<PickerContact[]> }
const picker = () => (typeof navigator !== 'undefined' ? (navigator as unknown as { contacts?: Picker }).contacts : undefined)
/** Branché par l'application Android (native.ts) : sélecteur natif et lecture du carnet complet */
export const nativeContacts: { pick: null | (() => Promise<{ name: string; tel: string }[]>); syncAll: null | (() => Promise<number | null>) } = { pick: null, syncAll: null }
export const canPickContacts = () => !!picker() || !!nativeContacts.pick

/** Ouvre le carnet du téléphone : seuls les contacts que vous cochez sont donnés à Clarys */
export async function pickContacts(): Promise<{ name: string; tel: string }[]> {
  if (nativeContacts.pick) return nativeContacts.pick()
  const p = picker()
  if (!p) return []
  const chosen = await p.select(['name', 'tel'], { multiple: true })
  return chosen.flatMap((c) => (c.tel ?? []).slice(0, 1).map((tel) => ({ name: c.name?.[0] ?? tel, tel })))
}

// ── Import du carnet complet (fichier vCard .vcf exporté par l'iPhone ou Android) ──
function qpDecode(v: string) {
  const bytes: number[] = []
  const t = v.replace(/=\r?\n/g, '')
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2 }
    else bytes.push(...new TextEncoder().encode(t[i]))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}
/** Lit un fichier .vcf : un contact par fiche, son numéro mobile en priorité */
export function parseVcf(text: string): { name: string; tel: string }[] {
  // Lignes repliées (RFC 6350) et soft line breaks quoted-printable
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').replace(/=\n/g, '').split('\n')
  const out: { name: string; tel: string }[] = []
  let fn = '', n = '', tels: { v: string; cell: boolean }[] = []
  const val = (line: string) => {
    const i = line.indexOf(':'); const head = line.slice(0, i), v = line.slice(i + 1)
    return /ENCODING=QUOTED-PRINTABLE/i.test(head) ? qpDecode(v) : v.replace(/\\([,;\\])/g, '$1')
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (/^BEGIN:VCARD/i.test(line)) { fn = ''; n = ''; tels = [] }
    else if (/^(?:item\d+\.)?FN[;:]/i.test(line)) fn = val(line).trim()
    else if (/^(?:item\d+\.)?N[;:]/i.test(line)) { const [fam, giv] = val(line).split(';'); n = [giv, fam].filter(Boolean).join(' ').trim() }
    else if (/^(?:item\d+\.)?TEL[;:]/i.test(line)) tels.push({ v: val(line).replace(/^tel:/i, ''), cell: /CELL|MOBILE|iPhone/i.test(line) })
    else if (/^END:VCARD/i.test(line)) {
      const best = [...tels].sort((a, b) => Number(b.cell) - Number(a.cell))[0]
      const name = fn || n
      if (best && name) out.push({ name, tel: best.v })
    }
  }
  return out
}

// ── Compréhension : « Clarys, appelle Maman sur WhatsApp » ──────────────────
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()

export type CallRequest = { who: string; channel: CallChannel }
export function parseCall(text: string): CallRequest | null {
  const t = stripWake(text).replace(/[’‘]/g, "'")
  const wa = /whats ?app|wats ?ap|watsap/i.test(t)
  const clean = (s: string) => s.replace(/\s*(?:sur|par|en|via|avec)\s+(?:whats ?app|wats ?ap+|watsap)\b.*$/i, '').replace(/\s*(?:s'il (?:te|vous) pla[iî]t|stp|svp|merci)\s*$/i, '').replace(/[.!?,]+$/, '').trim()
  // Prévenir quelqu'un de son heure d'arrivée (message WhatsApp)
  let m = t.match(/(?:pr[ée]viens|avertis|informe|envoie (?:mon heure d'arriv[ée]e|mon arriv[ée]e|un message) à)\s+(.+?)(?:\s+(?:que|de mon|de l'heure|pour|si)\b.*)?$/i)
  if (m) return { who: clean(m[1]), channel: 'share' }
  m = t.match(/(?:appelle(?:r)?|t[ée]l[ée]phone(?:r)? à|passe(?:-moi)? un (?:coup de fil|appel) à|lance(?:r)? un appel(?: whats ?app)? (?:à|avec)|appel(?: whats ?app)? (?:à|pour)|fais un appel(?: whats ?app)? à|compose(?: le num[ée]ro de)?)\s+(.+)$/i)
  if (m) return { who: clean(m[1].replace(/^(?:sur whats ?app|en whats ?app)\s+/i, '')), channel: wa ? 'whatsapp' : 'phone' }
  return null
}

/** Contact le plus proche du nom prononcé (« maman » → « Maman ❤️ », « paul » → « Paul Mba ») */
export function findContact(list: Contact[], spoken: string): Contact | null {
  const q = norm(spoken)
  if (!q) return null
  const scored = list.map((c) => {
    const n = norm(c.name)
    const words = n.split(' ')
    const s = n === q ? 100 : words.includes(q) ? 80 : n.startsWith(q) ? 70 : q.split(' ').every((w) => words.some((x) => x.startsWith(w))) ? 60 : n.includes(q) ? 40 : 0
    return { c, s }
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
  return scored[0]?.c ?? null
}

export function actionFor(contact: Contact, channel: CallChannel, shareText?: string): CallAction {
  if (channel === 'share') return { channel, contact, url: whatsappUrl(contact.tel, shareText), label: `Envoyer à ${contact.name}` }
  if (channel === 'whatsapp') return { channel, contact, url: whatsappUrl(contact.tel), label: `WhatsApp ${contact.name}` }
  return { channel, contact, url: callUrl(contact.tel), label: `Appeler ${contact.name}` }
}

/** Après le choix dans le carnet : ajoute le contact et prépare l'appel (ou le message) demandé */
export async function pickThen(a: CallAction): Promise<CallAction | null> {
  const picked = await pickContacts()
  if (!picked.length) return null
  const before = loadContacts()
  const list = addContacts(before, picked)
  saveContacts(list)
  const c = list.find((x) => normalizeTel(picked[0].tel) === x.tel)
  return c ? actionFor(c, a.then ?? 'phone', a.text) : null
}

/** Réponse de Clarys + action à toucher (le téléphone exige un geste pour ouvrir le composeur ou WhatsApp) */
export function handleCall(req: CallRequest, list: Contact[], eta?: { arriveAt: string; minutes: number; dest?: string } | null): { text: string; action: CallAction | null } {
  // « appelle le 077 12 34 56 »
  const direct = normalizeTel(req.who.replace(/^(?:le|au)\s+/i, ''))
  if (direct && req.channel !== 'share') {
    const c: Contact = { id: 'num', name: fmtTel(direct), tel: direct }
    return { text: req.channel === 'whatsapp' ? `Touchez le bouton vert : WhatsApp s’ouvre sur le ${c.name}.` : `Touchez le bouton vert pour appeler le ${c.name}.`, action: actionFor(c, req.channel) }
  }
  const c = findContact(list, req.who)
  const shareMsg = eta ? `Je suis en route${eta.dest ? ` vers ${eta.dest}` : ''}, j’arrive vers ${eta.arriveAt} (encore ${eta.minutes} min). Envoyé avec Clarys.` : undefined
  if (req.channel === 'share' && !eta) return { text: `Lancez d’abord le GPS : je pourrai alors envoyer votre heure d’arrivée${c ? ` à ${c.name}` : ''}.`, action: null }
  if (!c) {
    if (canPickContacts()) return { text: `« ${req.who} » n’est pas encore dans Clarys. Touchez le bouton pour la choisir dans les contacts du téléphone.`,
      action: { channel: 'pick', contact: { id: 'pick', name: req.who, tel: '' }, url: '#', label: `Choisir « ${req.who} » dans mes contacts`, then: req.channel === 'pick' ? 'phone' : req.channel, text: shareMsg } }
    return { text: `Je ne trouve pas « ${req.who} » dans vos contacts Clarys. Importez votre carnet depuis le bouton Contacts.`, action: null }
  }
  if (req.channel === 'share') {
    const msg = shareMsg!
    return { text: `Message prêt pour ${c.name} : « ${msg} » Touchez le bouton vert pour l’envoyer sur WhatsApp.`, action: actionFor(c, 'share', msg) }
  }
  return {
    text: req.channel === 'whatsapp' ? `Touchez le bouton vert : WhatsApp s’ouvre sur ${c.name}, puis touchez l’icône d’appel.` : `Touchez le bouton vert pour appeler ${c.name}.`,
    action: actionFor(c, req.channel),
  }
}

// ── Action en attente (bouton affiché sous la réponse vocale) ───────────────
let pending: CallAction | null = null
const subs = new Set<(a: CallAction | null) => void>()
export const pendingCall = {
  get: () => pending,
  set(a: CallAction | null) { pending = a; subs.forEach((f) => f(a)) },
  subscribe(f: (a: CallAction | null) => void) { subs.add(f); return () => { subs.delete(f) } },
}
