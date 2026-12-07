// Real Orly departures. Shared by the app and the flights API (api/flights.ts).
// Flight numbers, airlines, destinations and scheduled times are the real programme of
// Paris-Orly as published on Monday 7 Dec 2026 (public departure boards, operating carriers only).
// It is a one-day snapshot: other days differ a little, and delays or cancellations are not known.
// Terminals come from each airline's usual terminal at Orly. Gates are NOT in this file:
// the airport publishes them about an hour before departure, so the app simulates one (see model.ts).

export interface Flight {
  code: string; airline: string; city: { fr: string; en: string }; iata: string; terminal: string; gate: string
  /** Minutes from "now" to boarding, at the time the flight was looked up. */
  boardInMin: number
  /** Outside the Schengen area: passport control after security. */
  nonSchengen?: boolean
  /** Scheduled departure, Paris time, "HH:MM". */
  dep?: string
  /** The gate is simulated (not published yet), or typed by the traveller. */
  gateSim?: boolean
  /** Entered by hand (flight not in the programme). */
  custom?: boolean
  /** From live data: new departure time (HH:MM) when it moved, cancelled flight. */
  revised?: string; cancelled?: boolean; live?: boolean
}

export const SCHEDULE_DATE = { fr: 'lundi 7 décembre 2026', en: 'Monday 7 December 2026' }
/** Boarding starts this long before departure (estimate; the real time is on the boarding pass). */
export const BOARD_BEFORE_MIN = 30

const AIRLINES: Record<string, { name: string; terminal: string }> = {
  U2: { name: 'easyJet', terminal: 'Orly 1' }, VY: { name: 'Vueling', terminal: 'Orly 1' }, IB: { name: 'Iberia', terminal: 'Orly 1' },
  UX: { name: 'Air Europa', terminal: 'Orly 1' }, '8R': { name: 'Amelia', terminal: 'Orly 1' }, CE: { name: 'Chalair', terminal: 'Orly 1' },
  T7: { name: 'Twin Jet', terminal: 'Orly 1' }, V7: { name: 'Volotea', terminal: 'Orly 1' },
  XK: { name: 'Air Corsica', terminal: 'Orly 2' }, AF: { name: 'Air France', terminal: 'Orly 2' }, AZ: { name: 'ITA Airways', terminal: 'Orly 2' },
  LO: { name: 'LOT Polish Airlines', terminal: 'Orly 2' }, TP: { name: 'TAP Air Portugal', terminal: 'Orly 2' },
  TO: { name: 'Transavia', terminal: 'Orly 3' }, W6: { name: 'Wizz Air', terminal: 'Orly 3' }, W4: { name: 'Wizz Air', terminal: 'Orly 3' },
  AH: { name: 'Air Algérie', terminal: 'Orly 4' }, TX: { name: 'Air Caraïbes', terminal: 'Orly 4' }, SS: { name: 'Corsair', terminal: 'Orly 4' },
  BF: { name: 'French bee', terminal: 'Orly 4' }, PC: { name: 'Pegasus', terminal: 'Orly 4' }, AT: { name: 'Royal Air Maroc', terminal: 'Orly 4' },
  TU: { name: 'Tunisair', terminal: 'Orly 4' },
}

