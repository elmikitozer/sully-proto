"""Build src/map.json: the drawn map and the walkway network of Paris-Orly.

Inputs
  data/floorplan.json  floor plans of levels -1 to 2 (zone and structure polygons, lifts), made by prep_data.py
  src/pois.json        points of interest of the airport's interactive plan, made by tools/build_pois.py

What it does
  1. Sorts every zone polygon of the plan into public floor, restricted floor (after security) or outdoor
     ground (roads, car parks). The plan's own public / restricted flag of each place is the reference.
  2. Traces the walkway network: the centre line of every corridor and hall, per level and per side of
     security, so that a route runs in the middle of the corridors instead of cutting corners along walls.
  3. Ties every place, lift and start point to the nearest walkway.
  4. Links the public side to the restricted side only at the security checkpoints (one-way), and levels
     through lifts that stay on the same side of security.
  5. Writes the shapes the app draws: ground, building, floors, blocks (shops, food, toilets...), walls.

Run from the repo root: python3 tools/build_map.py [--debug DIR]
Needs numpy, scipy, scikit-image, shapely, networkx, pillow (and matplotlib for --debug).
"""
import json, math, sys, collections
import numpy as np
import networkx as nx
sys.setrecursionlimit(20000)
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import Polygon, MultiPolygon, Point, LineString
from shapely.ops import unary_union
from skimage.morphology import skeletonize, remove_small_holes, remove_small_objects
from skimage.graph import MCP_Geometric
from skimage.draw import line as draw_line

D = json.load(open('data/floorplan.json'))
POIS = json.load(open('src/pois.json'))['pois']
LEVELS = [-1, 0, 1, 2]
RES = 0.5  # metres per raster cell
minx, miny = D['minx'], D['miny']
W = int(D['W'] * D['res'] / RES) + 1
H = int(D['H'] * D['res'] / RES) + 1
PUB, AIR, OUT = 1, 2, 4

# Zone polygons by index in data/floorplan.json, read off the plan (see --debug plots).
# pub: public halls. air: restricted areas. out: roads, forecourts, car parks.
# Any other polygon takes the class of the listed area it lies in, else the level's default.
CFG = {
    -1: dict(pub=[19], air=[], out=[2, 0, 9], default=OUT),
    0: dict(pub=[0, 195, 253, 419, 409, 188, 149], air=[334, 362, 250, 286, 231, 130, 290, 418, 148, 65], out=[], default=OUT),
    1: dict(pub=[144, 103, 66, 60], air=[], out=[58, 39, 70, 145, 83, 85, 107, 135, 111, 116, 91, 43, 38, 101, 9, 130], default=AIR),
    2: dict(pub=[36], air=[], out=[], default=AIR),
}
# Start points offered by the app (id, level, x, y): tied to the public walkways like any place.
STARTS = [('m14', 0, -320, -95), ('o1', 1, -462, 108), ('o4', 0, 420, 40)]

# Stairs the plan does not draw as a lift shaft: bus gates one level below their departure lounge.
# (level, x, y) on each side; both ends are in the restricted zone.
STAIRS = [((1, -480, 170), (0, -480, 170)), ((1, -436, -152), (0, -436, -152))]

SPUR = 14.0        # dead-end twigs of the centre line shorter than this are noise
SIMPLIFY = 1.6     # straightening tolerance of the centre lines, metres
LIFT_REACH = 12.0  # a lift further than this from any floor is not used
# Short cuts across open floor: a centre line makes a detour at every junction and around every hall.
# Two walkway points in sight of each other get a direct link when the walkways make the walk between
# them at least CUT_STRETCH times longer (and CUT_GAIN metres longer) than the straight line.
CUT_REACH = 45.0   # longest short cut, metres
CUT_MARGIN = 1.5   # a short cut stays this far from walls (closer only where it leaves a narrow spot)
CUT_STRETCH = 1.2
CUT_GAIN = 2.0


def cells(m2): return int(m2 / (RES * RES))
def px(ring): return [((x - minx) / RES, (y - miny) / RES) for x, y in ring]
def cell(x, y): return int((y - miny) / RES), int((x - minx) / RES)
def xy(cy, cx): return minx + (cx + .5) * RES, miny + (cy + .5) * RES
def poly(r):
    p = Polygon(r)
    return p if p.is_valid else p.buffer(0)


