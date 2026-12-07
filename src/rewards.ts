// Extime Rewards mock-up. ADP asked how its loyalty points could promote the app: here, using Sully
// earns points (fictional, stored on the device only). Nothing is connected to the real programme.
import { useEffect, useState } from 'react'
import { load, save } from './storage'

export type RewardEvent = 'profile' | 'qr' | 'guide' | 'offer'
export const REWARD_POINTS: Record<RewardEvent, number> = { profile: 20, qr: 30, guide: 50, offer: 40 }
/** Fictional conversion, to show the mechanism: this many points unlock a voucher in the airport shops. */
export const VOUCHER_AT = 200

interface Entry { e: RewardEvent; key: string; pts: number; at: number }
interface State { log: Entry[] }
let state: State = load<State>('rewards', { log: [] })
const subs = new Set<(last?: Entry) => void>()

export const rewardTotal = () => state.log.reduce((a, x) => a + x.pts, 0)
export const rewardCount = (e: RewardEvent) => state.log.filter((x) => x.e === e).length
/** Give points for an action, once per `key` (one scan per place, one guidance per destination and day…). */
export function award(e: RewardEvent, key = ''): boolean {
  if (state.log.some((x) => x.e === e && x.key === key)) return false
  const entry = { e, key, pts: REWARD_POINTS[e], at: Date.now() }
  state = { log: [...state.log, entry] }
  save('rewards', state)
  subs.forEach((f) => f(entry))
  return true
}
export function resetRewards() { state = { log: [] }; save('rewards', state); subs.forEach((f) => f()) }

/** Total points, refreshed when some are earned, plus the last award (for the toast). */
export function useRewards() {
  // An award made just before this component mounted (QR scan on arrival) still gets its toast.
  const [snap, setSnap] = useState<{ total: number; last?: Entry }>(() => { const l = state.log[state.log.length - 1]; return { total: rewardTotal(), last: l && Date.now() - l.at < 3000 ? l : undefined } })
  useEffect(() => {
    const f = (last?: Entry) => setSnap({ total: rewardTotal(), last })
    subs.add(f)
    return () => { subs.delete(f) }
  }, [])
  return snap
}
