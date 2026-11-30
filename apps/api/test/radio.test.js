// Clarys — © 2026 IDEAL Consulting
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { publicHost, validUuid } from '../src/radio.js'

const UUID = '96202b9d-0601-11e8-ae97-52543be04c81'

test('relais : uniquement des hôtes publics et des identifiants d\'annuaire', () => {
  assert.ok(publicHost('http://stream.urbanfm.ga:8000/live'))
  for (const bad of ['http://localhost/x', 'http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://192.168.1.2/x', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'http://[::1]/'])
    assert.equal(publicHost(bad), false, bad)
  assert.ok(validUuid(UUID)); assert.equal(validUuid('../../etc'), false)
})

test('relais : un flux http de l\'annuaire est servi au téléphone, la fin d\'écoute libère la place', async () => {
  const radio = createServer((req, res) => { res.writeHead(200, { 'content-type': 'audio/mpeg' }); const t = setInterval(() => res.write(Buffer.alloc(1024, 7)), 20); req.on('close', () => clearInterval(t)) }).listen(0)
  const rb = createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(req.url.includes(UUID) ? [{ name: 'Urban FM', url_resolved: `http://127.0.0.1:${radio.address().port}/live` }] : [])) }).listen(0)
  await new Promise((r) => setTimeout(r, 50))
  process.env.RADIO_BROWSER_URLS = `http://127.0.0.1:${rb.address().port}`
  process.env.RADIO_ALLOW_PRIVATE = '1'
  const { relay } = await import(`../src/radio.js?t=${Date.now()}`)
  const ac = new AbortController()
  const res = await relay(UUID, '1.2.3.4', ac.signal)
  assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'audio/mpeg')
  const reader = res.body.getReader()
  let bytes = 0
  while (bytes < 4096) bytes += (await reader.read()).value.length
  assert.ok(bytes >= 4096)
  // 3e écoute simultanée depuis le même téléphone refusée
  const ac2 = new AbortController()
  const second = await relay(UUID, '1.2.3.4', ac2.signal)
  assert.equal(second.status, 200)
  assert.equal((await relay(UUID, '1.2.3.4', new AbortController().signal)).status, 429)
  ac.abort(); ac2.abort(); await reader.cancel().catch(() => {}); await second.body.cancel().catch(() => {})
  assert.equal((await relay('00000000-0000-0000-0000-000000000000', '9.9.9.9', new AbortController().signal)).status, 404)
  radio.closeAllConnections(); radio.close(); rb.close()
})