// Destination: [French, English, outside Schengen?]
const CITIES: Record<string, [string, string, boolean?]> = {
  FCO: ['Rome', 'Rome'], DUB: ['Dublin', 'Dublin', true], TLS: ['Toulouse', 'Toulouse'], VLC: ['Valence', 'Valencia'], LIN: ['Milan Linate', 'Milan Linate'],
  ALC: ['Alicante', 'Alicante'], TUN: ['Tunis', 'Tunis', true], LIS: ['Lisbonne', 'Lisbon'], AGP: ['Malaga', 'Malaga'], BCN: ['Barcelone', 'Barcelona'],
  BEY: ['Beyrouth', 'Beirut', true], TFS: ['Tenerife', 'Tenerife'], NCE: ['Nice', 'Nice'], ALG: ['Alger', 'Algiers', true], PMI: ['Palma de Majorque', 'Palma de Mallorca'],
  OUD: ['Oujda', 'Oujda', true], SCQ: ['Saint-Jacques-de-Compostelle', 'Santiago de Compostela'], MAD: ['Madrid', 'Madrid'], BIA: ['Bastia', 'Bastia'], ATH: ['Athènes', 'Athens'],
  RAI: ['Praia', 'Praia', true], VIL: ['Dakhla', 'Dakhla', true], SVQ: ['Séville', 'Seville'], BIQ: ['Biarritz', 'Biarritz'], CMN: ['Casablanca', 'Casablanca', true],
  FAO: ['Faro', 'Faro'], FEZ: ['Fès', 'Fez', true], RDZ: ['Rodez', 'Rodez'], LIG: ['Limoges', 'Limoges'], BJA: ['Béjaïa', 'Bejaia', true], ESU: ['Essaouira', 'Essaouira', true],
  LPY: ['Le Puy-en-Velay', 'Le Puy-en-Velay'], PRG: ['Prague', 'Prague'], TNG: ['Tanger', 'Tangier', true], TLN: ['Toulon-Hyères', 'Toulon-Hyères'], LDE: ['Lourdes-Tarbes', 'Lourdes-Tarbes'],
  BVE: ['Brive-la-Gaillarde', 'Brive-la-Gaillarde'], AUR: ['Aurillac', 'Aurillac'], MPL: ['Montpellier', 'Montpellier'], BUD: ['Budapest', 'Budapest'], FLR: ['Florence', 'Florence'],
  MXP: ['Milan Malpensa', 'Milan Malpensa'], PUF: ['Pau', 'Pau'], AJA: ['Ajaccio', 'Ajaccio'], NAP: ['Naples', 'Naples'], TLV: ['Tel-Aviv', 'Tel Aviv', true],
  OPO: ['Porto', 'Porto'], PTP: ['Pointe-à-Pitre', 'Pointe-à-Pitre', true], SXM: ['Saint-Martin', 'Sint Maarten', true], FDF: ['Fort-de-France', 'Fort-de-France', true],
  CAI: ['Le Caire', 'Cairo', true], RAK: ['Marrakech', 'Marrakesh', true], BIO: ['Bilbao', 'Bilbao'], CLY: ['Calvi', 'Calvi'], VRN: ['Vérone', 'Verona'],
  RBA: ['Rabat', 'Rabat', true], WAW: ['Varsovie', 'Warsaw'], EDI: ['Édimbourg', 'Edinburgh', true], KEF: ['Reykjavik', 'Reykjavik'], PSA: ['Pise', 'Pisa'],
  DJE: ['Djerba', 'Djerba', true], ARN: ['Stockholm', 'Stockholm'], MIR: ['Monastir', 'Monastir', true], CTA: ['Catane', 'Catania'], SAW: ['Istanbul', 'Istanbul', true],
  ABJ: ['Abidjan', 'Abidjan', true], CPH: ['Copenhague', 'Copenhagen'], VCE: ['Venise', 'Venice'], VIE: ['Vienne', 'Vienna'], BER: ['Berlin', 'Berlin'],
  MRS: ['Marseille', 'Marseille'], RUN: ['Saint-Denis de La Réunion', 'Saint-Denis, Réunion', true], DCM: ['Castres', 'Castres'], FSC: ['Figari', 'Figari'],
  PGF: ['Perpignan', 'Perpignan'], KRK: ['Cracovie', 'Krakow'],
}