def classify(lv):
    L, cfg = D['levels'][str(lv)], CFG[lv]
    polys = [poly(z) for z in L['zones']]
    U = {k: unary_union([polys[i] for i in cfg[n]]) if cfg[n] else Polygon() for k, n in ((PUB, 'pub'), (AIR, 'air'), (OUT, 'out'))}
    cls = {}
    for i, p in enumerate(polys):
        if i in cfg['pub']: cls[i] = PUB
        elif i in cfg['air']: cls[i] = AIR
        elif i in cfg['out']: cls[i] = OUT
        else:
            a = p.area or 1e-9
            f = {k: p.intersection(U[k]).area / a for k in U}
            best = max(f, key=f.get)
            cls[i] = best if f[best] >= 0.6 and p.area < 3000 else cfg['default']
    return polys, cls


def raster(lv):
    """Label image (0 nothing, PUB, AIR, OUT) and structure mask of a level."""
    L = D['levels'][str(lv)]
    polys, cls = classify(lv)
    img = Image.new('L', (W, H), 0); dr = ImageDraw.Draw(img)
    for i in sorted(range(len(polys)), key=lambda i: (cls[i] != OUT, -polys[i].area)):  # outdoor first, then big to small
        if len(L['zones'][i]) >= 3: dr.polygon(px(L['zones'][i]), fill=cls[i])
    wimg = Image.new('L', (W, H), 0); wd = ImageDraw.Draw(wimg)
    for r in L['walls']:
        if len(r) >= 3: wd.polygon(px(r), fill=1, outline=1)
    return np.array(img), np.array(wimg).astype(bool), polys, cls


def los(mask, a, b):
    """Straight line between two cells (cy, cx floats) stays on the mask."""
    n = int(math.hypot(b[0] - a[0], b[1] - a[1]) * 2) + 1
    ys = np.clip(np.round(np.linspace(a[0], b[0], n + 1)).astype(int), 0, H - 1)
    xs = np.clip(np.round(np.linspace(a[1], b[1], n + 1)).astype(int), 0, W - 1)
    return bool(mask[ys, xs].all())


def centre_lines(floor):
    """Centre lines of a floor mask as straight segments [(ay, ax, by, bx)] in cell units."""
    m = remove_small_holes(floor, max_size=cells(7))
    m = remove_small_objects(m, max_size=cells(170))
    sk = skeletonize(m)
    ys, xs = np.nonzero(sk)
    G = nx.Graph()
    S = set(zip(ys.tolist(), xs.tolist()))
    for (y, x) in S:
        for dy, dx in ((0, 1), (1, 0)):
            if (y + dy, x + dx) in S: G.add_edge((y, x), (y + dy, x + dx), w=1.0)
        for dy, dx in ((1, 1), (1, -1)):
            if (y + dy, x + dx) in S and (y + dy, x) not in S and (y, x + dx) not in S: G.add_edge((y, x), (y + dy, x + dx), w=math.sqrt(2))
    # prune short dead-end twigs (the skeleton reaches into every corner)
    for _ in range(4):
        cut = []
        for leaf in [n for n in G if G.degree(n) == 1]:
            chain, prev, cur, length = [leaf], None, leaf, 0.0
            while True:
                nxt = [n for n in G[cur] if n != prev]
                if G.degree(cur) != (1 if cur == leaf else 2) or not nxt: break
                length += G[cur][nxt[0]]['w']; prev, cur = cur, nxt[0]; chain.append(cur)
                if length * RES > SPUR: break
            if length * RES <= SPUR and G.degree(cur) >= 3: cut.append(chain[:-1])
        if not cut: break
        for ch in cut: G.remove_nodes_from(ch)
    G.remove_nodes_from([n for n in G if G.degree(n) == 0])
    # chains between key nodes (ends and junctions) become polylines
    key = {n for n in G if G.degree(n) != 2}
    for comp in nx.connected_components(G):
        if not (comp & key): key.add(next(iter(comp)))  # a pure loop
    segs, seen = [], set()
    for k in key:
        for nb in G[k]:
            if (k, nb) in seen: continue
            line, prev, cur = [k, nb], k, nb
            while cur not in key:
                nxt = [n for n in G[cur] if n != prev][0]
                line.append(nxt); prev, cur = cur, nxt
            seen.add((k, nb)); seen.add((cur, prev))
            segs.extend(straighten(line, floor))
    return segs


