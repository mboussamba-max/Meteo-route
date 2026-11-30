// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractStream, zenoStream } from '../src/zeno.js'

test('Zeno : adresse du flux retrouvée dans la page, quel que soit son encodage', () => {
  assert.equal(extractStream('<script>{"streamURL":"https://stream.zeno.fm/yn65fsaurfhvv"}</script>'), 'https://stream.zeno.fm/yn65fsaurfhvv')
  assert.equal(extractStream('"stream":"https:\\/\\/stream.zeno.fm\\/abcd1234efgh\\/source"'), 'https://stream.zeno.fm/abcd1234efgh')
  assert.equal(extractStream('"https:\\u002F\\u002Fstream-178.zeno.fm\\u002Fq1w2e3r4t5y6"'), 'https://stream-178.zeno.fm/q1w2e3r4t5y6')
  assert.equal(extractStream('<html>aucun flux</html>'), null)
})

test('Zeno : seules les radios gabonaises listées sont lues', async () => {
  let called = 0
  const fetcher = async () => { called++; return { ok: true, text: async () => '"https://stream.zeno.fm/aaaabbbbcccc"' } }
  assert.equal(await zenoStream('urban-fm-104-5', { fetcher }), 'https://stream.zeno.fm/aaaabbbbcccc')
  assert.equal(await zenoStream('../../etc', { fetcher }), null)
  assert.equal(await zenoStream('n-importe-quelle-radio', { fetcher }), null)
  assert.equal(called, 1)
})

test('Zeno : page Nuxt avec flux externe (format réel de zeno.fm)', () => {
  const html = '<script type="application/json" id="__NUXT_DATA__" data-ssr="true">[{"x":1},{"streamURL":2,"streamName":3},"https://studio.webradio.solutions:7013/stream","npikmcrvzk4vv"]</script>'
  assert.equal(extractStream(html), 'https://studio.webradio.solutions:7013/stream')
  const player = '<script id="__NUXT_DATA__">[{"streamURL":1},"https://www.radioking.com/play/radio-gabon-net"]</script>'
  assert.equal(extractStream(player), null) // page de lecteur, pas un flux audio
})