// "HH:MM CODE IATA", in departure order.
const ROWS = `
06:00 TO3910 FCO|06:05 TO7900 DUB|06:10 U24841 TLS|06:10 TO4620 VLC|06:25 U24959 LIN|06:30 VY8043 ALC|06:30 TO8222 TUN|06:30 TO7114 TLS
06:40 TP441 LIS|06:40 VY8078 VLC|06:40 VY8033 AGP|06:45 VY8007 BCN|07:00 TO4250 BEY|07:00 VY3194 TFS|07:00 U24859 NCE|07:00 TO7100 TLS
07:00 TO7130 NCE|07:10 TO7260 ALG|07:10 VY3965 PMI|07:10 TO3020 OUD|07:20 VY8068 SCQ|07:25 IB584 MAD|07:25 AF7590 BIA|07:30 TO3520 ATH
07:40 TO3432 RAI|07:40 TO4750 BCN|07:40 TO3080 VIL|07:40 TO4600 SVQ|07:40 AH1009 ALG|08:00 TO7000 BIQ|08:00 AT777 CMN|08:00 TP443 LIS
08:10 TO7670 FAO|08:10 TO3050 FEZ|08:15 V72795 RDZ|08:15 V72391 LIG|08:20 VY8001 BCN|08:20 TO7288 BJA|08:20 TO3040 ESU|08:20 T782 LPY
08:20 TO4390 PRG|08:30 TO3070 TNG|09:00 TO7020 TLN|09:00 TO7132 NCE|09:00 V72181 LDE|09:05 CE1932 BVE|09:05 CE1502 AUR|09:05 TO4754 BCN
09:10 TO7060 MPL|09:15 W62368 BUD|09:20 VY6059 FLR|09:20 U24905 MXP|09:25 8R6410 PUF|09:30 IB568 MAD|09:40 XK781 BIA|09:40 U24182 NAP
09:40 AF4112 AJA|09:40 TO3454 TLV|09:45 TO4618 AGP|09:55 VY8019 BCN|10:00 VY8072 SVQ|10:00 W46062 FCO|10:00 U26854 OPO|10:00 U24843 TLS
10:05 TP453 OPO|10:20 TO4634 MAD|10:35 VY8003 BCN|11:00 UX1028 MAD|11:10 SS926 PTP|11:20 TX520 SXM|11:20 TU719 TUN|11:20 TO3914 FCO
11:25 TO7134 NCE|11:30 TO3458 TLV|11:45 VY8015 BCN|12:00 TX510 FDF|12:00 TO4338 CAI|12:00 AT749 RAK|12:05 TO3016 RAK|12:05 VY8051 BIO
12:10 AT761 CMN|12:25 VY8080 VLC|12:30 TO4624 VLC|12:35 AF7570 CLY|12:40 TO7646 LIS|12:45 SS924 FDF|12:45 VY8011 BCN|13:00 AH1011 ALG
13:00 V71785 VRN|13:10 TO3018 RAK|13:25 TO7136 NCE|13:35 XK773 AJA|13:45 TO4604 SVQ|13:45 TO3036 RBA|13:45 TO7608 OPO|13:55 TO8284 TUN
14:00 W61354 WAW|14:00 TO3058 FEZ|14:15 TO7928 EDI|14:30 TO7478 KEF|14:30 TO3012 RAK|14:35 VY8045 ALC|14:40 TO3848 PSA|14:45 TO8602 DJE
14:55 TO7606 OPO|14:55 TO3068 CMN|14:55 TO7448 ARN|14:55 TO8964 MIR|15:05 XK785 BIA|15:20 TP435 LIS|15:30 TO3028 OUD|15:35 TO7650 LIS
15:35 TO3808 CTA|15:45 PC1136 SAW|15:55 AH1005 ALG|16:00 TO4606 SVQ|16:00 TO7140 NCE|16:00 TO7106 TLS|16:10 TO7268 ALG|16:10 SS984 ABJ
16:20 TO4708 ALC|16:20 TO7648 LIS|16:20 TO8336 TUN|16:25 TO7656 LIS|16:35 TO4318 CPH|17:00 TO7110 TLS|17:10 TO4608 SVQ|17:10 TO7610 OPO
17:15 TO3122 CMN|17:15 UX1222 MAD|17:20 TO3828 NAP|17:30 TO3838 VCE|17:35 TO3918 FCO|17:40 VY8082 VLC|17:50 TO4638 MAD|17:55 TO4388 VIE
18:00 TO7146 NCE|18:00 TO7112 TLS|18:15 TO7908 DUB|18:15 TO4398 PRG|18:20 VY8031 BCN|18:20 TP455 OPO|18:20 TO4068 BER|18:20 TO4758 BCN
18:20 AT771 CMN|18:55 IB580 MAD|19:10 TU723 TUN|19:15 VY8025 BCN|19:20 TO7088 MRS|19:30 TO7120 TLS|19:35 AZ353 LIN|19:45 CE1936 BVE
19:50 TO4780 MAD|19:55 BF700 RUN|20:05 8R6412 PUF|20:05 CE1506 AUR|20:10 CE8106 DCM|20:10 V72393 LIG|20:10 V72797 RDZ|20:15 TO7150 NCE
20:15 XK755 FSC|20:25 AT751 CMN|20:25 TO7010 BIQ|20:30 TO7050 PGF|20:35 AT781 RBA|20:35 TO7070 MPL|20:35 TP439 LIS|20:40 V72183 LDE
20:40 LO2152 KRK|21:05 XK787 BIA|21:05 AF4116 AJA|21:05 VY6063 FLR|21:20 TO7152 NCE|21:30 TO7122 TLS`

export interface Sched {
  code: string; airline: string; city: { fr: string; en: string }; iata: string; terminal: string; dep: string; depMin: number; nonSchengen: boolean
  /** Live data only: gate when the airport has published it, expected departure time (HH:MM) when it moved, cancelled flight. */
  gate?: string; revised?: string; cancelled?: boolean; live?: boolean
}

/** The day's programme (snapshot), used whenever live data is not available. */
export const programme: Sched[] = ROWS.trim().split(/[|\n]/).flatMap((row) => {
  const [dep, raw, iata] = row.trim().split(' ')
  const al = AIRLINES[raw.slice(0, 2)], city = CITIES[iata]
  if (!al || !city) return []
  const [h, m] = dep.split(':').map(Number)
  return [{ code: `${raw.slice(0, 2)} ${raw.slice(2)}`, airline: al.name, city: { fr: city[0], en: city[1] }, iata, terminal: al.terminal, dep, depMin: h * 60 + m, nonSchengen: !!city[2] }]
})

