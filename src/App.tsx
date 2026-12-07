import { useEffect, useMemo, useRef, useState } from 'react'
import { SullyDog, SullyHead, SullyRun, Wordmark } from './Sully'
import { SullyLive } from './SullyLive'
import { Bus, Car, CarTaxiFront, ExternalLink, Navigation, TrainFront, ListChecks, Luggage, MapPin, Plus, X, ArrowUpDown, BookUser, ChevronLeft, Volume2, VolumeX, CornerUpLeft, CornerUpRight, Footprints, Pause, Play, Plane, ShieldCheck, SkipBack, SkipForward, Sparkles } from 'lucide-react'
import MapView, { splitByLevel } from './MapView'
import { BAGDROP_CLOSES_BEFORE_DEP_MIN, BAGDROP_MIN, DEFAULT_START, findFlight, isGate, placeById, places, plan, positionOf, routeToPlace, withHome, saveCustomFlight, MAX_STOPS, STOP_KINDS, WALK, type CustomFlight, type Flight, type Lang, type Place as PlaceT, type Plan, type PlanOpts, type PlaceKind, type StopKind } from './model'
import { BOARD_BEFORE_MIN, setLiveSchedule, type Sched } from './flights-data'
import { details } from './details'
import { chosenProfile, profile, setProfile, type ProfileId } from './profile'
import { positionLabel, positionShort } from './Position'
import { ProfileSheet, PROFILE_ICON } from './Profile'
import { StopSheet } from './Stops'
import { RewardsCard, RewardToast } from './Rewards'
import { award } from './rewards'
import { t } from './i18n'
import { easeInOut, reducedMotion } from './motion'
import { runsOf, type Pt } from './router'
import { href, tabOf, useRoute, type Route, type Tab } from './route'
import { load, save } from './storage'
import { DemoPill, TabBar, haptic, placeLabel, placeWhere } from './ui'
import Onboarding from './Onboarding'
import { milestones, newGateFor, useMyTrip, withGate } from './assistant'
import { mapsLink, type Mode } from './departure'
import { nowMs, resetClock, useNow } from './clock'
import AssistantToasts from './AssistantToasts'
import TimeIdeas from './TimeIdeas'
import Home, { hhmm } from './screens/Home'
import Explore from './screens/Explore'
import Place, { placeMarkerKind } from './screens/Place'
import MyFlight from './screens/MyFlight'

export type StepKind = 'transit' | 'walk' | 'left' | 'right' | 'lift' | 'security' | 'stop' | 'gate'
export interface Step { kind: StepKind; text: string; sub?: string; level: number; path: Pt[]; leg: number; /** Minutes spent at this step (transport, bag drop, queue, stop). */ min?: number }
/** Where the traveller is in a guidance: shared with the assistant card, which follows it. */
export interface Progress { code: string; i: number; n: number; text: string; remainingMin: number; leftHome: boolean; passedSecurity: boolean; done: boolean }
type Marker = { p: Pt; kind: 'start' | 'security' | 'stop' | 'gate'; label?: string }

/** The point at a fraction of a polyline's length. */
function along(path: Pt[], frac: number): Pt {
  if (path.length === 1) return path[0]
  const segs: number[] = []; let total = 0
  for (let i = 1; i < path.length; i++) { const d = path[i].l !== path[i - 1].l ? 0 : Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y); segs.push(d); total += d }
  let target = frac * total
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] && segs[i] > 0) { const k = target / segs[i]; const a = path[i], b = path[i + 1]; return { l: a.l, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } }
    target -= segs[i]
  }
  return path[path.length - 1]
}

/**
 * How a place is said inside a direction: a brand by its name ("Paul", "Relay"), anything else as a common noun
 * ("les toilettes", "la porte B22"). Places nobody would spot from a corridor (cash machine, prayer room…) are not landmarks.
 */
function landmarkPhrase(p: PlaceT, lang: Lang): { text: string; rank: number } | undefined {
  const d = details(p), fr = lang === 'fr'
  if (d.name && (p.kind === 'shop' || p.kind === 'restaurant')) return { text: d.name, rank: 0 }
  switch (p.kind) {
    case 'gate': return { text: fr ? `la porte ${p.name}` : `gate ${p.name}`, rank: 1 }
    case 'security': return p.sub ? undefined : { text: fr ? 'le contrôle de sûreté' : 'the security check', rank: 1 }
    case 'toilet': return { text: fr ? 'les toilettes' : 'the toilets', rank: 2 }
    case 'info': return p.sub === 'kiosk' ? { text: fr ? 'la borne d’information' : 'the information kiosk', rank: 3 } : { text: fr ? 'le point information' : 'the information desk', rank: 1 }
    case 'checkin': return p.name && p.name !== 'kiosk' ? { text: fr ? `la zone d’enregistrement ${p.name}` : `check-in zone ${p.name}`, rank: 2 } : undefined
    default: return undefined
  }
}
/** Best landmark within `radius` metres of a point: brands first, then gates, toilets, kiosks; nearest among equals. */
function landmarkScore(p: Pt, lang: Lang, radius: number, not?: string): { text: string; score: number } | undefined {
  let best: { text: string; score: number } | undefined
  for (const q of places) {
    if (q.l !== p.l) continue
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d > radius) continue
    const ph = landmarkPhrase(q, lang)
    if (!ph || ph.text === not) continue
    const score = ph.rank * 100 + d
    if (!best || score < best.score) best = { text: ph.text, score }
  }
  return best
}
const landmarkNear = (p: Pt, lang: Lang, radius: number, not?: string) => landmarkScore(p, lang, radius, not)?.text
/** The most recognisable landmark the walker passes along a straight run (not at its ends, which belong to the turns). */
function landmarkAlong(pts: Pt[], lang: Lang, not?: string): string | undefined {
  const total = pts.reduce((a, q, k) => a + (k ? Math.hypot(q.x - pts[k - 1].x, q.y - pts[k - 1].y) : 0), 0)
  if (total < 45) return undefined
  let best: { text: string; score: number } | undefined
  for (let d = 20; d <= total - 20; d += 12) {
    const m = landmarkScore(along(pts, d / total), lang, 16, not)
    if (m && (!best || m.score < best.score)) best = m
  }
  return best?.text
}

