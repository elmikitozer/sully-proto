// "You are here". Without indoor positioning, the traveller tells Sully where they are:
// a QR code scanned on the spot sets it, or they pick what they see around them ("I am in front of Paul").
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useScrollLock } from './scrollLock'
import { Bus, Car, CarTaxiFront, ChevronRight, DoorOpen, House, LocateFixed, QrCode, Search, TrainFront, X } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { HOME_START, places, starts, type Lang, type Place, type Position } from './model'
import { MODES, estimateMin, geocode, kmTo, saveDeparture, savedDeparture, shortLabel, type Departure, type Mode } from './departure'
import { details } from './details'
import { t } from './i18n'
import { CAT_KEY, KindBadge, haptic, placeLabel, placeWhere } from './ui'
import { VoiceButton, spokenSearch } from './Voice'

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
/** Search in French and English: each word must start a word of the place ("porte 34", "gate 34", "orly 3"). */
export function matchesPlace(p: Place, q: string) {
  const words = norm(q).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const toks = norm(`${placeLabel(p, 'fr')} ${placeLabel(p, 'en')} ${placeWhere(p, 'fr')} ${placeWhere(p, 'en')} ${t('fr', CAT_KEY[p.kind])} ${t('en', CAT_KEY[p.kind])}`).split(/[\s·.()]+/)
  return words.every((w) => toks.some((tk) => tk.startsWith(w)))
}

const MODE_ICON: Record<Mode, typeof Bus> = { metro: TrainFront, bus: Bus, taxi: CarTaxiFront, car: Car }
export const positionLabel = (pos: Position, lang: Lang) => (pos.home ? `${shortLabel(pos.home)} · ${t(lang, ('m_' + pos.home.mode) as never)}` : pos.start ? pos.start.label[lang] : `${placeLabel(pos.place!, lang)} · ${placeWhere(pos.place!, lang)}`)
export const positionShort = (pos: Position, lang: Lang) => (pos.home ? shortLabel(pos.home) : pos.start ? pos.start.label[lang] : placeLabel(pos.place!, lang))

/** The "You are at" field: shows the current position, opens the picker. */
export function PositionField({ lang, pos, onPick, inline }: { lang: Lang; pos: Position; onPick: (id: string) => void; inline?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={'field' + (inline ? ' inline' : '')}>
        <span>{t(lang, 'from')}</span>
        <button type="button" className="posbtn" onClick={() => setOpen(true)} aria-haspopup="dialog">
          {pos.home ? <House size={18} aria-hidden /> : <LocateFixed size={18} aria-hidden />}<span>{positionLabel(pos, lang)}</span><ChevronRight size={18} aria-hidden />
        </button>
      </div>
      {open && <PositionSheet lang={lang} current={pos.id} onPick={(id) => { onPick(id); setOpen(false) }} onClose={() => setOpen(false)} />}
    </>
  )
}

// On a phone, opening the keyboard by itself hides half the sheet: the field gets focus only when tapped.
const touchScreen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
/** The part of the screen the keyboard leaves visible, so the sheet sits above the keyboard instead of under it. */
function useVisibleViewport() {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setBox(vv.height < window.innerHeight - 80 ? { top: vv.offsetTop, height: vv.height } : null)
    vv.addEventListener('resize', update); vv.addEventListener('scroll', update)
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update) }
  }, [])
  return box
}
/** Keyboard open + tap on a choice: the keyboard closing moves the page under the finger and the tap lands elsewhere.
 * Keeping the focus until the click, then closing the keyboard, makes every tap hit what was under the finger. */
const keepFocusOnButtons = (e: React.MouseEvent) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault() }
const closeKeyboard = (e: React.MouseEvent) => { if ((e.target as HTMLElement).closest('button')) (document.activeElement as HTMLElement | null)?.blur?.() }

