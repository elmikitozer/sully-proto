import { data, dijkstra, isCheckpointEntry, nodeOf, pathTo, pathLength, startPt, type Poi, type Pt } from './router'
import { onProfileChange, profile, type Lane } from './profile'
import { load, save } from './storage'
import { nowMs } from './clock'
import { arrivalStart, departureMin, savedDeparture, type Departure } from './departure'

export type Lang = 'fr' | 'en'
export const terminalOf = (x: number, y: number) => (x > -147 ? 'Orly 4' : y > 50 && x < -200 ? 'Orly 1' : x > -397 ? 'Orly 3' : y > -22 ? 'Orly 1' : 'Orly 2')

// --- Named places -----------------------------------------------------------
const withTerminal = (p: Poi): Poi => ({ ...p, terminal: p.terminal ?? terminalOf(p.x, p.y) })
// Gates: real numbers and positions, from the airport's plan.
export const gates: Poi[] = data.pois.filter((p) => p.c === 'gate').map(withTerminal)

// Security checkpoints: the real ones. The plan draws one pictogram per lane type
// (standard, "Accès N° 1" priority lane, reduced mobility); lanes side by side are one checkpoint.
// Waiting times are simulated (a real version would read ADP queue sensors).
export interface Checkpoint extends Poi { id: number; name: string; terminal: string; priority: boolean; assisted: boolean; lanes: Poi[] }
export const checkpoints: Checkpoint[] = (() => {
  const groups: Poi[][] = []
  for (const p of data.pois) {
    if (p.c !== 'security' || p.sub || p.l < 1) continue
    const g = groups.find((q) => q[0].l === p.l && Math.hypot(q[0].x - p.x, q[0].y - p.y) < 30)
    if (g) g.push(p); else groups.push([p])
  }
  const perTerminal: Record<string, number> = {}
  // Only checkpoints with a way in from the public halls (the plan also draws transfer checkpoints, reached from the inside).
  const heads = groups.map((g) => ({ g, head: withTerminal(g.find((p) => !p.name) ?? g[0]) })).filter((x) => isCheckpointEntry(x.head)).sort((a, b) => a.head.x - b.head.x)
  for (const { head } of heads) perTerminal[head.terminal!] = (perTerminal[head.terminal!] ?? 0) + 1
  const seen: Record<string, number> = {}
  return heads.map(({ g, head }, id) => {
    const t = head.terminal!
    seen[t] = (seen[t] ?? 0) + 1
    return { ...head, id, terminal: t, name: perTerminal[t] > 1 ? `${t} · ${String.fromCharCode(64 + seen[t])}` : t, priority: g.some((p) => p.name === 'N1'), assisted: g.some((p) => p.name === 'PHMR'), lanes: g }
  })
})()
export const waitMin = (p: Poi) => [4, 12, 7, 15, 5, 9, 11, 6][(p.id ?? 0) % 8]
/**
 * Queue for the current passenger profile: a frequent flyer takes the "Accès N° 1" priority lane and a
 * reduced-mobility passenger the dedicated lane, where the checkpoint has one (lanes are real, times simulated).
 */
export function queueFor(cp: Poi): { min: number; lane?: Lane } {
  const base = waitMin(cp), lane = profile().lane, c = cp as Partial<Checkpoint>
  if (lane === 'priority' && c.priority) return { min: Math.max(2, Math.round(base * 0.4)), lane }
  if (lane === 'assisted' && c.assisted) return { min: Math.max(3, Math.round(base * 0.5)), lane }
  return { min: base }
}
/** Passport control desks (border police), departures side. */
export const borders: Poi[] = data.pois.filter((p) => p.c === 'security' && p.sub === 'border' && p.l >= 1).map(withTerminal)

/** What a traveller can stop for on the way to the gate. They choose the exact place (which café, which toilets). */
export type StopKind = 'restaurant' | 'toilet' | 'info' | 'shop'
export const STOP_KINDS: StopKind[] = ['restaurant', 'toilet', 'info', 'shop']
export const MAX_STOPS = 4

// --- Flights: the real Orly programme, plus flights typed by hand ---------------------------------
import { BOARD_BEFORE_MIN, minutesToDeparture, normCode, parisMinutes, programme, schedule, upcoming, type Flight, type Sched } from './flights-data'
export { type Flight }