/**
 * Walk + turn + lift steps for one leg, split wherever the path turns or changes level.
 * Each step is told by landmarks first, as airport staff do ("turn left after Paul, past Relay"),
 * with the distance in brackets for those who prefer metres.
 */
export function walkSteps(path: Pt[], target: string, leg: number, lang: Lang): Step[] {
  const out: Step[] = []
  const parts = splitByLevel(path)
  let said: string | undefined // never name the same landmark twice in a row
  parts.forEach((seg, si) => {
    if (si > 0) out.push({ kind: 'lift', text: t(lang, profile().stepFree ? 'stepLiftOnly' : 'stepLift', { l: seg[0].l }), level: seg[0].l, path: [parts[si - 1][parts[si - 1].length - 1], seg[0]], leg })
    const runs = runsOf(seg).filter((r, _k, all) => r.m >= 3 || all.length === 1)
    runs.forEach((r, k) => {
      const metres = Math.round(r.m / 5) * 5 || 5
      const mins = `≈ ${Math.max(1, Math.round(r.m / WALK / 60))} min`
      const lastRun = k === runs.length - 1 && si === parts.length - 1
      let at = k > 0 ? landmarkNear(r.pts[0], lang, 18) : undefined
      if (at === said) at = undefined
      let past = landmarkAlong(r.pts, lang, at)
      if (past === said) past = undefined
      said = past ?? at ?? said
      let text: string
      if (k === 0) text = t(lang, past ? 'goPast' : 'goTo', { t: target, p: past ?? '' })
      else {
        const a = Math.abs(r.turn), dirKey = r.turn > 0 ? (a < Math.PI / 3 ? 'bearLeft' : 'turnLeft') : (a < Math.PI / 3 ? 'bearRight' : 'turnRight')
        text = t(lang, dirKey) + (at ? ' ' + t(lang, 'afterLm', { p: at }) : '') + (past ? t(lang, 'thenPast', { p: past }) : '') + (lastRun ? t(lang, 'upTo', { t: target }) : '')
      }
      out.push({ kind: k === 0 ? 'walk' : r.turn > 0 ? 'left' : 'right', text: `${text} (${metres} m)`, sub: mins, level: seg[0].l, path: r.pts, leg })
    })
  })
  return out
}

function buildSteps(p: Plan, lang: Lang, f: Flight): Step[] {
  const steps: Step[] = []
  if (p.home) {
    const at = p.legs[0]?.path[0]
    if (at) steps.push({ kind: 'transit', text: t(lang, ('go_' + p.home.dep.mode) as never, { t: f.terminal }), sub: `≈ ${p.home.min} min · ${t(lang, ('sub_' + p.home.dep.mode) as never)}`, level: at.l, path: [at], leg: 0, min: p.home.min })
  }
  p.legs.forEach((leg, li) => {
    const target = leg.kind === 'toCheckin' ? t(lang, 'toCheckinT', { n: p.checkin?.name ?? '' }).trim() : leg.kind === 'toSecurity' ? t(lang, 'toSecurityT') : leg.kind === 'toPassport' ? t(lang, 'toPassportT') : leg.kind === 'toStop' && leg.stop ? (details(leg.stop.place).name ?? t(lang, (leg.stop.place.kind + 'Place') as never)) : t(lang, 'toGateT', { g: f.gate })
    steps.push(...walkSteps(leg.path, target, li, lang))
    const end = leg.path[leg.path.length - 1]
    if (leg.kind === 'toCheckin') steps.push({ kind: 'stop', text: t(lang, 'stepBag'), sub: t(lang, 'bagSub', { n: p.checkinMin }), level: end.l, path: [end], leg: li, min: p.checkinMin })
    if (leg.kind === 'toSecurity') steps.push({ kind: 'security', text: t(lang, 'stepSecurity', { n: p.security.name! }), sub: t(lang, 'wait', { n: p.waitMin }) + (p.lane ? ' · ' + t(lang, p.lane === 'priority' ? 'lanePriority' : 'laneAssisted') : '') + (profile().explain ? '. ' + t(lang, 'tipSecurity') : ''), level: end.l, path: [end], leg: li, min: p.waitMin })
    if (p.passportMin && leg.kind === (p.passport ? 'toPassport' : 'toSecurity')) steps.push({ kind: 'security', text: t(lang, 'stepPassport'), sub: t(lang, 'wait', { n: p.passportMin }) + (profile().explain ? '. ' + t(lang, 'tipPassport') : ''), level: end.l, path: [end], leg: li, min: p.passportMin })
    if (leg.kind === 'toStop' && leg.stop) steps.push({ kind: 'stop', text: t(lang, 'stepStop', { k: placeLabel(leg.stop.place, lang) }), min: leg.stop.min, sub: `${leg.stop.min} min`, level: end.l, path: [end], leg: li })
    if (leg.kind === 'toGate') steps.push({ kind: 'gate', text: t(lang, 'stepGate', { g: f.gate }), sub: t(lang, 'arrived') + (profile().explain ? ' ' + t(lang, 'tipGate') : ''), level: end.l, path: [end], leg: li })
  })
  return steps
}