function PositionSheet({ lang, current, onPick, onClose }: { lang: Lang; current: string; onPick: (id: string) => void; onClose: () => void }) {
  const box = useVisibleViewport()
  const [q, setQ] = useState('')
  const [home, setHome] = useState(current === HOME_START)
  const hits = useMemo(() => (q.trim() ? places.filter((p) => matchesPlace(p, q)).slice(0, 12) : []), [q])
  // Rendered at the top of the page: inside a screen it would slide under the tab bar.
  useScrollLock()
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label={t(lang, 'whereTitle')} style={box ? { top: box.top, height: box.height, bottom: 'auto' } : undefined}
      onClick={() => { const a = document.activeElement as HTMLElement | null; if (a?.tagName === 'INPUT') a.blur(); else onClose() /* first tap outside only closes the keyboard */ }}>
      <section className="modal-sheet" onMouseDown={keepFocusOnButtons} onClick={(e) => { e.stopPropagation(); closeKeyboard(e) }}>
        <button className="modal-x" onClick={onClose} aria-label={t(lang, 'close')}><X size={18} /></button>
        {home ? <HomeForm lang={lang} onDone={() => onPick(HOME_START)} onAirport={() => setHome(false)} /> : <>
        <h2 className="sheet-title">{t(lang, 'whereTitle')}</h2>
        <p className="hint">{t(lang, 'whereHint')}</p>
        <label className="inputicon big">
          <Search size={18} aria-hidden />
          <input autoFocus={!touchScreen()} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(lang, 'wherePh')} aria-label={t(lang, 'whereTitle')} enterKeyHint="search" />
          <VoiceButton lang={lang} example={t(lang, 'voiceExHere')} onText={(text, final) => { if (!final) return setQ(text); const r = spokenSearch(text, matchesPlace); setQ(r.q || (r.cat ? t(lang, CAT_KEY[r.cat]) : text)) }} />
        </label>
        {q.trim() ? (
          hits.length ? (
            <ul className="places compact">
              {hits.map((p) => (
                <li key={p.pid}><button onClick={() => { haptic(); onPick('p' + p.pid) }}>
                  <KindBadge kind={p.kind} size={16} icon={details(p).icon} />
                  <span className="pl-main"><b>{placeLabel(p, lang)}</b><span>{placeWhere(p, lang)}</span></span>
                </button></li>
              ))}
            </ul>
          ) : <p className="muted">{t(lang, 'noResults')}</p>
        ) : (
          <>
            <h3 className="sub-h">{t(lang, 'whereEntrances')}</h3>
            <ul className="places compact">
              {starts.map((s) => (
                <li key={s.id} className={s.id === current ? 'cur' : ''}><button onClick={() => { haptic(); onPick(s.id) }}>
                  <span className="kind transport"><DoorOpen size={16} aria-hidden /></span>
                  <span className="pl-main"><b>{s.label[lang]}</b></span>
                </button></li>
              ))}
            </ul>
            <p className="hint qr-hint"><QrCode size={14} aria-hidden /> {t(lang, 'whereQr')}</p>
            <h3 className="sub-h">{t(lang, 'homeSection')}</h3>
            <ul className="places compact">
              <li className={current === HOME_START ? 'cur' : ''}><button onClick={() => { haptic(); setHome(true) }}>
                <span className="kind transport"><House size={16} aria-hidden /></span>
                <span className="pl-main"><b>{t(lang, 'homeBtn')}</b><span>{t(lang, 'homeBtnSub')}</span></span>
                <ChevronRight size={18} className="chev" aria-hidden />
              </button></li>
            </ul>
          </>
        )}
        </>}
      </section>
    </div>,
    document.body,
  )
}