def straighten(line, floor):
    """Douglas-Peucker on a pixel polyline, kept on the floor."""
    pts = np.array(line, float)
    def rec(i, j, tol):
        if j <= i + 1: return [i, j]
        a, b = pts[i], pts[j]; ab = b - a; L2 = float(ab @ ab) or 1e-9
        t = np.clip(((pts[i + 1:j] - a) @ ab) / L2, 0, 1)
        d = np.hypot(*(pts[i + 1:j] - (a + t[:, None] * ab)).T)
        k = int(d.argmax())
        if d[k] * RES <= tol and los(floor, a, b): return [i, j]
        left, right = rec(i, i + 1 + k, tol), rec(i + 1 + k, j, tol)
        return left[:-1] + right
    idx = rec(0, len(pts) - 1, SIMPLIFY)
    return [(pts[idx[k]][0], pts[idx[k]][1], pts[idx[k + 1]][0], pts[idx[k + 1]][1]) for k in range(len(idx) - 1)]


class Net:
    """Walkway graph being assembled. Nodes are (level, side, x, y) rounded to 10 cm."""
    def __init__(self):
        self.ids, self.nodes = {}, []
        self.edges, self.oneway, self.lifts = set(), [], set()
        self.keep = set()
    def node(self, lv, side, x, y):
        k = (lv, side, round(x, 1), round(y, 1))
        if k not in self.ids: self.ids[k] = len(self.nodes); self.nodes.append(k)
        return self.ids[k]
    def edge(self, a, b):
        if a != b: self.edges.add((min(a, b), max(a, b)))


