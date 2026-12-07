// "You are here". Without indoor positioning, the traveller tells Sully where they are:
// a QR code scanned on the spot sets it, or they pick what they see around them ("I am in front of Paul").
import { useMemo, useState } from 'react'
import { ChevronRight, DoorOpen, LocateFixed, QrCode, Search, X } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { places, starts, type Lang, type Place, type Position } from './model'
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

export const positionLabel = (pos: Position, lang: Lang) => (pos.start ? pos.start.label[lang] : `${placeLabel(pos.place!, lang)} · ${placeWhere(pos.place!, lang)}`)
export const positionShort = (pos: Position, lang: Lang) => (pos.start ? pos.start.label[lang] : placeLabel(pos.place!, lang))

/** The "You are at" field: shows the current position, opens the picker. */
export function PositionField({ lang, pos, onPick, inline }: { lang: Lang; pos: Position; onPick: (id: string) => void; inline?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={'field' + (inline ? ' inline' : '')}>
        <span>{t(lang, 'from')}</span>
        <button type="button" className="posbtn" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <LocateFixed size={18} aria-hidden /><span>{positionLabel(pos, lang)}</span><ChevronRight size={18} aria-hidden />
        </button>
      </div>
      {open && <PositionSheet lang={lang} current={pos.id} onPick={(id) => { onPick(id); setOpen(false) }} onClose={() => setOpen(false)} />}
    </>
  )
}

function PositionSheet({ lang, current, onPick, onClose }: { lang: Lang; current: string; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const hits = useMemo(() => (q.trim() ? places.filter((p) => matchesPlace(p, q)).slice(0, 12) : []), [q])
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={t(lang, 'whereTitle')} onClick={onClose}>
      <section className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label={t(lang, 'close')}><X size={18} /></button>
        <h2 className="sheet-title">{t(lang, 'whereTitle')}</h2>
        <p className="hint">{t(lang, 'whereHint')}</p>
        <label className="inputicon big">
          <Search size={18} aria-hidden />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(lang, 'wherePh')} aria-label={t(lang, 'whereTitle')} enterKeyHint="search" />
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
          </>
        )}
      </section>
    </div>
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
