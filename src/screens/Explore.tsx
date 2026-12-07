import { useEffect, useMemo, useState } from 'react'
import { BadgePercent, ChevronRight, List, LocateFixed, Map as MapIcon, Search, X } from 'lucide-react'
import PlaceInfo from '../PlaceInfo'
import { details } from '../details'
import MapView from '../MapView'
import { PLACE_KINDS, places, walkTimes, type Lang, type Place, type PlaceKind, type Position } from '../model'
import { PositionField, matchesPlace, positionLabel } from '../Position'
import { LEVELS } from '../router'
import { t } from '../i18n'
import { CAT_KEY, KindBadge, haptic, placeLabel, placeWhere } from '../ui'
import { VoiceButton, spokenSearch } from '../Voice'

const NO_ROUTES: never[] = []
// Opening view: level 1, main concourse between Orly 3 and Orly 4 (where most places are).
const HOME_VIEW = { l: 1, x: -60, y: -80 }

interface Props {
  dir: string; lang: Lang; cat?: PlaceKind; setCat: (c?: PlaceKind) => void; list: boolean; setList: (l: boolean) => void
  pos: Position; setStart: (s: string) => void; onPlace: (pid: number) => void
}

export default function Explore(props: Props) {
  const { dir, lang, cat, setCat, list, setList } = props
  const [q, setQ] = useState('')
  const from = props.pos
  const times = useMemo(() => walkTimes(from.pt, from.zone), [from.id, from.pt.x, from.pt.y]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => places.filter((p) => (!cat || p.kind === cat) && times.has(p.pid) && matchesPlace(p, q)), [cat, times, q]) // eslint-disable-line react-hooks/exhaustive-deps

  // Voice search: what is heard shows live in the field, then becomes a place name or a category ("j'ai faim" → food).
  const [spoken, setSpoken] = useState(0)
  const mic = <VoiceButton lang={lang} example={t(lang, 'voiceExPlace')} onText={(text, final) => {
    if (!final) return setQ(text)
    const r = spokenSearch(text, matchesPlace)
    setQ(r.q); setCat(r.cat); setSpoken((n) => n + 1)
  }} />
  const chips = (
    <div className="chips scroll">
      <button className={!cat ? 'on' : ''} onClick={() => setCat(undefined)}>{t(lang, 'all')}</button>
      {PLACE_KINDS.map((k) => <button key={k} className={(cat === k ? 'on ' : '') + 'k-' + k} onClick={() => setCat(cat === k ? undefined : k)}><KindBadge kind={k} size={14} />{t(lang, CAT_KEY[k])}</button>)}
    </div>
  )
  const toggle = (
    <div className="viewtoggle" role="tablist">
      <button role="tab" aria-selected={!list} className={!list ? 'on' : ''} onClick={() => setList(false)}><MapIcon size={16} aria-hidden /> {t(lang, 'viewMap')}</button>
      <button role="tab" aria-selected={list} className={list ? 'on' : ''} onClick={() => setList(true)}><List size={16} aria-hidden /> {t(lang, 'viewList')}</button>
    </div>
  )

  if (!list) return <ExploreMap {...props} q={q} setQ={setQ} mic={mic} spoken={spoken} shown={shown} times={times} chips={chips} toggle={toggle} fromLabel={positionLabel(from, lang)} fromPt={from.pt} />

  const sorted = [...shown].sort((a, b) => times.get(a.pid)! - times.get(b.pid)!)
  // Business model rule: sponsored results only in a category search (never for gates), max 2, always labelled.
  const sponsored = cat && cat !== 'gate' && cat !== 'security' ? sorted.filter((p) => details(p).offer).slice(0, 2) : []
  const rows = [...sponsored.map((p) => ({ p, ad: true })), ...sorted.filter((p) => !sponsored.includes(p)).map((p) => ({ p, ad: false }))]
  return (
    <main className="explore screen" data-dir={dir}>
      <div className="explore-head"><h1 className="title">{t(lang, 'exploreTitle')}</h1>{toggle}</div>
      <label className="inputicon big">
        <Search size={18} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(lang, 'explorePh')} aria-label={t(lang, 'exploreTitle')} enterKeyHint="search" />
        {q && <button className="clear" onClick={() => setQ('')} aria-label="clear"><X size={16} /></button>}
        {mic}
      </label>
      {chips}
      <PositionField lang={lang} pos={from} onPick={props.setStart} inline />
      <p className="hint">{sorted.length ? t(lang, 'results', { n: sorted.length }) : t(lang, 'noResults')}</p>
      <ul className="places">
        {rows.slice(0, 60).map(({ p, ad }) => (
          <li key={p.pid + (ad ? 'ad' : '')} className={ad ? 'ad' : ''}>
            <button onClick={() => props.onPlace(p.pid)}>
              <KindBadge kind={p.kind} icon={details(p).icon} />
              <span className="pl-main"><b>{placeLabel(p, lang)}</b><span>{ad ? <><em className="sponsored">{t(lang, 'sponsored')}</em> {details(p).offer!.text[lang]}</> : <>{details(p).name ? details(p).subtitle[lang] + ' · ' : ''}{placeWhere(p, lang)}{details(p).offer ? <BadgePercent size={13} className="offer-ico" aria-label={t(lang, 'offer')} /> : null}</>}</span></span>
              <span className="pl-min">{times.get(p.pid)}<small> min</small></span>
              <ChevronRight size={18} className="chev" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}

/** Free map: every place as a pin, level switcher, search, tap a pin for its card. No route until you ask. */
function ExploreMap({ dir, lang, q, setQ, mic, spoken, shown, times, chips, toggle, fromLabel, fromPt, onPlace }: Props & {
  q: string; setQ: (q: string) => void; mic: React.ReactNode; /** Counts voice searches: each one opens the suggestions. */ spoken: number; shown: Place[]; times: Map<number, number>; chips: React.ReactNode; toggle: React.ReactNode; fromLabel: string; fromPt: Place | { l: number; x: number; y: number }
}) {
  const [level, setLevel] = useState(1)
  const [sel, setSel] = useState<number | undefined>()
  const [focus, setFocus] = useState<{ p: { l: number; x: number; y: number }; key: number; w?: number; lift?: number } | null>(() => ({ p: HOME_VIEW, key: 0, w: 420 }))
  const [searching, setSearching] = useState(false)
  useEffect(() => { if (spoken) setSearching(true) }, [spoken])
  const selected = sel != null ? places.find((p) => p.pid === sel) : undefined
  const onLevel = shown.filter((p) => p.l === level).length
  const pick = (p: Place) => { haptic(); setSel(p.pid); setLevel(p.l); setFocus({ p, key: Date.now(), w: 200, lift: 0.08 }); setSearching(false) }
  const suggestions = q ? [...shown].sort((a, b) => times.get(a.pid)! - times.get(b.pid)!).slice(0, 6) : []
  return (
    <main className="explore screen mapmode" data-dir={dir}>
      <div className="xmap">
        <MapView level={level} routes={NO_ROUTES} markers={fromPt.l === level ? [{ p: fromPt, kind: 'start' }] : []} showPois={false} focus={focus}
          browse={{ places: shown, selected: sel, label: (p) => placeLabel(p, lang), onSelect: (pid) => { setSel(pid); setSearching(false); const p = pid != null && places.find((x) => x.pid === pid); if (p) setFocus({ p, key: Date.now(), w: 10000, lift: 0.08 }) } }} />
        <div className="xtop">
          <label className="inputicon big floating">
            <Search size={18} aria-hidden />
            <input value={q} onFocus={() => setSearching(true)} onChange={(e) => { setQ(e.target.value); setSearching(true) }} placeholder={t(lang, 'searchMap')} aria-label={t(lang, 'searchMap')} enterKeyHint="search"
              onKeyDown={(e) => { if (e.key === 'Enter' && suggestions[0]) pick(suggestions[0]) }} />
            {q && <button className="clear" onClick={() => { setQ(''); setSearching(false) }} aria-label="clear"><X size={16} /></button>}
            {mic}
          </label>
          {searching && suggestions.length > 0 && (
            <ul className="suggest">
              {suggestions.map((p) => (
                <li key={p.pid}><button onClick={() => pick(p)}>
                  <KindBadge kind={p.kind} size={16} icon={details(p).icon} />
                  <span className="pl-main"><b>{placeLabel(p, lang)}</b><span>{placeWhere(p, lang)}</span></span>
                  <span className="pl-min">{times.get(p.pid)}<small> min</small></span>
                </button></li>
              ))}
            </ul>
          )}
          {chips}
        </div>
        <div className="xside">
          {toggle}
        </div>
        <div className="xlevels" role="tablist" aria-label={t(lang, 'level')}>
          {[...LEVELS].reverse().map((l) => (
            <button key={l} role="tab" aria-selected={l === level} className={l === level ? 'on' : ''} onClick={() => { setLevel(l); setSel(undefined) }}>{l}</button>
          ))}
        </div>
        <button className="fab xlocate" aria-label={fromLabel} onClick={() => { setLevel(fromPt.l); setFocus({ p: fromPt, key: Date.now(), w: 260 }) }}><LocateFixed size={20} /></button>
        <div className="xlevelname">{t(lang, 'levelName', { l: level })} · {t(lang, 'placesHere', { n: onLevel })}</div>
        {selected && (
          <section key={selected.pid} className="xcard">
            <button className="xcard-x" onClick={() => setSel(undefined)} aria-label={t(lang, 'gotIt')}><X size={18} /></button>
            <PlaceInfo place={selected} lang={lang} walkMin={times.get(selected.pid)} fromLabel={fromLabel} onGo={() => onPlace(selected.pid)} compact />
          </section>
        )}
      </div>
    </main>
  )
}
