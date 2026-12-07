// Leaving from home (or a hotel, an office…): an address in Paris and its region, a way of getting to Orly,
// and a rough door-to-terminal time. The trip in the airport then starts where that transport drops you.
import { load, save } from './storage'

export type Mode = 'metro' | 'bus' | 'taxi' | 'car'
export const MODES: Mode[] = ['metro', 'bus', 'taxi', 'car']
export interface Departure { label: string; lat: number; lon: number; mode: Mode }

const ORLY = { lat: 48.7262, lon: 2.3652 }
export const kmTo = (lat: number, lon: number) => {
  const R = 6371, dLat = (ORLY.lat - lat) * Math.PI / 180, dLon = (ORLY.lon - lon) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat * Math.PI / 180) * Math.cos(ORLY.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}
/**
 * Rough door-to-terminal time from the straight-line distance, rounded to 5 min (no live traffic or timetables):
 * metro = walk to line 14 and ride, bus = slower with stops, taxi = door to door, car = plus parking.
 */
export const estimateMin = (km: number, m: Mode) => Math.max(10, Math.round(({ metro: 12 + 2.4 * km, bus: 15 + 3.2 * km, taxi: 8 + 1.7 * km, car: 18 + 1.7 * km })[m] / 5) * 5)
export const departureMin = (d: Departure) => estimateMin(kmTo(d.lat, d.lon), d.mode)
/** Where each way of travelling drops you at Orly: line 14 under Orly 3, cars and buses at the terminal's kerb. */
export const arrivalStart = (m: Mode, terminal?: string) => (m === 'metro' ? 'm14' : terminal === 'Orly 4' ? 'o4' : 'o1')
/** Exact route in Google Maps (real timetables and traffic), for those who want it. */
export const mapsLink = (d: Departure, terminal: string) =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(d.label)}&destination=${encodeURIComponent(`Aéroport de Paris-Orly ${terminal}`)}&travelmode=${d.mode === 'metro' || d.mode === 'bus' ? 'transit' : 'driving'}`
/** Short form of an address for small spaces: "10 Rue de Rivoli". */
export const shortLabel = (d: Departure) => d.label.replace(/\s+\d{5}\s+.*$/, '')

export const savedDeparture = (): Departure | undefined => load<Departure | null>('departure', null) ?? undefined
export const saveDeparture = (d: Departure) => save('departure', d)

/** Centre of Paris (Châtelet): searches favour it, and results are listed from the nearest to it. */
const PARIS = { lat: 48.8566, lon: 2.3522 }
const kmFromParis = (lat: number, lon: number) => {
  const dLat = (lat - PARIS.lat) * 111, dLon = (lon - PARIS.lon) * 111 * Math.cos(PARIS.lat * Math.PI / 180)
  return Math.hypot(dLat, dLon)
}

/**
 * Address search in the French national address base (free, no key). The search is biased towards central Paris
 * (lat/lon priority), then the matches are listed from the closest to the centre of Paris to the farthest.
 */
export async function geocode(q: string): Promise<{ label: string; lat: number; lon: number }[]> {
  // The address base ranks all of France: "rue de la Paix" alone gives the suburbs first. When nothing in Paris
  // comes back, the same search is made again inside Paris, and both lists are merged.
  let found = await search(q)
  if (!found.some((a) => / 75\d{3} /.test(` ${a.label} `)) && !/\b\d{5}\b/.test(q)) found = [...found, ...await search(`${q} Paris`)]
  const seen = new Set<string>()
  return found
    .filter((a) => !seen.has(a.label) && !!seen.add(a.label))
    .sort((a, b) => kmFromParis(a.lat, a.lon) - kmFromParis(b.lat, b.lon))
    .slice(0, 6)
}
async function search(q: string): Promise<{ label: string; lat: number; lon: number }[]> {
  const near = `&lat=${PARIS.lat}&lon=${PARIS.lon}&limit=10`
  const urls = [`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}${near}`, `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}${near}`]
  for (const u of urls) {
    try {
      const r = await fetch(u); if (!r.ok) continue
      const j = await r.json() as { features?: { geometry: { coordinates: [number, number] }; properties: { label: string } }[] }
      if (j.features) return j.features.map((f) => ({ label: f.properties.label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }))
    } catch { /* try the next service */ }
  }
  return []
}
