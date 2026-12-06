// Clarys — © 2026 IDEAL Consulting. Contacts : appel classique, appel WhatsApp, envoi de l'heure d'arrivée.
import { useEffect, useState } from 'react'
import { ev } from './telemetry'
import { addContacts, callUrl, canPickContacts, nativeContacts, fmtTel, loadContacts, normalizeTel, parseVcf, pendingCall, pickContacts, pickThen, saveContacts, whatsappUrl, type CallAction, type Contact } from './contacts'

export const PhoneIcon = () => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" fill="currentColor" /></svg>
const WaIcon = () => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M9 8.5c.3 2.6 2.6 5.3 5.6 6l1-1.3-1.8-.9-.8.8c-1-.5-2-1.4-2.5-2.4l.8-.8-.8-1.9z" fill="currentColor" /></svg>

/** Gros bouton vert sous une réponse de Clarys : le téléphone exige un toucher pour appeler */
export function CallButton({ action: initial, onDone }: { action: CallAction; onDone?: () => void }) {
  const [action, setAction] = useState(initial)
  const [msg, setMsg] = useState('')
  useEffect(() => setAction(initial), [initial])
  if (action.channel === 'pick') return (
    <>
      <button className="call-go pick" onClick={async () => {
        try { const next = await pickThen(action); if (next) setAction(next); else setMsg('Aucun contact choisi') } catch { setMsg('Accès au carnet refusé') }
      }}><PhoneIcon /><span>{action.label}</span></button>
      {msg && <small className="fine">{msg}</small>}
    </>
  )
  const wa = action.channel !== 'phone'
  return (
    <a className={`call-go ${wa ? 'wa' : ''}`} href={action.url} target={wa ? '_blank' : undefined} rel="noopener noreferrer" onClick={() => { ev('call'); onDone?.() }}>
      {wa ? <WaIcon /> : <PhoneIcon />}<span>{action.label}</span>
    </a>
  )
}

/** Bouton d'appel en attente après une commande vocale pendant le GPS */
export function PendingCall() {
  const [a, setA] = useState<CallAction | null>(pendingCall.get())
  useEffect(() => pendingCall.subscribe(setA), [])
  useEffect(() => { if (!a) return; const t = setTimeout(() => pendingCall.set(null), 30000); return () => clearTimeout(t) }, [a])
  if (!a) return null
  return <div className="call-pending"><CallButton action={a} onDone={() => pendingCall.set(null)} /><button className="call-cancel" onClick={() => pendingCall.set(null)} aria-label="Annuler">×</button></div>
}

