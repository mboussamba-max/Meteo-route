import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectJams, zoneStatus, composeAnswer } from '../src/assistant.js'

// Lundi 30/11/2026 : 7 h 30 heure de Libreville (6 h 30 UTC) = pleine pointe du matin
const rush = new Date('2026-11-30T06:30:00Z')
// Lundi 10 h 30 (heure creuse)
const calm = new Date('2026-11-30T09:30:00Z')
const nzeng = { name: 'Nzeng-Ayong', lat: 0.4212, lng: 9.4658 }
const akanda = { name: 'Akanda', lat: 0.4990, lng: 9.4300 }

test('en pointe, les points chauds sont chargés ; en heure creuse, ils se vident', () => {
  assert.ok(projectJams([], rush, 0).length >= 10)
  assert.ok(projectJams([], calm, 0).every((j) => j.level <= 1))
})

test('un bouchon constaté en fin de pointe se résorbe dans la projection', () => {
  const endRush = new Date('2026-11-30T07:40:00Z') // 8 h 40 locale, fin de pointe à 9 h
  const r = [{ id: 'x', lat: 0.4999, lng: 9.4301, level: 3, confirms: 1, clears: 0, created_at: endRush.toISOString(), kind: 'user' }]
  const now = projectJams(r, endRush, 0).find((j) => j.id === 'x')
  const later = projectJams(r, endRush, 60).find((j) => j.id === 'x')
  assert.equal(now.level, 3)
  assert.ok(!later || later.level < 3)
})

test('zone : situation et tendance', () => {
  const z = zoneStatus([], nzeng, rush)
  assert.ok(['chargée', 'très chargée'].includes(z.state))
  assert.ok(['hausse', 'baisse', 'stable'].includes(z.trend))
  const quiet = zoneStatus([], akanda, calm)
  assert.equal(quiet.state, 'fluide')
})

test('formulation : conseil d’attendre avec heure et gain', () => {
  const advice = { verdict: 'attendre', gainMin: 12,
    now: { eta: 2400, arriveAt: '2026-11-30T07:10:00Z', crossed: [{ name: 'PK8' }] },
    best: { offset: 60, eta: 1680, departAt: '2026-11-30T07:30:00Z', arriveAt: '2026-11-30T07:58:00Z' }, forecast: [] }
  const txt = composeAnswer({ zone: null, advice, placeName: 'PK8', tz: 'Africa/Libreville' })
  assert.match(txt, /attendez et partez vers 08:30/)
  assert.match(txt, /40 min à 28 min \(12 min gagnées\)/)
})
