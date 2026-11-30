// Clarys — © 2026 IDEAL Consulting
export type Level = 1 | 2 | 3
export type Jam = { id: string; source: 'live' | 'estimé'; kind?: 'user' | 'gps'; name: string; lat: number; lng: number; level: Level; path?: [number, number][] | null; confirms?: number; ageMin?: number }
export type Traffic = { updatedAt: string; jams: Jam[]; bulletin: { sky: string; load: number; worst: string[] } }
export type Place = { name: string; lat: number; lng: number; source?: string }
export type Step = { text: string; at: [number, number]; icon: string }
export type Route = { geometry: [number, number][]; duration: number; distance: number; delay: number; eta: number; steps: Step[]; crossed: Pick<Jam, 'id' | 'name' | 'level' | 'source'>[]; provider?: 'tomtom'; trafficDelay?: number }

const BASE = import.meta.env.VITE_API_URL ?? '/api'

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`)
  return data as T
}

export const api = {
  traffic: (bbox?: string) => call<Traffic>(`/traffic${bbox ? `?bbox=${bbox}` : ''}`),
  geocode: (q: string) => call<Place[]>(`/geocode?q=${encodeURIComponent(q)}`),
  route: (from: Place, to: Place) =>
    call<{ routes: Route[]; computedAt: string }>('/route', { method: 'POST', body: JSON.stringify({ from: [from.lng, from.lat], to: [to.lng, to.lat] }) }),
  report: (lat: number, lng: number, level: Level, place?: string, extra?: { path?: [number, number][]; kind?: 'gps' }) =>
    call<{ id: string; merged?: boolean }>('/reports', { method: 'POST', body: JSON.stringify({ lat, lng, level, place, ...extra }) }),
  vote: (id: string, vote: 'confirm' | 'clear') => call(`/reports/${id}/${vote}`, { method: 'POST' }),
  routeFrom: (lng: number, lat: number, to: Place) =>
    call<{ routes: Route[]; computedAt: string }>('/route', { method: 'POST', body: JSON.stringify({ from: [lng, lat], to: [to.lng, to.lat] }) }),
}

export const LEVEL_LABEL: Record<Level, string> = { 1: 'Dense', 2: 'Bouchon', 3: 'Bloqué' }
export const LEVEL_COLOR: Record<Level, string> = { 1: '#f59e0b', 2: '#e5372b', 3: '#8f1414' }
export const fmtMin = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`)
export const fmtKm = (m: number) => `${(m / 1000).toFixed(1).replace('.', ',')} km`
