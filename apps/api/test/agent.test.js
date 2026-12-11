// Clarys — © 2026 IDEAL Consulting. Tests de l'agent (modèle de langue simulé).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runAgent, findPlace, SERVER_TOOLS, PHONE_ACTIONS } from '../src/agent.js'

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })
// Modèle scénarisé : renvoie les réponses dans l'ordre et garde les messages reçus
function scripted(...replies) {
  const seen = []
  return { seen, chat: async (messages) => { seen.push(structuredClone(messages)); return replies.shift() } }
}
const photon = (features) => async () => ({ ok: true, json: async () => ({ features }) })
const glass = { geometry: { coordinates: [9.4419, 0.3967] }, properties: { name: 'Glass', district: 'Glass', city: 'Libreville', country: 'Gabon' } }
const route = { eta: 1260, duration: 1080, distance: 7400, delay: 180, crossed: [{ name: 'Bord de mer' }] }

test('« lance Top FM » : une seule action téléphone, pas d’outil serveur', async () => {
  const m = scripted({ tool_calls: [call('a', 'lancer_radio', { nom: 'Top FM' })] }, { content: 'Je lance Top FM.' })
  const out = await runAgent([{ role: 'user', content: 'Clarys lance Top FM 105.5' }], {}, { chat: m.chat, reports: () => [] })
  assert.deepEqual(out.actions, [{ name: 'lancer_radio', args: { nom: 'Top FM' } }])
  assert.equal(out.reply, 'Je lance Top FM.')
  const toolMsg = m.seen[1].at(-1)
  assert.equal(toolMsg.role, 'tool'); assert.match(toolMsg.content, /envoyée au téléphone/)
})

test('« meilleur itinéraire pour Glass » : chercher_lieu → itineraire → afficher_itineraire', async () => {
  const m = scripted(
    { tool_calls: [call('1', 'chercher_lieu', { nom: 'Glass' })] },
    { tool_calls: [call('2', 'itineraire', { destination: { name: 'Glass', lat: 0.3967, lng: 9.4419 } }), call('3', 'afficher_itineraire', { destination: { name: 'Glass', lat: 0.3967, lng: 9.4419 } })] },
    { content: 'Comptez 21 minutes par le Bord de mer.' },
  )
  let asked
  const deps = { chat: m.chat, reports: () => [], fetcher: photon([glass]), bestRoutes: async (f, t) => { asked = { f, t }; return [route] } }
  const out = await runAgent([{ role: 'user', content: 'je veux me rendre à Glass, quel est le meilleur itinéraire ?' }], { position: { lat: 0.45, lng: 9.42 } }, deps)
  assert.deepEqual(asked, { f: [9.42, 0.45], t: [9.4419, 0.3967] })
  assert.equal(out.actions.length, 1); assert.equal(out.actions[0].name, 'afficher_itineraire')
  const r = JSON.parse(m.seen[2].find((x) => x.name === 'itineraire').content)
  assert.deepEqual(r.itineraires[0], { option: 1, duree_min: 21, distance_km: 7.4, retard_bouchons_min: 3, points_chauds: ['Bord de mer'], trafic_reel_tomtom: false })
  assert.equal(JSON.parse(m.seen[1].at(-1).content).lieux[0].name, 'Glass')
})

test('itinéraire sans position : erreur claire transmise au modèle, rien d’inventé', async () => {
  const m = scripted({ tool_calls: [call('1', 'itineraire', { destination: { name: 'Glass', lat: 0.39, lng: 9.44 } })] }, { content: 'Activez votre position.' })
  await runAgent([{ role: 'user', content: 'Glass ?' }], {}, { chat: m.chat, reports: () => [], bestRoutes: async () => assert.fail('pas de calcul sans départ') })
  assert.match(m.seen[1].at(-1).content, /Position de l’utilisateur inconnue/)
})

test('lieu_proche : GAB le plus proche (banques avec GAB comprises)', async () => {
  const m = scripted({ tool_calls: [call('1', 'lieu_proche', { categorie: 'atm' })] }, { content: 'ok' })
  const pois = async () => ({ items: [
    { cat: 'atm', name: 'GAB loin', lat: 0.42, lng: 9.45 }, { cat: 'bank', atm: true, name: 'BGFI', lat: 0.4101, lng: 9.4501 }, { cat: 'fuel', name: 'Total', lat: 0.41, lng: 9.45 }] })
  await runAgent([{ role: 'user', content: 'un GAB près de moi' }], { position: { lat: 0.41, lng: 9.45 } }, { chat: m.chat, reports: () => [], pois })
  const r = JSON.parse(m.seen[1].at(-1).content)
  assert.deepEqual(r.lieux.map((l) => l.name), ['BGFI', 'GAB loin'])
})

