// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromTomTom } from '../src/tomtom.js'
import { scoreRoute } from '../src/router.js'

// Réponse TomTom « calculateRoute » réduite (format officiel : summary, legs.points, sections, guidance)
const sample = { routes: [{
  summary: { lengthInMeters: 9900, travelTimeInSeconds: 1500, trafficDelayInSeconds: 420 },
  legs: [{ points: [{ latitude: 30.01, longitude: 31.21 }, { latitude: 30.02, longitude: 31.22 }, { latitude: 30.04, longitude: 31.235 }] }],
  sections: [
    { sectionType: 'TRAVEL_MODE', startPointIndex: 0, endPointIndex: 2 },
    { sectionType: 'TRAFFIC', startPointIndex: 1, endPointIndex: 2, simpleCategory: 'JAM', magnitudeOfDelay: 2, delayInSeconds: 360 },
    { sectionType: 'TRAFFIC', startPointIndex: 0, endPointIndex: 1, simpleCategory: 'JAM', magnitudeOfDelay: 1, delayInSeconds: 30 },
  ],
  guidance: { instructions: [
    { message: 'Partez vers le nord', maneuver: 'DEPART', point: { latitude: 30.01, longitude: 31.21 } },
    { message: 'Tournez à droite sur Corniche El Nil', maneuver: 'TURN_RIGHT', point: { latitude: 30.02, longitude: 31.22 } },
    { message: 'Vous êtes arrivé', maneuver: 'ARRIVE', point: { latitude: 30.04, longitude: 31.235 } },
  ] },
}] }

test('TomTom : trajet avec trafic réel converti au format Clarys', () => {
  const [r] = fromTomTom(sample)
  assert.equal(r.duration, 1500); assert.equal(r.distance, 9900); assert.equal(r.trafficDelay, 420)
  assert.deepEqual(r.geometry[0], [31.21, 30.01])
  assert.deepEqual(r.steps.map((s) => s.icon), ['0', '90', 'arrive'])
  assert.deepEqual(r.ttCrossed.map((c) => [c.name, c.level]), [['Ralentissement, +6 min (TomTom)', 2]]) // < 1 min ignoré
})

test('TomTom : la durée inclut déjà le trafic, le ralentissement est listé sans être recompté', () => {
  const s = scoreRoute(fromTomTom(sample)[0], [])
  assert.equal(s.eta, 1500); assert.equal(s.delay, 420)
  assert.equal(s.crossed.length, 1); assert.equal(s.crossed[0].source, 'live')
})
