import { useState } from 'react'
import { SullyLive } from '../SullyLive'
import { Bell, BellRing, Check, Clock, FastForward, Navigation, PlaneTakeoff, RotateCcw, Shuffle, Trash2, TriangleAlert } from 'lucide-react'
import { isGate, type Flight, type Lang, type Plan } from '../model'
import { t } from '../i18n'
import { haptic } from '../ui'
import { hhmm } from './Home'
import { advanceClock, useNow } from '../clock'
import { milestones, phaseAt, useApiStatus, type MyTrip, type Phase } from '../assistant'
import type { Progress } from '../App'

/** What the assistant says while the traveller is being guided: where they are, and when they will reach the gate. */
export function progressText(p: Progress, lang: Lang, f: Flight, now: number) {
  if (p.done) return t(lang, 'progAtGate', { g: f.gate })
  return t(lang, 'progEnRoute', { s: p.i + 1, n: p.n, a: hhmm(new Date(now + p.remainingMin * 60000)) })
}

export function phaseText(phase: Phase, lang: Lang, f: Flight, plan: Plan, boardAt: number) {
  const m = milestones(boardAt, plan)
  switch (phase) {
    case 'relax': return t(lang, plan.home ? 'phaseRelaxHome' : plan.airside ? 'phaseRelaxAir' : 'phaseRelax', { t: hhmm(new Date(m.leaveAt)) })
    case 'go': return t(lang, plan.home ? 'phaseGoHome' : plan.airside ? 'phaseGoAir' : 'phaseGo')
    case 'hurry': return t(lang, 'phaseHurry', { g: f.gate })
    case 'boarding': return t(lang, 'phaseBoarding', { g: f.gate })
    default: return t(lang, 'phaseClosed')
  }
}

export function GateBanner({ lang, trip, plan, onSee, onAck }: { lang: Lang; trip: MyTrip | null; plan: Plan | null; onSee?: () => void; onAck: () => void }) {
  if (!trip?.prevGate || !trip.gate || !plan) return null
  return (
    <section className="banner warn" role="alert">
      <TriangleAlert size={20} aria-hidden />
      <div>
        <b>{t(lang, 'gateChanged', { a: trip.prevGate, b: trip.gate })}</b>
        <span>{t(lang, 'gateChangedBody', { n: plan.totalMin })}</span>
        <div className="banner-actions">
          {onSee && <button onClick={onSee}>{t(lang, 'seeRoute')}</button>}
          <button onClick={onAck}>{t(lang, 'gotIt')}</button>
        </div>
      </div>
    </section>
  )
}

interface Props {
  dir: string; lang: Lang; flight: Flight | null; plan: Plan | null; boardAt: number | null; trip: MyTrip | null
  /** Guidance in progress for this flight: the assistant follows it. */ progress?: Progress | null; onDelete: () => void
  onGuide: () => void; onAdd: () => void; onGateChange: () => void; onSetGate: (g: string) => void; onAckGate: () => void; onReset: () => void; ideas: React.ReactNode; rewards?: React.ReactNode
}

