// Extime Rewards mock-up: the points card and the "+50 points" toast.
import { useEffect, useState } from 'react'
import { Check, Gift, Navigation, QrCode, RotateCcw, Star, Tag, UserRound, type LucideIcon } from 'lucide-react'
import { REWARD_POINTS, VOUCHER_AT, resetRewards, rewardCount, useRewards, type RewardEvent } from './rewards'
import type { Lang } from './model'
import { t, type Key } from './i18n'

const WAYS: { e: RewardEvent; icon: LucideIcon; label: Key }[] = [
  { e: 'guide', icon: Navigation, label: 'rwGuide' },
  { e: 'offer', icon: Tag, label: 'rwOffer' },
  { e: 'qr', icon: QrCode, label: 'rwQr' },
  { e: 'profile', icon: UserRound, label: 'rwProfile' },
]

export function RewardsCard({ lang, compact }: { lang: Lang; compact?: boolean }) {
  const { total } = useRewards()
  const toGo = Math.max(0, VOUCHER_AT - (total % VOUCHER_AT))
  const vouchers = Math.floor(total / VOUCHER_AT)
  const pct = Math.round(((total % VOUCHER_AT) / VOUCHER_AT) * 100)
  return (
    <section className={'card rewards' + (compact ? ' compact' : '')}>
      <div className="rw-head">
        <span className="rw-ico"><Star size={20} aria-hidden /></span>
        <div><b>{t(lang, 'rwTitle')}</b><small>{t(lang, 'rwMock')}</small></div>
        <span className="rw-total"><b key={total} className="tick">{total}</b><small>{t(lang, 'rwPts')}</small></span>
      </div>
      <div className="rw-bar" role="progressbar" aria-valuemin={0} aria-valuemax={VOUCHER_AT} aria-valuenow={total % VOUCHER_AT}><span style={{ width: `${pct}%` }} /></div>
      <p className="hint">{vouchers > 0 ? <><Gift size={13} aria-hidden /> {t(lang, 'rwVoucher', { n: vouchers })} </> : null}{t(lang, 'rwNext', { n: toGo })}</p>
      {!compact && <>
        <ul className="rw-ways">
          {WAYS.map(({ e, icon: Icon, label }) => {
            const n = rewardCount(e)
            return <li key={e} className={n ? 'done' : ''}><Icon size={16} aria-hidden /><span>{t(lang, label)}</span><b>+{REWARD_POINTS[e]}</b>{n ? <Check size={14} aria-label="ok" /> : <span className="rw-sp" />}</li>
          })}
        </ul>
        <p className="hint">{t(lang, 'rwNote')}</p>
        {total > 0 && <button className="ghost left" onClick={resetRewards}><RotateCcw size={14} aria-hidden /> {t(lang, 'rwReset')}</button>}
      </>}
    </section>
  )
}

/** "+50 points" each time some are earned. */
export function RewardToast({ lang }: { lang: Lang }) {
  const { last } = useRewards()
  const [shown, setShown] = useState<typeof last>()
  useEffect(() => {
    if (!last) return
    setShown(last)
    const id = window.setTimeout(() => setShown(undefined), 4200)
    return () => clearTimeout(id)
  }, [last])
  if (!shown) return null
  const way = WAYS.find((w) => w.e === shown.e)!
  return (
    <div className="rw-toast" role="status" onClick={() => setShown(undefined)}>
      <Star size={18} aria-hidden /><span><b>{t(lang, 'rwToast', { n: shown.pts })}</b><small>{t(lang, way.label)} · {t(lang, 'rwMock')}</small></span>
    </div>
  )
}
