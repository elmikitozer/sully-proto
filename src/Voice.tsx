// Voice search: a traveller who is lost or late says what they are looking for instead of typing it.
// Uses the browser's own speech recognition (Chrome, Edge, Safari); where there is none, the button is not shown.
import { useEffect, useRef, useState } from 'react'
import { Mic } from 'lucide-react'
import { places, type Lang, type Place, type PlaceKind } from './model'
import { programme, schedule } from './flights-data'
import { t } from './i18n'
import { haptic } from './ui'

interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null
  start(): void; stop(): void; abort(): void
}
const Ctor = (): (new () => Recognition) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}
export const canListen = () => typeof window !== 'undefined' && !!Ctor()

/**
 * The microphone button of a search field. `onText` receives what is heard, live, then once more with `final`.
 * A short line under the field says what is going on ("I'm listening…", microphone refused, nothing heard).
 */
export function VoiceButton({ lang, onText, example }: { lang: Lang; onText: (text: string, final: boolean) => void; example: string }) {
  const [on, setOn] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const rec = useRef<Recognition | null>(null)
  const cb = useRef(onText); cb.current = onText
  useEffect(() => () => rec.current?.abort(), [])
  useEffect(() => { if (!msg || on) return; const id = setTimeout(() => setMsg(null), 4000); return () => clearTimeout(id) }, [msg, on])
  if (!canListen()) return null
  const toggle = () => {
    haptic()
    if (on) { rec.current?.stop(); return }
    const r = new (Ctor()!)()
    r.lang = lang === 'fr' ? 'fr-FR' : 'en-GB'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1
    let heard = false
    r.onresult = (e) => {
      const list = Array.from(e.results), text = list.map((x) => x[0].transcript).join(' ').trim()
      if (!text) return
      heard = true
      cb.current(text, list[list.length - 1].isFinal)
    }
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setMsg(t(lang, 'voiceDenied')); else if (e.error !== 'aborted') setMsg(t(lang, 'voiceNothing')) }
    r.onend = () => { setOn(false); rec.current = null; setMsg((m) => (heard ? null : m === t(lang, 'voiceListening', { e: example }) ? t(lang, 'voiceNothing') : m)) }
    rec.current = r
    try { r.start(); setOn(true); setMsg(t(lang, 'voiceListening', { e: example })) } catch { setMsg(t(lang, 'voiceNothing')) }
  }
  return (
    <>
      <button type="button" className={'mic' + (on ? ' on' : '')} aria-pressed={on} aria-label={t(lang, on ? 'voiceStop' : 'voiceStart')} onClick={(e) => { e.preventDefault(); toggle() }}><Mic size={18} aria-hidden /></button>
      {msg && <span className="mic-msg" role="status">{msg}</span>}
    </>
  )
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
// Small words of a spoken request ("où sont les toilettes", "I'm looking for a pharmacy"): only what is searched is kept.
const FILLER = new Set(('ou est sont se trouve trouvent trouver le la les l un une des du de d au aux a je j ai veux voudrais cherche recherche besoin envie aimerais aller vais dois peux puis on peut il y me moi mon ma mes pour plus proche proches pres ici dans aeroport orly svp s te vous plait merci bonjour sully y a t il est-ce que qu qui quel quelle quels quelles comment ' +
  'where is are the a an i m im am want need looking look for find to go get can could would like there any nearest closest near me my please hello hi how do does which what s in at airport').split(' '))
