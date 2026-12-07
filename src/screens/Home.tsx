import { useEffect, useMemo, useState } from 'react'
import { RunIn, SullyDog, SullySays } from '../Sully'
import { SullyLive, preloadClips } from '../SullyLive'
import { ArrowUpRight, Search } from 'lucide-react'
import { findFlight, gates, parseHm, suggestedFlights, type CustomFlight, type Flight, type Lang, type Plan, type Position } from '../model'
import { BOARD_BEFORE_MIN, SCHEDULE_DATE } from '../flights-data'
import { PROFILES, type ProfileId } from '../profile'
import { ProfileChoices, PROFILE_ICON } from '../Profile'
import { PositionField } from '../Position'
import { useNow } from '../clock'
import { milestones, phaseAt, type MyTrip } from '../assistant'
import { GateBanner, phaseText, progressText } from './MyFlight'
import type { Progress } from '../App'
import { t } from '../i18n'
import { VoiceButton, spokenFlight } from '../Voice'
import { KindBadge, CAT_KEY, haptic } from '../ui'
import type { PlaceKind } from '../model'

export const hhmm = (d: Date) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

interface Props {
  dir: string; lang: Lang; query: string; setQuery: (q: string) => void; err: boolean
  pos: Position; setStart: (s: string) => void; submit: (code?: string) => void; onCustom: (c: CustomFlight) => void
  current: Flight | null; boardAt: number | null; plan: Plan | null; trip: MyTrip | null; onAckGate: () => void; ideas: React.ReactNode; onContinue: () => void; onShortcut: (k: PlaceKind) => void
  /** Guidance in progress for this flight: the card follows it. */ progress?: Progress | null
  profile: ProfileId | null; onProfile: (id: ProfileId) => void; onProfileEdit: () => void; here: React.ReactNode; rewards: React.ReactNode
}

const inText = (lang: Lang, min: number) => t(lang, 'inMin', { n: min })

export default function Home({ dir, lang, query, setQuery, err, pos, setStart, submit, onCustom, current, boardAt, plan, trip, progress, onAckGate, ideas, onContinue, onShortcut, profile, onProfile, onProfileEdit, here, rewards }: Props) {
  useEffect(() => preloadClips(['arrive', 'wave', 'talk', 'idle']), [])
  const now = useNow(5000)
  const mins = boardAt ? Math.max(0, Math.round((boardAt - now) / 60000)) : 0
  const phase = boardAt && plan ? phaseAt(now, milestones(boardAt, plan)) : null
  // Real departures leaving in about 2, 3 and 4 hours; refreshed every minute, never a flight that has left.
  const minute = Math.floor(now / 60000)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const next = useMemo(() => suggestedFlights(now), [minute])
  const ProfIcon = profile ? PROFILE_ICON[profile] : null
  return (
    <main className="home screen" data-dir={dir}>
      {here}
      <GateBanner lang={lang} trip={trip} plan={plan} onSee={onContinue} onAck={onAckGate} />
      {current && boardAt ? (
        <button className={'hero' + (phase ? ' ' + phase : '')} aria-label={t(lang, 'continueGate')} onClick={() => { haptic(); onContinue() }}>
          <SullyDog mood={progress ? 'trot' : phase === 'hurry' || phase === 'boarding' ? 'alert' : phase === 'go' ? 'point' : 'proud'} size={50} className="hero-dog" />
          <span className="sign-top"><b translate="no">{current.code}</b><span>{current.custom ? t(lang, 'yourFlight') : current.city[lang]}</span><span className="sign-time">{hhmm(new Date(boardAt))}</span></span>
          <span className="sign-main">
            <span className="sign-gate"><small>{t(lang, 'gate')}</small><b>{current.gate}</b></span>
            <span className="sign-info"><b>{current.terminal}</b><span>{t(lang, 'boardsIn')} <b>{inText(lang, mins).replace(/^(dans|in) /, '')}</b></span></span>
            <ArrowUpRight className="sign-arrow" size={36} strokeWidth={2.5} aria-hidden />
          </span>
          {phase && plan && <span className={'hero-phase ' + phase}><span className="pulse" aria-hidden />{progress ? progressText(progress, lang, current, now) : phaseText(phase, lang, current, plan, boardAt)}</span>}
        </button>
      ) : (
        <section className="welcome">
          <RunIn duration={1400} runner={<SullyLive sequence={['run']} size={112} tap={[]} />}><SullySays text={t(lang, 'tagline')} dog={<SullyLive sequence={['arrive', 'wave', 'talk', 'idle']} size={130} />} /></RunIn>
        </section>
      )}

      {profile && ProfIcon ? (
        <button className="profline" onClick={onProfileEdit}>
          <ProfIcon size={18} aria-hidden />
          <span><b>{t(lang, 'profileFor', { p: PROFILES[profile].label[lang] })}</b><small>{PROFILES[profile].effect[lang]}</small></span>
          <em>{t(lang, 'change')}</em>
        </button>
      ) : (
        <section className="card profcard">
          <div><h3>{t(lang, 'profileQ')}</h3><p className="hint">{t(lang, 'profileWhy')}</p></div>
          <ProfileChoices lang={lang} value={profile} onPick={onProfile} />
        </section>
      )}

      {ideas}
      <section className="card search">
        <label className="field">
          <span>{t(lang, 'flightLabel')}</span>
          <span className="inputicon">
            <Search size={18} aria-hidden />
            <input value={query} placeholder={t(lang, 'flightPh')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} autoCapitalize="characters" enterKeyHint="go" name="flight" autoComplete="off" spellCheck={false} />
            <VoiceButton lang={lang} example={t(lang, 'voiceExFlight')} onText={(text, final) => { if (!final) return setQuery(text.toUpperCase()); const code = spokenFlight(text); setQuery(code); if (findFlight(code)) submit(code) }} />
          </span>
        </label>
        <PositionField lang={lang} pos={pos} onPick={setStart} />
        {err ? <ManualFlight lang={lang} code={query} onAdd={onCustom} /> : <button className="primary" onClick={() => { haptic(); submit() }}>{t(lang, 'go')}</button>}
      </section>

      <h2>{t(lang, 'needs')}</h2>
      <div className="shortcuts">
        {(['toilet', 'restaurant', 'shop', 'info'] as PlaceKind[]).map((k) => (
          <button key={k} onClick={() => onShortcut(k)}><KindBadge kind={k} size={22} /><span>{t(lang, CAT_KEY[k])}</span></button>
        ))}
      </div>

      {rewards}

      <h2>{t(lang, 'nextFlights')}</h2>
      <ul className="flights real">
        {next.map((f) => (
          <li key={f.code}><button onClick={() => submit(f.code)}>
            <b className="f-time">{f.revised ? <><s>{f.dep}</s> <span className="warn">{f.revised}</span></> : f.dep}</b>
            <span className="f-main"><b>{f.city[lang]}</b><small><span translate="no">{f.code}</span> · {f.airline}</small></span>
            <em>{f.terminal}<small>{inText(lang, Math.round(f.boardInMin) + BOARD_BEFORE_MIN)}</small></em>
          </button></li>
        ))}
      </ul>
      <p className="note">{next.some((f) => f.live) ? t(lang, 'flightsLive') : t(lang, 'flightsNote', { d: SCHEDULE_DATE[lang] })}</p>
      <p className="note">{t(lang, 'demoNote')}</p>
    </main>
  )
}

