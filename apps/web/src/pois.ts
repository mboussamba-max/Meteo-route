// Clarys — © 2026 IDEAL Consulting. Lieux utiles sur la carte (OpenStreetMap).
export type PoiCat = 'fuel' | 'market' | 'hotel' | 'bank' | 'atm'
export type Poi = { id: string; cat: PoiCat; name: string; lat: number; lng: number; brand?: string; hours?: string; atm?: boolean; stars?: number; phone?: string; src?: 'tomtom' }
export const POI_CATS: Record<PoiCat, { label: string; color: string; letter: string }> = {
  fuel: { label: 'Stations-service', color: '#dc2626', letter: 'S' },
  market: { label: 'Supermarchés', color: '#7c3aed', letter: 'M' },
  hotel: { label: 'Hôtels', color: '#0369a1', letter: 'H' },
  bank: { label: 'Banques', color: '#047857', letter: 'B' },
  atm: { label: 'GAB', color: '#b45309', letter: 'G' },
}
export const POI_MIN_ZOOM = 12.5
const KEY = 'clarys.pois.v1'
export function loadPoiPrefs(): PoiCat[] { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] } }
export function savePoiPrefs(c: PoiCat[]) { try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* sans stockage */ } }

export function poiGeo(items: Poi[], cats: PoiCat[]) {
  return {
    type: 'FeatureCollection' as const,
    features: items.filter((p) => cats.includes(p.cat) || (p.cat === 'bank' && p.atm && cats.includes('atm'))).map((p) => ({
      type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
      properties: { ...p, color: POI_CATS[p.cat].color, letter: POI_CATS[p.cat].letter },
    })),
  }
}
/** Lieu le plus proche d'une catégorie (pour « station la plus proche ») */
export function nearest(items: Poi[], cat: PoiCat, at: { lat: number; lng: number }) {
  const ok = items.filter((p) => p.cat === cat || (cat === 'atm' && p.cat === 'bank' && p.atm))
  const d = (p: Poi) => (p.lat - at.lat) ** 2 + ((p.lng - at.lng) * Math.cos((at.lat * Math.PI) / 180)) ** 2
  return ok.sort((a, b) => d(a) - d(b))[0] ?? null
}
