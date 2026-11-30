// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANDMARKS, corridor, resolveLandmarks, RESOLVED } from '../src/landmarks.js'
import { currentJams } from '../src/traffic.js'
import { scoreRoute } from '../src/router.js'

const way = (name, pts, tags = {}) => ({ type: 'way', tags: { highway: 'primary', name, ...tags }, geometry: pts.map(([lon, lat]) => ({ lat, lon })) })
const node = (lat, lon, tags = {}) => ({ type: 'node', lat, lon, tags })

test('corridor : fusionne les deux chaussées et coupe entre les repères', () => {
  const lats = Array.from({ length: 80 }, (_, i) => 0.37 + i * 0.0005)
  const els = [
    way('Boulevard de l\'Indépendance', lats.map((y) => [9.440, y])),
    way('Boulevard de l\'Indépendance', lats.map((y) => [9.4402, y])),
    { type: 'node', lat: 0.38, lon: 9.441, tags: { amenity: 'post_office', name: 'Poste centrale' } },
    { type: 'node', lat: 0.395, lon: 9.441, tags: { amenity: 'place_of_worship', name: 'Sainte-Marie' } },
  ]
  const c = corridor(els)
  assert.ok(c.path.length > 20)
  assert.ok(c.path.every(([x, y]) => Math.abs(x - 9.4401) < 1e-4 && y >= 0.3795 && y <= 0.3955))
})

test('résolution : un lieu absent d\'OSM n\'est pas inventé', async () => {
  const data = {
    'h-pont-nomba': [way('Route', [[9.48, 0.36], [9.481, 0.361]], { bridge: 'yes' })],
    'h-affaires-etrangeres': [node(0.39, 9.44), node(0.3902, 9.4402)],
    'h-acae': [],
  }
  const fetcher = async (q) => data[LANDMARKS.find((l) => l.query === q).id] ?? []
  await resolveLandmarks({ fetcher, log: () => {} })
  const ids = RESOLVED.map((r) => r.id)
  assert.ok(ids.includes('h-pont-nomba') && ids.includes('h-affaires-etrangeres'))
  assert.ok(!ids.includes('h-acae'))
  const nomba = RESOLVED.find((r) => r.id === 'h-pont-nomba')
  assert.ok(Math.abs(nomba.lat - 0.3605) < 1e-4)
})

test('corridor estimé : visible en pointe et pris en compte par l\'itinéraire', () => {
  RESOLVED.push({ id: 'h-test-corridor', name: 'Corridor test', base: 3, lat: 0.5, lng: 9.5, path: [[9.5, 0.49], [9.5, 0.51]] })
  const rush = new Date('2026-12-01T06:30:00Z') // mardi 7 h 30 à Libreville
  const j = currentJams([], rush).find((x) => x.id === 'h-test-corridor')
  assert.equal(j.level, 3); assert.equal(j.path.length, 2)
  const along = scoreRoute({ geometry: [[9.5002, 0.495], [9.5002, 0.505]], duration: 600, distance: 1000 }, [j])
  const away = scoreRoute({ geometry: [[9.52, 0.495], [9.52, 0.505]], duration: 600, distance: 1000 }, [j])
  assert.equal(along.crossed.length, 1); assert.equal(away.crossed.length, 0)
  RESOLVED.pop()
})
