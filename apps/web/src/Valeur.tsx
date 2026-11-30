// Clarys — © 2026 IDEAL Consulting. « Cagnotte Clarys » : tableau de bord propriétaire de la valeur de l'application.
import { useEffect, useMemo, useState } from 'react'
import { HYP_DEFAUT, HYP_LABELS, fcfa, valuation, type Hyp, type Revenu } from './valuation'

type Day = { day: string; dau: number } & Record<string, number | string>
type Snap = { durable: boolean; total: Record<string, number>; users: number; mau: number; hyp: Hyp | null; revenus: Revenu[]; days: Day[]; labels: Record<string, string> }

const KEY = 'clarys.cle'
const n0 = (x: unknown) => Math.round(Number(x) || 0).toLocaleString('fr-FR').replace(/ /g, ' ')

export default function Valeur() {
  const [cle, setCle] = useState(() => localStorage.getItem(KEY) ?? '')
  const [snap, setSnap] = useState<Snap | null>(null)
  const [err, setErr] = useState('')
  const [hyp, setHyp] = useState<Hyp>(HYP_DEFAUT)
  const [revenus, setRevenus] = useState<Revenu[]>([])
  const [rev, setRev] = useState<Revenu>({ date: new Date().toISOString().slice(0, 10), label: '', montant: 0 })
  const [saved, setSaved] = useState('')

  const load = async (k = cle) => {
    setErr('')
    const r = await fetch('/api/valeur', { headers: { 'x-clarys-cle': k } })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setErr(j.error ?? 'Accès refusé'); setSnap(null); return }
    localStorage.setItem(KEY, k)
    setSnap(j); setHyp({ ...HYP_DEFAUT, ...(j.hyp ?? {}) }); setRevenus(j.revenus ?? [])
  }
  useEffect(() => { if (cle) load(); document.title = 'Cagnotte Clarys · IDEAL Consulting' }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!snap) return; const t = setInterval(() => load(), 60000); return () => clearInterval(t) }, [snap]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (next: { hyp?: Hyp; revenus?: Revenu[] }) => {
    const r = await fetch('/api/valeur', { method: 'POST', headers: { 'content-type': 'application/json', 'x-clarys-cle': cle }, body: JSON.stringify(next) })
    setSaved(r.ok ? 'Enregistré' : 'Échec de l’enregistrement'); setTimeout(() => setSaved(''), 3000)
  }

  const kmMois = useMemo(() => (snap?.days ?? []).reduce((s, d) => s + (Number(d.gps_km) || 0), 0), [snap])
  const v = useMemo(() => valuation({ mau: snap?.mau ?? 0, kmMois }, hyp, revenus), [snap, kmMois, hyp, revenus])
  const maxDau = Math.max(1, ...(snap?.days ?? []).map((d) => d.dau))

  if (!snap) return (
    <main className="valeur login">
      <img src="/logo.svg" alt="" width="64" height="64" />
      <h1>Cagnotte Clarys</h1>
      <p>Espace réservé au propriétaire de Clarys. La clé est dans Render → meteo-route → Environment → ADMIN_TOKEN (icône œil pour l’afficher). Cet appareil s’en souviendra.</p>
      <form onSubmit={(e) => { e.preventDefault(); load(cle) }}>
        <input type="password" value={cle} onChange={(e) => setCle(e.target.value)} placeholder="Clé d’accès (ADMIN_TOKEN)" autoComplete="current-password" />
        <button className="primary">Ouvrir</button>
      </form>
      {err && <p className="music-err">{err}</p>}
      <footer>© {new Date().getFullYear()} IDEAL Consulting</footer>
    </main>
  )

  return (
    <main className="valeur">
      <header className="v-head">
        <img src="/logo.svg" alt="" width="44" height="44" />
        <div><h1>Cagnotte Clarys</h1><small>Mise à jour chaque minute · usage anonyme mesuré</small></div>
        <button className="ghost-text" onClick={() => { localStorage.removeItem(KEY); setSnap(null); setCle('') }}>Fermer</button>
      </header>
      {!snap.durable && <p className="v-warn">Stockage temporaire : les compteurs repartent de zéro à chaque mise à jour du serveur. Ajoutez Upstash (UPSTASH_REDIS_REST_URL et UPSTASH_REDIS_REST_TOKEN) dans Render pour les conserver.</p>}

      <section className="v-hero">
        <small>Valeur indicative de Clarys</small>
        <strong>{fcfa(v.valeur)}</strong>
        <span>= CA réel 12 mois × {hyp.multipleCA} + revenu potentiel annuel × {hyp.multiplePotentiel}</span>
      </section>

      <section className="v-cards">
        <div><small>CA réel encaissé (12 mois)</small><strong>{fcfa(v.caReel12)}</strong><span>fait mesuré</span></div>
        <div><small>Revenu potentiel mensuel</small><strong>{fcfa(v.potentielMensuel)}</strong><span>selon vos hypothèses</span></div>
        <div><small>Utilisateurs actifs ce mois</small><strong>{n0(snap.mau)}</strong><span>{n0(snap.users)} appareils depuis le début</span></div>
        <div><small>Km guidés (30 jours)</small><strong>{n0(kmMois)}</strong><span>{n0(snap.total.gps_start)} trajets GPS au total</span></div>
      </section>

      <section className="v-block">
        <h2>Utilisateurs par jour (30 jours)</h2>
        <div className="v-bars" role="img" aria-label="Appareils actifs par jour">
          {snap.days.map((d) => <i key={d.day} title={`${d.day} : ${d.dau} appareil(s)`} style={{ height: `${(d.dau / maxDau) * 100}%` }} />)}
        </div>
      </section>

      <section className="v-block">
        <h2>Usage depuis le début</h2>
        <ul className="v-totals">
          {Object.entries(snap.labels).map(([k, label]) => <li key={k}><span>{label}</span><b>{n0(snap.total[k])}</b></li>)}
        </ul>
      </section>

      <section className="v-block">
        <h2>Détail du revenu potentiel mensuel</h2>
        <ul className="v-totals">
          <li><span>Publicité / sponsoring</span><b>{fcfa(v.detail.pub)}</b></li>
          <li><span>Données de trafic</span><b>{fcfa(v.detail.donnees)}</b></li>
          <li><span>Clarys Flotte</span><b>{fcfa(v.detail.flotte)}</b></li>
          <li><span>Pack entreprise</span><b>{fcfa(v.detail.pack)}</b></li>
        </ul>
      </section>

      <section className="v-block">
        <h2>Hypothèses (à ajuster avec les vrais prix négociés)</h2>
        <form className="v-hyp" onSubmit={(e) => { e.preventDefault(); save({ hyp }) }}>
          {(Object.keys(HYP_LABELS) as (keyof Hyp)[]).map((k) => (
            <label key={k}><span>{HYP_LABELS[k]}</span><input type="number" min="0" step="any" value={hyp[k]} onChange={(e) => setHyp({ ...hyp, [k]: Number(e.target.value) })} /></label>
          ))}
          <button className="primary">Enregistrer les hypothèses</button>
        </form>
      </section>

      <section className="v-block">
        <h2>Revenus réels encaissés</h2>
        <form className="v-rev" onSubmit={(e) => { e.preventDefault(); if (!rev.montant) return; const next = [...revenus, rev].sort((a, b) => b.date.localeCompare(a.date)); setRevenus(next); save({ revenus: next }); setRev({ ...rev, label: '', montant: 0 }) }}>
          <input type="date" value={rev.date} onChange={(e) => setRev({ ...rev, date: e.target.value })} required />
          <input value={rev.label} onChange={(e) => setRev({ ...rev, label: e.target.value })} placeholder="Origine (ex. sponsor bulletin)" required />
          <input type="number" min="0" value={rev.montant || ''} onChange={(e) => setRev({ ...rev, montant: Number(e.target.value) })} placeholder="Montant FCFA" required />
          <button className="primary">Ajouter</button>
        </form>
        <ul className="v-totals">
          {revenus.map((r, i) => <li key={i}><span>{r.date} · {r.label}</span><b>{fcfa(r.montant)} <button className="c-del" onClick={() => { const next = revenus.filter((_, j) => j !== i); setRevenus(next); save({ revenus: next }) }} aria-label="Retirer">×</button></b></li>)}
          {!revenus.length && <li><span>Aucun revenu enregistré pour l’instant.</span></li>}
        </ul>
      </section>

      {saved && <div className="toast">{saved}</div>}
      <p className="v-note">Valeur indicative : un acheteur regarde d’abord le CA réel encaissé, le nombre d’utilisateurs actifs et leur fidélité. Les hypothèses doivent être remplacées par des prix réellement négociés et la valorisation validée par un expert avant toute cession.</p>
      <footer className="v-foot">© {new Date().getFullYear()} IDEAL Consulting · Clarys</footer>
    </main>
  )
}
