// "Parcours du jour": a full, hand-held trip for one real flight, shared by link.
// Works without geolocation: every step is written out like a GPS and shown on the map,
// and the traveller taps to confirm each step, up to "I've arrived at the gate".
import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Clock, Minus, Plane, Plus, ShieldCheck, ShoppingBag, TrainFront, Utensils, X, Footprints, ArrowUpDown, CornerUpLeft, CornerUpRight, PartyPopper, RotateCcw, MapPin } from 'lucide-react'
import MapView from '../MapView'
import { checkpoints, gates, places, starts, WALK, zoneOf, type Lang, type Place } from '../model'
import { dijkstra, nodeOf, pathTo, pathLength, type Pt } from '../router'
import { details } from '../details'
import { placeLabel } from '../ui'
import { walkSteps, type Step } from '../App'
import { load, save } from '../storage'

// ---------------------------------------------------------------------------
// Real flights shared with friends. Times are Paris local time.
interface Trip {
  code: string; airline: string; to: string; dep: string; gate: string; terminal: string
  board: string; close: string; schengen: boolean
  /** How to get to Orly: lines written step by step, arriving at `start`. */
  transit: { title: string; lines: string[]; min: number }
  start: string
  bagDropClose: string
}
const TRIPS: Record<string, Trip> = {
  U24953: {
    code: 'U2 4953', airline: 'easyJet', to: 'Milan Linate (LIN)', dep: '13:25', gate: 'B22', terminal: 'Orly 1',
    board: '12:45', close: '12:55', schengen: true, start: 'm14', bagDropClose: '12:45',
    transit: {
      title: 'Filles du Calvaire → Aéroport d’Orly',
      min: 45,
      lines: [
        'À Filles du Calvaire, prends la ligne 8 direction Balard.',
        'Descends à Madeleine (7 arrêts, environ 12 min).',
        'Suis les panneaux ligne 14 dans les couloirs (environ 4 min).',
        'Prends la ligne 14 direction Aéroport d’Orly (environ 25 min). C’est le terminus, tu ne peux pas le rater.',
        'Un ticket métro normal ne suffit pas : il faut un ticket « Paris Région » ou un passe Navigo. Achète-le à Filles du Calvaire avant de passer les portiques.',
        'En sortant du métro, tu es sous Orly 3 (niveau 0). Confirme ici quand tu y es.',
      ],
    },
  },
}