export function ContactsPanel({ open, onClose, driving = false }: { open: boolean; onClose: () => void; driving?: boolean }) {
  const [list, setList] = useState<Contact[]>(loadContacts)
  const [name, setName] = useState('')
  const [tel, setTel] = useState('')
  const [note, setNote] = useState('')
  const update = (l: Contact[]) => { setList(l); saveContacts(l) }

  const fromPhone = async () => {
    try {
      const picked = await pickContacts()
      if (!picked.length) return
      const next = addContacts(list, picked)
      setNote(`${next.length - list.length} contact(s) ajouté(s)`); update(next)
    } catch { setNote('Accès au carnet refusé ou indisponible') }
  }
  // Appli Android : tout le carnet du téléphone en un geste (reste sur le téléphone)
  const syncAll = async () => {
    const n = await nativeContacts.syncAll?.().catch(() => null)
    if (n == null) { setNote('Accès aux contacts refusé : autorisez-le dans Paramètres → Applis → Clarys → Autorisations.'); return }
    const fresh = loadContacts(); setNote(`${fresh.length} contacts disponibles (${n} nouveau${n > 1 ? 'x' : ''})`); update(fresh)
  }
  const fromFile = async (f: File | undefined) => {
    if (!f) return
    const found = parseVcf(await f.text())
    const next = addContacts(list, found)
    setNote(found.length ? `${next.length - list.length} contact(s) importé(s) sur ${found.length}` : 'Aucun contact lisible dans ce fichier (.vcf attendu)')
    update(next)
  }
  const [manual, setManual] = useState(false)
  const [find, setFind] = useState('')
  const plain = (x: string) => x.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const shown = find.trim() ? list.filter((c) => plain(c.name).includes(plain(find.trim())) || c.tel.replace(/\D/g, '').includes(find.replace(/\D/g, '') || '#')) : list
  const addManual = (e: React.FormEvent) => {
    e.preventDefault()
    if (!normalizeTel(tel)) { setNote('Numéro non reconnu. Exemple : 077 12 34 56'); return }
    const next = addContacts(list, [{ name, tel }])
    if (next.length === list.length) { setNote('Ce numéro est déjà enregistré'); return }
    update(next); setName(''); setTel(''); setNote('Contact ajouté')
  }

  if (!open) return null
  return (
    <div className={`music contacts ${driving ? 'driving' : ''}`} role="dialog" aria-label="Contacts">
      <header className="chat-head">
        <PhoneIcon />
        <div><strong>Contacts</strong><small>Dites « Clarys, appelle Maman » ou « …sur WhatsApp »</small></div>
        <button className="chat-close" onClick={onClose} aria-label="Fermer">×</button>
      </header>
      <div className="music-body">
        {!driving && (<>
        {nativeContacts.syncAll && <button className="primary" onClick={syncAll}>Utiliser tous les contacts du téléphone</button>}
        {canPickContacts() && <button className={nativeContacts.syncAll ? 'ghost-btn' : 'primary'} onClick={fromPhone}>Choisir dans mes contacts</button>}
        {!nativeContacts.syncAll && <><label className={canPickContacts() ? 'ghost-btn' : 'primary file-btn'}>
          Importer tout mon carnet (fichier .vcf)
          <input type="file" accept=".vcf,text/vcard,text/x-vcard" hidden onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <details className="vcf-help">
          <summary>Comment obtenir le fichier de mes contacts ?</summary>
          <p><b>iPhone (iOS 16 ou plus récent)</b> : app Contacts → touchez « Listes » en haut à gauche → appuyez longuement sur « Tous les contacts » → <i>Exporter</i> → enregistrez dans Fichiers, puis importez-le ici.</p>
          <p><b>Android</b> : app Contacts → menu ☰ ou ⋮ → <i>Gérer les contacts</i> ou <i>Paramètres</i> → <i>Exporter</i> → fichier .vcf, puis importez-le ici.</p>
          <p>Les menus varient un peu selon le modèle et la version du téléphone.</p>
        </details></>}
        <button className="ghost-text" onClick={() => setManual((v) => !v)}>{manual ? 'Fermer' : 'Ajouter un numéro à la main'}</button>
        {manual && <form className="contact-add" onSubmit={addManual}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom (ex. Maman)" required maxLength={60} />
          <input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="Numéro (ex. 077 12 34 56)" inputMode="tel" required />
          <button>Ajouter</button>
        </form>}
        {note && <p className="fine">{note}</p>}
        <p className="fine">Vos contacts restent sur ce téléphone : rien n’est envoyé à Clarys ni à IDEAL Consulting.</p>
        </>)}
        {driving && !list.length && <p className="fine">Aucun contact importé. Arrêtez-vous pour importer votre carnet, ou dites « Clarys, appelle le 077… ».</p>}
        {(list.length > 8 || driving) && list.length > 0 && <input className="contact-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Rechercher parmi ${list.length} contacts`} />}
        <ul className="music-list contact-list">
          {shown.slice(0, 200).map((c) => (
            <li key={c.id}>
              <div>
                <span className="ph">{c.name.trim().charAt(0).toUpperCase()}</span>
                <span className="c-info"><strong>{c.name}</strong><small>{fmtTel(c.tel)}</small></span>
                <a className="c-btn" onClick={() => ev('call')} href={callUrl(c.tel)} aria-label={`Appeler ${c.name}`}><PhoneIcon /></a>
                <a className="c-btn wa" onClick={() => ev('call')} href={whatsappUrl(c.tel)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${c.name}`}><WaIcon /></a>
                {!driving && <button className="c-del" onClick={() => update(list.filter((x) => x.id !== c.id))} aria-label={`Retirer ${c.name}`}>×</button>}
              </div>
            </li>
          ))}
        </ul>
        {!list.length && <p className="fine">Aucun contact pour l’instant.</p>}
        {list.length > 0 && !driving && <button className="ghost-text" onClick={() => { if (confirm(`Retirer les ${list.length} contacts de Clarys ? (Votre carnet du téléphone n’est pas touché.)`)) update([]) }}>Tout retirer de Clarys</button>}
      </div>
      <footer className="music-foot">© {new Date().getFullYear()} IDEAL Consulting</footer>
    </div>
  )
}