/** The flight is not in the programme: two things read on the boarding pass or the screens are enough. */
function ManualFlight({ lang, code, onAdd }: { lang: Lang; code: string; onAdd: (c: CustomFlight) => void }) {
  const [gate, setGate] = useState('')
  const [board, setBoard] = useState('')
  const [ns, setNs] = useState(false)
  const g = gate.toUpperCase().replace(/\s+/g, '')
  const gateOk = gates.some((x) => x.name === g), timeOk = parseHm(board) != null
  const names = useMemo(() => gates.map((x) => x.name!).sort(), [])
  return (
    <div className="manual" role="group" aria-label={t(lang, 'manualTitle')}>
      <p className="err" role="alert">{t(lang, 'manualTitle')}</p>
      <p className="hint">{t(lang, 'manualHint')}</p>
      <div className="manual-row">
        <label className="field"><span>{t(lang, 'gate')}</span>
          <input value={gate} onChange={(e) => setGate(e.target.value)} placeholder="B22" list="gate-list" autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-invalid={!!gate && !gateOk} />
          <datalist id="gate-list">{names.map((n) => <option key={n} value={n} />)}</datalist>
        </label>
        <label className="field"><span>{t(lang, 'boardingTime')}</span>
          <input value={board} onChange={(e) => setBoard(e.target.value)} placeholder="12:45" inputMode="numeric" autoComplete="off" aria-invalid={!!board && !timeOk} />
        </label>
      </div>
      {gate && !gateOk && <p className="hint warn">{t(lang, 'manualGateBad')}</p>}
      <label className="check"><input type="checkbox" checked={ns} onChange={(e) => setNs(e.target.checked)} /> <span>{t(lang, 'manualNs')}</span></label>
      <button className="primary" disabled={!gateOk || !timeOk || code.trim().length < 2} onClick={() => { haptic(); onAdd({ code: code.trim().toUpperCase(), gate: g, board, nonSchengen: ns }) }}>{t(lang, 'go')}</button>
    </div>
  )
}
