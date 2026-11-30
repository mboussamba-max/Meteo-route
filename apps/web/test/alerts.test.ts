// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { addTrip, plans, type Trip } from '../src/habits.ts'

const HOME = { name: 'Avorbam', lat: 0.4801, lng: 9.4402 }
const WORK = { name: 'Mont-Bouët', lat: 0.4013, lng: 9.4519 }
const at = (d: string, hh: number, mm = 0) => Date.parse(`${d}T00:00:00Z`) + ((hh - 1) * 60 + mm) * 60000
let trips: Trip[] = []
for (const d of ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']) {
  trips = addTrip(trips, { t: at(d, 7, 10), from: HOME, to: WORK })
  trips = addTrip(trips, { t: at(d, 18, 5), from: WORK, to: HOME })
}

// Cœur du service worker, chargé tel quel
const ctx: { ClarysAlerts?: { duePlans: (p: unknown[], s: object, n: number) => { id: string }[] } } = {}
vm.runInNewContext(readFileSync(new URL('../public/alerts-core.js', import.meta.url), 'utf8'), { self: ctx })
const core = ctx.ClarysAlerts!

test('une alerte 20 min avant chaque départ habituel', () => {
  const p = plans(trips)
  assert.deepEqual(p.map((x) => [x.label, x.we, x.usual, x.alertAt]), [
    ['Aller au travail ?', false, '07:10', '06:50'],
    ['Rentrer à la maison ?', false, '18:05', '17:45'],
  ])
  const home = p.find((x) => x.kind === 'home')!
  assert.equal(home.from.name, 'Mont-Bouët'); assert.equal(home.to.name, 'Maison')
})

test('le téléphone déclenche l\'alerte de 17 h 45 le lundi, une seule fois', () => {
  const p = plans(trips)
  const mon1745 = Date.parse('2026-11-30T16:45:00Z')
  assert.deepEqual(core.duePlans(p, {}, mon1745).map((x) => x.id), [p[1].id])
  assert.equal(core.duePlans(p, {}, mon1745 + 14 * 60000).length, 1)
  assert.equal(core.duePlans(p, {}, mon1745 + 16 * 60000).length, 0)
  assert.equal(core.duePlans(p, { [p[1].id]: '2026-11-30' }, mon1745).length, 0)
  assert.equal(core.duePlans(p, {}, Date.parse('2026-12-05T16:45:00Z')).length, 0) // samedi : pas d'alerte de semaine
})
