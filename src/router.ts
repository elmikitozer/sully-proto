// Router over the walkway network of the Orly map (src/map.json, built by tools/build_map.py).
//
// The network is the centre line of every corridor and hall, per level and per side of security, with every
// place, lift and start point tied to it. Three rules make a route realistic:
//   - it runs along the walkways (with short cuts across open halls), never across a shop, a wall or the road outside;
//   - the restricted zone is entered only through a security checkpoint (one-way links);
//   - a lift links two levels only when both ends are on the same side of security.
import raw from './map.json'
import adp from './pois.json'

export type Cat = 'security' | 'restaurant' | 'toilet' | 'info' | 'gate' | 'transport' | 'lift' | 'shop' | 'checkin' | 'service'
export interface Poi { c: Cat; l: number; x: number; y: number; i: string; id?: number; name?: string; terminal?: string; sub?: string; /** Zone given by the airport's plan: p = public, r = restricted (after security). */ z?: 'p' | 'r' }
export interface Pt { l: number; x: number; y: number }

/** Rings of a drawn shape: [[x, y], …] per ring, holes included (fill with the even-odd rule). */
export type Rings = number[][][]
/** What the map draws for one level. */
export interface LevelShapes {
  /** Outdoor ground: forecourts, roads, car parks. */ ground: Rings
  /** Outline of the building. */ shell: Rings
  /** Public floor. */ pub: Rings
  /** Restricted floor, after security. */ air: Rings
  /** Shops, food outlets, toilets… by kind ('' = other rooms). */ blocks: Record<string, Rings>
  /** Thin walls and partitions. */ walls: Rings
}
interface Net { nl: number[]; ns: number[]; nx: number[]; ny: number[]; /** Free room around the node, in 25 cm steps. */ nc: number[]; e: number[]; ow: number[]; lift: number[]; at: number[]; starts: Record<string, number> }
interface MapData { levels: Record<string, LevelShapes>; net: Net; lifts: Poi[] }

const map = raw as unknown as MapData
const net = map.net
// Points of interest come from the airport's own interactive plan (see tools/build_pois.py): official names,
// categories, terminal and public / restricted zone. The lift pictograms come from the floor plans.
export const data = { levels: map.levels, pois: (adp.pois as Poi[]).concat(map.lifts) }
export const LEVELS = [-1, 0, 1, 2]

const N = net.nl.length
export const nodePt = (n: number): Pt => ({ l: net.nl[n], x: net.nx[n], y: net.ny[n] })
/** Side of security a node is on. */
export const nodeAirside = (n: number) => net.ns[n] === 1

const LIFT_COST = 35 // metres-equivalent (wait + ride)

// Adjacency lists.
const adjTo: number[][] = Array.from({ length: N }, () => [])
const adjCost: number[][] = Array.from({ length: N }, () => [])
const link = (a: number, b: number, c: number) => { adjTo[a].push(b); adjCost[a].push(c) }
const gap = (a: number, b: number) => Math.hypot(net.nx[a] - net.nx[b], net.ny[a] - net.ny[b])
for (let k = 0; k < net.e.length; k += 2) { const a = net.e[k], b = net.e[k + 1], c = gap(a, b); link(a, b, c); link(b, a, c) }
for (let k = 0; k < net.lift.length; k += 2) { const a = net.lift[k], b = net.lift[k + 1]; link(a, b, LIFT_COST); link(b, a, LIFT_COST) }
// A security checkpoint is two nodes at the same spot: its entry, at the end of the public walkway that leads
// to it, and its exit into the restricted zone. `exitOf[entry] = exit`, `entryOf[exit] = entry`.
const exitOf = new Int32Array(N).fill(-1), entryOf = new Int32Array(N).fill(-1)
for (let k = 0; k < net.ow.length; k += 2) { exitOf[net.ow[k]] = net.ow[k + 1]; entryOf[net.ow[k + 1]] = net.ow[k] }
/** True when the point is a security checkpoint passengers can walk into from the public side. */
export const isCheckpointEntry = (p: Pt) => { const n = nodeOf(p); return n >= 0 && exitOf[n] >= 0 }

// Where each known point sits on the network: places by their own coordinates, nodes by theirs.
const key = (l: number, x: number, y: number) => `${l}:${x}:${y}`
const known = new Map<string, number>()
for (let n = 0; n < N; n++) known.set(key(net.nl[n], net.nx[n], net.ny[n]), n)
;(adp.pois as Poi[]).forEach((p, i) => { if (net.at[i] >= 0) known.set(key(p.l, p.x, p.y), net.at[i]) })

