import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inAfrica } from '../src/africa.js'

const yes = { Libreville: [9.45, 0.39], 'Port-Gentil': [8.78, -0.72], Dakar: [-17.45, 14.69], Praia: [-23.51, 14.93], Casablanca: [-7.59, 33.57],
  Tanger: [-5.81, 35.77], Alger: [3.06, 36.75], Tunis: [10.18, 36.81], 'Le Caire': [31.24, 30.04], Alexandrie: [29.92, 31.2], 'Port-Saïd': [32.3, 31.26],
  'Charm el-Cheikh': [34.33, 27.92], 'Port-Soudan': [37.22, 19.62], Massaoua: [39.45, 15.61], Djibouti: [43.15, 11.59], Berbera: [45.01, 10.44],
  Mogadiscio: [45.34, 2.05], Nairobi: [36.82, -1.29], Kinshasa: [15.27, -4.44], 'São Tomé': [6.73, 0.34], Lagos: [3.38, 6.52], Abidjan: [-4.01, 5.36],
  Antananarivo: [47.52, -18.88], 'Port-Louis': [57.5, -20.16], Victoria: [55.45, -4.62], 'Le Cap': [18.42, -33.92], Johannesburg: [28.05, -26.2] }
const no = { Paris: [2.35, 48.86], Madrid: [-3.7, 40.42], Séville: [-5.98, 37.39], Malaga: [-4.42, 36.72], Palerme: [13.36, 38.12], Athènes: [23.73, 37.98],
  'Tel-Aviv': [34.78, 32.08], Amman: [35.93, 31.95], Djeddah: [39.19, 21.49], Moka: [43.25, 13.32], Aden: [45.03, 12.79], Riyad: [46.68, 24.71],
  Bombay: [72.88, 19.08], 'New York': [-74.0, 40.71], Lisbonne: [-9.14, 38.72] }

test('villes africaines couvertes', () => { for (const [n, [x, y]] of Object.entries(yes)) assert.ok(inAfrica(x, y), n) })
test('hors Afrique exclu', () => { for (const [n, [x, y]] of Object.entries(no)) assert.ok(!inAfrica(x, y), n) })
