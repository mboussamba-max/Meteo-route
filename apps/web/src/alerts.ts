// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Activation des alertes avant départ depuis la page.
// Envoyé au serveur : l'adresse technique de notification et des heures (« semaine 17:45 »). Rien d'autre.
// Gardé sur le téléphone (IndexedDB) : les trajets habituels, utilisés par le service worker.
import { plans as makePlans, type AlertPlan, type Trip } from './habits'

const FLAG = 'clarys.alerts'
type Core = { get: (k: string) => Promise<unknown>; set: (k: string, v: unknown) => Promise<void> }
const core = async (): Promise<Core> => {
  const w = window as unknown as { ClarysAlerts?: Core }
  if (!w.ClarysAlerts) await new Promise<void>((ok, ko) => { const s = document.createElement('script'); s.src = '/alerts-core.js'; s.onload = () => ok(); s.onerror = ko; document.head.appendChild(s) })
  return w.ClarysAlerts!
}

export const alertsWanted = () => { try { return localStorage.getItem(FLAG) === 'on' } catch { return false } }
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

export type AlertSupport = 'ok' | 'ios-install' | 'unsupported'
export function alertSupport(): AlertSupport {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) return isIOS() && !standalone() ? 'ios-install' : 'unsupported'
  if (!('PushManager' in window)) return isIOS() && !standalone() ? 'ios-install' : 'unsupported'
  return 'ok'
}

function keyBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0))
}
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && new Uint8Array(a).every((x, i) => x === b[i]) && a.byteLength === b.length

/** Enregistre le service worker (aussi utile pour les alertes quand l'appli est ouverte) */
export async function registerWorker() {
  if (!('serviceWorker' in navigator)) return null
  try { await navigator.serviceWorker.register('/sw.js'); return await navigator.serviceWorker.ready } catch { return null }
}

/** Met à jour les alertes sur le téléphone et les heures de réveil sur le serveur */
export async function syncAlerts(trips: Trip[]): Promise<AlertPlan[]> {
  const list = makePlans(trips)
  if (!alertsWanted() || Notification.permission !== 'granted') return list
  const reg = await registerWorker()
  if (!reg) return list
  const c = await core()
  await c.set('plans', list)
  if (!list.length || !('PushManager' in window)) return list
  try { await Promise.race([subscribePush(reg, list), new Promise((_, ko) => setTimeout(() => ko(new Error('délai dépassé')), 10000))]) } catch (e) { console.warn('Clarys : réveil à distance indisponible, alertes seulement appli ouverte', e) }
  return list
}

async function subscribePush(reg: ServiceWorkerRegistration, list: AlertPlan[]) {
  const { publicKey } = await (await fetch('/api/push/key')).json()
  const key = keyBytes(publicKey)
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null } // le serveur a changé de clés
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const slots = [...new Map(list.map((p) => [`${p.we}-${p.alertAt}`, { we: p.we, at: p.alertAt }])).values()]
  await fetch('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), slots }) })
}

export async function enableAlerts(trips: Trip[]): Promise<'ok' | 'denied' | AlertSupport> {
  const sup = alertSupport()
  if (sup !== 'ok') return sup
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return 'denied'
  localStorage.setItem(FLAG, 'on')
  await syncAlerts(trips)
  return 'ok'
}

export async function disableAlerts() {
  localStorage.removeItem(FLAG)
  const reg = await registerWorker()
  const sub = await reg?.pushManager?.getSubscription()
  if (sub) {
    await fetch('/api/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {})
    await sub.unsubscribe().catch(() => {})
  }
  const c = await core().catch(() => null)
  await c?.set('plans', [])
}

/** Appli ouverte : vérification chaque minute (ne dépend pas du serveur) */
export function checkNow() { navigator.serviceWorker?.controller?.postMessage({ type: 'check' }) }
/** Bouton « Tester » : affiche tout de suite l'alerte de cette habitude, avec le trafic actuel */
export async function testAlert(id: string) {
  const reg = await registerWorker()
  ;(reg?.active ?? navigator.serviceWorker.controller)?.postMessage({ type: 'test', id })
}
