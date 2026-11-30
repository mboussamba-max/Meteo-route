// Météo-Route — © 2026 IDEAL Consulting. Compréhension des questions de l'assistant.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseQuestion } from '../src/ask.ts'

const cases: [string, string, boolean][] = [
  ['Quelle est la situation côté Akanda ?', 'Akanda', false],
  ['quelle est la situation coté akanda', 'akanda', false],
  ['Comment ça roule à Nzeng-Ayong ?', 'Nzeng-Ayong', false],
  ['Ça bouchonne au carrefour Rio ?', 'carrefour Rio', false],
  ['Je veux aller à Owendo, je pars maintenant ou après ?', 'Owendo', true],
  ['Je dois aller vers PK8, il vaut mieux partir maintenant ou plus tard ?', 'PK8', true],
  ['Quand partir pour le Rond-point de la Démocratie ?', 'Rond-point de la Démocratie', true],
  ['PK12 ?', 'PK12', false],
  ['Trafic Mont-Bouët', 'Mont-Bouët', false],
  ['Il y a des bouchons du côté de Glass en ce moment ?', 'Glass', false],
  ['Je vais à Angondjé, quel est le bon moment pour y aller ?', 'Angondjé', true],
  ['Situation à Port-Gentil stp', 'Port-Gentil', false],
]
for (const [q, place, timing] of cases) {
  test(q, () => {
    const r = parseQuestion(q)
    assert.equal(r.placeText, place)
    assert.equal(r.wantsTiming, timing)
  })
}
