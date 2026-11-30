// Météo-Route — © 2026 IDEAL Consulting. Commandes vocales du GPS.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navIntent } from '../src/navIntents.ts'

const cases: [string, string][] = [
  ['Combien de temps encore ?', 'time'],
  ['À quelle heure j\'arrive ?', 'time'],
  ['Il reste combien ?', 'time'],
  ['C\'est encore loin ?', 'distance'],
  ['Où je tourne ?', 'next'],
  ['C\'est quoi la prochaine étape', 'next'],
  ['Il y a des bouchons devant ?', 'jams'],
  ['Ça bouche sur mon trajet ?', 'jams'],
  ['Trouve-moi un trajet plus rapide', 'better'],
  ['Évite les bouchons', 'better'],
  ['Signale un bouchon', 'report'],
  ['Je suis bloqué', 'report'],
  ['Ça n\'avance plus', 'report'],
  ['C\'est dégagé', 'clear'],
  ['Coupe la voix', 'mute'],
  ['Remets la voix', 'unmute'],
  ['Répète', 'repeat'],
  ['Arrête le guidage', 'stop'],
  ['Je roule à combien ?', 'speed'],
  ['Qu\'est-ce que je peux te demander ?', 'help'],
  ['Quelle est la situation à Owendo ?', 'ask'],
  ['Ça roule côté Akanda ?', 'ask'],
  ['Il y a des bouchons à Nzeng-Ayong ?', 'ask'],
  ['Je pars maintenant ou plus tard pour PK8 ?', 'ask'],
]
for (const [q, intent] of cases) test(q, () => assert.equal(navIntent(q), intent))

import { parseQuestion } from '../src/ask.ts'
test('« Clarys, … » en début de phrase', () => {
  assert.equal(navIntent('Clarys, combien de temps encore ?'), 'time')
  assert.equal(navIntent('Dis Clarys, signale un bouchon'), 'report')
  assert.equal(parseQuestion('Clarys, quelle est la situation à Owendo ?').placeText, 'Owendo')
  assert.equal(parseQuestion('OK Clarys PK8 ?').placeText, 'PK8')
})
test('apostrophe typographique du téléphone', () => {
  assert.equal(navIntent('Qu’est-ce que je peux te demander ?'), 'help')
  assert.equal(navIntent('Ça n’avance plus'), 'report')
})
