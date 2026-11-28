// Météo-Route — © 2026 IDEAL Consulting. Utilitaires géographiques.

const R = 6371000
const rad = (d) => (d * Math.PI) / 180

// Projection locale équirectangulaire (précise à l'échelle d'une ville)
function project([lng, lat], lat0) {
  return [R * rad(lng) * Math.cos(rad(lat0)), R * rad(lat)]
}

export function haversine([lng1, lat1], [lng2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// Distance minimale (m) d'un point à une polyligne [[lng,lat],...]
export function distanceToLine(point, line) {
  const p = project(point, point[1])
  let best = Infinity
  for (let i = 0; i < line.length - 1; i++) {
    const a = project(line[i], point[1])
    const b = project(line[i + 1], point[1])
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
    const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
    if (d < best) best = d
  }
  return best
}

// Polygone (octogone) autour d'un point, rayon en mètres → anneau [[lng,lat],...]
export function ring([lng, lat], radius) {
  const pts = []
  for (let i = 0; i <= 8; i++) {
    const a = (i % 8) * (Math.PI / 4)
    pts.push([
      lng + (radius * Math.cos(a)) / (R * Math.cos(rad(lat))) * (180 / Math.PI),
      lat + (radius * Math.sin(a)) / R * (180 / Math.PI),
    ])
  }
  return pts
}

// Décodage polyline Valhalla (précision 6)
export function decodePolyline(str, precision = 6) {
  const factor = 10 ** precision
  const coords = []
  let index = 0, lat = 0, lng = 0
  while (index < str.length) {
    for (const k of [0, 1]) {
      let result = 0, shift = 0, byte
      do {
        byte = str.charCodeAt(index++) - 63
        result |= (byte & 0x1f) << shift
        shift += 5
      } while (byte >= 0x20)
      const delta = result & 1 ? ~(result >> 1) : result >> 1
      if (k === 0) lat += delta
      else lng += delta
    }
    coords.push([lng / factor, lat / factor])
  }
  return coords
}
