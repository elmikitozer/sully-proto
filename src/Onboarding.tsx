import { useState } from 'react'
import { Lockup, SullySays, Wordmark, type Mood } from './Sully'
import { SullyLive } from './SullyLive'
import type { Lang } from './model'
import type { ProfileId } from './profile'
import { ProfileChoices } from './Profile'
import { t, type Key } from './i18n'
import { haptic } from './ui'

// Sully introduces himself (the whole logo), then thinks about your time, then trots to the gate.
const SLIDES: { mood: Mood | 'logo'; title: Key; body: Key }[] = [
  { mood: 'logo', title: 'onb1Title', body: 'onb1Body' },
  { mood: 'think', title: 'onb2Title', body: 'onb2Body' },
  { mood: 'trot', title: 'onb3Title', body: 'onb3Body' },
]

/** Three slides, then the one question that personalises everything: who is travelling? */
export default function Onboarding({ lang, setLang, profile, onProfile, onDone }: { lang: Lang; setLang: (l: Lang) => void; profile: ProfileId | null; onProfile: (id: ProfileId) => void; onDone: () => void }) {
  const [i, setI] = useState(0)
  const ask = i === SLIDES.length
  const s = SLIDES[Math.min(i, SLIDES.length - 1)]
  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-label="Sully">
      <div className="onb-top">
        <span className="brand"><Wordmark height={30} /></span>
        <div className="lang">
          <button className={lang === 'fr' ? 'on' : ''} onClick={() => setLang('fr')}>FR</button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
        </div>
      </div>
      {ask ? (
        <div key="ask" className="onb-slide ask">
          <SullySays text={t(lang, 'profileQ')} dog={<SullyLive sequence={['talk', 'idle']} size={130} />} />
          <p>{t(lang, 'profileWhy')}</p>
          <ProfileChoices lang={lang} value={profile} onPick={onProfile} />
        </div>
      ) : (
        <div key={i} className="onb-slide">
          <div className="onb-art">{s.mood === 'logo' ? <Lockup size={210} /> : s.mood === 'trot' ? <div className="run-across"><SullyLive sequence={['run']} size={130} tap={[]} /></div> : <SullyLive sequence={['idle']} size={170} />}</div>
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
