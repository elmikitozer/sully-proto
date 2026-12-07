/* Sully as a real animated character, from AI video clips (data/brand/clips, made with Kling).
   Each clip is a "stacked alpha" MP4 (tools/brand_video.py): colour on top, transparency mask below.
   One canvas draws the clip that is playing, through a tiny WebGL shader that puts the two halves back
   together. Plain H.264, so it plays everywhere, iPhone included. Clips share one scale, so the dog keeps
   his size from one clip to the next; each is drawn bottom-centred, paws on the same ground line. */
import { useEffect, useRef } from 'react'
import { SullyDog } from './Sully'

export type Clip = 'idle' | 'talk' | 'wave' | 'jump' | 'wink' | 'run' | 'arrive' | 'sleep' | 'sleeping'
/** Size of each clip in file pixels (one half of the stacked file). */
const CLIPS: Record<Clip, { w: number; h: number; loop?: boolean }> = {
  idle: { w: 350, h: 370, loop: true },
  talk: { w: 270, h: 384 },
  wave: { w: 266, h: 346 },
  jump: { w: 322, h: 348 },
  wink: { w: 356, h: 384 },
  run: { w: 404, h: 338, loop: true },
  arrive: { w: 442, h: 376 },   // trots in, slows down and sits (follows the run)
  sleep: { w: 516, h: 374 },    // yawns, lies down, falls asleep
  sleeping: { w: 516, h: 374, loop: true }, // same crop as sleep, breathing loop
}
const FILE_DOG = 300 // height of the sitting dog, in file pixels

const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'
const FS = 'precision mediump float;varying vec2 uv;uniform sampler2D t;void main(){vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).r;gl_FragColor=vec4(c*a,a);}'

function setupGL(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true })
  if (!gl) return null
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
  const pr = gl.createProgram()!
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr)
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex)
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  return gl
}

const videos = new Map<Clip, HTMLVideoElement>()
/** Start downloading clips before they are shown (e.g. the sitting clips while Sully runs in). */
export function preloadClips(cs: Clip[]) { for (const c of cs) video(c).load() }
function video(c: Clip) {
  let v = videos.get(c)
  if (!v) {
    v = document.createElement('video')
    v.src = `/brand/video/${c}.mp4`; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.loop = !!CLIPS[c].loop
    v.setAttribute('playsinline', ''); v.setAttribute('muted', '')
    videos.set(c, v)
  }
  return v
}

/**
 * Plays `sequence` one clip after the other; the last one keeps looping (or holds its last frame).
 * `size` is the sitting dog's height in css px. Tap plays `onTap` clips, then goes back to the last clip.
 */
export function SullyLive({ sequence, size = 150, tap = ['wink', 'jump'], className = '' }: { sequence: Clip[]; size?: number; tap?: Clip[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const queue = useRef<Clip[]>([])
  const taps = useRef(0)
  const k = size / FILE_DOG
  const boxW = Math.round(Math.max(...sequence.concat(tap).map((c) => CLIPS[c].w)) * k)
  const boxH = Math.round(Math.max(...sequence.concat(tap).map((c) => CLIPS[c].h)) * k)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = boxW * dpr; canvas.height = boxH * dpr
    const gl = setupGL(canvas)
    if (!gl) return
    queue.current = [...sequence]
    let current: Clip = queue.current.shift()!
    let raf = 0
    const start = (c: Clip) => { current = c; const v = video(c); v.currentTime = 0; v.play().catch(() => {}) }
    const next = () => { const n = queue.current.shift(); if (n) start(n); else if (!CLIPS[current].loop) start(sequence[sequence.length - 1]) }
    const ended = (e: Event) => { if (e.target === videos.get(current)) next() }
    for (const c of new Set([...sequence, ...tap])) { const v = video(c); v.addEventListener('ended', ended); v.load() }
    ;(canvas as HTMLCanvasElement & { _tap?: () => void })._tap = () => {
      const c = tap[taps.current++ % tap.length]; queue.current = [sequence[sequence.length - 1]]; start(c)
    }
    start(current)
    const draw = () => {
      const v = videos.get(current)!
      if (v.readyState >= 2) {
        const { w, h } = CLIPS[current]
        const W = w * k * dpr, H = h * k * dpr
        gl.viewport((canvas.width - W) / 2, 0, W, H)   // bottom-centred: paws on the ground line
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); for (const v of videos.values()) { v.removeEventListener('ended', ended); v.pause() } }
  }, [sequence.join(','), size]) // eslint-disable-line react-hooks/exhaustive-deps

  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return <SullyDog size={size} className={className} />
  return (
    <canvas ref={ref} className={'sully-live ' + className} style={{ width: boxW, height: boxH }} aria-hidden
      onClick={() => (ref.current as HTMLCanvasElement & { _tap?: () => void })?._tap?.()} />
  )
}
