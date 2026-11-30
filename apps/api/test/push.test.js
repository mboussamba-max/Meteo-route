// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { cleanSlots, dueSlots, initPush, tick } from '../src/push.js'
import { alertText } from '../src/assistant.js'

// 16:45 UTC = 17:45 à Libreville, lundi 30/11/2026
const MON_1745 = new Date('2026-11-30T16:45:00Z')

test('créneaux : seules des heures sont acceptées, jamais de lieu', () => {
  assert.deepEqual(cleanSlots([{ we: false, at: '17:45', lat: 0.4, name: 'Maison' }]), [{ we: false, at: '17:45' }])
  assert.equal(cleanSlots([{ we: false, at: '25:00' }]), null)
  assert.equal(cleanSlots([]), null)
})

test('réveil à l\'heure, une seule fois par jour, bon type de jour', () => {
  const slots = [{ we: false, at: '17:45' }, { we: true, at: '17:45' }, { we: false, at: '07:00' }]
  assert.deepEqual(dueSlots(slots, {}, MON_1745), [{ we: false, at: '17:45' }])
  assert.equal(dueSlots(slots, {}, new Date(+MON_1745 + 9 * 60000)).length, 1)   // serveur en retard de 9 min : part encore
  assert.equal(dueSlots(slots, {}, new Date(+MON_1745 + 11 * 60000)).length, 0)  // trop tard : on n'alerte plus
  assert.equal(dueSlots(slots, { 'wk-17:45': '2026-11-30' }, MON_1745).length, 0)
})

test('tick : envoie un réveil vide, puis plus rien le même jour ; abonnement expiré supprimé', async () => {
  const db = new DatabaseSync(':memory:')
  initPush(db)
  const sub = { endpoint: 'https://push.example/a', keys: { p256dh: 'x', auth: 'y' } }
  db.prepare(`INSERT INTO push_subs (endpoint, sub, slots) VALUES (?, ?, ?)`).run(sub.endpoint, JSON.stringify(sub), JSON.stringify([{ we: false, at: '17:45' }]))
  const payloads = []
  const send = async (_s, p) => { payloads.push(JSON.parse(p)) }
  assert.equal(await tick(db, { now: MON_1745, send }), 1)
  assert.deepEqual(payloads[0], { type: 'wake', at: '17:45' })
  assert.equal(await tick(db, { now: new Date(+MON_1745 + 60000), send }), 0)
  const gone = async () => { throw Object.assign(new Error('Gone'), { statusCode: 410 }) }
  assert.equal(await tick(db, { now: new Date('2026-12-01T16:45:00Z'), send: gone }), 0)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0)
})

const advice = (verdict, nowEta, bestEta, bestOffset, crossed) => {
  const t0 = MON_1745
  const f = (eta, off) => ({ eta, departAt: new Date(+t0 + off * 60000).toISOString(), arriveAt: new Date(+t0 + off * 60000 + eta * 1000).toISOString(), crossed })
  return { verdict, now: f(nowEta, 0), best: f(bestEta, bestOffset), gainMin: Math.round((nowEta - bestEta) / 60) }
}

test('texte d\'alerte : « Bord de mer bouché, partez maintenant ou après 19:00 »', () => {
  const a = alertText(advice('attendre', 38 * 60, 22 * 60, 75, [{ name: 'Bord de mer', level: 2 }]), 'Rentrer à la maison ?')
  assert.equal(a.title, 'Rentrer à la maison · Clarys')
  assert.equal(a.body, 'Bord de mer bouché : partez maintenant (38 min) ou après 19:00 (22 min, 16 min gagnées).')
})

test('texte d\'alerte : route dégagée', () => {
  const a = alertText(advice('maintenant', 20 * 60, 20 * 60, 0, []), 'Aller au travail ?')
  assert.equal(a.body, 'Route dégagée : partez maintenant, 20 min de trajet, arrivée vers 18:05.')
})
