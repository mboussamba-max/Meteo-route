// Clarys — © 2026 IDEAL Consulting. Zones couvertes : Afrique + France (diaspora gabonaise).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inCoverage } from '../src/africa.js'
import { covered, routeCovered } from '../src/tomtom.js'

const IN = { Libreville: [9.45, 0.39], Paris: [2.35, 48.85], Marseille: [5.37, 43.30], Lyon: [4.83, 45.76], Lille: [3.06, 50.63],
  Strasbourg: [7.75, 48.58], Brest: [-4.49, 48.39], Bordeaux: [-0.58, 44.84], Nice: [7.27, 43.70], Toulouse: [1.44, 43.60], Ajaccio: [8.74, 41.93], Bastia: [9.45, 42.70] }
const OUT = { Bruxelles: [4.35, 50.85], Londres: [-0.13, 51.5], Barcelone: [2.17, 41.39], Madrid: [-3.7, 40.42], Luxembourg: [6.13, 49.61], Rome: [12.5, 41.9], Berlin: [13.4, 52.5] }

test('villes de France et d’Afrique couvertes', () => { for (const [n, [x, y]] of Object.entries(IN)) assert.ok(inCoverage(x, y), n) })
test('pays voisins non couverts', () => { for (const [n, [x, y]] of Object.entries(OUT)) assert.ok(!inCoverage(x, y), n) })
test('tuiles TomTom servies sur Paris', () => { assert.ok(covered(12, 2074, 1409)) })