/** Network node of a point: its own node for a place or a start point, else the nearest walkway node of the level. */
export function nodeOf(p: Pt): number {
  const hit = known.get(key(p.l, p.x, p.y))
  if (hit != null) return hit
  let best = -1, bd = Infinity
  for (let n = 0; n < N; n++) {
    if (net.nl[n] !== p.l) continue
    const d = (net.nx[n] - p.x) ** 2 + (net.ny[n] - p.y) ** 2
    if (d < bd) { bd = d; best = n }
  }
  if (best >= 0) known.set(key(p.l, p.x, p.y), best)
  return best
}
/** Position of a start point prepared with the map ('m14', 'o1', 'o4'). */
export const startPt = (id: string): Pt => nodePt(net.starts[id])

export interface Field { dist: Float64Array; prev: Int32Array }
const cache = new Map<number, Field>()
/**
 * Shortest walk from `src` to every node (binary-heap Dijkstra; the network is small, so this is instant).
 *
 * Security is one-way. From a public source the walk enters the restricted zone through a checkpoint and never
 * comes back out, so the distance to a checkpoint is the walk on the public side. From a source in the restricted
 * zone the walk stays there: checkpoints are reached from the inside (the walk from the checkpoint to that
 * source, read backwards) and public places are out of reach (Infinity).
 */
export function dijkstra(src: number): Field {
  const hit = cache.get(src); if (hit) return hit
  const dist = new Float64Array(N).fill(Infinity)
  const prev = new Int32Array(N).fill(-1)
  const heapN: number[] = [], heapD: number[] = []
  const push = (n: number, d: number) => {
    heapN.push(n); heapD.push(d); let i = heapN.length - 1
    while (i > 0) { const p = (i - 1) >> 1; if (heapD[p] <= d) break; heapN[i] = heapN[p]; heapD[i] = heapD[p]; i = p }
    heapN[i] = n; heapD[i] = d
  }
  const pop = () => {
    const n = heapN[0], d = heapD[0]; const ln = heapN.pop()!, ld = heapD.pop()!
    if (heapN.length) { let i = 0; const len = heapN.length
      for (;;) { let c = 2 * i + 1; if (c >= len) break; if (c + 1 < len && heapD[c + 1] < heapD[c]) c++; if (heapD[c] >= ld) break; heapN[i] = heapN[c]; heapD[i] = heapD[c]; i = c }
      heapN[i] = ln; heapD[i] = ld }
    return [n, d]
  }
  const inside = src >= 0 && net.ns[src] === 1
  if (src >= 0) { dist[src] = 0; push(src, 0) }
  while (heapN.length) {
    const [n, d] = pop()
    if (d > dist[n]) continue
    const gate = inside ? entryOf[n] : exitOf[n] // the other half of a checkpoint
    if (gate >= 0 && d < dist[gate]) { dist[gate] = d; prev[gate] = n; push(gate, d) }
    if (inside && exitOf[n] >= 0) continue // a checkpoint entry reached from the inside: the walk ends there
    const to = adjTo[n], cost = adjCost[n]
    for (let k = 0; k < to.length; k++) {
      const nn = to[k], nd = d + cost[k]
      if (nd < dist[nn]) { dist[nn] = nd; prev[nn] = n; push(nn, nd) }
    }
  }
  const f = { dist, prev }
  cache.set(src, f)
  return f
}

/** Path from the field's source to `target`, as the corners of the walk (source first). */
export function pathTo(f: Field, target: number): Pt[] {
  if (target < 0 || !isFinite(f.dist[target])) return []
  const ids: number[] = []
  for (let n = target; n >= 0; n = f.prev[n]) ids.push(n)
  ids.reverse()
  return tidy(straighten(ids).map(nodePt))
}

/** How much of the free room around the walkway a straightened route may use (1 = up to the walls). */
const SLACK = 0.6
/**
 * Pull the route taut. The walkways are centre lines, so a raw route turns at every junction; people cut those
 * corners. A stretch of nodes is replaced by a straight line when every node skipped stays within its own free
 * room of that line, which keeps the line clear of walls: in a narrow corridor nothing moves, in a hall the walk
 * goes straight across. Lifts and checkpoints are never skipped.
 */
