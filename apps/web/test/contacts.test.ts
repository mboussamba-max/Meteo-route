// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addContacts, findContact, fmtTel, handleCall, normalizeTel, parseCall, whatsappUrl } from '../src/contacts.ts'

test('numéros gabonais : nouveau, ancien, international', () => {
  assert.equal(normalizeTel('077 12 34 56'), '+24177123456')
  assert.equal(normalizeTel('066-12-34-56'), '+24166123456')
  assert.equal(normalizeTel('07 12 34 56'), '+24177123456')     // ancien 8 chiffres → 077
  assert.equal(normalizeTel('06 12 34 56'), '+24166123456')
  assert.equal(normalizeTel('+241 077 12 34 56'), '+24177123456') // 0 en trop après l'indicatif
  assert.equal(normalizeTel('00241 77 12 34 56'), '+24177123456')
  assert.equal(normalizeTel('+241 07 12 34 56'), '+24177123456')  // ancien format international
  assert.equal(normalizeTel('+33 6 12 34 56 78'), '+33612345678')
  assert.equal(normalizeTel('123'), null)
  assert.equal(fmtTel('+24177123456'), '077 12 34 56')
  assert.equal(whatsappUrl('+24177123456'), 'https://wa.me/24177123456')
})

test('commandes vocales', () => {
  assert.deepEqual(parseCall('Clarys, appelle Maman'), { who: 'Maman', channel: 'phone' })
  assert.deepEqual(parseCall('appelle Paul sur WhatsApp stp'), { who: 'Paul', channel: 'whatsapp' })
  assert.deepEqual(parseCall('lance un appel WhatsApp à Jean-Marc'), { who: 'Jean-Marc', channel: 'whatsapp' })
  assert.deepEqual(parseCall('téléphone à ma femme'), { who: 'ma femme', channel: 'phone' })
  assert.deepEqual(parseCall('Préviens Maman que j’arrive'), { who: 'Maman', channel: 'share' })
  assert.equal(parseCall('combien de temps encore ?'), null)
})

test('trouve le bon contact et prépare l\'action', () => {
  const list = addContacts([], [{ name: 'Maman ❤️', tel: '077 12 34 56' }, { name: 'Paul Mba', tel: '066 11 22 33' }, { name: 'Pauline', tel: '074 00 00 00' }, { name: 'Doublon', tel: '+241 77 12 34 56' }])
  assert.equal(list.length, 3)
  assert.equal(findContact(list, 'maman')?.name, 'Maman ❤️')
  assert.equal(findContact(list, 'Paul')?.name, 'Paul Mba')
  assert.equal(findContact(list, 'pauline')?.name, 'Pauline')
  const call = handleCall({ who: 'maman', channel: 'phone' }, list)
  assert.equal(call.action?.url, 'tel:+24177123456')
  const wa = handleCall({ who: 'paul', channel: 'whatsapp' }, list)
  assert.equal(wa.action?.url, 'https://wa.me/24166112233')
  const share = handleCall({ who: 'maman', channel: 'share' }, list, { arriveAt: '18:40', minutes: 22, dest: 'Maison' })
  assert.match(share.action!.url, /^https:\/\/wa\.me\/24177123456\?text=Je%20suis%20en%20route/)
  assert.equal(handleCall({ who: 'Inconnu', channel: 'phone' }, list).action, null)
  assert.equal(handleCall({ who: 'maman', channel: 'share' }, list, null).action, null)
})
