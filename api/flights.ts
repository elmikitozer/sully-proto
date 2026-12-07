// Flights API (Vercel Function).
//   GET /api/flights            next departures (about 2, 3 and 4 hours ahead)
//   GET /api/flights?code=TO4758 one flight
//   GET /api/flights?board=1    the whole departures board (used by the app to go live)
// Live source: AeroDataBox airport board for ORY (status, delays, cancellations, gates once published), read with
// a key set in Vercel: AERODATABOX_RAPIDAPI_KEY (RapidAPI) or AERODATABOX_APIMARKET_KEY (API.market).
// The answer is cached by Vercel's CDN for 1 hour, so the free quota (400 units a month, 2 per board) lasts.
// Without a key, or if the source fails: the Paris-Orly programme of 7 Dec 2026 (src/flights-data.ts), replayed daily.
import { BOARD_BEFORE_MIN, fromAdb, minutesToDeparture, normCode, programme, upcoming, setLiveSchedule, type AdbFlight, type Sched } from '../src/flights-data.js'

const QUERY = 'offsetMinutes=-20&durationMinutes=720&direction=Departure&withLeg=false&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false'

async function liveBoard(): Promise<Sched[] | null> {
  const rapid = process.env.AERODATABOX_RAPIDAPI_KEY, market = process.env.AERODATABOX_APIMARKET_KEY
  if (!rapid && !market) return null
  const url = rapid
    ? `https://aerodatabox.p.rapidapi.com/flights/airports/iata/ORY?${QUERY}`
    : `https://prod.api.market/api/v1/aedbx/aerodatabox/flights/airports/iata/ORY?${QUERY}`
  const headers: Record<string, string> = rapid
    ? { 'x-rapidapi-key': rapid, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' }
    : { 'x-api-market-key': market! }
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) })
    if (!r.ok) { console.error('aerodatabox', r.status); return null }
    const j = await r.json() as { departures?: AdbFlight[] }
    const list = (j.departures ?? []).map(fromAdb).filter((x): x is Sched => !!x)
    return list.length ? list : null
  } catch (e) { console.error('aerodatabox', e); return null }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const now = Date.now()
  const live = await liveBoard()
  setLiveSchedule(live)
  const all = live ?? programme
  const shape = (f: Sched) => {
    const inMin = minutesToDeparture(f, now)
    return {
      code: f.code, airline: f.airline, destination: f.city.en, iata: f.iata, terminal: f.terminal, gate: f.gate ?? null, schengen: !f.nonSchengen,
      scheduledDeparture: f.dep, expectedDeparture: f.revised ?? f.dep, cancelled: !!f.cancelled,
      departureAt: new Date(now + inMin * 60000).toISOString(), boardingAt: new Date(now + (inMin - BOARD_BEFORE_MIN) * 60000).toISOString(),
    }
  }
  const meta = { live: !!live, source: live ? 'AeroDataBox (live departures board)' : 'Paris-Orly programme of 2026-12-07 (schedule snapshot)', updatedAt: new Date(now).toISOString() }
  // Cached at Vercel's edge for an hour: the free plan has 400 units a month and an airport board costs 2.
  const headers = { 'cache-control': live ? 'public, s-maxage=3600, stale-while-revalidate=600' : 'public, s-maxage=60' }
  if (url.searchParams.get('board')) return Response.json({ ...meta, board: live ?? [] }, { headers })
  const list = code ? all.filter((f) => normCode(f.code) === normCode(code)).map(shape) : upcoming(now).map(shape)
  if (code && !list.length) return Response.json({ error: 'flight_not_found' }, { status: 404, headers })
  return Response.json({ ...meta, flights: list }, { headers })
}
