// Choosing a stop on the way to the gate, the way a sat-nav offers a detour: the traveller picks the exact
// place (which café, which toilets) and sees what each one adds to the trip before choosing.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useScrollLock } from './scrollLock'
import { X } from 'lucide-react'
import { places, stopOptions, type Flight, type Lang, type Place, type PlanOpts, type StopKind, type StopOption } from './model'
import { details } from './details'
import { t } from './i18n'
import type { Pt } from './router'
import { haptic, placeLabel, placeWhere } from './ui'

const TITLE = { restaurant: 'pickRestaurant', toilet: 'pickToilet', info: 'pickInfo', shop: 'pickShop' } as const

/** Toilets and info desks have no name of their own: tell them apart by the nearest shop or café. */
function nearName(p: Place): string | undefined {
  let best: string | undefined, bd = 45
  for (const q of places) {
    if (q.l !== p.l || (q.kind !== 'shop' && q.kind !== 'restaurant')) continue
    const name = details(q).name; if (!name) continue
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d < bd) { bd = d; best = name }
  }
  return best
}

/** Options as shown: two outlets that read exactly the same (same brand, terminal, level, side) are one choice, the quicker. */
function rows(options: StopOption[], lang: Lang) {
  const seen = new Set<string>()
  return options.flatMap((o) => {
    const near = details(o.place).name ? undefined : nearName(o.place)
    const key = `${placeLabel(o.place, lang)}|${near}|${placeWhere(o.place, lang)}|${o.zone}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ o, near }]
  })
}

export function StopSheet({ lang, kind, start, flight, stops, opts, margin, onPick, onClose }: {
  lang: Lang; kind: StopKind; start: Pt; flight: Flight; /** Stops already chosen (pid). */ stops: number[]; opts: PlanOpts
  /** Minutes to spare on the current trip. */ margin: number; onPick: (pid: number) => void; onClose: () => void
}) {
  // Each option is a real trip recomputed with that stop: done just after the sheet opens, so it appears at once.
  const [options, setOptions] = useState<StopOption[] | null>(null)
  useEffect(() => {
    const id = setTimeout(() => setOptions(stopOptions(start, flight, stops, kind, opts)), 40)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Rendered at the top of the page: inside the trip screen it would slide under the tab bar.
  useScrollLock()
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label={t(lang, TITLE[kind])} onClick={onClose}>
      <section className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label={t(lang, 'close')}><X size={18} /></button>
        <h2 className="sheet-title">{t(lang, TITLE[kind])}</h2>
        <p className="hint">{t(lang, 'pickHint')}</p>
        {!options ? <p className="muted" aria-live="polite">{t(lang, 'pickWorking')}</p>
          : !options.length ? <p className="muted">{t(lang, 'pickNone')}</p>
          : (
            <ul className="places compact stopopts">
              {rows(options, lang).map(({ o, near }) => {
                const d = details(o.place), Icon = d.icon, left = margin - o.addMin
                return (
                  <li key={o.place.pid}><button onClick={() => { haptic(); onPick(o.place.pid) }}>
                    <span className={'kind ' + o.place.kind}><Icon size={16} aria-hidden /></span>
                    <span className="pl-main">
                      <b>{placeLabel(o.place, lang)}{near ? ` · ${t(lang, 'pickNear', { p: near })}` : ''}</b>
                      <span>{d.name ? d.subtitle[lang] + ' · ' : ''}{placeWhere(o.place, lang)}{o.zone === 'public' ? ` · ${t(lang, 'zoneBefore')}` : ''}</span>
                      <span>{o.detourMin > 0 ? t(lang, 'pickDetour', { n: o.detourMin }) : t(lang, 'pickNoDetour')} + {t(lang, 'stayMin', { n: o.stayMin })}</span>
                    </span>
                    <span className="stopadd">
                      <b>{t(lang, 'pickAdd', { n: o.addMin })}</b>
                      <small className={left >= 10 ? 'ok' : 'warn'}>{left >= 0 ? t(lang, 'pickLeft', { n: left }) : t(lang, 'pickShort', { n: -left })}</small>
                    </span>
                  </button></li>
                )
              })}
            </ul>
          )}
      </section>
    </div>,
    document.body,
  )
}
