// Passenger profile ("Who's travelling?"). One answer changes how Sully plans the trip:
// walking speed, how early to be at the gate, time per lift, which security lane is suggested,
// which ideas come first and how much is explained. Values are our estimates, to be tuned with ADP.
import { load, save } from './storage'

export type ProfileId = 'standard' | 'family' | 'first' | 'frequent' | 'prm' | 'senior'
export type Lane = 'priority' | 'assisted'
export interface Profile {
  id: ProfileId
  label: { fr: string; en: string }
  desc: { fr: string; en: string }
  /** Walking speed, m/s. */
  walk: number
  /** Be at the gate this many minutes before boarding. */
  buffer: number
  /** Seconds per level change. */
  lift: number
  /** Security lane this passenger can use, when the checkpoint has one. */
  lane?: Lane
  /** Lifts only (pushchair, wheelchair): never sent to an escalator. */
  stepFree?: boolean
  /** Explain each step (what happens at security, at the gate). */
  explain?: boolean
  /** What changes, shown on the trip screen. */
  effect: { fr: string; en: string }
}

export const PROFILES: Record<ProfileId, Profile> = {
  standard: { id: 'standard', label: { fr: 'Voyageur occasionnel', en: 'Occasional traveller' }, desc: { fr: 'Je connais un peu les aéroports', en: 'I know airports a little' },
    walk: 1.2, buffer: 15, lift: 45, effect: { fr: 'Rythme de marche normal, à la porte 15 min avant l’embarquement.', en: 'Normal walking pace, at the gate 15 min before boarding.' } },
  family: { id: 'family', label: { fr: 'En famille', en: 'With children' }, desc: { fr: 'Enfants, poussette, les mains prises', en: 'Kids, pushchair, hands full' },
    walk: 0.9, buffer: 25, lift: 70, stepFree: true, effect: { fr: 'Marche plus lente, ascenseurs uniquement, à la porte 25 min avant. Jeux et espaces bébé proposés en premier.', en: 'Slower pace, lifts only, at the gate 25 min early. Play areas and baby rooms suggested first.' } },
  first: { id: 'first', label: { fr: 'Premier vol ou presque', en: 'First-time flyer' }, desc: { fr: 'Je veux qu’on m’explique chaque étape', en: 'Explain every step to me' },
    walk: 1.1, buffer: 25, lift: 45, explain: true, effect: { fr: 'Chaque étape est expliquée, à la porte 25 min avant l’embarquement.', en: 'Every step is explained, at the gate 25 min before boarding.' } },
  frequent: { id: 'frequent', label: { fr: 'Habitué', en: 'Frequent flyer' }, desc: { fr: 'Je vais vite, je connais', en: 'I move fast, I know the drill' },
    walk: 1.4, buffer: 10, lift: 35, lane: 'priority', effect: { fr: 'Marche rapide, file prioritaire Accès N° 1 quand elle existe, à la porte 10 min avant. Salons et recharge proposés en premier.', en: 'Fast pace, Accès N° 1 priority lane where there is one, at the gate 10 min early. Lounges and charging suggested first.' } },
  prm: { id: 'prm', label: { fr: 'Mobilité réduite', en: 'Reduced mobility' }, desc: { fr: 'Fauteuil, canne, besoin d’assistance', en: 'Wheelchair, cane, assistance needed' },
    walk: 0.8, buffer: 30, lift: 90, lane: 'assisted', stepFree: true, effect: { fr: 'Marche lente, ascenseurs uniquement, file dédiée à la sûreté quand elle existe, à la porte 30 min avant.', en: 'Slow pace, lifts only, dedicated security lane where there is one, at the gate 30 min early.' } },
  senior: { id: 'senior', label: { fr: 'Senior', en: 'Senior' }, desc: { fr: 'Je prends mon temps', en: 'I take my time' },
    walk: 0.9, buffer: 25, lift: 60, effect: { fr: 'Marche tranquille, à la porte 25 min avant. Espaces pour s’asseoir proposés en premier.', en: 'Unhurried pace, at the gate 25 min early. Places to sit suggested first.' } },
}
export const PROFILE_IDS: ProfileId[] = ['standard', 'family', 'first', 'frequent', 'senior', 'prm']

const valid = (id: unknown): id is ProfileId => typeof id === 'string' && id in PROFILES
let current: ProfileId | null = (() => { const v = load<unknown>('profile', null); return valid(v) ? v : null })()
const subs = new Set<() => void>()

/** The chosen profile id, or null while the passenger has not answered yet. */
export const chosenProfile = () => current
/** The active profile (occasional traveller until the passenger answers). */
export const profile = (): Profile => PROFILES[current ?? 'standard']
export function setProfile(id: ProfileId) { current = id; save('profile', id); subs.forEach((f) => f()) }
/** Modules that cache a profile value (walking speed, buffer) refresh it here. */
export const onProfileChange = (f: () => void) => { subs.add(f) }