// What people say when they do not name a place: a need, mapped to a category of the map.
const NEEDS: [RegExp, PlaceKind][] = [
  [/\b(toilet|toilets|toilette|toilettes|wc|pipi|restroom|restrooms|bathroom|bathrooms|sanitaires?|loo)\b/, 'toilet'],
  [/\b(manger|faim|restau\w*|dejeuner|diner|petit dejeuner|sandwich|cafe|boire|soif|eat|food|hungry|lunch|dinner|breakfast|snack|coffee|drink|thirsty)\b/, 'restaurant'],
  [/\b(boutiques?|magasins?|shopping|acheter|cadeaux?|souvenirs?|shops?|stores?|buy|gifts?)\b/, 'shop'],
  [/\b(surete|securite|security|controle)\b/, 'security'],
  [/\b(enregistrement|enregistrer|bagages?|valises?|check in|checkin|baggage|luggage|bag drop)\b/, 'checkin'],
  [/\b(portes?|gates?|embarquement|boarding)\b/, 'gate'],
  [/\b(taxis?|bus|metro|tram|tramway|navette|orlyval|parking|shuttle|train|rer)\b/, 'transport'],
  [/\b(informations?|renseignements?|aide|help|accueil|info)\b/, 'info'],
]

// English words for places whose name on the plan is French.
const SAME: Record<string, string> = { pharmacy: 'pharmacie', chemist: 'pharmacie', atm: 'distributeur', cashpoint: 'distributeur' }

/**
 * Turns what was said into a search of the map: the name of a place if one was heard ("Paul", "porte B 12"),
 * otherwise the category of what is needed ("j'ai faim" → food).
 */
export function spokenSearch(text: string, matches: (p: Place, q: string) => boolean): { q: string; cat?: PlaceKind } {
  const n = norm(text)
  const gate = /\b(?:porte|gate)\s+([a-f])\s?(\d{1,2})\b/.exec(n)
  if (gate) {
    const names = [gate[1] + gate[2], gate[1] + gate[2].padStart(2, '0')].map((x) => x.toUpperCase())
    return { q: names.find((x) => places.some((p) => p.kind === 'gate' && p.name === x)) ?? names[0], cat: 'gate' }
  }
  const words = n.split(' ').filter((w) => w && !FILLER.has(w)).map((w) => SAME[w] ?? w)
  const q = words.join(' ')
  const hit = NEEDS.find(([re]) => re.test(n))
  const need = hit?.[1], isNeedWord = (w: string) => !!hit && hit[0].test(w)
  const named = (s: string) => places.some((p) => !!p.name && (p.kind === 'shop' || p.kind === 'restaurant' || p.kind === 'service') && matches(p, s))
  // A brand or a named place wins over the category ("le café Paul" → Paul).
  if (q && !words.every(isNeedWord) && named(q)) return { q }
  if (need) {
    // "taxi", "métro": the word itself narrows the category. "manger", "toilettes" are the whole category.
    const ofKind = places.filter((p) => p.kind === need)
    const w = words.find((x) => x.length > 2 && (need === 'transport' || !isNeedWord(x)) && ofKind.some((p) => matches(p, x)) && !ofKind.every((p) => matches(p, x)))
    return { q: w ?? '', cat: need }
  }
  return { q: words.find((w) => w.length > 2 && named(w)) ?? (q || text.trim()) }
}

/** A flight number said aloud ("Vueling 80 80", "T O 47 58") → its code in the day's programme, when it is there. */
export function spokenFlight(text: string): string {
  const n = norm(text), digits = n.replace(/\D/g, '')
  const airline = [...schedule, ...programme].find((f) => n.includes(norm(f.airline)))
  if (digits.length >= 2) {
    const same = schedule.filter((f) => f.code.replace(/^\S+\s*/, '').replace(/^0+/, '') === digits.replace(/^0+/, ''))
    const hit = same.find((f) => f.airline === airline?.airline || n.replace(/ /g, '').startsWith(f.code.slice(0, 2).toLowerCase())) ?? (same.length === 1 ? same[0] : undefined)
    if (hit) return hit.code
    if (airline) return `${airline.code.slice(0, 2)} ${digits}`
  }
  return n.split(' ').filter((w) => !['vol', 'flight', 'numero', 'number', 'le', 'the', 'mon', 'my'].includes(w)).join('').toUpperCase()
}
