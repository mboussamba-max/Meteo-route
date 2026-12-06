// Clarys — © 2026 IDEAL Consulting. Fonctions de l'application Android (Capacitor).
// Sur le site web, rien de tout ça ne se charge : Clarys reste identique dans le navigateur.
import { Capacitor } from '@capacitor/core'
import { addContacts, loadContacts, nativeContacts, saveContacts } from './contacts'

export const isNative = () => Capacitor.isNativePlatform()

type PhoneContact = { name?: { display?: string | null } | null; phones?: { type?: string; number?: string | null }[] | null }
/** Numéro à garder : le mobile d'abord */
const bestPhone = (c: PhoneContact) => (c.phones ?? []).sort((a, b) => Number(b.type === 'mobile') - Number(a.type === 'mobile')).find((p) => p.number)?.number ?? null
const toEntry = (c: PhoneContact) => { const tel = bestPhone(c), name = c.name?.display?.trim(); return tel && name ? [{ name, tel }] : [] }

/** Lit tout le carnet du téléphone (avec l'accord de l'utilisateur) ; tout reste sur le téléphone */
export async function syncPhoneContacts(ask = true): Promise<number | null> {
  const { Contacts } = await import('@capacitor-community/contacts')
  let perm = (await Contacts.checkPermissions()).contacts
  if (perm !== 'granted' && ask) perm = (await Contacts.requestPermissions()).contacts
  if (perm !== 'granted') return null
  const { contacts } = await Contacts.getContacts({ projection: { name: true, phones: true } })
  const before = loadContacts()
  const next = addContacts(before, (contacts as PhoneContact[]).flatMap(toEntry))
  saveContacts(next)
  return next.length - before.length
}

let awake = false
export async function keepAwake(on: boolean) {
  if (!isNative() || awake === on) return
  awake = on
  const { KeepAwake } = await import('@capacitor-community/keep-awake')
  try { await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()) } catch { /* non bloquant */ }
}

/** Démarrage de l'appli Android : barre d'état, bouton retour, carnet, écran de démarrage */
export async function nativeBoot() {
  if (!isNative()) return
  document.documentElement.classList.add('native')
  // Le sélecteur natif remplace celui de Chrome : « Choisir dans mes contacts » fonctionne dans l'appli
  nativeContacts.pick = async () => {
    const { Contacts } = await import('@capacitor-community/contacts')
    const r = await Contacts.pickContact({ projection: { name: true, phones: true } })
    return toEntry(r.contact as PhoneContact)
  }
  nativeContacts.syncAll = () => syncPhoneContacts(true)
  const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([import('@capacitor/app'), import('@capacitor/status-bar'), import('@capacitor/splash-screen')])
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
  StatusBar.setBackgroundColor({ color: '#0b6e4f' }).catch(() => {})
  // Retour Android : ferme le panneau ouvert ; sinon met Clarys en arrière-plan (la radio continue)
  App.addListener('backButton', () => {
    const e = new CustomEvent('clarys:back', { cancelable: true })
    if (window.dispatchEvent(e)) App.minimizeApp()
  })
  SplashScreen.hide({ fadeOutDuration: 300 }).catch(() => {})
  syncPhoneContacts(false).catch(() => {}) // carnet déjà autorisé : remis à jour à chaque ouverture
}