export default function App() {
  const [lang, setLangState] = useState<Lang>(() => load<Lang>('lang', navigator.language?.startsWith('fr') ? 'fr' : 'en'))
  const setLang = (l: Lang) => { setLangState(l); save('lang', l) }
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  const [onboarded, setOnboarded] = useState(() => load('onboarded', false))
  const finishOnboarding = () => { setOnboarded(true); save('onboarded', true) }

  const { route, dir, navigate, back } = useRoute()
  const [query, setQuery] = useState(() => route.code ?? '')
  const [err, setErr] = useState(false)
  // Where the traveller is: an entrance, or any place of the airport (QR code scanned there, or "I am in front of…").
  const [homeStart, setHomeStartState] = useState(() => { const v = load('start', DEFAULT_START); return positionOf(v) ? v : DEFAULT_START })
  // Picking "home" again with another address or transport keeps the same id: the version makes the screens follow.
  const [depVer, setDepVer] = useState(0)
  const setHomeStart = (s: string) => { setHomeStartState(s); save('start', s); setDepVer((v) => v + 1) }
  const [trip, setTrip] = useMyTrip()
  // Passenger profile: changes walking speed, margins, the security lane and the ideas. Plans are recomputed when it changes.
  const [profId, setProfId] = useState<ProfileId | null>(chosenProfile)
  const pickProfile = (id: ProfileId) => { setProfile(id); setProfId(id); award('profile') }
  const [profOpen, setProfOpen] = useState(false)
  const [customVer, setCustomVer] = useState(0)
  // Checked bag: the trip starts at check-in. Asked on the trip screen, remembered for next time.
  const [bag, setBagState] = useState(() => load('bag', false))
  const setBag = (b: boolean) => { setBagState(b); save('bag', b) }
  const now = useNow(30000)

  // Arriving through a "You are here" link or QR code (?from=p123): take that position, and skip the
  // introduction slides so the scan leads straight to something useful.
  const [here, setHere] = useState<string | null>(null)
  useEffect(() => {
    const pos = positionOf(route.from)
    if (!pos?.place || route.screen !== 'home') return
    setHomeStart(pos.id); setHere(pos.id); award('qr', pos.id)
    if (!onboarded) finishOnboarding()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The URL is the source of truth for which flight / place, start point and stop are shown.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Live departures: the flights API answers with the airport board when a key is set in Vercel (else the programme stays).
  const [liveVer, setLiveVer] = useState(0)
  const [liveTried, setLiveTried] = useState(false) // a link to a flight only the live board knows waits for it
  useEffect(() => {
    const load = () => fetch('/api/flights?board=1').then((r) => (r.ok ? r.json() : null))
      .then((j: { live?: boolean; board?: Sched[] } | null) => { if (j?.live && j.board?.length) { setLiveSchedule(j.board); setLiveVer((v) => v + 1) } }).catch(() => {}).finally(() => setLiveTried(true))
    load()
    const id = setInterval(load, 15 * 60000) // the API itself refreshes at most hourly
    return () => clearInterval(id)
  }, [])
  const baseFlight = useMemo(() => (route.code ? findFlight(route.code) ?? null : null), [route.code, customVer, liveVer])
  // Memoised so the (expensive) route is only recomputed when the flight or its gate really changes.
  const flight = useMemo(() => (baseFlight ? withGate(baseFlight, trip) : null), [baseFlight, trip])
  const place = route.pid != null ? placeById(route.pid) ?? null : null
  const startId = positionOf(route.from) ? route.from! : homeStart
  const stopPids = route.stops ?? NO_STOPS, stopKey = stopPids.join(',')
  const broken = ((route.screen === 'trip' || route.screen === 'nav') && !flight) || ((route.screen === 'place' || route.screen === 'placeNav') && !place)
  const screen = broken ? 'home' : route.screen

  // A link to an unknown flight / place lands on home (with the error for flights).
  useEffect(() => {
    if (!broken || (route.code && !liveTried)) return
    if (route.code) { setErr(true); setQuery(route.code) }
    navigate({ screen: 'home' }, { replace: true })
  }, [broken, route, navigate, liveTried])
  // The flight you opened becomes "your flight" (home card + My flight tab).
  // Boarding time is fixed the first time the flight is opened, so countdowns survive reloads.
  useEffect(() => {
    if (!baseFlight) return
    if (trip?.code === baseFlight.code && trip.boardAt > nowMs() - 3600000 && !baseFlight.custom) return
    const boardAt = nowMs() + baseFlight.boardInMin * 60000
    if (trip?.code === baseFlight.code && Math.abs(trip.boardAt - boardAt) < 90000) return
    setTrip({ code: baseFlight.code, boardAt })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseFlight])
  // A flight that has left is forgotten: no stale "my flight" card the next day.
  useEffect(() => {
    if (trip && now > trip.boardAt + 60 * 60000) setTrip(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, trip])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const myBase = useMemo(() => (trip ? findFlight(trip.code) ?? null : null), [trip?.code, customVer, liveVer])
  const myFlight = useMemo(() => (myBase ? withGate(myBase, trip) : null), [myBase, trip])
  const boardAt = trip && myFlight ? trip.boardAt : null
  const flightBoardAt = flight && trip?.code === flight.code ? trip.boardAt : flight ? nowMs() + flight.boardInMin * 60000 : 0
  const changeGate = () => { if (!trip || !myFlight) return; const g = newGateFor(myFlight, myFlight.gate); setTrip({ ...trip, gate: g, prevGate: myFlight.gate }) }
  /** The traveller types the gate shown on the airport screens. */
  const setGate = (g: string) => { if (!trip || !myFlight || !isGate(g) || g === myFlight.gate) return; setTrip({ ...trip, gate: g, prevGate: myFlight.gate }) }
  const ackGate = () => trip && setTrip({ ...trip, prevGate: undefined })
  // Live board: a gate published or changed by the airport updates the trip by itself (AssistantToasts then alerts).
  useEffect(() => {
    if (!trip || !myBase || trip.code !== myBase.code) return
    if (myBase.gateSim) { if (!trip.simSeen && !trip.gate) setTrip({ ...trip, simSeen: true }); return }
    if (!myBase.live || myBase.gate === trip.liveGate) return
    const shown = trip.gate ?? (trip.simSeen ? undefined : myBase.gate)
    const first = !trip.liveGate
    if (shown === myBase.gate) { setTrip({ ...trip, gate: myBase.gate, liveGate: myBase.gate }); return } // nothing new for the traveller
    setTrip({ ...trip, gate: myBase.gate, liveGate: myBase.gate, prevGate: !first && shown ? shown : undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myBase])
  // Leaving from an address: the airport part starts where that transport drops you (it depends on the terminal).
  const start = positionOf(startId, flight?.terminal ?? place?.terminal) ?? positionOf(DEFAULT_START)!
  const homePos = positionOf(homeStart, myFlight?.terminal) ?? positionOf(DEFAULT_START)!
  const depKey = `${depVer}:${start.home?.mode ?? ''}:${homePos.home?.mode ?? ''}`
  const homeStartPt = homePos.pt
  /* eslint-disable react-hooks/exhaustive-deps */
  const planOpts = useMemo<PlanOpts>(() => ({ zone: start.zone, bag, stayOf }), [startId, bag])
  const thePlan = useMemo(() => (flight ? withHome(plan(start.pt, flight, stopPids, planOpts), start.home) : null), [flight, startId, stopKey, profId, bag, depKey])
  const basePlan = useMemo(() => (flight ? withHome(plan(start.pt, flight, NO_STOPS, planOpts), start.home) : null), [flight, startId, profId, bag, depKey])
  const myPlan = useMemo(() => (myFlight ? withHome(plan(homeStartPt, myFlight, undefined, { zone: homePos.zone, bag }), homePos.home) : null), [myFlight, homeStart, profId, bag, depKey])
  const steps = useMemo(() => (thePlan && flight ? buildSteps(thePlan, lang, flight) : []), [thePlan, lang, flight])
  const placeRoute = useMemo(() => (place ? routeToPlace(start.pt, place, start.zone) : null), [place, startId, profId, depKey])
  /* eslint-enable react-hooks/exhaustive-deps */
  const placeSteps = useMemo<Step[]>(() => {
    if (!place || !placeRoute) return []
    const label = placeLabel(place, lang)
    const end = placeRoute.path[placeRoute.path.length - 1]
    return [...walkSteps(placeRoute.path, label, 0, lang), { kind: 'gate', text: t(lang, 'arrivedAt', { p: label }), level: end.l, path: [end], leg: 0 }]
  }, [place, placeRoute, lang])

  const submit = (code?: string, from = homeStart) => {
    const f = findFlight(code ?? query)
    if (!f) { setErr(true); return }
    setErr(false); setQuery(f.code)
    navigate({ screen: 'trip', code: f.code, from })
  }
  /** Flight not in the programme: the traveller gives the gate and boarding time from the boarding pass. */
  const addCustom = (c: CustomFlight) => { saveCustomFlight(c); setCustomVer((v) => v + 1); setErr(false); setQuery(c.code); navigate({ screen: 'trip', code: c.code, from: homeStart }) }
  const setStops = (pids: number[]) => flight && navigate({ screen: 'trip', code: flight.code, from: startId, stops: pids }, { replace: true })
  const onTab = (tab: Tab) => {
    if (tab === tabOf(screen) && (screen === 'home' || screen === 'explore' || screen === 'myflight')) return window.scrollTo({ top: 0, behavior: 'smooth' })
    navigate({ screen: tab })
  }
  const openPlace = (pid: number) => navigate({ screen: 'place', pid, from: homeStart })
  const exploreCat = (cat?: PlaceKind) => navigate({ screen: 'explore', cat, list: route.list }, { replace: screen === 'explore' })
  const guiding = screen === 'nav' || screen === 'placeNav'
  // Guidance in progress: the other tabs stay usable, and a bar brings the traveller back to the same step.
  const [guide, setGuide] = useState<{ route: Route; title: string; done?: boolean } | null>(null)
  const guideTitle = screen === 'nav' && flight ? `${t(lang, 'gate')} ${flight.gate}` : screen === 'placeNav' && place ? placeLabel(place, lang) : ''
  useEffect(() => {
    if (guiding && guideTitle) setGuide((g) => ({ route, title: guideTitle, done: g && href(g.route) === href(route) ? g.done : false }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guiding, guideTitle, route])
  const onArrived = () => setGuide((g) => (g ? { ...g, done: true } : g))
  const [prog, setProg] = useState<Progress | null>(null)
  const myProg = prog && myFlight && prog.code === myFlight.code && guide ? prog : null
  const stopGuide = () => { if (guide) clearProgress(href(guide.route)); setGuide(null); setProg(null) }

  const showResume = !!guide && !guide.done && (screen === 'home' || screen === 'explore' || screen === 'myflight')
  if (!onboarded) return <Onboarding lang={lang} setLang={setLang} profile={profId} onProfile={pickProfile} onDone={finishOnboarding} />

  return (
    <div className={'app' + (guiding ? ' guiding' : '') + (showResume ? ' has-resume' : '')}>
      {!guiding && (
        <header className="topbar">
          <a className="brand" translate="no" href="/" aria-label="Sully" onClick={(e) => { e.preventDefault(); navigate({ screen: 'home' }) }}><SullyHead size={36} /><Wordmark height={26} /></a>
          <DemoPill lang={lang} />
          <div className="lang">
            <button className={lang === 'fr' ? 'on' : ''} onClick={() => setLang('fr')}>FR</button>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
          </div>
        </header>
      )}
      <div key={`${profId ?? 'none'}:${liveVer}`} className="screens">
      {screen === 'home' && (
        <Home dir={dir} lang={lang} query={query} setQuery={(q) => { setQuery(q); setErr(false) }} err={err} pos={homePos} setStart={(id) => { setHomeStart(id); setHere(null) }} submit={(c) => submit(c)} onCustom={addCustom}
          current={myFlight} boardAt={boardAt} plan={myPlan} trip={trip} progress={myProg} onAckGate={ackGate} profile={profId} onProfile={pickProfile} onProfileEdit={() => setProfOpen(true)}
          rewards={<RewardsCard lang={lang} compact />}
          here={here && homePos.place ? <div className="banner here" role="status"><MapPin size={20} aria-hidden /><div><b>{t(lang, 'hereTitle')}</b><span>{positionLabel(homePos, lang)}</span></div><button className="here-x" onClick={() => setHere(null)} aria-label={t(lang, 'close')}><X size={16} /></button></div> : null}
          ideas={myPlan && boardAt ? <TimeIdeas lang={lang} boardAt={boardAt} totalMin={myPlan.totalMin} from={homeStartPt} fromZone={homePos.zone} gate={myPlan.gate} onPlace={openPlace} /> : null} onContinue={() => myFlight && submit(myFlight.code)} onShortcut={(k) => navigate({ screen: 'explore', cat: k })} />
      )}
      {screen === 'explore' && <Explore dir={dir} lang={lang} cat={route.cat} setCat={exploreCat} list={!!route.list} setList={(l) => navigate({ screen: 'explore', cat: route.cat, list: l }, { replace: true })} pos={homePos} setStart={setHomeStart} onPlace={openPlace} />}
      {screen === 'myflight' && <MyFlight dir={dir} lang={lang} flight={myFlight} plan={myPlan} boardAt={boardAt} trip={trip} progress={myProg} onDelete={() => { stopGuide(); setTrip(null); setQuery(''); navigate({ screen: 'home' }) }}
        ideas={myPlan && boardAt ? <TimeIdeas lang={lang} boardAt={boardAt} totalMin={myPlan.totalMin} from={homeStartPt} fromZone={homePos.zone} gate={myPlan.gate} onPlace={openPlace} /> : null} onGuide={() => myFlight && submit(myFlight.code)} onAdd={() => navigate({ screen: 'home' })}
        rewards={<RewardsCard lang={lang} />}
        onGateChange={changeGate} onSetGate={setGate} onAckGate={ackGate} onReset={() => { resetClock(); const f = trip && findFlight(trip.code); if (trip && f) setTrip({ code: trip.code, boardAt: nowMs() + f.boardInMin * 60000 }) }} />}
      {screen === 'place' && place && placeRoute && (
        <Place dir={dir} lang={lang} place={place} route={placeRoute} startPt={start.pt} startZone={start.zone} startLabel={positionShort(start, lang)}
          onBack={() => back({ screen: 'explore', cat: place.kind })} onStart={() => navigate({ screen: 'placeNav', pid: place.pid, from: startId })}
          onPlace={(pid) => navigate({ screen: 'place', pid, from: startId }, { replace: true })} />
      )}
      {screen === 'placeNav' && place && placeRoute && (
        <Nav dir={dir} lang={lang} legs={[placeRoute.path]} steps={placeSteps} title={placeLabel(place, lang)} progressKey={href(route)} onArrived={onArrived}
          markers={[{ p: start.pt, kind: 'start' }, { p: place, kind: placeMarkerKind(place), label: place.kind === 'gate' ? place.name : undefined }]}
          onBack={() => back({ screen: 'place', pid: place.pid, from: startId })} />
      )}
      {screen === 'trip' && flight && thePlan && basePlan && (
        <Trip dir={dir} lang={lang} flight={flight} plan={thePlan} base={basePlan} boardAt={flightBoardAt} setStops={setStops} planOpts={planOpts} startPt={start.pt} startId={start.start?.id ?? startId} startLabel={positionShort(start, lang)} arrivalLabel={start.home && start.start ? start.start.label[lang] : undefined}
          profile={profId} onProfileEdit={() => setProfOpen(true)} bag={bag} setBag={setBag}
          onStart={() => navigate({ ...route, screen: 'nav', code: flight.code, from: startId })} onBack={() => back({ screen: 'home' })} />
      )}
      {screen === 'nav' && flight && thePlan && (
        <Nav dir={dir} lang={lang} legs={thePlan.legs.map((l) => l.path)} steps={steps} markers={markersOf(thePlan, start.pt, flight)} title={`${t(lang, 'gate')} ${flight.gate}`} progressKey={href(route)} onArrived={onArrived} onProgress={(pr) => setProg({ ...pr, code: flight.code })}
          onBack={() => back({ ...route, screen: 'trip', code: flight.code, from: startId })} />
      )}
      </div>
      <RewardToast lang={lang} />
      {profOpen && <ProfileSheet lang={lang} value={profId} onPick={pickProfile} onClose={() => setProfOpen(false)} />}
      <AssistantToasts lang={lang} flight={myFlight} plan={myPlan} trip={trip} onOpen={() => navigate({ screen: 'myflight' })} />
      {guide && showResume && (
        <div className="resume" role="status">
          <button className="resume-go" onClick={() => { haptic(); navigate(guide.route) }}><Navigation size={18} aria-hidden /><span><b>{t(lang, 'resumeGuide')}</b><small>{guide.title}</small></span></button>
          <button className="resume-x" onClick={stopGuide} aria-label={t(lang, 'resumeStop')}><X size={18} /></button>
        </div>
      )}
      <TabBar tab={tabOf(screen)} lang={lang} onTab={onTab} />
    </div>
  )
}

function markersOf(p: Plan, startPt: Pt, f: Flight): Marker[] {
  const m: Marker[] = [{ p: startPt, kind: 'start' }, { p: p.gate, kind: 'gate', label: f.gate }]
  if (!p.airside) m.push({ p: p.security, kind: 'security' })
  if (p.checkin) m.push({ p: p.checkin, kind: 'stop' })
  if (p.passport) m.push({ p: p.passport, kind: 'security' })
  for (const x of p.stops) m.push({ p: x.place, kind: 'stop' })
  return m
}

function LevelTabs({ levels, level, setLevel, lang }: { levels: number[]; level: number; setLevel: (l: number) => void; lang: Lang }) {
  return (
    <div className="levels" role="tablist" aria-label={t(lang, 'level')}>
      {levels.map((l) => <button key={l} role="tab" aria-selected={l === level} className={l === level ? 'on' : ''} onClick={() => setLevel(l)}>{t(lang, 'levelShort', { l })}</button>)}
    </div>
  )
}

function Trip({ dir, lang, flight, plan: p, base, boardAt, setStops, planOpts, startPt, startId, startLabel, arrivalLabel, profile: profId, onProfileEdit, bag, setBag, onStart, onBack }: {
  dir: string; lang: Lang; flight: Flight; plan: Plan; base: Plan; boardAt: number; setStops: (pids: number[]) => void; planOpts: PlanOpts; startPt: Pt; startId: string; startLabel: string; /** Leaving from an address: where the transport drops you. */ arrivalLabel?: string; profile: ProfileId | null; onProfileEdit: () => void; bag: boolean; setBag: (b: boolean) => void; onStart: () => void; onBack: () => void
}) {
  const levels = [...new Set(p.legs.flatMap((l) => l.path.map((q) => q.l)))].sort((a, b) => a - b)
  const [level, setLevel] = useState(p.gate.l)
  const now = useNow(30000)
  const board = new Date(boardAt)
  const inMin = Math.max(0, Math.round((boardAt - now) / 60000))
  const margin = inMin - p.totalMin
  const [picker, setPicker] = useState<StopKind | null>(null)
  // Leaving from an address: when to leave home (same rule as the assistant: at the gate early, plus 10 min of slack).
  const leaveAt = milestones(boardAt, p).leaveAt, leaveLate = leaveAt < now
  const ModeIcon = MODE_ICON[p.home?.dep.mode ?? 'metro']
  const chosen = p.stops.map((x) => x.place.pid)
  const full = chosen.length >= MAX_STOPS
  const stopRow = (x: Plan['stops'][number]) => { const d = details(x.place), Icon = d.icon; return <li key={x.place.pid}><span className="tl-dot stop"><Icon size={12} /></span><div><b>{placeLabel(x.place, lang)}</b><div className="muted">{d.subtitle[lang]} · {t(lang, 'stayMin', { n: x.min })}</div></div></li> }
  const prof = profile(), ProfIcon = PROFILE_ICON[prof.id]
  // Bag drop usually closes an hour before departure: the traveller must reach check-in before then.
  const bagBy = boardAt + (BOARD_BEFORE_MIN - BAGDROP_CLOSES_BEFORE_DEP_MIN) * 60000
  const toCheckin = p.legs.find((l) => l.kind === 'toCheckin')
  const bagLate = !!toCheckin && now + (toCheckin.metres / WALK + BAGDROP_MIN * 60) * 1000 > bagBy
  return (
    <main className="detail screen" data-dir={dir}>
      <div className="detail-map">
        <MapView level={level} routes={p.legs.map((l) => ({ path: l.path, active: true }))} markers={markersOf(p, startPt, flight)} />
        <LevelTabs levels={levels} level={level} setLevel={setLevel} lang={lang} />
        <button className="fab back-fab" onClick={onBack} aria-label={t(lang, 'back')}><ChevronLeft size={22} /></button>
      </div>
      <section className="sheet">
        <div className="grab" aria-hidden />
        <div className="trip-head">
          <div>
            <div className="muted">{flight.code} · {flight.custom ? t(lang, 'yourFlight') : flight.city[lang]}{flight.dep && !flight.custom ? ` · ${t(lang, 'departs', { t: flight.dep })}` : ''}{flight.revised ? <b className="warn"> → {flight.revised}</b> : null}</div>
            {flight.cancelled && <div className="warn">{t(lang, 'flightCancelled')}</div>}
            <h2 className="sheet-title">{flight.terminal} · {t(lang, 'gate')} {flight.gate}</h2>
            <div className="muted">{t(lang, 'boarding')} {hhmm(board)} ({t(lang, 'inMin', { n: inMin })})</div>
          </div>
          <div className="total"><b key={p.totalMin} className="tick">{p.totalMin >= 60 ? `${Math.floor(p.totalMin / 60)} h ${String(p.totalMin % 60).padStart(2, '0')}` : p.totalMin}</b><span>{p.totalMin >= 60 ? t(lang, 'totalTrip') : 'min'}</span></div>
        </div>
        <div key={margin} className={(margin >= 10 ? 'ok' : 'warn') + ' tick marginline'}>{margin >= 0 ? t(lang, 'margin', { n: margin }) : t(lang, 'late', { n: -margin })}</div>
        <ol className="timeline">
          {p.home ? <>
            <li><span className="tl-dot start" /><div><b>{startLabel}</b><div className={leaveLate ? 'warn' : 'ok'}>{t(lang, leaveLate ? 'leaveNow' : 'leaveBy', { t: hhmm(new Date(leaveAt)) })}</div></div></li>
            <li><span className="tl-ico"><ModeIcon size={14} /></span><div className="muted">{t(lang, ('m_' + p.home.dep.mode) as never)} · ≈ {p.home.min} min · <a className="maplink" href={mapsLink(p.home.dep, flight.terminal)} target="_blank" rel="noreferrer">{t(lang, 'mapsLink')} <ExternalLink size={12} aria-hidden /></a></div></li>
            <li><span className="tl-dot start arrive" /><div><b>{arrivalLabel}</b></div></li>
          </> : <li><span className="tl-dot start" /><div><b>{startLabel}</b></div></li>}
          <li><span className="tl-ico"><Footprints size={14} /></span><div className="muted">{t(lang, 'walk')} · {p.walkMin} min</div></li>
          {p.checkin && <li><span className="tl-dot stop"><Luggage size={12} /></span><div><b>{t(lang, 'bagZone', { n: p.checkin.name ?? '' })}</b><div className={'muted' + (bagLate ? ' warn' : '')}>{t(lang, 'bagBy', { t: hhmm(new Date(bagBy)), n: p.checkinMin })}</div></div></li>}
          {p.stops.filter((x) => x.zone === 'public').map(stopRow)}
          {!p.airside && <li><span className="tl-dot security"><ShieldCheck size={12} /></span><div><b>{t(lang, 'security')} {p.security.name}</b><div className="muted">{t(lang, 'wait', { n: p.waitMin })}{p.lane ? ` · ${t(lang, p.lane === 'priority' ? 'lanePriority' : 'laneAssisted')}` : ''}</div></div></li>}
          {p.passportMin > 0 && <li><span className="tl-dot security"><BookUser size={12} /></span><div><b>{t(lang, 'passport')}</b><div className="muted">{t(lang, 'passportWhy', { n: p.passportMin })}</div></div></li>}
          {p.stops.filter((x) => x.zone === 'airside').map(stopRow)}
          <li><span className="tl-dot gate"><Plane size={12} /></span><div><b>{t(lang, 'gate')} {flight.gate}</b></div></li>
        </ol>
        {p.airside
          ? <p className="hint">{t(lang, 'airsideStart')}</p>
          : <p className="hint">{t(lang, 'chosenBecause')}{p.alternatives[0] ? ` ${t(lang, 'other')} : ${p.alternatives[0].p.name} (${p.alternatives[0].total} min).` : ''}</p>}
        {flight.gateSim && <p className="hint">{t(lang, flight.live ? 'gateSimLive' : 'gateSimNote')}</p>}
        <button className="profline" onClick={onProfileEdit}>
          <ProfIcon size={18} aria-hidden />
          <span><b>{profId ? t(lang, 'profileFor', { p: prof.label[lang] }) : t(lang, 'profileAsk')}</b><small>{prof.effect[lang]}</small></span>
          <em>{t(lang, 'change')}</em>
        </button>
        {prof.explain && <div className="tips"><b>{t(lang, 'tipsTitle')}</b><ul><li>{t(lang, 'tipSecurity')}</li>{p.passportMin > 0 && <li>{t(lang, 'tipPassport')}</li>}<li>{t(lang, 'tipGate')}</li></ul></div>}
        {prof.id === 'prm' && <div className="tips"><b>{t(lang, 'tipPrmTitle')}</b><ul><li>{t(lang, 'tipPrm')}</li></ul></div>}
        <a className="guide-link" href={`/parcours/${encodeURIComponent(flight.code.replace(/\s+/g, ''))}?from=${startId}`}><ListChecks size={18} aria-hidden /> <span><b>{t(lang, 'guideLink')}</b><small>{t(lang, 'guideLinkSub')}</small></span></a>
        {!p.airside && <>
          <h3 className="sub-h">{t(lang, 'bagQ')}</h3>
          <div className="chips">
            <button className={!bag ? 'on' : ''} onClick={() => setBag(false)}>{t(lang, 'bagNo')}</button>
            <button className={bag ? 'on' : ''} onClick={() => setBag(true)}>{t(lang, 'bagYes')}{bag && p.checkin ? ` ${t(lang, 'stopAdds', { n: p.checkinMin })}` : ''}</button>
          </div>
          {p.checkin && <p className={'hint' + (bagLate ? ' warn' : '')}>{t(lang, bagLate ? 'bagLate' : 'bagHint', { t: hhmm(new Date(bagBy)) })}</p>}
        </>}
        <h3 className="sub-h">{t(lang, 'addStop')}</h3>
        {p.stops.length > 0 && (
          <ul className="stoplist">
            {p.stops.map((x, i) => { const d = details(x.place), Icon = d.icon; return (
              <li key={x.place.pid}>
                <span className="stopnum" aria-hidden>{i + 1}</span>
                <Icon size={18} aria-hidden />
                <span className="pl-main"><b>{placeLabel(x.place, lang)}</b><span>{placeWhere(x.place, lang)}{x.zone === 'public' ? ` · ${t(lang, 'zoneBefore')}` : ''} · {t(lang, 'stayMin', { n: x.min })}</span></span>
                <button onClick={() => { haptic(); setStops(chosen.filter((id) => id !== x.place.pid)) }} aria-label={t(lang, 'stopRemove', { p: placeLabel(x.place, lang) })}><X size={16} /></button>
              </li>
            ) })}
          </ul>
        )}
        {p.stops.length > 0 && <p key={p.totalMin - base.totalMin} className="stopsum tick">{t(lang, 'stopsSum', { n: p.stops.length, m: p.totalMin - base.totalMin })}</p>}
        <div className="chips">
          {STOP_KINDS.map((k) => (
            <button key={k} disabled={full} aria-haspopup="dialog" onClick={() => { haptic(); setPicker(k) }}><Plus size={14} aria-hidden /> {t(lang, k)}</button>
          ))}
        </div>
        <p className="hint">{t(lang, full ? 'stopsMax' : 'stopsHint', { n: MAX_STOPS })}</p>
        {picker && <StopSheet lang={lang} kind={picker} start={startPt} flight={flight} stops={chosen} opts={planOpts} margin={margin}
          onPick={(pid) => { setStops([...chosen, pid]); setPicker(null) }} onClose={() => setPicker(null)} />}
        <button className="primary sticky" onClick={() => { haptic(); onStart() }}>{t(lang, 'start')}</button>
      </section>
    </main>
  )
}

const NO_STOPS: number[] = []
/** Time spent at a stop: the typical time of that kind of outlet (a coffee is quicker than a sit-down meal). */
const stayOf = (p: PlaceT) => details(p).stayMin
export const MODE_ICON: Record<Mode, typeof Footprints> = { metro: TrainFront, bus: Bus, taxi: CarTaxiFront, car: Car }
const STEP_ICON: Record<StepKind, typeof Footprints> = { transit: TrainFront, walk: Footprints, left: CornerUpLeft, right: CornerUpRight, lift: ArrowUpDown, security: ShieldCheck, stop: Sparkles, gate: Plane }

/** Step reached in each guidance (by its address), so switching tabs and coming back resumes where the traveller was. */
const navProgress = new Map<string, number>()
const clearProgress = (key: string) => navProgress.delete(key)

function Nav({ dir, lang, legs, steps, markers, title, progressKey, onArrived, onProgress, onBack }: { dir: string; lang: Lang; legs: Pt[][]; steps: Step[]; markers: Marker[]; title: string; progressKey: string; onArrived: () => void; onProgress?: (p: Omit<Progress, 'code'>) => void; onBack: () => void }) {
  const [i, setI] = useState(() => Math.min(navProgress.get(progressKey) ?? 0, Math.max(0, steps.length - 1)))
  useEffect(() => { navProgress.set(progressKey, i) }, [i, progressKey])
  const [frac, setFrac] = useState(0)
  const [playing, setPlaying] = useState(() => !navProgress.get(progressKey)) // resumed: wait for the traveller
  const step = steps[i]
  const target = along(step.path, frac)
  // Prev/Next: glide the dot (and the camera following it) to the new step instead of teleporting.
  const [hop, setHop] = useState<{ from: Pt; k: number } | null>(null)
  useEffect(() => {
    if (!hop || hop.k >= 1) return
    const t0 = performance.now() - hop.k * 360
    let raf = requestAnimationFrame(function tick(now) {
      const k = Math.min(1, (now - t0) / 360)
      setHop((h) => (h ? { ...h, k } : h))
      if (k < 1) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hop?.from])
  // Heading of the walker, for the direction cone on the dot (kept when standing still).
  const headingRef = useRef(0)
  const ahead = along(step.path, Math.min(1, frac + 0.04))
  if (Math.hypot(ahead.x - target.x, ahead.y - target.y) > 0.2) headingRef.current = Math.atan2(ahead.y - target.y, ahead.x - target.x)
  const e = hop ? easeInOut(hop.k) : 1
  const dot = hop && hop.k < 1 && hop.from.l === target.l ? { l: target.l, x: hop.from.x + (target.x - hop.from.x) * e, y: hop.from.y + (target.y - hop.from.y) * e } : target
  // Smooth simulation: advance the dot every animation frame (constant speed, ~9 m per demo second).
  const fracRef = useRef(0)
  fracRef.current = frac
  useEffect(() => {
    if (!playing) return
    const len = step.path.length > 1 ? step.path.reduce((a, q, k) => a + (k ? Math.hypot(q.x - step.path[k - 1].x, q.y - step.path[k - 1].y) : 0), 0) : 20
    const perSec = 9 / Math.max(len, 12)
    let raf = 0, pause = 0, last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now
      const nf = Math.min(1, fracRef.current + dt * perSec)
      fracRef.current = nf; setFrac(nf)
      if (nf < 1) { raf = requestAnimationFrame(tick); return }
      if (i < steps.length - 1) pause = window.setTimeout(() => { setI((x) => Math.min(x + 1, steps.length - 1)); setFrac(0) }, step.kind === 'walk' || step.kind === 'left' || step.kind === 'right' ? 300 : 1400)
      else setPlaying(false)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); clearTimeout(pause) }
  }, [playing, i, step, steps.length])
  const remainingM = steps.slice(i).reduce((a, s) => a + (s.kind === 'walk' || s.kind === 'left' || s.kind === 'right' ? s.path.reduce((b, q, k) => b + (k ? Math.hypot(q.x - s.path[k - 1].x, q.y - s.path[k - 1].y) : 0), 0) : 0), 0)
  // Remaining time: walking still ahead + time at the steps not done yet (the current one counts until it is left).
  const remainingMin = Math.ceil(remainingM / WALK / 60) + steps.slice(i).reduce((a, s) => a + (s.min ?? 0), 0)
  const leftHome = i > 0 || steps[0]?.kind !== 'transit', passedSecurity = steps.slice(0, i).some((s) => s.kind === 'security')
  useEffect(() => { onProgress?.({ i, n: steps.length, text: step.text, remainingMin, leftHome, passedSecurity, done: i === steps.length - 1 }) }, [i, remainingMin, step.text, steps.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = (d: number) => { haptic(); if (!reducedMotion()) setHop({ from: dot, k: 0 }); setI((x) => Math.max(0, Math.min(steps.length - 1, x + d))); setFrac(0) }
  const Icon = STEP_ICON[step.kind]
  const done = i === steps.length - 1
  // Extime Rewards mock-up: reaching the destination with guidance earns points (once per destination and day).
  useEffect(() => { if (done && steps.length > 1) { award('guide', `${title}:${new Date().toDateString()}`); onArrived() } }, [done, steps.length, title]) // eslint-disable-line react-hooks/exhaustive-deps
  // Voice guidance: reads each new step aloud (hands busy with luggage or kids, low vision).
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [voice, setVoiceState] = useState<boolean>(() => canSpeak && load('voice', false))
  const setVoice = (v: boolean) => { setVoiceState(v); save('voice', v); if (!v) window.speechSynthesis?.cancel() }
  useEffect(() => {
    if (!voice || !canSpeak) return
    const u = new SpeechSynthesisUtterance(step.text + (step.sub && !step.sub.startsWith('≈') ? '. ' + step.sub : ''))
    u.lang = lang === 'fr' ? 'fr-FR' : 'en-GB'
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u)
  }, [i, voice, lang, step, canSpeak])
  useEffect(() => () => window.speechSynthesis?.cancel(), [])
  return (
    <main className="nav screen" data-dir={dir}>
      <div className="mapwrap full">
        <MapView level={dot.l} routes={legs.map((path, k) => ({ path, active: k >= step.leg }))} markers={markers} dot={dot} heading={headingRef.current} follow />
        <div className="navtop">
          <button className="fab" onClick={onBack} aria-label={t(lang, 'back')}><ChevronLeft size={22} /></button>
          <div className="navpill"><b>{title}</b><span>{Math.ceil(remainingM / WALK / 60)} {t(lang, 'left')}</span></div>
          <div key={dot.l} className="navpill lvl tick">{t(lang, 'levelShort', { l: dot.l })}</div>
          {canSpeak && <button className={'fab' + (voice ? ' on' : '')} onClick={() => setVoice(!voice)} aria-pressed={voice} aria-label={t(lang, 'voice')}>{voice ? <Volume2 size={20} /> : <VolumeX size={20} />}</button>}
        </div>
      </div>
      <section className={'stepcard ' + step.kind + (done ? ' done' : '')} aria-live="polite">
        <div className="progress" aria-hidden><span style={{ width: `${((i + frac) / steps.length) * 100}%` }} /></div>
        {done && <div className="arrive-dog"><SullyLive sequence={['jump', 'idle']} size={100} /></div>}
        {!done && (playing ? <SullyRun size={44} className="step-dog" /> : <SullyDog mood="point" size={46} className="step-dog" />)}
        <div key={i} className="stepbody">
          <span className={'stepicon ' + step.kind}><Icon size={22} aria-hidden /></span>
          <div>
            <div className="stepn">{i + 1}/{steps.length}</div>
            <div className="steptext">{step.text}</div>
            {step.sub && <div className="stepsub">{step.sub}</div>}
          </div>
        </div>
        <div className="stepbtns">
          <button onClick={() => go(-1)} disabled={i === 0} aria-label={t(lang, 'prev')}><SkipBack size={18} /></button>
          <button className="play" onClick={() => setPlaying((x) => !x)}>{playing ? <Pause size={18} /> : <Play size={18} />} {playing ? t(lang, 'pause') : t(lang, 'simulate')}</button>
          <button onClick={() => go(1)} disabled={done} aria-label={t(lang, 'next')}><SkipForward size={18} /></button>
        </div>
      </section>
    </main>
  )
}