export default function MyFlight({ dir, lang, flight, plan, boardAt, trip, progress: pr, onDelete, onGuide, onAdd, onGateChange, onSetGate, onAckGate, onReset, ideas, rewards }: Props) {
  const [gateIn, setGateIn] = useState('')
  const gateTyped = gateIn.toUpperCase().replace(/\s+/g, '')
  const now = useNow(1000)
  const apiAt = useApiStatus()
  const [perm, setPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'denied'))
  if (!flight || !boardAt) return (
    <main className="myflight screen empty" data-dir={dir}>
      <div className="empty-art"><SullyLive sequence={['sleep', 'sleeping']} size={150} tap={[]} /></div>
      <h1>{t(lang, 'noFlightTitle')}</h1>
      <p className="muted">{t(lang, 'noFlightBody')}</p>
      <button className="primary" onClick={onAdd}>{t(lang, 'addFlight')}</button>
      {rewards}
    </main>
  )
  const left = Math.max(0, boardAt - now)
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000)
  const ms = plan ? milestones(boardAt, plan) : null
  const phase = ms ? phaseAt(now, ms) : null
  // While guided, the remaining time comes from where the traveller is, not from the whole trip.
  const toGate = pr ? pr.remainingMin : plan?.totalMin ?? 0
  const margin = plan ? Math.round(left / 60000) - toGate : null
  const askNotif = async () => { try { setPerm(await Notification.requestPermission()) } catch { setPerm('denied') } }
  const eta = now + toGate * 60000
  // Guided: milestones are ticked as the traveller passes them; the gate time becomes an estimated arrival.
  const guided = pr && ms && plan ? [
    ...(plan.home ? [{ label: t(lang, pr.leftHome ? 'msLeftHome' : 'msLeaveHome'), right: pr.leftHome ? '' : hhmm(new Date(ms.leaveAt)), state: pr.leftHome ? 'done' : 'next' }] : []),
    ...(!plan.airside ? [{ label: t(lang, pr.passedSecurity ? 'msSecurityDone' : 'msSecurity'), right: '', state: pr.passedSecurity ? 'done' : pr.leftHome ? 'next' : '' }] : []),
    { label: t(lang, pr.done ? 'msAtGate' : 'msGateEta'), right: pr.done ? '' : hhmm(new Date(eta)), state: pr.done ? 'done' : pr.passedSecurity || plan.airside ? 'next' : '' },
    { label: t(lang, 'msBoard'), right: hhmm(new Date(ms.boardAt)), state: pr.done ? 'next' : '' },
  ] : null
  const steps = ms ? [
    { at: ms.leaveAt, label: t(lang, plan?.home ? 'msLeaveHome' : plan?.airside ? 'msLeaveAir' : 'msLeave') },
    { at: ms.gateBy, label: t(lang, 'msGate') },
    { at: ms.boardAt, label: t(lang, 'msBoard') },
  ] : []
  return (
    <main className="myflight screen" data-dir={dir}>
      <h1 className="title">{t(lang, 'tabFlight')}</h1>
      <GateBanner lang={lang} trip={trip} plan={plan} onSee={onGuide} onAck={onAckGate} />
      <article className="pass">
        <header className="pass-top">
          <span>{flight.airline || t(lang, 'yourFlight')}</span><b>{flight.code}</b>
        </header>
        <div className="pass-route">
          <div><b>ORY</b><span>Paris-Orly</span></div>
          <PlaneTakeoff size={26} aria-hidden />
          <div className="r"><b>{flight.iata || '···'}</b><span>{flight.custom ? '' : flight.city[lang]}</span></div>
        </div>
        <div className="pass-grid">
          <div><span>{t(lang, 'terminal')}</span><b>{flight.terminal.replace('Orly ', '')}</b></div>
          <div><span>{t(lang, 'gate')}</span><b key={flight.gate} className={trip?.prevGate ? 'tick changed' : ''}>{flight.gate}</b></div>
          <div><span>{t(lang, 'boardingTime')}</span><b>{hhmm(new Date(boardAt))}</b></div>
        </div>
        <div className="pass-tear" aria-hidden />
        <div className="pass-count">
          <span>{t(lang, 'boardsIn')}</span><b className="mono">{mm >= 60
            ? <>{Math.floor(mm / 60)}<small> {t(lang, 'hShort')} </small>{String(mm % 60).padStart(2, '0')}<small> {t(lang, 'minShort')}</small></>
            : <>{mm}<small> {t(lang, 'minShort')} </small>{String(ss).padStart(2, '0')}<small> s</small></>}</b>
        </div>
      </article>

      {plan && phase && ms && (
        <section className={'card assistant ' + phase}>
          <div className="assistant-head"><span className="pulse" aria-hidden /><b>{t(lang, 'assistant')}</b><SullyLive sequence={['wink', 'idle']} size={58} tap={['jump', 'wink']} className="assistant-dog" /></div>
          <p className="assistant-now">{pr ? progressText(pr, lang, flight, now) : phaseText(phase, lang, flight, plan, boardAt)}</p>
          {pr && !pr.done && <p className="assistant-step">{t(lang, 'progNow', { s: pr.text })}</p>}
          <ol className="milestones">
            {guided ? guided.map((s, i) => <li key={i} className={s.state}><span className="ms-dot" /><span>{s.label}</span><b>{s.state === 'done' ? <Check size={16} aria-label="✓" /> : s.right}</b></li>) : steps.map((s, i) => {
              const done = now >= s.at, next = !done && (i === 0 || now >= steps[i - 1].at)
              return <li key={i} className={done ? 'done' : next ? 'next' : ''}><span className="ms-dot" /><span>{s.label}</span><b>{hhmm(new Date(s.at))}</b></li>
            })}
          </ol>
          <ul className="summary">
            {!plan.airside && !pr?.passedSecurity && <li><span>{t(lang, 'bestSecurity')}</span><b>{plan.security.name} · {plan.waitMin} min{plan.lane ? ` · ${t(lang, plan.lane === 'priority' ? 'lanePriority' : 'laneAssisted')}` : ''}</b></li>}
            <li><span>{t(lang, pr ? 'timeLeftToGate' : 'timeToGate')}</span><b>{toGate} min</b></li>
          </ul>
          {margin != null && <p className={(margin >= 10 ? 'ok' : 'warn') + ' marginline'}>{margin >= 0 ? t(lang, 'margin', { n: margin }) : t(lang, 'late', { n: -margin })}</p>}
          {perm !== 'granted'
            ? perm !== 'denied' && <button className="ghost left" onClick={askNotif}><Bell size={16} aria-hidden /> {t(lang, 'notifOn')}</button>
            : <span className="muted small"><BellRing size={14} aria-hidden /> {t(lang, 'notifDone')}</span>}
        </section>
      )}
      {flight.live ? <p className="hint"><BellRing size={14} aria-hidden /> {t(lang, flight.gateSim ? 'gateSimLive' : 'gateLive')}</p> : <section className="card gateedit">
        <p className="hint">{t(lang, flight.gateSim && !trip?.gate ? 'gateSimNote' : 'gateCheck')}</p>
        <form className="gateedit-row" onSubmit={(e) => { e.preventDefault(); if (isGate(gateTyped)) { onSetGate(gateTyped); setGateIn('') } }}>
          <input value={gateIn} onChange={(e) => setGateIn(e.target.value)} placeholder={t(lang, 'gateTypePh')} aria-label={t(lang, 'gateTypePh')} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
          <button type="submit" disabled={!isGate(gateTyped) || gateTyped === flight.gate}>{t(lang, 'gateUpdate')}</button>
        </form>
        {gateIn && !isGate(gateTyped) && <p className="hint warn">{t(lang, 'manualGateBad')}</p>}
      </section>}
      <button className="primary" onClick={() => { haptic(); onGuide() }}><Navigation size={18} aria-hidden /> {t(lang, 'seeRoute')}</button>
      {ideas}
      {rewards}

      <section className="card demotools">
        <h3>{t(lang, 'demoTools')}</h3>
        <p className="hint">{t(lang, 'demoToolsHint')}</p>
        <div className="demobtns">
          <button onClick={() => advanceClock(15)}><FastForward size={16} aria-hidden /> {t(lang, 'plus15')}</button>
          <button onClick={onGateChange}><Shuffle size={16} aria-hidden /> {t(lang, 'simGate')}</button>
          <button onClick={onReset}><RotateCcw size={16} aria-hidden /> {t(lang, 'resetDemo')}</button>
          <button onClick={() => { haptic(); onDelete() }}><Trash2 size={16} aria-hidden /> {t(lang, 'deleteFlight')}</button>
        </div>
        {apiAt && <p className="hint"><Clock size={12} aria-hidden /> {t(lang, apiAt.live ? 'liveOn' : 'live', { t: hhmm(new Date(apiAt.at)) })}</p>}
      </section>
      <button className="ghost" onClick={onAdd}>{t(lang, 'changeFlight')}</button>
    </main>
  )
}
