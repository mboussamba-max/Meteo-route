// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GABON_TOP, pinStations, type Station } from '../src/music.ts'

const st = (name: string): Station => ({ name, url: `https://stream.example/${encodeURIComponent(name)}`, country: 'GA', tags: '' })

test('radios gabonaises : épinglées en tête, jouables d\'abord, les autres ensuite', () => {
  const dir = [st('Gospel 24'), st('URBAN FM 104.5'), st('Radio Gabon 2'), st('RTG 1 - Radio Gabon'), st('Africa N°1 Libreville')]
  const { pinned, others } = pinStations(GABON_TOP, dir)
  const by = (n: string) => pinned.find((p) => p.name === n)!.station
  assert.equal(by('Radio Gabon')?.name, 'RTG 1 - Radio Gabon')
  assert.equal(by('Africa N°1')?.name, 'Africa N°1 Libreville')
  assert.equal(by('Urban FM')?.url, 'https://studio.webradio.solutions:7013/stream') // flux vérifié prioritaire sur l'annuaire
  assert.equal(pinned.length, GABON_TOP.length)
  assert.equal(pinned.find((p) => p.name === 'Top FM')?.station?.url, 'https://stream.zeno.fm/827yduy4rchvv') // flux vérifié
  assert.equal(pinned[pinned.length - 1].station, null) // les radios sans flux restent listées, en fin de liste
  assert.deepEqual(others.map((s) => s.name), ['Gospel 24'])
})

test('flux http (fréquents au Gabon) gardés et relayés par Clarys, plus jamais écartés', async () => {
  const { toStations } = await import('../src/music.ts')
  const rows = [
    { stationuuid: 'u1', name: 'Urban FM', url_resolved: 'http://stream.example:8000/live', favicon: '', countrycode: 'GA', tags: '', lastcheckok: 1 },
    { stationuuid: 'u2', name: 'Radio X', url_resolved: 'https://secure.example/x', favicon: '', countrycode: 'CG', tags: '', lastcheckok: 1 },
    { stationuuid: 'u3', name: 'Morte', url_resolved: 'http://dead.example', favicon: '', countrycode: 'GA', tags: '', lastcheckok: 0 },
  ]
  assert.deepEqual(toStations(rows).map((s) => [s.name, s.url]), [['Urban FM', '/api/radio/u1'], ['Radio X', 'https://secure.example/x']])
})