/** Minutes after midnight in Paris for a timestamp, whatever the device's time zone. */
export function parisMinutes(ms: number): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms))
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0)
  return n('hour') * 60 + n('minute') + n('second') / 60
}

/** Minutes from `now` to the next departure of a scheduled flight (today, or tomorrow once boarding has closed). */
export function minutesToDeparture(s: { depMin: number }, now: number): number {
  let d = s.depMin - parisMinutes(now)
  if (d < 10) d += 1440 // boarding is closed: the next one is tomorrow's
  return d
}

/** Departures in use: live data when the flights API has it, else the programme. Reassigned by setLiveSchedule. */
export let schedule: Sched[] = programme
export const isLive = () => schedule !== programme
export function setLiveSchedule(list: Sched[] | null) { schedule = list && list.length ? list : programme }

// --- Live departures (AeroDataBox airport board), shared by the flights API ---------------------------
const SCHENGEN = new Set('AT BE CH CZ DE DK EE ES FI FR GR HR HU IS IT LI LT LU LV MT NL NO PL PT SE SI SK BG RO'.split(' '))
interface AdbMove { airport?: { iata?: string; name?: string; municipalityName?: string; countryCode?: string }; scheduledTime?: { local?: string }; revisedTime?: { local?: string }; terminal?: string; gate?: string }
export interface AdbFlight { number?: string; status?: string; codeshareStatus?: string; isCargo?: boolean; airline?: { name?: string; iata?: string }; movement?: AdbMove; departure?: AdbMove; arrival?: AdbMove }
const hhmmOf = (s?: string) => { const m = s && /[T ](\d{2}):(\d{2})/.exec(s); return m ? `${m[1]}:${m[2]}` : undefined }
/** One board line → a departure. Destination comes from `movement` (board without legs) or `arrival` (with legs). */
export function fromAdb(d: AdbFlight): Sched | null {
  const dep = d.departure ?? d.movement, dest = d.arrival?.airport ?? d.movement?.airport
  const at = hhmmOf(dep?.scheduledTime?.local), raw = (d.number ?? '').toUpperCase().replace(/\s+/g, '')
  if (!at || raw.length < 3 || d.isCargo || d.codeshareStatus === 'IsCodeshared' || /departed|arrived|diverted/i.test(d.status ?? '')) return null
  const pre = raw.slice(0, 2), iata = dest?.iata ?? '', city = CITIES[iata], al = AIRLINES[pre]
  const name = dest?.municipalityName ?? dest?.name ?? iata
  const term = (dep?.terminal ?? '').replace(/\D/g, '')
  const rev = hhmmOf(dep?.revisedTime?.local), [h, m] = (rev ?? at).split(':').map(Number) // a delayed flight boards later
  return {
    code: `${pre} ${raw.slice(2)}`, airline: d.airline?.name ?? al?.name ?? pre, iata,
    city: { fr: city?.[0] ?? name, en: city?.[1] ?? name },
    terminal: term ? `Orly ${term}` : al?.terminal ?? 'Orly 3', dep: at, depMin: h * 60 + m,
    nonSchengen: city ? !!city[2] : dest?.countryCode ? !SCHENGEN.has(dest.countryCode.toUpperCase()) : false,
    gate: dep?.gate?.toUpperCase().replace(/\s+/g, '') || undefined, revised: rev && rev !== at ? rev : undefined,
    cancelled: /cancel/i.test(d.status ?? '') || undefined, live: true,
  }
}

export const normCode = (q: string) => q.toUpperCase().replace(/[^A-Z0-9]/g, '')

/**
 * The departures to suggest: two leaving in about 2 hours, two in about 3, two in about 4.
 * Nothing that has already left. When a slot is empty (late evening), the next departures fill in.
 */
export function upcoming(now: number, perSlot = 2): (Sched & { inMin: number })[] {
  const all = schedule.filter((s) => !s.cancelled).map((s) => ({ ...s, inMin: Math.round(minutesToDeparture(s, now)) })).sort((a, b) => a.inMin - b.inMin)
  const out: (Sched & { inMin: number })[] = []
  for (const h of [2, 3, 4]) {
    const slot = all.filter((f) => f.inMin >= h * 60 - 30 && f.inMin < h * 60 + 30 && !out.includes(f)).sort((a, b) => Math.abs(a.inMin - h * 60) - Math.abs(b.inMin - h * 60))
    // Variety first: avoid showing the same airline twice in a slot when there is a choice.
    const pick = [slot[0], slot.find((f) => slot[0] && f.airline !== slot[0].airline) ?? slot[1]].filter(Boolean).slice(0, perSlot)
    out.push(...pick)
  }
  for (const f of all) { if (out.length >= perSlot * 3) break; if (f.inMin >= 90 && !out.includes(f)) out.push(f) }
  return out.sort((a, b) => a.inMin - b.inMin)
}
