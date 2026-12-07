// Flights API (Vercel Function). GET /api/flights (next departures) or /api/flights?code=TO4758
// Source: the real Paris-Orly programme of 7 Dec 2026 (src/flights-data.ts), replayed every day.
// It is a schedule, not live data: no delays, no cancellations, and gates are not published in advance.
import { BOARD_BEFORE_MIN, minutesToDeparture, normCode, schedule, upcoming, type Sched } from '../src/flights-data.js'

export function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const now = Date.now()
  const shape = (f: Sched) => {
    const inMin = minutesToDeparture(f, now)
    return {
      code: f.code, airline: f.airline, destination: f.city.en, iata: f.iata, terminal: f.terminal, gate: null, schengen: !f.nonSchengen,
      scheduledDeparture: f.dep, departureAt: new Date(now + inMin * 60000).toISOString(),
      boardingAt: new Date(now + (inMin - BOARD_BEFORE_MIN) * 60000).toISOString(),
    }
  }
  const list = code ? schedule.filter((f) => normCode(f.code) === normCode(code)).map(shape) : upcoming(now).map(shape)
  if (code && !list.length) return Response.json({ error: 'flight_not_found' }, { status: 404 })
  return Response.json({ live: false, source: 'Paris-Orly programme of 2026-12-07 (schedule snapshot)', updatedAt: new Date(now).toISOString(), flights: list }, { headers: { 'cache-control': 'no-store' } })
}