def build():
    net = Net()
    geo, attach, lift_at, start_at, report = {}, {}, {}, {}, collections.Counter()
    layers = {}
    for lv in LEVELS:
        lab, wall, polys, cls = raster(lv)
        pub = ndimage.binary_closing(lab == PUB, iterations=3) & (lab != AIR)
        air = ndimage.binary_closing(lab == AIR, iterations=3) & ~pub
        floors = {PUB: remove_small_objects(pub & ~wall, max_size=cells(34)), AIR: remove_small_objects(air & ~wall, max_size=cells(34))}
        layers[lv] = dict(lab=lab, wall=wall, floors=floors, polys=polys, cls=cls, segs={}, split={}, mcp={}, segid={}, reach={PUB: np.zeros((H, W), bool), AIR: np.zeros((H, W), bool)})
        for side, floor in floors.items():
            segs = centre_lines(floor) if floor.any() else []
            segid = -np.ones((H, W), np.int32)
            for i, (ay, ax, by, bx) in enumerate(segs):
                rr, cc = draw_line(int(round(ay)), int(round(ax)), int(round(by)), int(round(bx)))
                segid[rr, cc] = i
            layers[lv]['segs'][side], layers[lv]['segid'][side] = segs, segid
            layers[lv]['split'][side] = collections.defaultdict(list)
            if segs:
                starts = np.argwhere((segid >= 0) & floor)
                mcp = MCP_Geometric(np.where(floor, 1.0, np.inf), fully_connected=True)
                cum, _ = mcp.find_costs(starts=[tuple(s) for s in starts])
                layers[lv]['mcp'][side] = (mcp, cum)
                layers[lv]['reach'][side] = floor & np.isfinite(cum)
            print(f'level {lv} side {side}: floor {int(floor.sum() * RES * RES)} m2, {len(segs)} centre segments', file=sys.stderr)

    def nearest(mask, x, y, reach):
        """Nearest True cell of a mask to a point, within reach metres."""
        cy, cx = cell(x, y); r = int(reach / RES) + 1
        y0, y1, x0, x1 = max(0, cy - r), min(H, cy + r + 1), max(0, cx - r), min(W, cx + r + 1)
        sub = np.argwhere(mask[y0:y1, x0:x1])
        if not len(sub): return None
        d = np.hypot(sub[:, 0] + y0 - (y - miny) / RES + .5, sub[:, 1] + x0 - (x - minx) / RES + .5)
        k = int(d.argmin())
        return (int(sub[k, 0] + y0), int(sub[k, 1] + x0)) if d[k] * RES <= reach else None

    def foot(seg, p):
        ay, ax, by, bx = seg; vy, vx = by - ay, bx - ax
        t = ((p[0] - ay) * vy + (p[1] - ax) * vx) / ((vy * vy + vx * vx) or 1e-9)
        t = min(1.0, max(0.0, t))
        return t, (ay + t * vy, ax + t * vx)

    def tie(lv, side, a):
        """Join floor cell `a` to the walkways of its side. Returns the polyline from a to the walkway, in metres
        (the last point is the junction node, already registered), or None if the cell is cut off."""
        Lr = layers[lv]
        if side not in Lr['mcp']: return None
        mcp, cum = Lr['mcp'][side]; floor = Lr['floors'][side]
        if not np.isfinite(cum[a]): return None
        path = mcp.traceback(a)[::-1]  # from a to the walkway
        si = int(Lr['segid'][side][path[-1]]); seg = Lr['segs'][side][si]
        # string pulling from a
        out, i = [path[0]], 0
        while i < len(path) - 1:
            j = len(path) - 1
            while j > i + 1 and not los(floor, path[i], path[j]): j -= 1
            out.append(path[j]); i = j
        if len(out) == 1: out.append(out[0])  # the cell is on the walkway itself
        # meet the centre line at a right angle when the way is clear
        t, f = foot(seg, out[-2])
        if not los(floor, out[-2], f): t, f = foot(seg, out[-1])
        out[-1] = f
        if len(out) >= 3:  # drop a last kink made useless by the right-angle landing
            t2, f2 = foot(seg, out[-3])
            if los(floor, out[-3], f2) and math.hypot(out[-3][0] - f2[0], out[-3][1] - f2[1]) <= math.hypot(out[-3][0] - out[-2][0], out[-3][1] - out[-2][1]) + math.hypot(out[-2][0] - f[0], out[-2][1] - f[1]):
                out = out[:-2] + [f2]; t = t2
        pts = [xy(*p) for p in out]
        j = net.node(lv, side, *pts[-1])
        Lr['split'][side][si].append((t, j))
        return pts

    def link(lv, side, pts, first=None):
        """Chain of nodes along a polyline; returns the node of pts[0] (or `first` if given)."""
        ids = [first if first is not None else net.node(lv, side, *pts[0])] + [net.node(lv, side, *p) for p in pts[1:]]
        for a, b in zip(ids, ids[1:]): net.edge(a, b)
        return ids[0]

    # Security checkpoints: lanes drawn side by side are one checkpoint; its node is the crossing point.
    groups = []
    for p in POIS:
        if p['c'] != 'security' or p.get('sub') or p['l'] < 1: continue
        g = next((q for q in groups if q[0]['l'] == p['l'] and math.hypot(q[0]['x'] - p['x'], q[0]['y'] - p['y']) < 30), None)
        g.append(p) if g else groups.append([p])
    heads = {id(next((p for p in g if not p.get('name')), g[0])): g for g in groups}

    for pid, p in enumerate(POIS):
        lv, x, y = p['l'], p['x'], p['y']
        Lr = layers[lv]
        want = AIR if (p.get('z') == 'r' or p['c'] in ('gate', 'security')) else PUB
        other = PUB if want == AIR else AIR
        reach = 300 if p['c'] == 'transport' else 25
        a, side = nearest(Lr['reach'][want], x, y, reach), want
        b = nearest(Lr['reach'][other], x, y, 8)
        if a is None or (b is not None and math.hypot(*np.subtract(xy(*a), (x, y))) > 20): a, side = b, other
        if a is None and p['c'] != 'transport': a, side = nearest(Lr['reach'][other], x, y, reach), other
        if a is None: report['no floor near ' + p['c']] += 1; continue
        pts = tie(lv, side, a)
        if pts is None: report['cut off ' + p['c']] += 1; print('  cut off:', p['c'], p.get('name', ''), lv, x, y, file=sys.stderr); continue
        ax, ay = pts[0]
        head = id(p) in heads and side == AIR
        n = net.node(lv, side, x, y) if math.hypot(ax - x, ay - y) > 0.4 and not head else None
        first = link(lv, side, pts)
        if n is not None: net.edge(n, first)
        node = n if n is not None else first
        net.keep.add(node); attach[pid] = node
        if head:
            # Way in from the public side: shortest walk over both floors from the checkpoint to a public walkway.
            both = Lr['floors'][PUB] | Lr['floors'][AIR]
            if PUB in Lr['mcp']:
                m2 = MCP_Geometric(np.where(both, 1.0, np.inf), fully_connected=True)
                cum, _ = m2.find_costs(starts=[a])
                segid = Lr['segid'][PUB]
                cand = np.argwhere((segid >= 0) & Lr['floors'][PUB] & np.isfinite(cum) & (cum <= 120 / RES))
                if len(cand):
                    e = tuple(cand[int(cum[cand[:, 0], cand[:, 1]].argmin())])
                    path = m2.traceback(e)[::-1]  # public walkway -> checkpoint
                    out, i = [path[0]], 0
                    while i < len(path) - 1:
                        j = len(path) - 1
                        while j > i + 1 and not los(both, path[i], path[j]): j -= 1
                        out.append(path[j]); i = j
                    si = int(segid[e]); seg = Lr['segs'][PUB][si]
                    t, f = foot(seg, out[1])
                    if not los(both, out[1], f): t, f = foot(seg, out[0])
                    j0 = net.node(lv, PUB, *xy(*f))
                    Lr['split'][PUB][si].append((t, j0))
                    # The checkpoint is two nodes at the same spot: the entry, reached from the public walkways only,
                    # and the exit into the restricted zone. The app routes "to security" to the entry.
                    entry = net.node(lv, PUB, *pts[0])
                    ids = [j0] + [net.node(lv, PUB, *xy(*q)) for q in out[1:-1]] + [entry]
                    for u, v in zip(ids, ids[1:]): net.edge(u, v)
                    net.oneway.append((entry, first)); net.keep.add(entry); attach[pid] = entry
                    report['checkpoint with public entry'] += 1
                else: report['checkpoint without public entry'] += 1

    # Lifts: one node per shaft and level, on whichever side of security the lift stands.
    shafts = collections.defaultdict(list)
    for li, l in enumerate(D['lifts']):
        lv = l['l']
        if lv not in LEVELS: continue
        Lr = layers[lv]; best = None
        for side in (PUB, AIR):
            a = nearest(Lr['reach'][side], l['x'], l['y'], LIFT_REACH)
            if a is None: continue
            d = math.hypot(*np.subtract(xy(*a), (l['x'], l['y'])))
            if best is None or d < best[0]: best = (d, side, a)
        if best is None: report['lift off the floor'] += 1; print('  lift off the floor:', l['s'], lv, l['x'], l['y'], file=sys.stderr); continue
        _, side, a = best
        pts = tie(lv, side, a)
        if pts is None: report['lift cut off'] += 1; print('  lift cut off:', l['s'], lv, l['x'], l['y'], file=sys.stderr); continue
        n = link(lv, side, pts)
        shafts[l['s']].append((l, side, n))
    for arr in shafts.values():
        for la, sa, na in arr:
            for lb, sb, nb in arr:
                if na < nb and la['l'] != lb['l'] and sa != sb: print('  lift across security, not linked:', la['s'], la['l'], lb['l'], file=sys.stderr)
                if na >= nb or la['l'] == lb['l'] or sa != sb: continue
                if lb['l'] in la['serves'] and la['l'] in lb['serves']:
                    net.lifts.add((na, nb)); net.keep.update((na, nb)); report['lift link'] += 1

    for (la, xa, ya), (lb, xb, yb) in STAIRS:
        ends = []
        for lv, x, y in ((la, xa, ya), (lb, xb, yb)):
            a = nearest(layers[lv]['reach'][AIR], x, y, 25)
            pts = tie(lv, AIR, a) if a else None
            if pts: ends.append(link(lv, AIR, pts))
        if len(ends) == 2: net.lifts.add((min(ends), max(ends))); net.keep.update(ends); report['stairs link'] += 1
        else: report['stairs not placed'] += 1

    for sid, lv, x, y in STARTS:
        Lr = layers[lv]
        a = nearest(Lr['reach'][PUB], x, y, 80)
        pts = tie(lv, PUB, a) if a else None
        if pts is None: report['start cut off'] += 1; continue
        n = link(lv, PUB, pts); net.keep.add(n); start_at[sid] = n

    # Centre-line segments, split where something joins them.
    for lv in LEVELS:
        Lr = layers[lv]
        for side, segs in Lr['segs'].items():
            for si, (ay, ax, by, bx) in enumerate(segs):
                a = net.node(lv, side, *xy(ay, ax)); b = net.node(lv, side, *xy(by, bx))
                chain = [a] + [j for _, j in sorted(Lr['split'][side].get(si, []))] + [b]
                for u, v in zip(chain, chain[1:]): net.edge(u, v)

    # Drop dead ends that lead to nothing.
    G = nx.Graph(); G.add_edges_from(net.edges)
    busy = set(net.keep) | {u for e in net.oneway for u in e}
    while True:
        dead = [n for n in G if G.degree(n) <= 1 and n not in busy]
        if not dead: break
        G.remove_nodes_from(dead)
    used = sorted(set(G.nodes) | busy)
    remap = {n: i for i, n in enumerate(used)}
    nodes = [net.nodes[n] for n in used]
    edt = {(lv, side): ndimage.distance_transform_edt(layers[lv]['floors'][side]) * RES for lv in LEVELS for side in (PUB, AIR)}

    # Short cuts, shortest first, each one only if the network (short cuts already added included) still
    # makes a real detour between its two ends: this keeps them few, and corridors keep their centre line.
    def clear(E, a, b, d):
        k = int(d / (RES / 2)) + 2
        t = np.linspace(0.0, 1.0, k)
        ys = np.clip(((a[1] + t * (b[1] - a[1]) - miny) / RES).astype(int), 0, H - 1)
        xs = np.clip(((a[0] + t * (b[0] - a[0]) - minx) / RES).astype(int), 0, W - 1)
        c = E[ys, xs]
        need = np.minimum(CUT_MARGIN, np.minimum(c[0] + 0.5 * t * d, c[-1] + 0.5 * (1 - t) * d)) - 0.3
        return bool((c >= need).all())
    for u, v in G.edges: G[u][v]['w'] = math.hypot(net.nodes[u][2] - net.nodes[v][2], net.nodes[u][3] - net.nodes[v][3])
    fixed = {u for e in net.oneway for u in e}
    groups = collections.defaultdict(list)
    for n in G:
        if n not in fixed: groups[net.nodes[n][:2]].append(n)
    cand = []
    for key, ns in groups.items():
        pts = np.array([net.nodes[n][2:] for n in ns])
        for i, j in cKDTree(pts).query_pairs(CUT_REACH):
            d = float(np.hypot(*(pts[i] - pts[j])))
            if d >= 6.0: cand.append((d, ns[i], ns[j], key))
    cand.sort()
    cuts = 0
    for d, u, v, key in cand:
        if G.has_edge(u, v) or not clear(edt[key], net.nodes[u][2:], net.nodes[v][2:], d): continue
        limit = max(CUT_STRETCH * d, d + CUT_GAIN)
        if v in nx.single_source_dijkstra_path_length(G, u, cutoff=limit, weight='w'): continue
        G.add_edge(u, v, w=d); cuts += 1
    report['short cuts'] = cuts

    # Free room around each node: the smallest distance to a wall along the walkways that meet there.
    # The app uses it to straighten a route without ever leaving the clear part of a corridor.
    room = {n: 99.0 for n in used}
    for u, v in G.edges:
        (lu, su, xu, yu), (lv_, sv, xv, yv) = net.nodes[u], net.nodes[v]
        if lu != lv_: continue
        k = int(math.hypot(xv - xu, yv - yu) / (RES / 2)) + 2
        ys = np.clip(((np.linspace(yu, yv, k) - miny) / RES).astype(int), 0, H - 1)
        xs = np.clip(((np.linspace(xu, xv, k) - minx) / RES).astype(int), 0, W - 1)
        c = float(max(edt[(lu, su)][ys, xs].min(), edt[(lu, sv)][ys, xs].min()) if su == sv else 0.0)
        room[u] = min(room[u], c); room[v] = min(room[v], c)
    out = dict(
        nl=[n[0] for n in nodes], ns=[0 if n[1] == PUB else 1 for n in nodes], nx=[n[2] for n in nodes], ny=[n[3] for n in nodes],
        nc=[0 if room[n] > 90 else min(80, int(room[n] * 4)) for n in used],  # free room, in 25 cm steps
        e=[remap[v] for e in sorted(G.edges) for v in e],
        ow=[remap[v] for e in net.oneway for v in e],
        lift=[remap[v] for e in sorted(net.lifts) for v in e],
        at=[remap.get(attach.get(i, -1), -1) for i in range(len(POIS))],
        starts={k: remap[v] for k, v in start_at.items()},
    )
    print('graph:', len(nodes), 'nodes,', len(out['e']) // 2, 'edges,', len(out['ow']) // 2, 'one-way,', len(out['lift']) // 2, 'lift links', dict(report), file=sys.stderr)
    return out, layers


# ---------------------------------------------------------------------------------------------
# Shapes the app draws
# ---------------------------------------------------------------------------------------------
def rings(geom, tol, min_area=0.0):
    """Shapely geometry -> list of SVG-ready rings [[x, y], ...] (outer rings and holes mixed: drawn even-odd)."""
    out = []
    if geom.is_empty: return out
    for g in (geom.geoms if hasattr(geom, 'geoms') else [geom]):
        if g.geom_type != 'Polygon' or g.area < min_area: continue
        g = g.simplify(tol, preserve_topology=True)
        for r in [g.exterior] + list(g.interiors):
            if Polygon(r).area < min_area / 4: continue
            out.append([[round(x, 1), round(y, 1)] for x, y in r.coords[:-1]])
    return out


BLOCK_KIND = {'shop': 'shop', 'restaurant': 'food', 'toilet': 'wc', 'checkin': 'desk', 'security': 'sec', 'info': 'info'}
def shapes(layers):
    levels = {}
    for lv in LEVELS:
        L = D['levels'][str(lv)]; Lr = layers[lv]
        polys, cls = Lr['polys'], Lr['cls']
        by = {k: unary_union([polys[i] for i in cls if cls[i] == k and polys[i].area > 1]) for k in (PUB, AIR, OUT)}
        pub = by[PUB].buffer(0.6).buffer(-0.6)
        air = by[AIR].buffer(0.6).buffer(-0.6).difference(pub)
        walls = [poly(w) for w in L['walls'] if len(w) >= 3]
        indoor = unary_union([pub, air])
        blocks, thin, mass = [], [], []
        for w in walls:
            if w.is_empty or w.area < 0.3: continue
            slim = w.area / max(w.length, 1e-9) < 0.45  # outline strokes of the plan: drawn as walls
            inside = w.intersection(indoor).area / w.area
            if slim: thin.append(w); continue
            if inside < 0.5: mass.append(w); continue
            # what stands in the block decides its colour
            kinds = collections.Counter()
            name = None
            for p in POIS:
                if p['l'] != lv or p['c'] not in ('shop', 'restaurant', 'toilet', 'service'): continue
                if abs(p['x'] - w.centroid.x) > 80 or abs(p['y'] - w.centroid.y) > 80: continue
                if w.contains(Point(p['x'], p['y'])):
                    k = 'lounge' if p.get('sub') == 'lounge' else BLOCK_KIND.get(p['c'])
                    if k: kinds[k] += 1
            kind = kinds.most_common(1)[0][0] if kinds else ''
            blocks.append((kind, w))
        shell = unary_union([indoor] + walls).buffer(1.2).buffer(-1.2)
        ground = by[OUT].difference(shell.buffer(0.5)) if not by[OUT].is_empty else by[OUT]
        groups = collections.defaultdict(list)
        for kind, w in blocks: groups[kind].append(w)
        levels[str(lv)] = dict(
            ground=rings(ground.buffer(2).buffer(-2), 1.2, 150),
            shell=rings(shell, 0.35, 12),
            pub=rings(pub, 0.3, 4),
            air=rings(air, 0.3, 4),
            blocks={k: [r for w in v for r in rings(w, 0.25, 1.5)] for k, v in groups.items()},
            walls=rings(unary_union(thin) if thin else Polygon(), 0.2, 0.2),
        )
        print(f'level {lv}: ' + ', '.join(f'{k} {sum(len(r) for r in (v if not isinstance(v, dict) else [x for y in v.values() for x in y]))} pts' for k, v in levels[str(lv)].items()), file=sys.stderr)
    return levels


def debug(net, layers, folder):
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    from matplotlib.colors import ListedColormap
    from matplotlib.collections import LineCollection
    for lv in LEVELS:
        Lr = layers[lv]
        show = np.zeros((H, W), np.uint8)
        show[Lr['lab'] == OUT] = 4; show[Lr['wall']] = 3
        show[Lr['floors'][PUB]] = 1; show[Lr['floors'][AIR]] = 2
        fig, ax = plt.subplots(figsize=(40, 22), dpi=200)
        ax.imshow(show, origin='lower', extent=[minx, minx + W * RES, miny, miny + H * RES], cmap=ListedColormap(['#fff', '#fde68a', '#bfdbfe', '#9ca3af', '#eceef1']), vmin=0, vmax=4, interpolation='nearest')
        idx = [i for i, l in enumerate(net['nl']) if l == lv]; s = set(idx)
        E = [(net['e'][k], net['e'][k + 1]) for k in range(0, len(net['e']), 2) if net['e'][k] in s]
        ax.add_collection(LineCollection([[(net['nx'][a], net['ny'][a]), (net['nx'][b], net['ny'][b])] for a, b in E], colors='#1d4ed8', linewidths=1.2))
        O = [net['ow'][k] for k in range(0, len(net['ow']), 2) if net['ow'][k] in s]
        ax.plot([net['nx'][i] for i in O], [net['ny'][i] for i in O], 'D', ms=9, color='#dc2626')
        lf = {v for v in net['lift'] if v in s}
        ax.plot([net['nx'][i] for i in lf], [net['ny'][i] for i in lf], 's', ms=6, color='k')
        ax.plot([net['nx'][i] for i in idx], [net['ny'][i] for i in idx], '.', ms=2, color='#1e3a8a')
        for pid, p in enumerate(POIS):
            if p['l'] == lv: ax.plot(p['x'], p['y'], 'o', ms=3, color='#16a34a' if net['at'][pid] >= 0 else '#dc2626')
        ys, xs = np.nonzero(show)
        ax.set_xlim(minx + xs.min() * RES - 10, minx + xs.max() * RES + 10); ax.set_ylim(miny + ys.min() * RES - 10, miny + ys.max() * RES + 10)
        ax.set_aspect('equal'); plt.subplots_adjust(left=.02, right=.99, top=.99, bottom=.02)
        fig.canvas.draw(); bb = ax.get_window_extent()
        json.dump(dict(xlim=ax.get_xlim(), ylim=ax.get_ylim(), box=[bb.x0, bb.x1, fig.bbox.height - bb.y1, fig.bbox.height - bb.y0]), open(f'{folder}/net_{lv}.json', 'w'))
        plt.savefig(f'{folder}/net_{lv}.png', dpi=200); plt.close()


if __name__ == '__main__':
    net, layers = build()
    if '--debug' in sys.argv: debug(net, layers, sys.argv[sys.argv.index('--debug') + 1])
    out = dict(
        source='parisaeroport.fr interactive plan (floor plans and places); walkways computed by tools/build_map.py',
        levels=shapes(layers), net=net,
        lifts=[p for p in D['pois'] if p['c'] == 'lift'],
    )
    json.dump(out, open('src/map.json', 'w'), separators=(',', ':'))
    import os; print('src/map.json', os.path.getsize('src/map.json') // 1024, 'KB', file=sys.stderr)
