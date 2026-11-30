// Clarys — © 2026 IDEAL Consulting. Calcul de la « cagnotte Clarys » : valeur indicative de l'application.
// Tout chiffre non mesuré est une HYPOTHÈSE réglable ; seuls l'usage mesuré et le CA réel encaissé sont des faits.

export type Hyp = {
  arpuPub: number          // FCFA / utilisateur actif / mois (sponsoring + publicité locale)
  valeurKm: number         // FCFA par km guidé (valeur des données de trafic, agrégées et anonymes)
  vehicules: number        // véhicules sous contrat « Clarys Flotte »
  prixVehicule: number     // FCFA / véhicule / mois
  salaries: number         // salariés couverts par le « pack entreprise »
  prixSalarie: number      // FCFA / salarié / mois
  multipleCA: number       // multiple appliqué au CA réel annuel
  multiplePotentiel: number // multiple (prudent) appliqué au revenu potentiel annuel
}
export const HYP_DEFAUT: Hyp = { arpuPub: 100, valeurKm: 5, vehicules: 0, prixVehicule: 15000, salaries: 0, prixSalarie: 1000, multipleCA: 3, multiplePotentiel: 1 }
export const HYP_LABELS: Record<keyof Hyp, string> = {
  arpuPub: 'Publicité / sponsoring (FCFA par utilisateur actif et par mois)',
  valeurKm: 'Valeur des données (FCFA par km guidé)',
  vehicules: 'Véhicules sous contrat Clarys Flotte',
  prixVehicule: 'Prix Clarys Flotte (FCFA par véhicule et par mois)',
  salaries: 'Salariés couverts par le pack entreprise',
  prixSalarie: 'Prix pack entreprise (FCFA par salarié et par mois)',
  multipleCA: 'Multiple appliqué au CA réel annuel',
  multiplePotentiel: 'Multiple appliqué au revenu potentiel annuel',
}
export type Revenu = { date: string; label: string; montant: number }
export type Usage = { mau: number; kmMois: number }

export function valuation(u: Usage, h: Hyp, revenus: Revenu[], now = Date.now()) {
  const pub = u.mau * h.arpuPub
  const donnees = u.kmMois * h.valeurKm
  const flotte = h.vehicules * h.prixVehicule
  const pack = h.salaries * h.prixSalarie
  const potentielMensuel = pub + donnees + flotte + pack
  const caReel12 = revenus.filter((r) => now - Date.parse(r.date) <= 365 * 86400000 && Date.parse(r.date) <= now).reduce((s, r) => s + r.montant, 0)
  const valeur = caReel12 * h.multipleCA + potentielMensuel * 12 * h.multiplePotentiel
  return { detail: { pub, donnees, flotte, pack }, potentielMensuel, caReel12, valeur }
}
export const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/ /g, ' ')} FCFA`
