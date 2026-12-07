/* Sully, the beagle pilot from the logo, and the logo itself.
   The dog is cut out of the flat logo image in two layers (body, tail; see tools/brand_assets.py),
   so the tail can wag on its own. Everything else is a move of the whole dog: breathing, hops, a tilt. */

export type Mood = 'idle' | 'happy' | 'think' | 'sleep' | 'alert'

/** The dog alone. `size` is its height in px. */
export function SullyDog({ mood = 'idle', size = 120, className = '' }: { mood?: Mood; size?: number; className?: string }) {
  return (
    <span className={`sully-dog ${mood} ${className}`} style={{ height: size, width: Math.round((size * 319) / 404) }} aria-hidden>
      <span className="sd-shadow" />
      <span className="sd-move">
        <img className="sd-tail" src="/brand/dog-tail.webp" alt="" draggable={false} />
        <img className="sd-body" src="/brand/dog-body.webp" alt="" draggable={false} />
      </span>
      {mood === 'sleep' && <span className="sd-z"><i>z</i><i>z</i><i>z</i></span>}
      {mood === 'think' && <span className="sd-think"><i /><i /><i /></span>}
    </span>
  )
}

/** Head only, for small places (top bar, toasts). */
export const SullyHead = ({ size = 32, className = '' }: { size?: number; className?: string }) => (
  <img className={'sully-head ' + className} src="/brand/head.webp" alt="" width={size} height={Math.round((size * 232) / 259)} draggable={false} />
)

export const Wordmark = ({ height = 28 }: { height?: number }) => (
  <img className="wordmark" src="/brand/wordmark.webp" alt="Sully" height={height} width={Math.round((height * 674) / 253)} draggable={false} />
)

// The dotted trail of the logo, in the logo's own pixel coordinates.
const DOTS: [number, number][] = [[403, 727], [426, 721], [450, 716], [474, 713], [501, 712], [527, 714], [554, 717], [579, 720], [604, 722], [630, 723], [654, 723], [679, 722], [701, 720], [723, 717], [744, 712], [766, 707], [788, 701], [809, 694], [829, 686], [849, 675]]

/** The whole logo, put together live: the trail draws itself, the plane lands at its end, the dog breathes and wags. */
export function Lockup({ size = 260, mood = 'idle' }: { size?: number; mood?: Mood }) {
  return (
    <div className="lockup" style={{ width: size, height: (size * 710) / 700 }} role="img" aria-label="Sully">
      <SullyDog mood={mood} size={(size * 404) / 700} className="lk-dog" />
      <svg className="lk-trail" viewBox="280 280 700 710" aria-hidden>
        {DOTS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={6.4} style={{ animationDelay: `${300 + i * 45}ms` }} />)}
      </svg>
      <img className="lk-plane" src="/brand/plane.webp" alt="" draggable={false} />
      <img className="lk-word" src="/brand/wordmark.webp" alt="" draggable={false} />
    </div>
  )
}
