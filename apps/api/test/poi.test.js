// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { categoryOf, toPoi, cellsFor, poisIn } from '../src/poi.js'

test('lieux utiles : catégories OSM reconnues', () => {
  assert.equal(categoryOf({ amenity: 'fuel' }), 'fuel')
  assert.equal(categoryOf({ shop: 'supermarket' }), 'market')
  assert.equal(categoryOf({ shop: 'hypermarket' }), 'market')
  assert.equal(categoryOf({ tourism: 'hotel' }), 'hotel')
  assert.equal(categoryOf({ amenity: 'bank' }), 'bank')
  assert.equal(categoryOf({ amenity: 'atm' }), 'atm')
  assert.equal(categoryOf({ amenity: 'restaurant' }), null)
})

test('lieux utiles : fiche lisible (nom, marque, horaires, GAB sur place)', () => {
  const p = toPoi({ type: 'node', id: 42, lat: 0.4, lon: 9.45, tags: { amenity: 'bank', name: 'BGFIBank Agence centrale', atm: 'yes', opening_hours: 'Mo-Fr 08:00-16:00' } })
  assert.deepEqual(p, { id: 'n42', cat: 'bank', name: 'BGFIBank Agence centrale', lat: 0.4, lng: 9.45, hours: 'Mo-Fr 08:00-16:00', atm: true })
  assert.equal(toPoi({ type: 'way', id: 7, center: { lat: 0.41, lon: 9.46 }, tags: { amenity: 'fuel', brand: 'TotalEnergies' } }).name, 'TotalEnergies')
  assert.equal(toPoi({ type: 'node', id: 8, lat: 0.4, lon: 9.4, tags: { amenity: 'atm' } }).name, 'GAB')
})

test('lieux utiles : zone trop large refusée, cache partagé par case', async () => {
  assert.equal(cellsFor([0, 0, 2, 2]), null)
  let calls = 0
  const fetcher = async () => { calls++; return [{ type: 'node', id: 1, lat: 0.401, lon: 9.451, tags: { amenity: 'fuel', name: 'Station test' } }] }
  const bbox = [9.44, 0.39, 9.46, 0.41]
  const a = await poisIn(bbox, { fetcher }); const b = await poisIn(bbox, { fetcher })
  assert.equal(a.items.length, 1); assert.equal(b.items.length, 1)
  assert.equal(calls, cellsFor(bbox).length) // deuxième appel servi par le cache
})

test('TomTom : lieux convertis et fusionnés sans doublon avec OpenStreetMap', async () => {
  const { ttCategory, fromTomTomPoi, mergePois } = await import('../src/poi.js')
  assert.equal(ttCategory({ classifications: [{ code: 'PETROL_STATION' }] }), 'fuel')
  assert.equal(ttCategory({ categorySet: [{ id: 7397 }] }), 'atm')
  assert.equal(ttCategory({ classifications: [{ code: 'HOTEL_MOTEL' }] }), 'hotel')
  assert.equal(ttCategory({ classifications: [{ code: 'RESTAURANT' }] }), null)
  const station = fromTomTomPoi({ id: 'abc', position: { lat: 0.39350, lon: 9.45112 }, poi: { name: 'Total Montagne Sainte', classifications: [{ code: 'PETROL_STATION' }], brands: [{ name: 'TotalEnergies' }] } })
  assert.deepEqual(station, { id: 'tabc', cat: 'fuel', name: 'Total Montagne Sainte', lat: 0.3935, lng: 9.45112, brand: 'TotalEnergies', src: 'tomtom' })
  const gab = fromTomTomPoi({ id: 'g1', position: { lat: 0.4, lon: 9.46 }, poi: { name: 'GAB BICIG', categorySet: [{ id: 7397 }] } })
  const osm = [{ id: 'n1', cat: 'fuel', name: 'Station Test', lat: 0.3935, lng: 9.4511 }, { id: 'n2', cat: 'bank', name: 'Banque', lat: 0.40001, lng: 9.46001, atm: true }]
  const merged = mergePois(osm, [station, gab, { ...station, id: 'tfar', lat: 0.41 }])
  assert.deepEqual(merged.map((p) => p.id), ['n1', 'n2', 'tfar']) // la station à 1 m et le GAB de la banque ne sont pas dupliqués
})
