// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Cœur des alertes avant départ, partagé par le service worker (téléphone) et les tests.
// Tout se passe sur le téléphone : les trajets habituels restent dans sa base locale (IndexedDB).
(function (root) {
  var OFFSET_MIN = 60   // Libreville, UTC+1
  var WINDOW_MIN = 15   // une alerte reste valable 15 min après son heure
  function local(now) {
    var d = new Date(now + OFFSET_MIN * 60000)
    return { min: d.getUTCHours() * 60 + d.getUTCMinutes(), day: d.getUTCDay(), date: d.toISOString().slice(0, 10) }
  }
  function toMin(hhmm) { var p = hhmm.split(':'); return +p[0] * 60 + +p[1] }
  /** Alertes à afficher maintenant, pas encore affichées aujourd'hui */
  function duePlans(plans, sent, now) {
    var l = local(now), we = l.day === 0 || l.day === 6
    return (plans || []).filter(function (p) {
      var late = l.min - toMin(p.alertAt)
      return p.we === we && late >= 0 && late < WINDOW_MIN && (sent || {})[p.id] !== l.date
    })
  }
  function today(now) { return local(now).date }

  // Petite base clé → valeur (IndexedDB), lisible par la page et le service worker
  function kv(mode, fn) {
    return new Promise(function (ok, ko) {
      var rq = indexedDB.open('clarys', 1)
      rq.onupgradeneeded = function () { rq.result.createObjectStore('kv') }
      rq.onerror = function () { ko(rq.error) }
      rq.onsuccess = function () {
        var tx = rq.result.transaction('kv', mode), r = fn(tx.objectStore('kv'))
        tx.oncomplete = function () { ok(r && r.result) }; tx.onerror = function () { ko(tx.error) }
      }
    })
  }
  function get(k) { return kv('readonly', function (s) { return s.get(k) }) }
  function set(k, v) { return kv('readwrite', function (s) { s.put(v, k) }) }

  root.ClarysAlerts = { duePlans: duePlans, today: today, get: get, set: set }
})(typeof self !== 'undefined' ? self : globalThis)
