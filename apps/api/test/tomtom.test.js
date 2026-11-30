// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { covered } from '../src/tomtom.js'

// Numéro de tuile contenant un point
const tile = (lat, lng, z) => {
  const n = 2 ** z, r = (lat * Math.PI) / 180
  return [z, Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)]
}

test('TomTom : tuiles demandées seulement dans les pays couverts', () => {
  assert.ok(covered(...tile(6.45, 3.39, 12)))     // Lagos
  assert.ok(covered(...tile(-1.29, 36.82, 12)))   // Nairobi
  assert.ok(covered(...tile(30.04, 31.24, 12)))   // Le Caire
  assert.ok(covered(...tile(33.57, -7.59, 12)))   // Casablanca
  assert.ok(covered(...tile(-26.2, 28.05, 12)))   // Johannesburg
  assert.equal(covered(...tile(0.39, 9.45, 12)), false)  // Libreville : pas de trafic TomTom
  assert.equal(covered(...tile(5.35, -4.0, 12)), false)  // Abidjan
  assert.equal(covered(...tile(6.45, 3.39, 4)), false)   // trop dézoomé : quota protégé
})

test('TomTom : sans clé, aucune requête et réponse vide', async () => {
  delete process.env.TOMTOM_API_KEY
  const { trafficTile } = await import('../src/tomtom.js')
  let called = 0
  const res = await trafficTile(12, ...tile(6.45, 3.39, 12).slice(1), { fetcher: async () => { called++ } })
  assert.equal(res.headers.get('content-type'), 'image/png'); assert.equal(called, 0)
})

test('TomTom : avec clé, tuile relayée puis servie depuis le cache', async () => {
  process.env.TOMTOM_API_KEY = 'cle-de-test'
  const { trafficTile } = await import('../src/tomtom.js')
  const urls = []
  const fetcher = async (u) => { urls.push(u); return { ok: true, arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer } }
  const [z, x, y] = tile(-1.29, 36.82, 13)
  await trafficTile(z, x, y, { fetcher }); const second = await trafficTile(z, x, y, { fetcher })
  assert.equal(urls.length, 1); assert.match(urls[0], /^https:\/\/api\.tomtom\.com\/traffic\/map\/4\/tile\/flow\/relative0\/13\//)
  assert.equal(second.headers.get('x-cache'), 'hit')
  delete process.env.TOMTOM_API_KEY
})