/** The QR code to stick at a place: scanning it opens Sully already positioned there. No download, no camera permission. */
export function HereQr({ lang, place }: { lang: Lang; place: Place }) {
  const [open, setOpen] = useState(false)
  const url = `${window.location.origin}/?from=p${place.pid}`
  const svg = useMemo(() => {
    if (!open) return ''
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make()
    return qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true })
  }, [open, url])
  return (
    <div className="hereqr">
      <button className="ghost left" onClick={() => setOpen((o) => !o)} aria-expanded={open}><QrCode size={16} aria-hidden /> {t(lang, 'qrBtn')}</button>
      {open && (
        <div className="hereqr-body">
          <div className="qr" role="img" aria-label={t(lang, 'qrBtn')} dangerouslySetInnerHTML={{ __html: svg }} />
          <div><b>{t(lang, 'qrTitle')}</b><p className="hint">{t(lang, 'qrBody', { p: placeLabel(place, lang) })}</p><code>{url.replace(/^https?:\/\//, '')}</code></div>
        </div>
      )}
    </div>
  )
}

/** Leaving from an address: find it in the national address base, then choose how to get to Orly (each way shows its time). */
function HomeForm({ lang, onDone, onAirport }: { lang: Lang; onDone: () => void; onAirport: () => void }) {
  const saved = savedDeparture()
  const [addr, setAddr] = useState<Omit<Departure, 'mode'> | undefined>(saved)
  const [mode, setMode] = useState<Mode>(saved?.mode ?? 'metro')
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Omit<Departure, 'mode'>[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(!saved)
  useEffect(() => {
    if (q.trim().length < 4) { setRes(null); return }
    let live = true
    const id = setTimeout(() => { setBusy(true); geocode(q).then((r) => { if (live) { setRes(r); setBusy(false) } }) }, 300)
    return () => { live = false; clearTimeout(id) }
  }, [q])
  const editing = !addr || edit
  return (
    <>
      <h2 className="sheet-title">{t(lang, 'homeBtn')}</h2>
      {editing ? <>
        <label className="inputicon big">
          <Search size={18} aria-hidden />
          <input autoFocus={!touchScreen()} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(lang, 'homePh')} aria-label={t(lang, 'homePh')} enterKeyHint="search" autoComplete="street-address" />
        </label>
        {busy && !res && <p className="muted">{t(lang, 'homeSearching')}</p>}
        {res && !res.length && <p className="muted">{t(lang, 'homeNone')}</p>}
        {res && res.length > 0 && (
          <ul className="places compact">
            {res.map((r) => (
              <li key={r.label}><button onClick={() => { haptic(); setAddr(r); setQ(''); setRes(null); setEdit(false) }}>
                <span className="kind transport"><House size={16} aria-hidden /></span>
                <span className="pl-main"><b>{r.label}</b></span>
              </button></li>
            ))}
          </ul>
        )}
      </> : addr && <>
        <div className="homeaddr"><House size={18} aria-hidden /><b>{addr.label}</b><button className="ghost" onClick={() => setEdit(true)}>{t(lang, 'homeChange')}</button></div>
        <h3 className="sub-h">{t(lang, 'homeHow')}</h3>
        <div className="modes" role="radiogroup" aria-label={t(lang, 'homeHow')}>
          {MODES.map((m) => { const Icon = MODE_ICON[m]; return (
            <button key={m} role="radio" aria-checked={m === mode} className={m === mode ? 'on' : ''} onClick={() => { haptic(); setMode(m) }}>
              <Icon size={20} aria-hidden /><span>{t(lang, ('m_' + m) as never)}</span><b>≈ {estimateMin(kmTo(addr.lat, addr.lon), m)} min</b>
            </button>
          ) })}
        </div>
        <p className="hint">{t(lang, 'homeEst')}</p>
        <button className="primary" onClick={() => { haptic(); saveDeparture({ ...addr, mode }); onDone() }}>{t(lang, 'homeGo')}</button>
      </>}
      <button className="ghost left" onClick={onAirport}><DoorOpen size={16} aria-hidden /> {t(lang, 'homeAtAirport')}</button>
    </>
  )
}
