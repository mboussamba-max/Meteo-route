// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { valuation, HYP_DEFAUT, fcfa } from '../src/valuation.ts'

test('cagnotte : la valeur grandit avec l\'usage, le CA réel pèse plus que le potentiel', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const petit = valuation({ mau: 100, kmMois: 1000 }, HYP_DEFAUT, [], now)
  const grand = valuation({ mau: 1000, kmMois: 10000 }, HYP_DEFAUT, [], now)
  assert.equal(petit.potentielMensuel, 100 * 100 + 1000 * 5) // 15 000 FCFA / mois
  assert.equal(petit.valeur, 15000 * 12)
  assert.ok(grand.valeur > petit.valeur * 9)
  const avecCA = valuation({ mau: 100, kmMois: 1000 }, HYP_DEFAUT, [
    { date: '2026-10-01', label: 'Sponsor bulletin', montant: 200000 },
    { date: '2025-01-01', label: 'Trop ancien', montant: 999999 },
    { date: '2027-01-01', label: 'Futur', montant: 999999 },
  ], now)
  assert.equal(avecCA.caReel12, 200000)
  assert.equal(avecCA.valeur, 200000 * 3 + 15000 * 12)
  assert.equal(fcfa(1234567), '1 234 567 FCFA')
})
