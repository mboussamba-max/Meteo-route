import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distanceToLine, decodePolyline, ring } from '../src/geo.js'
import { scoreRoute } from '../src/router.js'
import { currentJams, bulletin } from '../src/traffic.js'
import { rushFactor } from '../src/hotspots.js'

test('distance point-ligne', () => {
  const line = [[9.45, 0.39], [9.46, 0.39]]
  assert.ok(distanceToLine([9.455, 0.39], line) < 1)
  const d = distanceToLine([9.455, 0.391], line) // ~111 m au nord
  assert.ok(d > 100 && d < 120, `d=${d}`)
})

test('décodage polyline6', () => {
  // Exemple de référence de l'algorithme (précision 5) : (38.5,-120.2) (40.7,-120.95) (43.252,-126.453)
  const c = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)
  assert.deepEqual(c, [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]])
})

test('octogone fermé', () => {
  const r = ring([9.45, 0.39], 150)
  assert.equal(r.length, 9)
  assert.deepEqual(r[0], r[8])
})

test('un itinéraire qui traverse un bouchon est pénalisé', () => {
  const jams = [{ id: 'x', name: 'PK8', lat: 0.385, lng: 9.5162, level: 3, source: 'live' }]
  const through = scoreRoute({ geometry: [[9.50, 0.385], [9.53, 0.385]], duration: 600, distance: 3000 }, jams)
  const around = scoreRoute({ geometry: [[9.50, 0.40], [9.53, 0.40]], duration: 700, distance: 3500 }, jams)
  assert.equal(through.eta, 1500)
  assert.equal(around.eta, 700)
})

test('signalement live remplace l’estimation proche, "dégagé" l’efface', () => {
  const now = new Date('2026-11-30T07:00:00Z') // lundi 8h locale
  const live = [{ id: 'r1', lat: 0.4113, lng: 9.4940, level: 1, created_at: now.toISOString(), confirms: 0, clears: 0 }]
  const jams = currentJams(live, now)
  const pk8 = jams.filter((j) => j.name === 'PK8')
  assert.equal(pk8.length, 1)
  assert.equal(pk8[0].source, 'live')
  const cleared = currentJams([{ ...live[0], clears: 1 }], now)
  assert.equal(cleared.find((j) => j.name === 'PK8').source, 'estimé')
  assert.ok(['Dégagé', 'Nuageux', 'Chargé', 'Orageux'].includes(bulletin(jams).sky))
})

test('profil horaire', () => {
  assert.equal(rushFactor(new Date('2026-11-30T07:00:00Z')), 1) // lundi 8h
  assert.equal(rushFactor(new Date('2026-11-30T22:00:00Z')), 0.1) // lundi 23h
})

import { frInstruction } from '../src/instructions.js'
test('instructions en français', () => {
  assert.equal(frInstruction({ maneuver: { type: 'turn', modifier: 'left' }, name: 'Boulevard Triomphal' }), 'Tournez à gauche sur Boulevard Triomphal')
  assert.equal(frInstruction({ maneuver: { type: 'roundabout', exit: 2 }, name: '' }), 'Au rond-point, prenez la 2e sortie')
  assert.equal(frInstruction({ maneuver: { type: 'arrive' }, name: '' }), 'Vous êtes arrivé à destination')
})

import { mergeTarget } from '../src/traffic.js'
test('fusion des signalements proches, tronçon et durée de vie GPS', () => {
  const now = new Date('2026-11-30T07:00:00Z')
  const fresh = new Date(now - 5 * 60000).toISOString()
  const old = new Date(now - 25 * 60000).toISOString()
  const reports = [
    { id: 'a', lat: 0.4112, lng: 9.4942, level: 2, confirms: 0, clears: 0, created_at: fresh, kind: 'user' },
    { id: 'b', lat: 0.40, lng: 9.47, level: 3, confirms: 0, clears: 0, created_at: old, kind: 'gps', path: '[[9.47,0.40],[9.472,0.40]]' },
  ]
  assert.equal(mergeTarget(reports, 0.4113, 9.4943, now)?.id, 'a')      // à ~15 m → fusion
  assert.equal(mergeTarget(reports, 0.4200, 9.4942, now), null)         // à ~1 km → nouveau
  assert.equal(mergeTarget(reports, 0.4001, 9.4710, now), null)         // GPS expiré après 20 min
  const jams = currentJams(reports, now)
  assert.ok(!jams.some((j) => j.id === 'b'))
  const gps = currentJams([{ ...reports[1], created_at: fresh }], now).find((j) => j.id === 'b')
  assert.deepEqual(gps.path, [[9.47, 0.40], [9.472, 0.40]])
  assert.equal(gps.name, 'Bouchon détecté par GPS')
})
