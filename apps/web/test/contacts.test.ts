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

test('import du carnet : fichiers .vcf iPhone et Android (accents encodés, lignes repliées, mobile prioritaire)', async () => {
  const { parseVcf, addContacts } = await import('../src/contacts.ts')
  const iphone = [
    'BEGIN:VCARD', 'VERSION:3.0', 'N:;Maman;;;', 'FN:Maman', 'item1.TEL;type=pref:011 44 55 66', 'TEL;type=CELL;type=VOICE:077 12 34 56', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'N:Mba;Paul;;;', 'FN:Paul Mba', 'TEL;type=CELL:+241 66 11 22 33', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'FN:Sans numéro', 'END:VCARD',
  ].join('\r\n')
  const android = [
    'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;C=C3=A9line;;;', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:C=C3=A9line=20Ond=',
    'o', 'TEL;CELL:06 12 34 56', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:4.0', 'FN:Jean-Marc\\, garage', 'TEL;TYPE=cell;VALUE=uri:tel:+241-74-00-11-22', 'END:VCARD',
  ].join('\n')
  const a = parseVcf(iphone), b = parseVcf(android)
  assert.deepEqual(a, [{ name: 'Maman', tel: '077 12 34 56' }, { name: 'Paul Mba', tel: '+241 66 11 22 33' }])
  assert.deepEqual(b, [{ name: 'Céline Ondo', tel: '06 12 34 56' }, { name: 'Jean-Marc, garage', tel: '+241-74-00-11-22' }])
  const list = addContacts([], [...a, ...b])
  assert.deepEqual(list.map((c) => [c.name, c.tel]), [
    ['Céline Ondo', '+24166123456'], ['Jean-Marc, garage', '+24174001122'], ['Maman', '+24177123456'], ['Paul Mba', '+24166112233']])
})

test('appel d\'un numéro dicté et contact inconnu', async () => {
  const { handleCall } = await import('../src/contacts.ts')
  assert.equal(handleCall({ who: 'le 077 12 34 56', channel: 'phone' }, []).action?.url, 'tel:+24177123456')
  const r = handleCall({ who: 'Tonton', channel: 'phone' }, [])
  assert.equal(r.action, null) // pas de carnet accessible dans ce test (Node) → on propose l'import
  assert.match(r.text, /Importez votre carnet/)
})
