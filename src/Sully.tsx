import { useEffect, useState } from 'react'
/* Sully, the beagle pilot from the logo, and the logo itself.
   The dog is cut out of the flat logo image in two layers (body, tail; see tools/brand_assets.py),
   so the tail can wag on its own. Everything else is a move of the whole dog: breathing, hops, a tilt. */

export type Mood = 'idle' | 'happy' | 'think' | 'alert' | Pose
type Pose = 'talk' | 'trot' | 'point' | 'proud' | 'sleep'

// Extra poses drawn from the logo (data/brand/poses, cleaned by tools/brand_poses.py): one flat image each,
// file width × height, and how tall each stands next to the sitting dog of the logo.
const POSES: Record<Pose, { file: string; w: number; h: number; k: number }> = {
  talk: { file: 'wave', w: 360, h: 434, k: 1 },
  trot: { file: 'trot', w: 360, h: 336, k: 0.8 },
  point: { file: 'point', w: 360, h: 427, k: 1 },
  proud: { file: 'proud', w: 360, h: 507, k: 1.05 },
  sleep: { file: 'sleep', w: 360, h: 225, k: 0.56 },
}

/** The dog alone. `size` is the height of the sitting dog in px; other poses keep the same scale. */
export function SullyDog({ mood = 'idle', size = 120, className = '', talking = true }: { mood?: Mood; size?: number; className?: string; /** talk pose: mouth moving */ talking?: boolean }) {
  if (mood === 'talk') return (
    // A puppet: body, tail, jaw and waving forearm are separate layers (tools/brand_puppet.py).
    <span className={`sully-dog puppet talk ${talking ? 'speaking' : ''} ${className}`} style={{ height: size, width: Math.round((size * 360) / 434) }} aria-hidden>
      <span className="sd-shadow" />
      <span className="sd-move">
        <img className="pp-tail" src="/brand/talk-tail.webp" alt="" draggable={false} />
        <img src="/brand/talk-body.webp" alt="" draggable={false} />
        <img className="pp-jaw" src="/brand/talk-jaw.webp" alt="" draggable={false} />
        <img className="pp-arm" src="/brand/talk-arm.webp" alt="" draggable={false} />
      </span>
    </span>
  )
  const pose = POSES[mood as Pose]
  if (pose) {
    const h = Math.round(size * pose.k)
    return (
      <span className={`sully-dog pose ${mood} ${className}`} style={{ height: h, width: Math.round((h * pose.w) / pose.h) }} aria-hidden>
        <span className="sd-shadow" />
        <span className="sd-move"><img src={`/brand/dog-${pose.file}.webp`} alt="" draggable={false} /></span>
        {mood === 'sleep' && <span className="sd-z"><i>z</i><i>z</i><i>z</i></span>}
      </span>
    )
  }
  return (
    <span className={`sully-dog ${mood} ${className}`} style={{ height: size, width: Math.round((size * 319) / 404) }} aria-hidden>
      <span className="sd-shadow" />
      <span className="sd-move">
        <img className="sd-tail" src="/brand/dog-tail.webp" alt="" draggable={false} />
        <img className="sd-body" src="/brand/dog-body.webp" alt="" draggable={false} />
        <img className="sd-blink" src="/brand/dog-blink.webp" alt="" draggable={false} />
        <img className="sd-wink" src="/brand/dog-wink.webp" alt="" draggable={false} />
      </span>
      {mood === 'think' && <span className="sd-think"><i /><i /><i /></span>}
    </span>
  )
}

// Run cycle from an AI video clip (data/brand/clips/01-run.mp4, keyed by tools/brand_clips.py):
// 32 frames at 24 fps in one strip, played with CSS steps().
const RUN = { frames: 32, w: 264, h: 220 }

/** Sully running on the spot (a real run cycle). `size` is the sprite height in px. */
export function SullyRun({ size = 90, className = '', style }: { size?: number; className?: string; style?: React.CSSProperties }) {
  const w = Math.round((size * RUN.w) / RUN.h)
  return (
    <span className={'sully-run ' + className} aria-hidden
      style={{ width: w, height: size, backgroundSize: `${w * RUN.frames}px ${size}px`, ['--run-end' as string]: `${-w * RUN.frames}px`, ...style }} />
  )
}

/** Sully runs in from the left edge of the screen to where he stands, then hands over to `children` (e.g. sitting and talking). */
export function RunIn({ children, size = 100, duration = 1500, runner }: { children: React.ReactNode; size?: number; duration?: number; /** what runs in (default: the sprite run cycle) */ runner?: React.ReactNode }) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [arrived, setArrived] = useState(!!reduce)
  useEffect(() => { if (arrived) return; const id = window.setTimeout(() => setArrived(true), duration); return () => clearTimeout(id) }, [arrived, duration])
  if (arrived) return <span className="runin-arrived">{children}</span>
  return (
    <span className="runin" style={{ ['--runin-ms' as string]: `${duration}ms` }}>
      {runner ?? <SullyRun size={size} />}
    </span>
  )
}

/** Sully talking: the puppet speaks while the words type out in a bubble, then waits, paw raised. */
export function SullySays({ text, size = 110, className = '', dog }: { text: string; size?: number; className?: string; /** replaces the talking puppet (e.g. the live video dog) */ dog?: React.ReactNode }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { setN(text.length); return }
    setN(0)
    let i = 0
    const id = window.setInterval(() => { i = Math.min(text.length, i + 1); setN(i); if (i >= text.length) clearInterval(id) }, 38)
    return () => clearInterval(id)
  }, [text])
  const done = n >= text.length
  return (
    <div className={'sully-says ' + className}>
      {dog ?? <SullyDog mood="talk" size={size} talking={!done} />}
      <p className="bubble" aria-label={text}><span aria-hidden>{text.slice(0, n)}</span><span className="bubble-rest" aria-hidden>{text.slice(n)}</span></p>
    </div>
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
