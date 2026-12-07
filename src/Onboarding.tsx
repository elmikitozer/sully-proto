import { useState } from 'react'
import { Navigation, Plane, Timer, type LucideIcon } from 'lucide-react'
import type { Lang } from './model'
import type { ProfileId } from './profile'
import { ProfileChoices } from './Profile'
import { t, type Key } from './i18n'
import { haptic } from './ui'

const SLIDES: { icon: LucideIcon; title: Key; body: Key; tone: string }[] = [
  { icon: Plane, title: 'onb1Title', body: 'onb1Body', tone: 'blue' },
  { icon: Timer, title: 'onb2Title', body: 'onb2Body', tone: 'amber' },
  { icon: Navigation, title: 'onb3Title', body: 'onb3Body', tone: 'green' },
]

/** Three slides, then the one question that personalises everything: who is travelling? */
export default function Onboarding({ lang, setLang, profile, onProfile, onDone }: { lang: Lang; setLang: (l: Lang) => void; profile: ProfileId | null; onProfile: (id: ProfileId) => void; onDone: () => void }) {
  const [i, setI] = useState(0)
  const ask = i === SLIDES.length
  const s = SLIDES[Math.min(i, SLIDES.length - 1)]
  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-label="Sully">
      <div className="onb-top">
        <span className="brand">Sully</span>
        <div className="lang">
          <button className={lang === 'fr' ? 'on' : ''} onClick={() => setLang('fr')}>FR</button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
        </div>
      </div>
      {ask ? (
        <div key="ask" className="onb-slide ask">
          <h1>{t(lang, 'profileQ')}</h1>
          <p>{t(lang, 'profileWhy')}</p>
          <ProfileChoices lang={lang} value={profile} onPick={onProfile} />
        </div>
      ) : (
        <div key={i} className="onb-slide">
          <div className={'onb-art ' + s.tone}><s.icon size={64} strokeWidth={1.6} aria-hidden /></div>
          <h1>{t(lang, s.title)}</h1>
          <p>{t(lang, s.body)}</p>
        </div>
      )}
      <div className="onb-dots" aria-hidden>{[...SLIDES, null].map((_, k) => <span key={k} className={k === i ? 'on' : ''} />)}</div>
      <div className="onb-actions">
        {!ask && <button className="ghost" onClick={() => setI(SLIDES.length)}>{t(lang, 'onbSkip')}</button>}
        <button className="primary" onClick={() => { haptic(); if (ask) onDone(); else setI(i + 1) }}>{t(lang, ask ? 'onbStart' : 'onbNext')}</button>
      </div>
    </div>
  )
}