const hashOf = (t: string) => { let h = 7; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h }
/**
 * Gates are published about an hour before departure, so the programme has none. Until live data is
 * plugged in, each flight gets a plausible gate of its terminal (always the same one for a given flight):
 * non-Schengen flights at the gates behind passport control (D at Orly 3, F at Orly 4).
 */
function simGate(f: Sched): string {
  const ofT = gates.filter((g) => g.terminal === f.terminal)
  const want = (g: Poi) => { const k = g.name![0]; return f.terminal === 'Orly 3' ? (k === 'D') === f.nonSchengen : f.terminal === 'Orly 4' ? (k === 'F') === f.nonSchengen : true }
  const pool = ofT.filter(want)
  const list = (pool.length ? pool : ofT).map((g) => g.name!).sort()
  return list[hashOf(f.code) % list.length]
}
const fromSched = (f: Sched, now: number): Flight => ({
  code: f.code, airline: f.airline, city: f.city, iata: f.iata, terminal: f.terminal,
  // Live data gives the real gate once the airport publishes it (about an hour before departure).
  ...(f.gate && gates.some((g) => g.name === f.gate) ? { gate: f.gate } : { gate: simGate(f), gateSim: true }),
  revised: f.revised, cancelled: f.cancelled, live: f.live,
  nonSchengen: f.nonSchengen || undefined, dep: f.dep, boardInMin: minutesToDeparture(f, now) - BOARD_BEFORE_MIN,
})

