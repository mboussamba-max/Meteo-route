// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addTrip, suggest, roles, type Trip } from '../src/habits.ts'

const HOME = { name: 'Avorbam', lat: 0.4801, lng: 9.4402 }
const WORK = { name: 'Mont-Bouët', lat: 0.4013, lng: 9.4519 }
const AKANDA = { name: 'Akanda', lat: 0.5300, lng: 9.4700 }
// Heure de Libreville (UTC+1) → horodatage
const at = (date: string, hh: number, mm = 0) => Date.parse(`${date}T00:00:00Z`) + ((hh - 1) * 60 + mm) * 60000
const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'] // lun → ven

let trips: Trip[] = []
for (const d of week) {
  trips = addTrip(trips, { t: at(d, 7, 10), from: HOME, to: WORK })
  trips = addTrip(trips, { t: at(d, 18, 5), from: WORK, to: HOME })
}
trips = addTrip(trips, { t: at('2026-11-21', 11), from: HOME, to: AKANDA })
trips = addTrip(trips, { t: at('2026-11-28', 11, 30), from: HOME, to: AKANDA })

test('reconnaît la maison et le travail', () => {
  const r = roles(trips)
  assert.equal(r.home?.at.name, 'Avorbam')
  assert.equal(r.work?.at.name, 'Mont-Bouët')
})

test('lundi 17 h 45 au travail : « Rentrer à la maison ? »', () => {
  const s = suggest(trips, at('2026-11-30', 17, 45), WORK)
  assert.equal(s[0].label, 'Rentrer à la maison ?')
  assert.equal(s[0].usualTime, '18 h 05')
  assert.ok(!s.some((x) => x.kind === 'work'))
})

test('mardi 7 h à la maison : « Aller au travail ? », pas la maison', () => {
  const s = suggest(trips, at('2026-12-01', 7), HOME)
  assert.deepEqual(s.map((x) => x.label), ['Aller au travail ?'])
})

test('samedi 11 h : « Aller à Akanda ? » (les habitudes de semaine ne comptent pas)', () => {
  const s = suggest(trips, at('2026-12-05', 11), HOME)
  assert.deepEqual(s.map((x) => x.label), ['Aller à Akanda ?'])
})

test('un trajet relancé dans la demi-heure ne compte qu\'une fois', () => {
  const t0 = at('2026-11-30', 8)
  const once = addTrip([], { t: t0, from: HOME, to: AKANDA })
  assert.equal(addTrip(once, { t: t0 + 10 * 60000, from: HOME, to: AKANDA }).length, 1)
})

test('une seule fois ne fait pas une habitude', () => {
  assert.equal(suggest(trips.slice(0, 1), at('2026-11-30', 7)).length, 0)
})