function straighten(ids: number[]): number[] {
  const fixed = (n: number) => exitOf[n] >= 0 || entryOf[n] >= 0
  const out = [ids[0]]
  let i = 0
  while (i < ids.length - 1) {
    const a = ids[i], ax = net.nx[a], ay = net.ny[a]
    let j = i + 1
    for (let k = i + 2; k < ids.length && k < i + 80; k++) {
      const mid = ids[k - 1], b = ids[k]
      if (fixed(mid) || net.nl[mid] !== net.nl[a] || net.nl[b] !== net.nl[a]) break
      const bx = net.nx[b], by = net.ny[b], vx = bx - ax, vy = by - ay, len2 = vx * vx + vy * vy || 1e-9
      let ok = true
      for (let m = i + 1; m < k && ok; m++) {
        const n = ids[m], px = net.nx[n] - ax, py = net.ny[n] - ay
        const t = Math.min(1, Math.max(0, (px * vx + py * vy) / len2))
        ok = Math.hypot(px - t * vx, py - t * vy) <= SLACK * net.nc[n] * 0.25
      }
      if (ok) j = k
    }
    out.push(ids[j]); i = j
  }
  return out
}

/** Keep the corners only: points in the middle of a straight stretch say nothing. */
function tidy(p: Pt[]): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < p.length; i++) {
    const a = out[out.length - 1], b = p[i], c = p[i + 1]
    if (a && a.l === b.l && a.x === b.x && a.y === b.y) continue
    if (a && c && a.l === b.l && b.l === c.l) {
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y
      const cross = Math.abs(ux * vy - uy * vx), dot = ux * vx + uy * vy
      if (dot > 0 && cross / Math.hypot(vx + ux, vy + uy) < 0.35) continue // off the a→c line by less than 35 cm
    }
    out.push(b)
  }
  return out
}

export const pathLength = (p: Pt[]) => {
  let d = 0
  for (let i = 1; i < p.length; i++) d += p[i].l !== p[i - 1].l ? 0 : Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y)
  return d
}

export interface Run { pts: Pt[]; m: number; turn: number }
/**
 * Split a walk on one level into the stretches a person would be told: "go straight", "turn left"…
 * A route that follows the walkways bends wherever the corridor bends, and nobody needs an instruction for that.
 * So the turns are read on the outline of the walk (Douglas-Peucker, 10 m): a new stretch starts where the outline
 * turns by more than 40°, and each stretch keeps all its real points. `turn` is in radians, > 0 = left (y points up).
 */
export function runsOf(seg: Pt[]): Run[] {
  const TOL = 10, MIN_RUN = 15, ANGLE = (40 * Math.PI) / 180
  if (seg.length < 2) return []
  const keep = new Set([0, seg.length - 1])
  const split = (i: number, j: number) => {
    const a = seg[i], b = seg[j], vx = b.x - a.x, vy = b.y - a.y, len2 = vx * vx + vy * vy || 1e-9
    let best = -1, far = TOL
    for (let k = i + 1; k < j; k++) {
      const px = seg[k].x - a.x, py = seg[k].y - a.y
      const t = Math.min(1, Math.max(0, (px * vx + py * vy) / len2))
      const d = Math.hypot(px - t * vx, py - t * vy)
      if (d > far) { far = d; best = k }
    }
    if (best >= 0) { keep.add(best); split(i, best); split(best, j) }
  }
  split(0, seg.length - 1)
  const ks = [...keep].sort((a, b) => a - b)
  const runs: (Run & { i: number; h: number })[] = []
  for (let n = 1; n < ks.length; n++) {
    const i = ks[n - 1], j = ks[n], m = pathLength(seg.slice(i, j + 1))
    if (m < 0.5) continue
    const h = Math.atan2(seg[j].y - seg[i].y, seg[j].x - seg[i].x)
    const last = runs[runs.length - 1]
    if (!last) { runs.push({ pts: seg.slice(i, j + 1), m, turn: 0, i, h }); continue }
    let d = h - last.h
    d = Math.atan2(Math.sin(d), Math.cos(d)) // -π..π
    if (Math.abs(d) < ANGLE || last.m < MIN_RUN) { last.pts = seg.slice(last.i, j + 1); last.m += m; last.h = h } else runs.push({ pts: seg.slice(i, j + 1), m, turn: d, i, h })
  }
  return runs
}
