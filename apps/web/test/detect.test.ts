// Météo-Route — © 2026 IDEAL Consulting. Tests de la détection automatique des bouchons.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectJam, type Sample } from '../src/nav.ts'

// 1 position GPS par seconde ; profil = vitesse (m/s) à chaque seconde
function drive(profile: number[], ok = true): Sample[] {
  let along = 0
  return profile.map((v, t) => { along += v; return { ts: t * 1000, along, point: [9.45 + along / 111000, 0.4], ok } })
}
const rep = (n: number, v: number) => Array<number>(n).fill(v)
const level = (prof: number[], ok = true) => { const b = drive(prof, ok); return detectJam(b, b[b.length - 1].ts)?.level ?? 0 }

test('feux rouges : pas de fausse alerte', () => {
  assert.equal(level([...rep(80, 0), ...rep(60, 11)]), 0)
  assert.equal(level([...rep(100, 0), ...rep(40, 8.3)]), 0)
})
test('bouchon, bloqué, dense', () => {
  assert.equal(level(rep(125, 2)), 2)
  assert.equal(level(rep(125, 0.8)), 3)
  assert.equal(level(rep(185, 3.3)), 1)
})
test('circulation fluide et GPS imprécis : rien', () => {
  assert.equal(level(rep(185, 7)), 0)
  assert.equal(level(rep(125, 2), false), 0)
})
test('le tronçon suit le trajet parcouru', () => {
  const b = drive(rep(125, 2))
  const d = detectJam(b, b[b.length - 1].ts)!
  assert.ok(d.path.length >= 10)
  assert.ok(d.path[d.path.length - 1][0] > d.path[0][0])
})