// ---------------------------------------------------------------------------
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}h${String(Math.round(m) % 60).padStart(2, '0')}`
// Paris time, whatever the phone's time zone.
const parisMin = (ms: number) => { const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms).split(':').map(Number); return h * 60 + m }
const nowMin = () => parisMin(Date.now())
const walkMinOf = (path: Pt[]) => {
  const lifts = path.filter((p, i) => i > 0 && p.l !== path[i - 1].l).length
  return Math.max(1, Math.ceil((pathLength(path) / WALK + lifts * 45) / 60))
}
const legPath = (a: Pt, b: Pt) => pathTo(dijkstra(nodeOf(a)), nodeOf(b))

interface Saved { stops: { pid: number; min: number }[]; bag: boolean; done: number; arrivedAt?: number; secMin: number }
const DEFAULT: Saved = { stops: [], bag: false, done: 0, secMin: 15 }

type GStepKind = 'transit' | 'walk' | 'checkin' | 'security' | 'stop' | 'gate'
interface GStep { kind: GStepKind; title: string; where?: string; path: Pt[]; walk: number; stay: number; stayEditable?: 'stop' | 'security'; stopIdx?: number; gps: Step[]; extra?: string[]; target?: Pt }

const ICONS: Record<GStepKind, typeof Plane> = { transit: TrainFront, walk: Footprints, checkin: ShoppingBag, security: ShieldCheck, stop: Utensils, gate: Plane }
const GPS_ICON = { walk: Footprints, left: CornerUpLeft, right: CornerUpRight, lift: ArrowUpDown, security: ShieldCheck, stop: Utensils, gate: Plane }

export default function Guide({ code }: { code: string }) {
  const trip = TRIPS[code.replace(/\s+/g, '').toUpperCase()]
  if (!trip) return <main className="guide"><div className="g-card"><h2>Vol introuvable</h2><p className="muted">Ce lien ne correspond à aucun parcours préparé.</p></div></main>
  return <GuideTrip trip={trip} />
}

function GuideTrip({ trip }: { trip: Trip }) {
  const lang: Lang = 'fr'
  const key = 'guide:' + trip.code
  const [s, setS] = useState<Saved>(() => ({ ...DEFAULT, ...load<Saved>(key, DEFAULT) }))
  const set = (f: (x: Saved) => Saved) => setS((x) => { const n = f(x); save(key, n); return n })
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(id) }, [])
  const [picker, setPicker] = useState<null | 'food' | 'shop'>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)

  const gate = gates.find((g) => g.name === trip.gate)!
  const start = starts.find((x) => x.id === trip.start)!.pt

  // --- Build the whole trip: transit, (bag drop), public stops, security, airside stops, gate.
  const steps = useMemo<GStep[]>(() => {
    const out: GStep[] = []
    out.push({ kind: 'transit', title: trip.transit.title, where: 'Métro 8 puis métro 14', path: [], walk: trip.transit.min, stay: 0, gps: [], extra: trip.transit.lines, target: start })
    let at: Pt = start
    const goTo = (target: Pt, label: string) => { const p = legPath(at, target); at = target; return { path: p, gps: walkSteps(p, label, 0, lang), walk: walkMinOf(p) } }
    if (s.bag) {
      const desk = places.filter((p) => p.kind === 'checkin' && p.terminal === trip.terminal && p.name && /^\d/.test(p.name))
        .map((p) => ({ p, d: pathLength(legPath(start, p)) })).sort((a, b) => a.d - b.d)[0]?.p
      if (desk) {
        const g = goTo(desk, `l’enregistrement ${desk.name}`)
        out.push({ kind: 'checkin', title: `Dépose bagage easyJet (zone ${desk.name} environ)`, where: `${trip.terminal} · niveau ${desk.l}`, ...g, stay: 15,
          extra: ['Regarde les écrans « Départs » : ils affichent le numéro exact des comptoirs easyJet pour le vol ' + trip.code + '.', `Le dépôt ferme vers ${trip.bagDropClose.replace(':', 'h')}. Après, le bagage ne part pas.`], target: desk })
      }
    }
    const chosen = s.stops.map((x, i) => ({ ...x, i, place: places.find((p) => p.pid === x.pid)! })).filter((x) => x.place)
    const pub = chosen.filter((x) => zoneOf(x.place) !== 'airside'), air = chosen.filter((x) => zoneOf(x.place) === 'airside')
    const stopStep = (x: (typeof chosen)[number]) => {
      const name = placeLabel(x.place, lang)
      const g = goTo(x.place, name)
      const d = details(x.place)
      out.push({ kind: 'stop', title: name, where: `${d.subtitle.fr} · ${x.place.terminal} · niveau ${x.place.l} · ${zoneOf(x.place) === 'airside' ? 'après la sûreté' : 'avant la sûreté'}`, ...g, stay: x.min, stayEditable: 'stop', stopIdx: x.i, target: x.place })
    }
    pub.forEach(stopStep)
    // Security: the checkpoint of the gate's terminal that is quickest from here to the gate.
    const fromHere = dijkstra(nodeOf(at)), toGate = dijkstra(nodeOf(gate))
    const cp = checkpoints.filter((c) => c.terminal === trip.terminal).map((c) => ({ c, d: fromHere.dist[nodeOf(c)] + toGate.dist[nodeOf(c)] })).filter((x) => isFinite(x.d)).sort((a, b) => a.d - b.d)[0]?.c ?? checkpoints[0]
    const gs = goTo(cp, 'le contrôle de sûreté')
    out.push({ kind: 'security', title: `Contrôle de sûreté ${cp.name}`, where: `${cp.terminal} · niveau ${cp.l}`, ...gs, stay: s.secMin, stayEditable: 'security', target: cp,
      extra: [
        `Présente ta carte d’embarquement (appli easyJet) et ta carte d’identité ou ton passeport.`,
        'Sors les liquides (100 ml max chacun, dans un sachet transparent) et l’ordinateur du sac.',
        'Enlève ceinture, manteau, montre et vide tes poches dans le bac.',
        trip.schengen ? 'Vol vers l’Italie = espace Schengen : pas de contrôle des passeports après la sûreté.' : 'Hors Schengen : contrôle des passeports juste après.',
      ] })
    air.forEach(stopStep)
    const gg = goTo(gate, `la porte ${trip.gate}`)
    out.push({ kind: 'gate', title: `Porte ${trip.gate}`, where: `${trip.terminal} · niveau ${gate.l}`, ...gg, stay: 0, target: gate,
      extra: [`Embarquement vers ${trip.board.replace(':', 'h')}, porte fermée vers ${trip.close.replace(':', 'h')}. Vérifie le numéro de porte sur les écrans, il peut changer.`, 'Garde la carte d’embarquement et la pièce d’identité à la main.'] })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.bag, s.stops, s.secMin, trip.code])

  // --- Clock: planned time at each step. Starts now (or from when the trip was actually done).
  const now = nowMin()
  const close = toMin(trip.close)
  const sched: { at: number; leave: number }[] = []
  let tcur = now
  steps.forEach((st, i) => {
    if (i < s.done) { sched.push({ at: tcur, leave: tcur }); return }
    const at = tcur + st.walk
    sched.push({ at, leave: at + st.stay }); tcur = at + st.stay
  })
  const arrival = sched[sched.length - 1]?.at ?? now
  const margin = Math.round(close - arrival)
  const finished = s.arrivedAt != null
  const cur = Math.min(s.done, steps.length - 1)
  const st = steps[cur]

  const allLegs = steps.map((x) => x.path).filter((p) => p.length > 1)
  const level = st.path.length ? st.path[0].l : st.target?.l ?? 0
  const [lvl, setLvl] = useState<number | null>(null)
  useEffect(() => setLvl(null), [cur])
  const shownLevel = lvl ?? level
  const markers = [
    { p: start, kind: 'start' as const },
    ...steps.filter((x) => x.kind === 'security').map((x) => ({ p: x.target!, kind: 'security' as const })),
    ...steps.filter((x) => x.kind === 'stop' || x.kind === 'checkin').map((x) => ({ p: x.target!, kind: 'stop' as const })),
    { p: gate, kind: 'gate' as const, label: trip.gate },
  ]

  // --- Food & shop options, with the detour they add.
  const options = useMemo(() => {
    const sec = steps.find((x) => x.kind === 'security')!.target!
    const fStart = dijkstra(nodeOf(start)), fSec = dijkstra(nodeOf(sec)), fGate = dijkstra(nodeOf(gate))
    const base = { pub: fStart.dist[nodeOf(sec)], air: fSec.dist[nodeOf(gate)] }
    return places.filter((p) => (p.kind === 'restaurant' || p.kind === 'shop') && p.name).map((p) => {
      const n = nodeOf(p), air = zoneOf(p) === 'airside'
      const extra = air ? fSec.dist[n] + fGate.dist[n] - base.air : fStart.dist[n] + fSec.dist[n] - base.pub
      return { p, air, detour: Math.max(0, Math.round(extra / WALK / 60)), d: details(p) }
    }).filter((o) => isFinite(o.detour) && o.detour <= 25).sort((a, b) => a.detour - b.detour)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.code])

  const addStop = (p: Place) => { set((x) => ({ ...x, stops: [...x.stops, { pid: p.pid, min: details(p).stayMin }] })); setPicker(null) }
  const confirm = () => { if (cur >= steps.length - 1) set((x) => ({ ...x, done: steps.length, arrivedAt: Date.now() })); else set((x) => ({ ...x, done: x.done + 1 })) ; setOpen(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  if (finished) return (
    <main className="guide">
      <section className="g-hero done">
        <PartyPopper size={40} />
        <h1>Bien arrivé à la porte {trip.gate} !</h1>
        <p>Arrivé à {hm(parisMin(s.arrivedAt!))}. Embarquement vers {trip.board.replace(':', 'h')}, porte fermée vers {trip.close.replace(':', 'h')}.</p>
        <p>Bon vol vers {trip.to} ✈️</p>
      </section>
      <div className="g-card">
        <h3>Avant d’embarquer</h3>
        <ul className="g-list"><li>Carte d’embarquement ouverte dans l’appli easyJet.</li><li>Carte d’identité ou passeport à la main.</li><li>Un seul petit sac sous le siège si tu n’as pas le bagage cabine payant.</li><li>Écoute les annonces : easyJet appelle souvent par groupes.</li></ul>
      </div>
      <button className="ghost g-reset" onClick={() => set(() => ({ ...DEFAULT }))}><RotateCcw size={16} /> Recommencer le parcours</button>
    </main>
  )

  const remaining = steps.slice(cur)
  return (
    <main className="guide">
      <section className="g-hero">
        <div className="g-flight"><Plane size={18} /> {trip.airline} {trip.code} → {trip.to}</div>
        <div className="g-gate"><span>Porte</span><b>{trip.gate}</b><span>{trip.terminal}</span></div>
        <div className="g-times">
          <div><small>Départ</small><b>{trip.dep.replace(':', 'h')}</b></div>
          <div><small>Embarquement</small><b>{trip.board.replace(':', 'h')}</b></div>
          <div><small>Porte fermée</small><b>{trip.close.replace(':', 'h')}</b></div>
        </div>
        <div className={'g-margin ' + (margin >= 10 ? 'ok' : margin >= 0 ? 'tight' : 'late')}>
          <Clock size={16} /> {margin >= 0
            ? `Arrivée estimée à la porte ${hm(arrival)}, marge ${margin} min avant la fermeture.`
            : `Arrivée estimée ${hm(arrival)} : ${-margin} min de retard sur la fermeture. Supprime les arrêts et dépêche-toi !`}
        </div>
      </section>

      <section className="g-card g-current">
        <div className="g-stepn">Étape {cur + 1} sur {steps.length}</div>
        <StepHead st={st} sched={sched[cur]} />
        {st.path.length > 1 || st.target ? (
          <div className="g-map">
            <MapView level={shownLevel} routes={[...allLegs.map((p) => ({ path: p, active: false })), ...(st.path.length > 1 ? [{ path: st.path, active: true }] : [])]} markers={markers} dot={st.kind === 'transit' ? start : st.path[0]} />
            <div className="g-levels">{[...new Set([...st.path.map((p) => p.l), level])].sort().map((l) => <button key={l} className={l === shownLevel ? 'on' : ''} onClick={() => setLvl(l)}>niv. {l}</button>)}</div>
          </div>
        ) : null}
        <Instructions st={st} />
        <StayEdit st={st} set={set} />
        <button className="primary g-confirm" onClick={confirm}>
          <Check size={20} /> {st.kind === 'gate' ? `Je suis enfin arrivé à la porte ${trip.gate}` : st.kind === 'transit' ? 'Je suis arrivé à Orly' : st.kind === 'security' ? 'J’ai passé la sûreté' : st.kind === 'checkin' ? 'Bagage déposé' : 'C’est fait, étape suivante'}
        </button>
        {cur > 0 && <button className="ghost g-back" onClick={() => set((x) => ({ ...x, done: Math.max(0, x.done - 1) }))}>Revenir à l’étape précédente</button>}
      </section>

      <section className="g-card">
        <h3>Tout le parcours</h3>
        <ol className="g-timeline">
          {steps.map((x, i) => {
            const Icon = ICONS[x.kind]
            const isOpen = open === i
            return (
              <li key={i} className={i < cur ? 'past' : i === cur ? 'now' : ''}>
                <button className="g-row" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
                  <span className={'g-ico ' + x.kind}>{i < cur ? <Check size={14} /> : <Icon size={14} />}</span>
                  <span className="g-rowtxt"><b>{x.title}</b><small>{i < cur ? 'fait' : `${hm(sched[i].at)}${x.stay ? ` → ${hm(sched[i].leave)} (${x.stay} min sur place)` : ''} · ${x.kind === 'transit' ? `${x.walk} min de trajet` : `${x.walk} min à pied`}`}</small></span>
                  {x.kind === 'stop' && i >= cur && <span className="g-x" role="button" aria-label="Retirer" onClick={(e) => { e.stopPropagation(); set((y) => ({ ...y, stops: y.stops.filter((_, k) => k !== x.stopIdx) })) }}><X size={16} /></span>}
                  {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {isOpen && <div className="g-rowbody"><Instructions st={x} /><StayEdit st={x} set={set} /></div>}
              </li>
            )
          })}
        </ol>
        {remaining.some((x) => x.kind !== 'transit') && (
          <label className="g-toggle"><input type="checkbox" checked={s.bag} onChange={(e) => set((x) => ({ ...x, bag: e.target.checked }))} /> J’ai un bagage en soute à déposer (dépôt fermé vers {trip.bagDropClose.replace(':', 'h')})</label>
        )}
        <div className="g-add">
          <button onClick={() => setPicker(picker === 'food' ? null : 'food')} className={picker === 'food' ? 'on' : ''}><Utensils size={16} /> Ajouter un arrêt manger</button>
          <button onClick={() => setPicker(picker === 'shop' ? null : 'shop')} className={picker === 'shop' ? 'on' : ''}><ShoppingBag size={16} /> Ajouter un arrêt shopping</button>
        </div>
        {picker && (
          <div className="g-picker">
            <p className="hint">Classés par détour. « Après la sûreté » = à faire une fois le contrôle passé, plus près de la porte {trip.gate} (conseillé quand c’est serré). Le temps sur place est réglable ensuite.</p>
            {(['air', 'pub'] as const).map((side) => {
              const list = options.filter((o) => (picker === 'food' ? o.p.kind === 'restaurant' : o.p.kind === 'shop') && (side === 'air') === o.air)
              const shown = showAll ? list : list.slice(0, 8)
              return list.length ? (
                <div key={side}>
                  <h4>{side === 'air' ? 'Après la sûreté (près de la porte)' : 'Avant la sûreté'}</h4>
                  <ul className="g-opts">
                    {shown.map((o) => {
                      const I = o.d.icon
                      const already = s.stops.some((x) => x.pid === o.p.pid)
                      return (
                        <li key={o.p.pid}>
                          <button disabled={already} onClick={() => addStop(o.p)}>
                            <span className="g-ico stop"><I size={14} /></span>
                            <span className="g-rowtxt"><b>{placeLabel(o.p, lang)}</b><small>{o.d.subtitle.fr} · {o.p.terminal}, niveau {o.p.l} · {o.detour <= 1 ? 'sur le chemin' : `+${o.detour} min de détour`} · ~{o.d.stayMin} min sur place</small></span>
                            {already ? <Check size={16} /> : <Plus size={16} />}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null
            })}
            {!showAll && <button className="ghost" onClick={() => setShowAll(true)}>Voir plus d’options (autres terminaux)</button>}
          </div>
        )}
      </section>

      <section className="g-card">
        <h3>Si ça coince</h3>
        <ul className="g-list">
          <li>Perdu ? Les agents en gilet violet ou les points « Information » t’orientent. Dis « porte {trip.gate}, Orly 1 ».</li>
          <li>Pas de réseau ou plus de batterie ? Fais une capture d’écran de cette page maintenant.</li>
          <li>Les panneaux jaunes « Toutes portes / All gates » mènent à la sûreté.</li>
          <li>En retard sur la fermeture ? Va directement à la porte, ne t’arrête nulle part.</li>
        </ul>
        <p className="hint">Prototype Sully. Plan et boutiques : plan officiel parisaeroport.fr. Horaires des boutiques non vérifiés. Temps de marche et d’attente estimés. Vérifie toujours la porte sur les écrans.</p>
        <button className="ghost g-reset" onClick={() => { if (confirm_('Effacer ta progression ?')) set(() => ({ ...DEFAULT })) }}><RotateCcw size={16} /> Recommencer</button>
      </section>
    </main>
  )
}
const confirm_ = (q: string) => { try { return window.confirm(q) } catch { return true } }

function StepHead({ st, sched }: { st: GStep; sched: { at: number; leave: number } }) {
  const Icon = ICONS[st.kind]
  return (
    <div className="g-head">
      <span className={'g-ico big ' + st.kind}><Icon size={22} /></span>
      <div>
        <h2>{st.title}</h2>
        {st.where && <div className="muted"><MapPin size={12} /> {st.where}</div>}
        <div className="g-when">{st.kind === 'transit' ? `Arrivée à Orly vers ${hm(sched.at)}` : `${st.walk} min à pied · arrivée vers ${hm(sched.at)}`}{st.stay ? ` · repars vers ${hm(sched.leave)}` : ''}</div>
      </div>
    </div>
  )
}

function Instructions({ st }: { st: GStep }) {
  return (
    <>
      {st.gps.length > 0 && (
        <ol className="g-gps">
          {st.gps.map((g, i) => { const I = GPS_ICON[g.kind as keyof typeof GPS_ICON] ?? Footprints; return <li key={i}><I size={16} /><span>{g.text}{g.sub ? <small> · {g.sub}</small> : null}</span></li> })}
          <li><MapPin size={16} /><span>Tu y es : <b>{st.title}</b></span></li>
        </ol>
      )}
      {st.extra && <ul className="g-list">{st.extra.map((e, i) => <li key={i}>{e}</li>)}</ul>}
    </>
  )
}

function StayEdit({ st, set }: { st: GStep; set: (f: (x: Saved) => Saved) => void }) {
  if (!st.stayEditable) return null
  const change = (d: number) => set((x) => st.stayEditable === 'security'
    ? { ...x, secMin: Math.max(5, x.secMin + d) }
    : { ...x, stops: x.stops.map((y, k) => (k === st.stopIdx ? { ...y, min: Math.max(2, y.min + d) } : y)) })
  return (
    <div className="g-stay">
      <span>{st.stayEditable === 'security' ? 'Attente prévue à la sûreté' : 'Temps prévu sur place'}</span>
      <button aria-label="Moins" onClick={() => change(-5)}><Minus size={16} /></button>
      <b>{st.stay} min</b>
      <button aria-label="Plus" onClick={() => change(5)}><Plus size={16} /></button>
    </div>
  )
}
