// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Service worker : affiche les alertes avant départ, même application fermée.
// Le serveur n'envoie qu'un « réveil » vide à l'heure prévue ; c'est ici, sur le téléphone,
// qu'on retrouve le trajet habituel, qu'on demande l'état du trafic et qu'on affiche l'alerte.
importScripts('/alerts-core.js')
var A = self.ClarysAlerts

self.addEventListener('install', function () { self.skipWaiting() })
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()) })

function show(title, body, data) {
  return self.registration.showNotification(title, {
    body: body, icon: '/icon-192.png', badge: '/icon-64.png', tag: 'clarys-' + (data && data.id || 'alerte'),
    renotify: true, requireInteraction: false, vibrate: [120, 60, 120], data: data || {}, lang: 'fr',
  })
}

async function alertFor(p) {
  try {
    var res = await fetch('/api/alert', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from: p.from, to: p.to, label: p.label }) })
    var j = await res.json()
    if (!res.ok || !j.body) throw new Error(j.error || 'indisponible')
    return show(j.title, j.body, { id: p.id, to: p.to })
  } catch (e) {
    return show(p.label.replace(/\s*\?$/, '') + ' · Clarys', 'Trafic momentanément indisponible : ouvrez Clarys avant de partir.', { id: p.id, to: p.to })
  }
}

/** force : alerte de test (bouton « Tester »), sinon seulement les alertes dues maintenant */
async function check(opts) {
  opts = opts || {}
  var plans = (await A.get('plans')) || []
  var now = Date.now()
  var due = opts.testId ? plans.filter(function (p) { return p.id === opts.testId }) : A.duePlans(plans, (await A.get('sent')) || {}, now)
  if (!due.length) {
    // Un réveil sans alerte due (habitudes modifiées entre-temps) : le téléphone doit tout de même afficher quelque chose
    if (opts.fromPush) return show('Clarys', 'Pensez à vérifier le trafic avant de partir.', {})
    return
  }
  if (!opts.testId) {
    var sent = (await A.get('sent')) || {}
    due.forEach(function (p) { sent[p.id] = A.today(now) })
    await A.set('sent', sent)
  }
  await Promise.all(due.map(alertFor))
}

self.addEventListener('push', function (e) { e.waitUntil(check({ fromPush: true })) })
// La page ouverte demande une vérification chaque minute (marche même sans réveil du serveur)
self.addEventListener('message', function (e) {
  var d = e.data || {}
  if (d.type === 'check') e.waitUntil(check())
  if (d.type === 'test') e.waitUntil(check({ testId: d.id }))
})

// Toucher l'alerte ouvre Clarys avec le trajet prêt à calculer
self.addEventListener('notificationclick', function (e) {
  e.notification.close()
  var to = e.notification.data && e.notification.data.to
  var url = to ? '/?go=' + to.lat + ',' + to.lng + '&name=' + encodeURIComponent(to.name || '') : '/'
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var c of list) { if ('focus' in c) { c.postMessage({ type: 'go', to: to }); return c.focus() } }
    return self.clients.openWindow(url)
  }))
})
