// Clarys — © 2026 IDEAL Consulting. Tests du pont agent ↔ appli.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pinFor, runActions, askAgent, type Handlers } from '../src/agent.ts'
import { music } from '../src/music.ts'

test('radio : « Top FM 105.5 », fréquence seule, nom partiel', () => {
  assert.equal(pinFor('Top FM 105.5')?.name, 'Top FM')
  assert.equal(pinFor('la 104.5')?.name, 'Urban FM')
  assert.equal(pinFor('hit radio')?.name, 'Hit Radio Gabon')
  assert.equal(pinFor('Radio Gabon')?.name, 'Radio Gabon')
  assert.equal(pinFor('mimongo')?.name, 'Radio Mimongo')
})

function fake(over: Partial<Handlers> = {}) {
  const log: unknown[][] = []
  const h: Handlers = {
    ctx: () => ({ navigating: false }), route: (p, o) => log.push(['route', p.name, o.start]), startGps: () => { log.push(['gps']); return true },
    stopGps: () => log.push(['stop']), showPois: (c) => log.push(['pois', c]), report: async (l) => { log.push(['report', l]) },
    voice: (on) => log.push(['voice', on]), eta: () => null, ...over,
  }
  return { h, log }
}

test('« Glass, on y va » : trajet affiché puis GPS lancé automatiquement (pas deux fois)', async () => {
  const { h, log } = fake()
  const r = await runActions([{ name: 'afficher_itineraire', args: { destination: { name: 'Glass', lat: 0.39, lng: 9.44 } } }, { name: 'demarrer_gps', args: {} }], h)
  assert.deepEqual(log, [['route', 'Glass', true]]); assert.equal(r.closesChat, true)
})

test('« lance Top FM » : flux vérifié joué directement', async () => {
  let played = ''
  const orig = music.play; music.play = (t) => { played = t.url }
  try { const r = await runActions([{ name: 'lancer_radio', args: { nom: 'Top FM 105.5' } }], fake().h); assert.deepEqual(r.notes, []) } finally { music.play = orig }
  assert.equal(played, 'https://stream.zeno.fm/827yduy4rchvv')
})

test('actions invalides ignorées, niveaux et catégories filtrés', async () => {
  const { h, log } = fake()
  await runActions([{ name: 'afficher_itineraire', args: { destination: { name: 'X' } } }, { name: 'afficher_lieux', args: { categories: ['fuel', 'casino'] } }, { name: 'signaler_bouchon', args: { niveau: 9 } }, { name: 'inconnue', args: {} }], h)
  assert.deepEqual(log, [['pois', ['fuel']], ['report', 2]])
})

test('GPS demandé sans trajet : remarque claire', async () => {
  const r = await runActions([{ name: 'demarrer_gps', args: {} }], fake({ startGps: () => false }).h)
  assert.match(r.notes[0], /destination/)
})

test('agent indisponible : null (l’ancien assistant prend le relais)', async () => {
  const down = (async () => new Response('{}', { status: 503 })) as typeof fetch
  assert.equal(await askAgent('bonjour', down), null)
  const ok = (async (_u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)); assert.equal(body.messages.length, 1) // l'échec précédent n'est pas resté en mémoire
    return new Response(JSON.stringify({ reply: 'Bien sûr.', actions: [{ name: 'arreter_musique', args: {} }] }))
  }) as typeof fetch
  assert.deepEqual(await askAgent('coupe la musique', ok), { reply: 'Bien sûr.', actions: [{ name: 'arreter_musique', args: {} }] })
})
