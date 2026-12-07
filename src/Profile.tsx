// "Who's travelling?": the profile question, as a grid of choices (onboarding, home card) and a sheet to change it.
import { useScrollLock } from './scrollLock'
import { Accessibility, Baby, Briefcase, HeartHandshake, Sparkles, UserRound, X, type LucideIcon } from 'lucide-react'
import { PROFILE_IDS, PROFILES, type ProfileId } from './profile'
import type { Lang } from './model'
import { t } from './i18n'
import { haptic } from './ui'

export const PROFILE_ICON: Record<ProfileId, LucideIcon> = { standard: UserRound, family: Baby, first: Sparkles, frequent: Briefcase, prm: Accessibility, senior: HeartHandshake }

export function ProfileChoices({ lang, value, onPick }: { lang: Lang; value: ProfileId | null; onPick: (id: ProfileId) => void }) {
  return (
    <div className="profiles" role="radiogroup" aria-label={t(lang, 'profileQ')}>
      {PROFILE_IDS.map((id) => {
        const p = PROFILES[id], Icon = PROFILE_ICON[id]
        return (
          <button key={id} role="radio" aria-checked={value === id} className={value === id ? 'on' : ''} onClick={() => { haptic(); onPick(id) }}>
            <Icon size={22} aria-hidden />
            <span><b>{p.label[lang]}</b><small>{p.desc[lang]}</small></span>
          </button>
        )
      })}
    </div>
  )
}

export function ProfileSheet({ lang, value, onPick, onClose }: { lang: Lang; value: ProfileId | null; onPick: (id: ProfileId) => void; onClose: () => void }) {
  useScrollLock()
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={t(lang, 'profileQ')} onClick={onClose}>
      <section className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label={t(lang, 'close')}><X size={18} /></button>
        <h2 className="sheet-title">{t(lang, 'profileQ')}</h2>
        <p className="hint">{t(lang, 'profileWhy')}</p>
        <ProfileChoices lang={lang} value={value} onPick={(id) => { onPick(id); onClose() }} />
      </section>
    </div>
  )
}