/** A flight the traveller typed by hand: gate and boarding time read on their boarding pass or the screens. */
export interface CustomFlight { code: string; gate: string; board: string; nonSchengen?: boolean }
const customs = (): Record<string, CustomFlight> => load<Record<string, CustomFlight>>('customFlights', {})
export function saveCustomFlight(c: CustomFlight) { save('customFlights', { ...customs(), [normCode(c.code)]: c }) }
export const parseHm = (t: string): number | null => {
  const d = t.replace(/[^0-9]/g, ''); if (d.length < 3 || d.length > 4) return null
  const h = Number(d.slice(0, -2)), m = Number(d.slice(-2))
  return h < 24 && m < 60 ? h * 60 + m : null
}
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`
function fromCustom(c: CustomFlight, now: number): Flight | undefined {
  const gate = gates.find((g) => g.name === c.gate), board = parseHm(c.board)
  if (!gate || board == null) return undefined
  let inMin = board - parisMinutes(now); if (inMin < -20) inMin += 1440
  return { code: c.code, airline: '', city: { fr: 'Votre vol', en: 'Your flight' }, iata: '', terminal: gate.terminal!, gate: c.gate, custom: true,
    nonSchengen: c.nonSchengen || undefined, dep: hm(board + BOARD_BEFORE_MIN), boardInMin: inMin }
}

/** A flight by its number ("TO 4758", "to4758"): the traveller's own entry first, then the Orly programme. */
export const findFlight = (q: string, now = nowMs()): Flight | undefined => {
  const n = normCode(q); if (n.length < 3) return undefined
  const c = customs()[n]; const mine = c && fromCustom(c, now); if (mine) return mine
  // Live board first; a flight it does not list (outside its 12-hour window) is looked up in the programme.
  const hit = schedule.find((f) => normCode(f.code) === n) ?? programme.find((f) => normCode(f.code) === n)
  return hit && fromSched(hit, now)
}
/** Departures to suggest on the home screen: about 2, 3 and 4 hours from now, never a flight that has left. */
export const suggestedFlights = (now = nowMs()): Flight[] => upcoming(now).map((f) => fromSched(f, now))
export const isGate = (name: string) => gates.some((g) => g.name === name)

// --- Start points (all on the public side) -----------------------------------------------------------
export interface Start { id: string; label: { fr: string; en: string }; pt: Pt }
/** Which side of security a place is on, as given by the airport's plan. A checkpoint is the border itself. */
export type Zone = 'public' | 'airside'
export const starts: Start[] = [
  // Positions are prepared with the map (tools/build_map.py), on the public walkways.
  { id: 'm14', label: { fr: 'Métro 14 (Orly 3)', en: 'Metro line 14 (Orly 3)' }, pt: startPt('m14') },
  { id: 'o1', label: { fr: 'Entrée Orly 1', en: 'Orly 1 entrance' }, pt: startPt('o1') },
  { id: 'o4', label: { fr: 'Entrée Orly 4', en: 'Orly 4 entrance' }, pt: startPt('o4') },
]

// --- Itinerary --------------------------------------------------------------
/** Walking speed, m/s. Follows the passenger profile (1.2 = relaxed pace with luggage). */
export let WALK = profile().walk
onProfileChange(() => { WALK = profile().walk })
const liftSec = () => profile().lift
export type LegKind = 'toCheckin' | 'toSecurity' | 'toPassport' | 'toStop' | 'toGate'
export interface Leg { kind: LegKind; path: Pt[]; metres: number; target: Poi; /** For a 'toStop' leg: the stop it leads to. */ stop?: PlanStop }
/** A stop chosen by the traveller, in the order it is walked. Public-side stops come before security, the others after. */
export interface PlanStop { place: Place; min: number; zone: Zone }
export interface Plan { /** Leaving from an address: transport time to Orly, counted in totalMin. */ home?: { dep: Departure; min: number }; legs: Leg[]; /** Bag drop before security (checked bag). */ checkin?: Poi; checkinMin: number; security: Poi; /** Started after security: no checkpoint on the way. */ airside?: boolean; /** Security lane used for this profile. */ lane?: Lane; gate: Poi; stops: PlanStop[]; passport?: Poi; walkMin: number; waitMin: number; passportMin: number; stopMin: number; totalMin: number; alternatives: { p: Poi; total: number }[] }

/** Passport control for non-Schengen flights: real desk location, simulated wait. */
export const PASSPORT_MIN = 8
export const STOP_MIN: Record<StopKind, number> = { restaurant: 15, toilet: 5, info: 3, shop: 10 }
/** Dropping a checked bag: time at the desk (estimate), and how long before departure the desk usually closes. */
export const BAGDROP_MIN = 10
export const BAGDROP_CLOSES_BEFORE_DEP_MIN = 60
/** Check-in zones of a terminal (the numbered zones of the airport's plan, not the self-service kiosks). */
export const checkinZones = (terminal?: string) => data.pois.filter((p) => p.c === 'checkin' && p.name !== 'kiosk' && p.z !== 'r').map(withTerminal).filter((p) => !terminal || p.terminal === terminal)
export interface PlanOpts { /** Side of security the traveller starts from. */ zone?: Zone; /** Checked bag: drop it at check-in first. */ bag?: boolean; /** Minutes spent at a stop (default: by kind of place). */ stayOf?: (p: Place) => number }

// Distance fields are big (one number per walkable cell of every level), so only the last few are kept:
// the fixed points of a trip (start, security, gate, stops) are reused while options are compared.
const fields = new Map<number, ReturnType<typeof dijkstra>>()
function fieldOf(node: number) {
  let f = fields.get(node)
  if (f) fields.delete(node)
  else { f = dijkstra(node); if (fields.size >= 10) fields.delete(fields.keys().next().value!) }
  fields.set(node, f)
  return f
}
/** Every order of a short list (stops are capped, so this stays tiny). */
function orders<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs]
  if (xs.length > 5) return [xs]
  return xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]))
}
/** Shortest order to walk through `stops` from node `from`; `tail` is what remains to walk after the last one. */
function bestOrder(from: number, stops: Place[], tail: (node: number) => number): Place[] {
  if (stops.length < 2) return stops
  let best = stops, bd = Infinity
  for (const o of orders(stops)) {
    let d = 0, at = from
    for (const p of o) { const n = nodeOf(p); d += fieldOf(at).dist[n]; at = n }
    d += tail(at)
    if (d < bd) { bd = d; best = o }
  }
  return best
}
const isStopKind = (k: PlaceKind): k is StopKind => (STOP_KINDS as PlaceKind[]).includes(k)
const stayAt = (p: Place, opts: PlanOpts) => opts.stayOf?.(p) ?? STOP_MIN[p.kind as StopKind] ?? 5

/**
 * The trip to the gate: [bag drop] → [stops before security] → security → [passport] → [stops after security] → gate.
 * `stopPids` are the places the traveller chose to stop at, in any order: the shortest order is worked out here.
 */
export function plan(start: Pt, flight: Flight, stopPids: number[] = [], opts: PlanOpts = {}): Plan | null {
  const startZone = opts.zone ?? 'public'
  const gate = gates.find((g) => g.name === flight.gate) ?? gates.find((g) => g.terminal === flight.terminal)!
  const s = nodeOf(start), gN = nodeOf(gate)
  if (s < 0 || gN < 0) return null
  const fg = fieldOf(gN)
  const legs: Leg[] = []
  let at = s
  const go = (kind: LegKind, target: Poi, stop?: PlanStop) => {
    const n = nodeOf(target), path = pathTo(fieldOf(at), n)
    legs.push({ kind, path, metres: pathLength(path), target, stop })
    at = n
  }
  // Already past security (QR scanned at a gate, a shop in the departure lounge…): no checkpoint on the way.
  const airside = startZone === 'airside'
  const wanted = [...new Set(stopPids)].map(placeById).filter((p): p is Place => !!p && isStopKind(p.kind) && nodeOf(p) >= 0 && isFinite(fg.dist[nodeOf(p)]))
  const stops: PlanStop[] = []
  const visit = (list: Place[], zone: Zone) => { for (const p of list) { const st = { place: p, min: stayAt(p, opts), zone }; stops.push(st); go('toStop', p, st) } }
  // Checked bag: first the nearest check-in zone of the flight's terminal (the exact zone is on the airport screens).
  let checkin: Poi | undefined
  if (opts.bag && !airside) {
    let bd = Infinity
    for (const c of checkinZones(gate.terminal)) { const d = fieldOf(s).dist[nodeOf(c)]; if (isFinite(d) && d < bd) { bd = d; checkin = c } }
    if (checkin) go('toCheckin', checkin)
  }
  const own = checkpoints.filter((p) => p.terminal === gate.terminal) // checkpoints of the gate's own terminal only
  // Minutes from a node to the gate through the best checkpoint (walk + queue).
  const viaSecurity = (node: number) => own.map((p) => {
    const n = nodeOf(p)
    return { p, n, total: (fieldOf(node).dist[n] + fg.dist[n]) / WALK / 60 + queueFor(p).min }
  }).filter((x) => isFinite(x.total)).sort((a, b) => a.total - b.total)
  // Stops on the public side are made before security, in the order that walks the least.
  if (!airside) visit(bestOrder(at, wanted.filter((p) => zoneOf(p) !== 'airside'), (n) => (viaSecurity(n)[0]?.total ?? Infinity) * WALK * 60), 'public')
  // Pick the checkpoint minimising walk + queue.
  const scored = viaSecurity(at)
  if (!scored.length) return null
  const best = scored[0]
  if (!airside) go('toSecurity', best.p)
  // Non-Schengen: through the border police desk of the gate's terminal that adds the least walking.
  let passport: Poi | undefined
  if (flight.nonSchengen) {
    let bd = Infinity
    const fat = fieldOf(at)
    for (const b of borders) {
      if (b.terminal !== gate.terminal) continue
      const n = nodeOf(b), d = fat.dist[n] + fg.dist[n]
      if (isFinite(d) && d < bd) { bd = d; passport = b }
    }
    if (passport) go('toPassport', passport)
  }
  visit(bestOrder(at, wanted.filter((p) => zoneOf(p) === 'airside'), (n) => fg.dist[n]), 'airside')
  go('toGate', gate)
  const metres = legs.reduce((a, l) => a + l.metres, 0)
  const lifts = legs.reduce((a, l) => a + l.path.filter((p, i) => i > 0 && p.l !== l.path[i - 1].l).length, 0)
  const walkMin = Math.ceil((metres / WALK + lifts * liftSec()) / 60)
  const q = queueFor(best.p)
  const w = airside ? 0 : q.min
  const stopMin = stops.reduce((a, x) => a + x.min, 0)
  const passportMin = flight.nonSchengen && (passport || !airside) ? PASSPORT_MIN : 0
  const checkinMin = checkin ? BAGDROP_MIN : 0
  return { legs, checkin, checkinMin, security: best.p, airside, lane: airside ? undefined : q.lane, gate, stops, passport, walkMin, waitMin: w, passportMin, stopMin, totalMin: walkMin + checkinMin + w + passportMin + stopMin, alternatives: airside ? [] : scored.slice(1, 3).map((x) => ({ p: x.p, total: Math.round(x.total) })) }
}

/** The same trip, starting from an address: the time to get to Orly comes first and counts in the total. */
export const withHome = (p: Plan | null, dep?: Departure): Plan | null => {
  if (!p || !dep) return p
  const min = departureMin(dep)
  return { ...p, home: { dep, min }, totalMin: p.totalMin + min }
}

/** One place the traveller could stop at, with what it costs: like a detour offered by a sat-nav. */
export interface StopOption { place: Place; /** Minutes added to the whole trip (detour + time there). */ addMin: number; /** Minutes of extra walking only. */ detourMin: number; stayMin: number; zone: Zone }
/**
 * Places of one kind to stop at, cheapest first, each with the exact time it adds to the current trip
 * (stops already chosen included). A quick estimate of the detour keeps the places closest to the route; the real trip is
 * recomputed for those.
 */
export function stopOptions(start: Pt, flight: Flight, stopPids: number[], kind: StopKind, opts: PlanOpts = {}, limit = 10): StopOption[] {
  const cur = plan(start, flight, stopPids, opts)
  if (!cur) return []
  // The trip as a chain of fixed points, split at security: a new stop slots between two of them, on its own side.
  const sec = cur.legs.findIndex((l) => l.kind === 'toSecurity')
  const pts = [nodeOf(start), ...cur.legs.map((l) => nodeOf(l.target))]
  const chain = { public: cur.airside ? [] : pts.slice(0, sec + 2), airside: cur.airside ? pts : pts.slice(sec + 1) }
  const rough = places.filter((p) => p.kind === kind && !stopPids.includes(p.pid) && (kind === 'toilet' || kind === 'info' || !!p.name)).flatMap((p) => {
    const zone: Zone = zoneOf(p) === 'airside' ? 'airside' : 'public', c = chain[zone], n = nodeOf(p)
    if (n < 0 || c.length < 2) return []
    let extra = Infinity
    for (let i = 0; i + 1 < c.length; i++) extra = Math.min(extra, fieldOf(c[i]).dist[n] + fieldOf(c[i + 1]).dist[n] - fieldOf(c[i]).dist[c[i + 1]])
    return isFinite(extra) ? [{ p, zone, est: extra }] : []
  }).sort((a, b) => a.est - b.est).slice(0, limit) // the closest to the route, whatever the time spent there: a sit-down meal stays a choice
  return rough.flatMap(({ p, zone }) => {
    const next = plan(start, flight, [...stopPids, p.pid], opts)
    if (!next || !next.stops.some((x) => x.place.pid === p.pid)) return []
    const stayMin = stayAt(p, opts), addMin = Math.max(stayMin, next.totalMin - cur.totalMin)
    return [{ place: p, addMin, detourMin: addMin - stayMin, stayMin, zone }]
  }).sort((a, b) => a.addMin - b.addMin)
}

// --- Explore: any place, with walking time ------------------------------------
export type PlaceKind = 'toilet' | 'restaurant' | 'shop' | 'info' | 'gate' | 'security' | 'checkin' | 'service' | 'transport'
export const PLACE_KINDS: PlaceKind[] = ['restaurant', 'shop', 'toilet', 'gate', 'security', 'checkin', 'service', 'info', 'transport']
export interface Place extends Poi { pid: number; kind: PlaceKind; terminal: string }

/** Every searchable place. `pid` is the index in data.pois, stable across builds of the same data. */
export const places: Place[] = data.pois.flatMap((p, pid) => {
  if (!PLACE_KINDS.includes(p.c as PlaceKind)) return []
  const kind = p.c as PlaceKind
  let name = p.name
  if (kind === 'security' && !p.sub) {
    // One entry per checkpoint, not one per lane pictogram.
    const cp = checkpoints.find((g) => g.x === p.x && g.y === p.y && g.l === p.l)
    if (!cp) return []
    name = cp.name
  }
  return [{ ...p, pid, kind, name, terminal: p.terminal ?? terminalOf(p.x, p.y) }]
})
/** Where to write each terminal's name on the map: centre of its gates. */
export const terminalLabels = ['Orly 1', 'Orly 2', 'Orly 3', 'Orly 4'].map((name) => {
  const g = gates.filter((p) => p.terminal === name)
  return { name, x: g.reduce((a, p) => a + p.x, 0) / g.length, y: g.reduce((a, p) => a + p.y, 0) / g.length }
})
export const placeById = (pid: number) => places.find((p) => p.pid === pid)

const fieldFrom = (pt: Pt) => fieldOf(nodeOf(pt))
export const zoneOf = (p: Poi): Zone | undefined =>
  p.c === 'gate' ? 'airside' : p.c === 'security' && !p.sub ? undefined : p.z === 'r' ? 'airside' : p.z === 'p' ? 'public' : undefined
/** Checkpoint used to go between `from` and a place on the other side of security, with its queue. */
export function gateQueue(from: Pt, to: Pt & { terminal?: string }): { cp: Checkpoint; wait: number } | null {
  const f = fieldFrom(from), n = nodeOf(to)
  let best: { cp: Checkpoint; wait: number; t: number } | null = null
  for (const cp of checkpoints) {
    // Real walk on both sides: to the checkpoint on the public side, then from it inside the restricted zone.
    const c = nodeOf(cp), d = f.dist[c] + fieldOf(c).dist[n]
    if (!isFinite(d)) continue
    const w = queueFor(cp).min
    const t = d / WALK / 60 + w
    if (!best || t < best.t) best = { cp, wait: w, t }
  }
  return best
}
/**
 * Walking minutes from `from` to every place (one Dijkstra, cached per start point).
 * `fromZone` is the side of security `from` is on: reaching a place on the other side adds the security queue.
 */
export function walkTimes(from: Pt, fromZone: Zone = 'public'): Map<number, number> {
  const f = fieldFrom(from)
  const out = new Map<number, number>()
  for (const p of places) {
    const d = f.dist[nodeOf(p)]
    if (!isFinite(d)) continue
    const z = zoneOf(p)
    out.set(p.pid, Math.max(1, Math.ceil(d / WALK / 60)) + (z && z !== fromZone ? gateQueue(from, p)?.wait ?? 0 : 0)) // ceil, like routeToPlace
  }
  return out
}
export interface PlaceRoute { path: Pt[]; metres: number; walkMin: number; queueMin?: number; via?: string }
/** Route to a place. From the public side, anything in the restricted zone is reached through a checkpoint. */
export function routeToPlace(from: Pt, place: Place, fromZone: Zone = 'public'): PlaceRoute | null {
  const f = fieldFrom(from)
  const n = nodeOf(place)
  if (!isFinite(f.dist[n])) return null
  const q = fromZone === 'public' && zoneOf(place) === 'airside' ? gateQueue(from, place) : null
  const path = q ? [...pathTo(f, nodeOf(q.cp)), ...pathTo(fieldOf(nodeOf(q.cp)), n).slice(1)] : pathTo(f, n)
  if (!path.length) return null
  const metres = pathLength(path)
  const lifts = path.filter((p, i) => i > 0 && p.l !== path[i - 1].l).length
  return { path, metres, walkMin: Math.max(1, Math.ceil((metres / WALK + lifts * liftSec()) / 60)) + (q?.wait ?? 0), queueMin: q?.wait, via: q?.cp.name }
}

// --- "You are here": any place of the airport can be the starting point ----------------------
// A QR code on a kiosk, a gate or a shop opens Sully with ?from=p<pid>; the traveller can also say
// "I am in front of…". The three entrances stay as shortcuts.
export interface Position { id: string; pt: Pt; zone: Zone; start?: Start; place?: Place; /** Leaving from an address: the airport part starts where the transport drops you. */ home?: Departure }
export const HOME_START = 'home'
export function positionOf(id?: string | null, terminal?: string): Position | undefined {
  if (!id) return undefined
  if (id === HOME_START) {
    const home = savedDeparture(), at = home && positionOf(arrivalStart(home.mode, terminal))
    return home && at ? { ...at, id, home } : undefined
  }
  const st = starts.find((x) => x.id === id)
  if (st) return { id, pt: st.pt, zone: 'public', start: st }
  const m = /^p(\d+)$/.exec(id), place = m ? placeById(Number(m[1])) : undefined
  if (!place || nodeOf(place) < 0) return undefined
  return { id, pt: { l: place.l, x: place.x, y: place.y }, zone: zoneOf(place) ?? 'public', place }
}
export const DEFAULT_START = 'm14'
