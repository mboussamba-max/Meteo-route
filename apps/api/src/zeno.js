// Clarys — © 2026 IDEAL Consulting. Tous droits réservés.
// Radios gabonaises diffusées sur Zeno.fm : le serveur lit la page publique de la station
// et en extrait l'adresse du flux (https://stream.zeno.fm/<identifiant>), lue ensuite directement
// par le téléphone. Seules les stations de la liste ci-dessous sont acceptées.

export const ZENO_GABON = {
  'radio-gabon': 'Radio Gabon',
  'urban-fm-104-5': 'Urban FM 104.5',
  'top-fm-105-5': 'Top FM 105.5',
  'hit-radio-gabon': 'Hit Radio Gabon',
  'nrj-241': 'NRJ 241',
  'streetz-94-5': 'Streetz 94.5',
  'radio-ndougou': 'Radio Ndougou',
  'radio-gabao-revolution': 'Radio GabaO ReVolution',
}

const cache = new Map() // slug → { url, at }
const TTL_OK = 6 * 3600000, TTL_FAIL = 15 * 60000

/** Adresse de flux trouvée dans le code d'une page Zeno (pur, testé) */
export function extractStream(html) {
  const s = String(html ?? '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/')
  const m = s.match(/https:\/\/stream(?:-\d+)?\.zeno\.fm\/[a-z0-9]{8,}(?:\/source)?/i)
  return m ? m[0].replace(/\/source$/, '') : null
}

export async function zenoStream(slug, { fetcher = fetch } = {}) {
  if (!Object.hasOwn(ZENO_GABON, slug)) return null
  const hit = cache.get(slug)
  if (hit && Date.now() - hit.at < (hit.url ? TTL_OK : TTL_FAIL)) return hit.url
  let url = null
  try {
    const res = await fetcher(`https://zeno.fm/radio/${slug}/`, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (Clarys/1.0; IDEAL Consulting)', Accept: 'text/html' } })
    if (res.ok) url = extractStream(await res.text())
  } catch { url = null }
  cache.set(slug, { url, at: Date.now() })
  return url
}