test('outil inconnu et arguments illisibles ne font pas planter', async () => {
  const m = scripted({ tool_calls: [{ id: 'x', function: { name: 'pirater', arguments: '{' } }] }, { content: 'Je ne peux pas.' })
  const out = await runAgent([{ role: 'user', content: '?' }], {}, { chat: m.chat, reports: () => [] })
  assert.equal(out.reply, 'Je ne peux pas.'); assert.deepEqual(out.actions, [])
})

test('boucle bornée : au plus 6 tours', async () => {
  let n = 0
  const chat = async () => { n++; return { tool_calls: [call(String(n), 'arreter_musique', {})] } }
  const out = await runAgent([{ role: 'user', content: 'x' }], {}, { chat, reports: () => [] })
  assert.equal(n, 6); assert.match(out.reply, /reformuler/)
})

test('chercher_lieu : hors Afrique ignoré, repère local en premier', async () => {
  const res = await findPlace('Carrefour Rio', null, photon([{ geometry: { coordinates: [-0.13, 51.5] }, properties: { name: 'Carrefour Rio Londres' } }]))
  assert.equal(res.length, 1); assert.equal(res[0].name, 'Carrefour Rio')
})

test('catalogue : outils serveur et actions téléphone distincts', () => {
  for (const k of Object.keys(SERVER_TOOLS)) assert.ok(!PHONE_ACTIONS[k])
  assert.ok(PHONE_ACTIONS.lancer_radio && PHONE_ACTIONS.appeler && SERVER_TOOLS.itineraire)
})

test('chercher_lieu : Nominatim prend le relais si Photon est refusé', async () => {
  const calls = []
  const fetcher = async (url) => { calls.push(String(url)); return String(url).includes('photon')
    ? { ok: false, status: 403, json: async () => ({}) }
    : { ok: true, json: async () => [{ lat: '48.8584', lon: '2.2945', name: 'Tour Eiffel', display_name: 'Tour Eiffel, Avenue Gustave Eiffel, Paris, France' }] } }
  const res = await findPlace('tour Eiffel', { lat: 48.8566, lng: 2.3522 }, fetcher)
  assert.equal(res[0].name, 'Tour Eiffel'); assert.equal(calls.length, 2)
})

test('recherche TomTom : le monument passe devant le bar du même nom', async () => {
  process.env.TOMTOM_API_KEY = 'test'
  const { ttSearch } = await import('../src/tomtom.js')
  const bar = { type: 'POI', poi: { name: 'Tour Eiffel', categories: ['café/pub'] }, position: { lat: 48.8687, lon: 2.3557 }, address: { freeformAddress: '62 Rue Meslay' } }
  const tour = { type: 'POI', poi: { name: 'Tour Eiffel', categories: ['important tourist attraction', 'tower'] }, position: { lat: 48.8584, lon: 2.2945 }, address: { freeformAddress: 'Champ de Mars, Paris' } }
  const fetcher = async (url) => ({ ok: true, json: async () => ({ results: String(url).includes('countrySet=FR') ? [tour, bar] : [bar] }) })
  const res = await ttSearch('tour Eiffel', { lat: 48.8566, lng: 2.3522 }, { fetcher })
  delete process.env.TOMTOM_API_KEY
  assert.equal(res[0].lng, 2.2945); assert.equal(res.length, 2)
})

test('recherche TomTom : une ville au nom différent ne passe pas devant (Glass ≠ Libreville)', async () => {
  process.env.TOMTOM_API_KEY = 'test'
  const { ttSearch } = await import('../src/tomtom.js')
  const city = { type: 'Geography', address: { municipality: 'Libreville', freeformAddress: 'Libreville' }, position: { lat: 0.375, lon: 9.455 } }
  const glass = { type: 'POI', poi: { name: 'Glass', categories: ['neighbourhood'] }, position: { lat: 0.397, lon: 9.442 }, address: { freeformAddress: 'Glass, Libreville' } }
  const fetcher = async (url) => ({ ok: true, json: async () => ({ results: String(url).includes('countrySet=GA') ? [city] : [glass] }) })
  const res = await ttSearch('Glass', { lat: 0.452, lng: 9.428 }, { fetcher })
  delete process.env.TOMTOM_API_KEY
  assert.equal(res[0].name, 'Glass')
})
