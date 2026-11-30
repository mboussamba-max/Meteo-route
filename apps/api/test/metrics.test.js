// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { initMetrics, record, flush, snapshot, anon, isOwner, saveKV } from '../src/metrics.js'

test('compteurs anonymes : appareils uniques par jour, totaux, jamais l\'identifiant en clair', async () => {
  delete process.env.UPSTASH_REDIS_REST_URL
  const db = new DatabaseSync(':memory:'); initMetrics(db)
  const t = Date.parse('2026-11-30T10:00:00Z')
  record('open', 1, 'appareil-aaaaaaaa', t); record('open', 1, 'appareil-aaaaaaaa', t); record('open', 1, 'appareil-bbbbbbbb', t)
  record('gps_km', 12.5, 'appareil-aaaaaaaa', t); record('route', 1, null, t); record('inconnu', 1, null, t); record('gps_km', 99999, null, t)
  await flush()
  const s = await snapshot(30, t)
  assert.equal(s.durable, false)
  assert.equal(s.users, 2); assert.equal(s.mau, 2)
  const today = s.days.at(-1)
  assert.equal(today.day, '2026-11-30'); assert.equal(today.dau, 2); assert.equal(today.open, 3); assert.equal(today.gps_km, 512.5) // plafond 500 km par événement
  assert.equal(s.total.route, 1); assert.equal(s.total.inconnu, undefined)
  const stored = db.prepare('SELECT h FROM m_uniq').all().map((r) => r.h).join(' ')
  assert.ok(!stored.includes('appareil')) // seul un condensat est conservé
  assert.notEqual(anon('x', '2026-11-30'), anon('x', '2026-12-01')) // non traçable d'un jour à l'autre
  await saveKV('revenus', [{ date: '2026-11-30', label: 'Sponsor test', montant: 100000 }])
  assert.equal((await snapshot(30, t)).revenus[0].montant, 100000)
})

test('accès propriétaire : sans jeton configuré, personne n\'entre', () => {
  delete process.env.ADMIN_TOKEN
  assert.equal(isOwner('nimporte'), false)
  process.env.ADMIN_TOKEN = 'secret-test-123'
  assert.equal(isOwner('secret-test-123'), true); assert.equal(isOwner('secret-test-12'), false); assert.equal(isOwner(undefined), false)
  delete process.env.ADMIN_TOKEN
})
