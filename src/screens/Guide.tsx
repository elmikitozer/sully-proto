// "Parcours du jour": a full, hand-held trip for one real flight, shared by link.
import { SullyLive } from '../SullyLive'
// Works without geolocation: every step is written out like a GPS and shown on the map,
// and the traveller taps to confirm each step, up to "I've arrived at the gate".
// Languages: French, English, Italian.
import { useEffect, useMemo, useState } from 'react'
import { Navigation, Search, BookUser, ChevronLeft, Check, ChevronDown, ChevronUp, Clock, Minus, Plane, Plus, ShieldCheck, ShoppingBag, TrainFront, Utensils, X, Footprints, ArrowUpDown, CornerUpLeft, CornerUpRight, RotateCcw, MapPin } from 'lucide-react'
import MapView from '../MapView'
import { borders, checkpoints, findFlight, gates, PASSPORT_MIN, places, starts, terminalOf, WALK, zoneOf, type Flight, type Place } from '../model'
import { dijkstra, nodeOf, pathTo, pathLength, type Pt } from '../router'
import { details } from '../details'
import { placeLabel } from '../ui'
import { walkSteps, type Step } from '../App'
import { load, save } from '../storage'

type GL = 'fr' | 'en' | 'it'
type Tx = Record<GL, string>
const tx = (fr: string, en: string, it: string): Tx => ({ fr, en, it })

// ---------------------------------------------------------------------------
// Real flights shared with friends. Times are Paris local time.
interface Trip {
  code: string; airline: string; to: string; dep: string; gate: string; terminal: string
  board: string; close: string; schengen: boolean
  /** How to get to Orly: lines written step by step, arriving at `start`. */
  transit?: { title: string; via: Tx; lines: Tx[]; min: number }
  start: string
  /** Demo flight from the Sully app (fictional times), with a link back to the app. */
  demo?: boolean
  /** Fixed by the trip, or chosen on the page (demo flights). */
  fixedStart?: boolean
}
const TRIPS: Record<string, Trip> = {
  U24953: {
    code: 'U2 4953', airline: 'easyJet', to: 'Milano Linate (LIN)', dep: '13:25', gate: 'B22', terminal: 'Orly 1',
    board: '12:45', close: '12:55', schengen: true, start: 'm14', fixedStart: true,
    transit: {
      title: 'Filles du Calvaire → Aéroport d’Orly',
      via: tx('Métro 8 puis métro 14', 'Metro line 8, then line 14', 'Metro linea 8, poi linea 14'),
      min: 45,
      lines: [
        tx('À Filles du Calvaire, prends la ligne 8 direction Balard.', 'At Filles du Calvaire, take metro line 8 towards Balard.', 'A Filles du Calvaire prendi la metro linea 8 direzione Balard.'),
        tx('Descends à Madeleine (7 arrêts, environ 12 min).', 'Get off at Madeleine (7 stops, about 12 min).', 'Scendi a Madeleine (7 fermate, circa 12 min).'),
        tx('Suis les panneaux ligne 14 dans les couloirs (environ 4 min).', 'Follow the line 14 signs through the corridors (about 4 min).', 'Segui i cartelli della linea 14 nei corridoi (circa 4 min).'),
        tx('Prends la ligne 14 direction Aéroport d’Orly (environ 25 min). C’est le terminus.', 'Take line 14 towards Aéroport d’Orly (about 25 min). It is the last stop.', 'Prendi la linea 14 direzione Aéroport d’Orly (circa 25 min). È il capolinea.'),
        tx('Un ticket métro normal ne suffit pas pour Orly : il faut un ticket « Paris Région » ou un passe Navigo. Achète-le avant de passer les portiques.', 'A normal metro ticket is NOT valid to Orly: buy a “Paris Région” ticket (or use a Navigo pass) before the gates.', 'Il biglietto normale della metro NON vale per Orly: compra un biglietto “Paris Région” (o usa il pass Navigo) prima dei tornelli.'),
        tx('En sortant du métro, tu es sous Orly 3 (niveau 0). Confirme ici quand tu y es.', 'When you leave the metro you are under Orly 3 (level 0). Confirm here when you are there.', 'Uscito dalla metro sei sotto Orly 3 (livello 0). Conferma qui quando ci sei.'),
      ],
    },
  },
}

// ---------------------------------------------------------------------------
const UI = {
  notFound: tx('Vol introuvable', 'Flight not found', 'Volo non trovato'),
  gate: tx('Porte', 'Gate', 'Gate'),
  dep: tx('Départ', 'Departure', 'Partenza'),
  board: tx('Embarquement', 'Boarding', 'Imbarco'),
  close: tx('Porte fermée', 'Gate closes', 'Chiusura gate'),
  ok: tx('Arrivée estimée à la porte {a}, marge {n} min avant la fermeture.', 'Estimated arrival at the gate {a}, {n} min before it closes.', 'Arrivo stimato al gate {a}, {n} min prima della chiusura.'),
  late: tx('Arrivée estimée {a} : {n} min de retard sur la fermeture. Supprime les arrêts et dépêche-toi !', 'Estimated arrival {a}: {n} min after the gate closes. Remove stops and hurry!', 'Arrivo stimato {a}: {n} min dopo la chiusura. Togli le soste e sbrigati!'),
  fromHome: tx('Je pars de chez moi', 'I’m leaving from home', 'Parto da casa'),
  homePh: tx('Ton adresse (ex. 12 rue de Rivoli, Paris)', 'Your address (e.g. 12 rue de Rivoli, Paris)', 'Il tuo indirizzo (es. 12 rue de Rivoli, Parigi)'),
  homeNone: tx('Aucune adresse trouvée. Vérifie l’orthographe (adresses en France).', 'No address found. Check the spelling (addresses in France).', 'Nessun indirizzo trovato. Controlla l’ortografia (indirizzi in Francia).'),
  homeHow: tx('Comment tu y vas ?', 'How are you getting there?', 'Come ci vai?'),
  homeTime: tx('Temps de trajet prévu', 'Planned travel time', 'Tempo di viaggio previsto'),
  homeEst: tx('Estimation selon la distance, sans trafic ni horaires en direct. Ajuste si tu connais ton trajet.', 'Estimate from the distance, without live traffic or timetables. Adjust it if you know your trip.', 'Stima in base alla distanza, senza traffico né orari in tempo reale. Regolala se conosci il tuo tragitto.'),
  homeEdit: tx('Changer', 'Change', 'Cambia'),
  homeRemove: tx('Je suis déjà à l’aéroport', 'I’m already at the airport', 'Sono già in aeroporto'),
  mapsLink: tx('Itinéraire exact depuis ton adresse (Google Maps)', 'Exact route from your address (Google Maps)', 'Percorso esatto dal tuo indirizzo (Google Maps)'),
  m_metro: tx('Métro / RER', 'Metro / RER', 'Metro / RER'),
  m_bus: tx('Bus', 'Bus', 'Autobus'),
  m_taxi: tx('Taxi / VTC', 'Taxi / ride', 'Taxi / NCC'),
  m_car: tx('Voiture', 'Car', 'Auto'),
  homeTitle: tx('De chez toi à Orly', 'From home to Orly', 'Da casa a Orly'),
  metro1: tx('Rejoins la ligne 14 du métro (par exemple à Châtelet, Gare de Lyon ou Bibliothèque François-Mitterrand) direction Aéroport d’Orly, c’est le terminus.', 'Get to metro line 14 (for example at Châtelet, Gare de Lyon or Bibliothèque François-Mitterrand) towards Aéroport d’Orly, the last stop.', 'Raggiungi la linea 14 della metro (per esempio a Châtelet, Gare de Lyon o Bibliothèque François-Mitterrand) direzione Aéroport d’Orly, il capolinea.'),
  metro2: tx('Un ticket métro normal ne suffit pas pour Orly : prends un ticket « Paris Région » ou utilise ton passe Navigo.', 'A normal metro ticket is not valid to Orly: buy a “Paris Région” ticket or use a Navigo pass.', 'Il biglietto normale della metro non vale per Orly: compra un biglietto “Paris Région” o usa il pass Navigo.'),
  metro3: tx('En sortant du métro, tu es sous Orly 3 (niveau 0). Confirme ici quand tu y es.', 'When you leave the metro you are under Orly 3 (level 0). Confirm here when you are there.', 'Uscito dalla metro sei sotto Orly 3 (livello 0). Conferma qui quando ci sei.'),
  bus1: tx('Plusieurs bus vont à Orly selon ton quartier (par exemple l’Orlybus depuis Denfert-Rochereau). Le lien ci-dessous te donne la ligne exacte.', 'Several buses go to Orly depending on where you are (for example the Orlybus from Denfert-Rochereau). The link below gives the exact line.', 'Diversi autobus vanno a Orly a seconda della zona (per esempio l’Orlybus da Denfert-Rochereau). Il link qui sotto indica la linea esatta.'),
  bus2: tx('Descends à l’arrêt de {t} et confirme ici.', 'Get off at the {t} stop and confirm here.', 'Scendi alla fermata di {t} e conferma qui.'),
  taxi1: tx('Demande à être déposé à {t}, niveau Départs.', 'Ask to be dropped at {t}, Departures level.', 'Chiedi di essere lasciato a {t}, livello Partenze.'),
  taxi2: tx('Prévois plus de temps aux heures de pointe (périphérique et A6).', 'Allow more time at rush hour (ring road and A6).', 'Calcola più tempo nelle ore di punta (tangenziale e A6).'),
  car1: tx('Suis « Aéroport d’Orly » puis « Départs {t} ». Dépose-minute devant le terminal, ou parking (le temps prévu inclut 10 min pour te garer).', 'Follow “Aéroport d’Orly” then “Départs {t}”. Drop-off right in front of the terminal, or a car park (the planned time includes 10 min to park).', 'Segui “Aéroport d’Orly” poi “Départs {t}”. Kiss & fly davanti al terminal, o parcheggio (il tempo previsto include 10 min per parcheggiare).'),
  budget: tx('Ton temps libre', 'Your free time', 'Il tuo tempo libero'),
  budgetLine: tx('{b} min de libre pour tes arrêts (on garde {s} min de sécurité avant la fermeture de la porte).', '{b} min free for your stops ({s} min kept as a safety margin before the gate closes).', '{b} min liberi per le soste ({s} min tenuti come margine prima della chiusura del gate).'),
  budgetUsed: tx('{u} min prévues · reste {r} min', '{u} min planned · {r} min left', '{u} min previsti · restano {r} min'),
  budgetOver: tx('{u} min prévues : {r} min de trop', '{u} min planned: {r} min too many', '{u} min previsti: {r} min di troppo'),
  budgetNone: tx('Pas de temps libre : va directement à la porte.', 'No free time: go straight to the gate.', 'Niente tempo libero: vai dritto al gate.'),
  budgetHint: tx('Ajoute des arrêts : on te propose resto 15 min, café 20 min, shopping 10 min. Si tu rallonges un arrêt, le temps est repris sur les autres.', 'Add stops: we suggest 15 min for a meal, 20 min for a coffee, 10 min for shopping. Make one stop longer and the time is taken from the others.', 'Aggiungi soste: proponiamo 15 min per mangiare, 20 min per un caffè, 10 min per lo shopping. Se allunghi una sosta, il tempo viene tolto alle altre.'),
  budgetSpread: tx('Répartir tout mon temps libre', 'Use all my free time', 'Distribuisci tutto il tempo libero'),
  startAtAirport: tx('Je commence le parcours à', 'I start the route at', 'Inizio il percorso alle'),
  startFrom: tx('Je pars de', 'I start from', 'Parto da'),
  backApp: tx('Retour à Sully', 'Back to Sully', 'Torna a Sully'),
  demoNote: tx('Vol du programme d’Orly. Porte simulée tant qu’elle n’est pas publiée : vérifie-la sur les écrans.', 'Flight from the Orly programme. The gate is simulated until it is published: check it on the screens.', 'Volo del programma di Orly. Gate simulato finché non è pubblicato: controllalo sugli schermi.'),
  passTitle: tx('Contrôle des passeports', 'Passport control', 'Controllo passaporti'),
  pass1: tx('Vol hors espace Schengen : présente ton passeport (ou les sas PARAFE si ton passeport est biométrique).', 'Flight outside the Schengen area: show your passport (or use the PARAFE e-gates with a biometric passport).', 'Volo fuori dall’area Schengen: mostra il passaporto (o usa i varchi PARAFE con passaporto biometrico).'),
  pass2: tx('Garde ta carte d’embarquement à la main, on peut te la demander.', 'Keep your boarding pass ready, you may be asked for it.', 'Tieni pronta la carta d’imbarco, potrebbero chiedertela.'),
  toPass: tx('le contrôle des passeports', 'passport control', 'il controllo passaporti'),
  cPass: tx('J’ai passé les passeports', 'I’m through passport control', 'Ho passato il controllo passaporti'),
  startAt: tx('Je pars de chez moi à', 'I leave home at', 'Parto da casa alle'),
  startNow: tx('Maintenant', 'Now', 'Adesso'),
  stepN: tx('Étape {i} sur {n}', 'Step {i} of {n}', 'Tappa {i} di {n}'),
  lvl: tx('niv. {l}', 'lvl {l}', 'liv. {l}'),
  level: tx('niveau', 'level', 'livello'),
  cArrived: tx('Je suis enfin arrivé à la porte {g}', 'I’ve finally arrived at gate {g}', 'Sono finalmente arrivato al gate {g}'),
  cOrly: tx('Je suis arrivé à Orly', 'I’m at Orly', 'Sono arrivato a Orly'),
  cSec: tx('J’ai passé la sûreté', 'I’m through security', 'Ho passato i controlli'),
  cNext: tx('C’est fait, étape suivante', 'Done, next step', 'Fatto, tappa successiva'),
  prev: tx('Revenir à l’étape précédente', 'Back to the previous step', 'Torna alla tappa precedente'),
  all: tx('Tout le parcours', 'The whole route', 'Tutto il percorso'),
  done: tx('fait', 'done', 'fatto'),
  onSite: tx('{n} min sur place', '{n} min there', '{n} min sul posto'),
  walkMin: tx('{n} min à pied', '{n} min walk', '{n} min a piedi'),
  rideMin: tx('{n} min de trajet', '{n} min ride', '{n} min di viaggio'),
  addFood: tx('Ajouter un arrêt manger', 'Add a food stop', 'Aggiungi una sosta cibo'),
  addShop: tx('Ajouter un arrêt shopping', 'Add a shopping stop', 'Aggiungi una sosta shopping'),
  pickHint: tx('Uniquement les lieux accessibles pour ton vol. Classés par détour. « Après la sûreté » = plus près de la porte {g} (conseillé quand c’est serré). Le temps sur place est réglable ensuite.', 'Only places you can reach for your flight. Sorted by detour. “After security” = closer to gate {g} (best when time is short). You can adjust the time there afterwards.', 'Solo i posti raggiungibili per il tuo volo. Ordinati per deviazione. “Dopo i controlli” = più vicino al gate {g} (meglio se hai poco tempo). Il tempo sul posto si può regolare dopo.'),
  after: tx('Après la sûreté (près de la porte)', 'After security (near the gate)', 'Dopo i controlli (vicino al gate)'),
  before: tx('Avant la sûreté', 'Before security', 'Prima dei controlli'),
  afterShort: tx('après la sûreté', 'after security', 'dopo i controlli'),
  beforeShort: tx('avant la sûreté', 'before security', 'prima dei controlli'),
  onWay: tx('sur le chemin', 'on the way', 'sulla strada'),
  detour: tx('+{n} min de détour', '+{n} min detour', '+{n} min di deviazione'),
  more: tx('Voir plus d’options (autres terminaux)', 'Show more options (other terminals)', 'Mostra altre opzioni (altri terminal)'),
  stuck: tx('Si ça coince', 'If something goes wrong', 'Se qualcosa va storto'),
  stuck1: tx('Perdu ? Les agents de l’aéroport et les points « Information » t’orientent. Dis « porte {g}, {t} ».', 'Lost? Airport staff and “Information” desks will help. Say “gate {g}, {t}”.', 'Perso? Il personale dell’aeroporto e i punti “Information” ti aiutano. Di’ “gate {g}, {t}”.'),
  stuck2: tx('Pas de réseau ou plus de batterie ? Fais une capture d’écran de cette page maintenant.', 'No signal or low battery? Take a screenshot of this page now.', 'Niente rete o batteria scarica? Fai ora uno screenshot di questa pagina.'),
  stuck3: tx('Suis les panneaux « Toutes portes / All gates » pour aller à la sûreté.', 'Follow the “Toutes portes / All gates” signs to reach security.', 'Segui i cartelli “Toutes portes / All gates” per arrivare ai controlli.'),
  stuck4: tx('En retard ? Va directement à la porte, ne t’arrête nulle part.', 'Running late? Go straight to the gate, no stops.', 'In ritardo? Vai dritto al gate, senza soste.'),
  note: tx('Prototype Sully. Plan et boutiques : plan officiel parisaeroport.fr. Horaires des boutiques non vérifiés. Temps estimés. Vérifie toujours la porte sur les écrans.', 'Sully prototype. Map and shops: official parisaeroport.fr plan. Shop opening hours not checked. Times are estimates. Always check the gate on the screens.', 'Prototipo Sully. Mappa e negozi: piano ufficiale parisaeroport.fr. Orari dei negozi non verificati. Tempi stimati. Controlla sempre il gate sugli schermi.'),
  restart: tx('Recommencer', 'Start over', 'Ricomincia'),
  restartQ: tx('Effacer ta progression ?', 'Erase your progress?', 'Cancellare i progressi?'),
  secTitle: tx('Contrôle de sûreté {n}', 'Security check {n}', 'Controllo di sicurezza {n}'),
  sec1: tx('Présente ta carte d’embarquement (appli {a}) et ta carte d’identité ou ton passeport.', 'Show your boarding pass ({a} app) and your ID card or passport.', 'Mostra la carta d’imbarco (app {a}) e la carta d’identità o il passaporto.'),
  sec2: tx('Sors les liquides (100 ml max chacun, dans un sachet transparent) et l’ordinateur du sac.', 'Take out liquids (100 ml max each, in a clear bag) and your laptop.', 'Tira fuori i liquidi (max 100 ml ciascuno, in una busta trasparente) e il portatile.'),
  sec3: tx('Enlève ceinture, manteau, montre et vide tes poches dans le bac.', 'Remove belt, coat, watch and empty your pockets into the tray.', 'Togli cintura, cappotto, orologio e svuota le tasche nella vaschetta.'),
  sec4: tx('Vol dans l’espace Schengen : pas de contrôle des passeports après la sûreté.', 'Flight within the Schengen area: no passport control after security.', 'Volo nell’area Schengen: nessun controllo passaporti dopo la sicurezza.'),
  gate1: tx('Embarquement vers {b}, porte fermée vers {c}. Vérifie le numéro de porte sur les écrans, il peut changer.', 'Boarding around {b}, gate closes around {c}. Check the gate number on the screens, it can change.', 'Imbarco verso le {b}, chiusura gate verso le {c}. Controlla il numero del gate sugli schermi, può cambiare.'),
  gate2: tx('Garde la carte d’embarquement et la pièce d’identité à la main.', 'Keep your boarding pass and ID in your hand.', 'Tieni in mano carta d’imbarco e documento.'),
  arriveAt: tx('Arrivée à Orly vers {a}', 'Arrive at Orly around {a}', 'Arrivo a Orly verso le {a}'),
  walkArrive: tx('{n} min à pied · arrivée vers {a}', '{n} min walk · arrive around {a}', '{n} min a piedi · arrivo verso le {a}'),
  leave: tx(' · repars vers {a}', ' · leave around {a}', ' · riparti verso le {a}'),
  youAre: tx('Tu y es :', 'You’re there:', 'Ci sei:'),
  secWait: tx('Attente prévue à la sûreté', 'Expected security wait', 'Attesa prevista ai controlli'),
  stayTime: tx('Temps prévu sur place', 'Planned time there', 'Tempo previsto sul posto'),
  remove: tx('Retirer', 'Remove', 'Rimuovi'),
  toSec: tx('le contrôle de sûreté', 'security', 'i controlli di sicurezza'),
  toGate: tx('la porte {g}', 'gate {g}', 'il gate {g}'),
  doneTitle: tx('Bien arrivé à la porte {g} !', 'You made it to gate {g}!', 'Sei arrivato al gate {g}!'),
  doneAt: tx('Arrivé à {a}. Embarquement vers {b}, porte fermée vers {c}.', 'Arrived at {a}. Boarding around {b}, gate closes around {c}.', 'Arrivato alle {a}. Imbarco verso le {b}, chiusura gate verso le {c}.'),
  bon: tx('Bon vol vers {t} ✈️', 'Have a good flight to {t} ✈️', 'Buon volo per {t} ✈️'),
  beforeBoard: tx('Avant d’embarquer', 'Before boarding', 'Prima dell’imbarco'),
  bb1: tx('Carte d’embarquement ouverte dans l’appli {a}.', 'Boarding pass open in the {a} app.', 'Carta d’imbarco aperta nell’app {a}.'),
  bb2: tx('Carte d’identité ou passeport à la main.', 'ID card or passport in hand.', 'Carta d’identità o passaporto in mano.'),
  bb3: tx('Un seul petit sac sous le siège si tu n’as pas payé de bagage cabine.', 'Only one small under-seat bag unless you paid for a cabin bag.', 'Solo una borsa piccola sotto il sedile se non hai pagato il bagaglio a mano.'),
  bb4: tx('Écoute les annonces : {a} appelle souvent par groupes.', 'Listen to the announcements: {a} often boards by groups.', 'Ascolta gli annunci: {a} spesso imbarca per gruppi.'),
  restartTrip: tx('Recommencer le parcours', 'Restart the route', 'Ricomincia il percorso'),
} satisfies Record<string, Tx>

const fill = (s: string, v: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''))

// Italian for the turn-by-turn lines (built in English by the shared router, then translated).
const IT_GPS: [RegExp, string][] = [
  [/Walk towards/g, 'Cammina verso'], [/, past /g, ', passando davanti a '], [/ after /g, ' dopo '], [/, then go past /g, ', poi passa davanti a '], [/, as far as /g, ', fino a '], [/the toilets/g, 'i bagni'], [/the information kiosk/g, 'il totem informazioni'], [/the information desk/g, 'il punto informazioni'], [/the security check/g, 'il controllo di sicurezza'], [/check-in zone/g, 'zona check-in'], [/Take the lift to level/g, 'Prendi l’ascensore fino al livello'],
  [/Walk (\d+) m/g, 'Cammina per $1 m'], [/, then walk (\d+) m/g, ', poi cammina per $1 m'], [/\btowards\b/g, 'verso'],
  [/Turn left/g, 'Gira a sinistra'], [/Turn right/g, 'Gira a destra'], [/Bear left/g, 'Tieni la sinistra'], [/Bear right/g, 'Tieni la destra'],
  [/Take the lift or escalator to level/g, 'Prendi l’ascensore o la scala mobile fino al livello'], [/landmark:/g, 'riferimento:'],
  [/Information desk/g, 'Punto informazioni'], [/Information kiosk/g, 'Totem informazioni'], [/Toilets/g, 'Bagni'], [/Security check/g, 'Controllo di sicurezza'],
  [/Food & drinks/g, 'Ristorazione'], [/\bShop\b/g, 'Negozio'], [/Check-in/g, 'Check-in'],
]
const itGps = (s: string) => IT_GPS.reduce((a, [r, w]) => a.replace(r, w), s)
const gpsOf = (path: Pt[], target: string, lang: GL): Step[] =>
  walkSteps(path, target, 0, lang === 'fr' ? 'fr' : 'en').map((g) => (lang === 'it' ? { ...g, text: itGps(g.text), sub: g.sub && itGps(g.sub) } : g))
// Shop / food types in Italian (the shared data has French and English).
const IT_TYPE: Record<string, string> = {
  'Coffee shop': 'Caffetteria', Bakery: 'Panetteria', 'Fast food': 'Fast food', Restaurant: 'Ristorante', 'Food & drinks': 'Ristorazione',
  'News, books & tech': 'Giornali, libri, tecnologia', 'Fashion & accessories': 'Moda e accessori', 'Duty free': 'Duty free', 'Fine food': 'Gastronomia',
  'Convenience store': 'Minimarket', Pharmacy: 'Farmacia', 'Currency exchange': 'Cambio valuta', Beauty: 'Bellezza', 'Watches & jewellery': 'Orologi e gioielli', Shop: 'Negozio',
}
const typeOf = (p: Place, lang: GL) => { const s = details(p).subtitle; return lang === 'it' ? IT_TYPE[s.en] ?? s.en : s[lang] }
const labelOf = (p: Place, lang: GL) => { const l = placeLabel(p, lang === 'fr' ? 'fr' : 'en'); return lang === 'it' ? itGps(l) : l }

// ---------------------------------------------------------------------------
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`
// Paris time, whatever the phone's time zone.
const parisMin = (ms: number) => { const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms).split(':').map(Number); return h * 60 + m }
const nowMin = () => parisMin(Date.now())
const walkMinOf = (path: Pt[]) => {
  const lifts = path.filter((p, i) => i > 0 && p.l !== path[i - 1].l).length
  return Math.max(1, Math.ceil((pathLength(path) / WALK + lifts * 45) / 60))
}
const legPath = (a: Pt, b: Pt) => pathTo(dijkstra(nodeOf(a)), nodeOf(b))

interface Saved { stops: { pid: number; min: number }[]; done: number; startId?: string; home?: Home; arrivedAt?: number; secMin: number; /** Planned departure from home, Paris time "HH:MM". Empty = now. */ startAt?: string }
const DEFAULT: Saved = { stops: [], done: 0, secMin: 15 }

// --- Leaving from home: address (French national address base), transport mode, estimated time (adjustable).
type Mode = 'metro' | 'bus' | 'taxi' | 'car'
interface Home { label: string; lat: number; lon: number; mode: Mode; adj: number }
const MODES: Mode[] = ['metro', 'bus', 'taxi', 'car']
const ORLY = { lat: 48.7262, lon: 2.3652 }
const kmTo = (lat: number, lon: number) => {
  const R = 6371, dLat = (ORLY.lat - lat) * Math.PI / 180, dLon = (ORLY.lon - lon) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat * Math.PI / 180) * Math.cos(ORLY.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}
/** Rough door-to-terminal estimate from the straight-line distance (no live traffic or timetables). */
const estimateMin = (km: number, m: Mode) => Math.max(10, Math.round(({ metro: 12 + 2.4 * km, bus: 15 + 3.2 * km, taxi: 8 + 1.7 * km, car: 18 + 1.7 * km })[m] / 5) * 5)
const homeMin = (h: Home) => Math.max(5, estimateMin(kmTo(h.lat, h.lon), h.mode) + h.adj)
/** Where each mode drops you at Orly. */
const arrivalStart = (m: Mode, terminal: string) => (m === 'metro' ? 'm14' : terminal === 'Orly 4' ? 'o4' : 'o1')
async function geocode(q: string): Promise<{ label: string; lat: number; lon: number }[]> {
  const urls = [`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&limit=5`, `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=5`]
  for (const u of urls) {
    try {
      const r = await fetch(u); if (!r.ok) continue
      const j = await r.json() as { features?: { geometry: { coordinates: [number, number] }; properties: { label: string } }[] }
      if (j.features) return j.features.map((f) => ({ label: f.properties.label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }))
    } catch { /* try the next service */ }
  }
  return []
}

// --- Free-time budget shared by the stops. Suggested times per kind of place (Mike's defaults).
const SAFETY_MIN = 10 // kept free before the gate closes
const suggestedMin = (p: Place) => (p.kind === 'shop' ? 10 : p.sub === 'cafe' || p.sub === 'bakery' ? 20 : 15)
/** Change one stop by `d` minutes; if the stops then exceed the budget, take the overflow from the others (longest first, 5 min floor). */
function rebalance(stops: Saved['stops'], idx: number, d: number, budget: number): Saved['stops'] {
  const out = stops.map((x) => ({ ...x }))
  out[idx].min = Math.max(5, out[idx].min + d)
  let over = out.reduce((a, x) => a + x.min, 0) - budget
  while (over > 0) {
    const others = out.map((x, k) => ({ x, k })).filter(({ x, k }) => k !== idx && x.min > 5).sort((a, b) => b.x.min - a.x.min)
    if (!others.length) break
    const take = Math.min(over, others[0].x.min - 5, 5)
    others[0].x.min -= take; over -= take
  }
  // The others are at their minimum: this stop can only grow up to what is left.
  if (over > 0 && d > 0) out[idx].min = Math.max(stops[idx].min, out[idx].min - over)
  return out
}
/** Share the budget between the stops in proportion to their suggested times. */
function spread(stops: Saved['stops'], budget: number): Saved['stops'] {
  const sug = stops.map((x) => { const p = places.find((q) => q.pid === x.pid); return p ? suggestedMin(p) : 10 })
  const tot = sug.reduce((a, b) => a + b, 0) || 1
  return stops.map((x, k) => ({ ...x, min: Math.max(5, Math.floor((budget * sug[k]) / tot)) }))
}

type GStepKind = 'transit' | 'security' | 'passport' | 'stop' | 'gate'
interface GStep { kind: GStepKind; title: string; where?: string; path: Pt[]; walk: number; stay: number; stayEditable?: 'stop' | 'security'; stopIdx?: number; gps: Step[]; extra?: string[]; target?: Pt; link?: { href: string; label: string } }

const ICONS: Record<GStepKind, typeof Plane> = { transit: TrainFront, security: ShieldCheck, passport: BookUser, stop: Utensils, gate: Plane }
const GPS_ICON = { walk: Footprints, left: CornerUpLeft, right: CornerUpRight, lift: ArrowUpDown, security: ShieldCheck, stop: Utensils, gate: Plane }

const pmToHm = (ms: number) => hm(parisMin(ms))
/** A demo flight of the app, as a guided trip. Boarding time is the one the app fixed for "my flight", if any. */
function tripFromFlight(f: Flight): Trip {
  const my = load<{ code: string; boardAt: number; gate?: string } | null>('myTrip', null)
  let boardAt = my && my.code === f.code && my.boardAt > Date.now() - 3600000 ? my.boardAt : 0
  if (!boardAt) {
    const k = 'guideBoard:' + f.code, saved = load<number>(k, 0)
    boardAt = saved > Date.now() - 3600000 ? saved : Date.now() + f.boardInMin * 60000
    save(k, boardAt)
  }
  const gate = my && my.code === f.code && my.gate ? my.gate : f.gate
  return { code: f.code, airline: f.airline, to: `${f.city.en} (${f.iata})`, dep: pmToHm(boardAt + 30 * 60000), gate, terminal: f.terminal,
    board: pmToHm(boardAt), close: pmToHm(boardAt + 20 * 60000), schengen: !f.nonSchengen, start: 'm14', demo: true }
}

export default function Guide({ code }: { code: string }) {
  const trip = useMemo(() => {
    const real = TRIPS[code.replace(/\s+/g, '').toUpperCase()]
    if (real) return real
    const f = findFlight(code)
    return f ? tripFromFlight(f) : null
  }, [code])
  if (!trip) return <main className="guide"><div className="g-card"><h2>Vol introuvable · Flight not found</h2></div></main>
  return <GuideTrip trip={trip} />
}

function GuideTrip({ trip }: { trip: Trip }) {
  const [lang, setLangS] = useState<GL>(() => load<GL>('guideLang', navigator.language?.startsWith('it') ? 'it' : navigator.language?.startsWith('fr') ? 'fr' : 'en'))
  const setLang = (l: GL) => { setLangS(l); save('guideLang', l) }
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  const T = (k: keyof typeof UI, v?: Record<string, string | number>) => fill(UI[k][lang], v)
  const key = 'guide:' + trip.code
  const [s, setS] = useState<Saved>(() => ({ ...DEFAULT, ...load<Saved>(key, DEFAULT) }))
  const set = (f: (x: Saved) => Saved) => setS((x) => { const n = f(x); save(key, n); return n })
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(id) }, [])
  const [picker, setPicker] = useState<null | 'food' | 'shop'>(null)
  const [open, setOpen] = useState<number | null>(null)

  const gate = gates.find((g) => g.name === trip.gate) ?? gates.find((g) => g.terminal === trip.terminal)!
  // Start point: fixed by the trip, else the one chosen here, else ?from= in the link, else the trip default.
  const urlFrom = new URLSearchParams(window.location.search).get('from') ?? undefined
  const startId = s.home ? arrivalStart(s.home.mode, trip.terminal) : trip.fixedStart ? trip.start : [s.startId, urlFrom, trip.start].find((id) => starts.some((x) => x.id === id))!
  const start = starts.find((x) => x.id === startId)!.pt
  const where = (p: Place) => `${p.terminal} · ${UI.level[lang]} ${p.l}`

  // --- Build the whole trip: transit, public stops, security, airside stops, gate.
  const steps = useMemo<GStep[]>(() => {
    const out: GStep[] = []
    if (s.home) {
      const h = s.home, t = trip.terminal
      const lines = h.mode === 'metro' ? [UI.metro1[lang], UI.metro2[lang], UI.metro3[lang]]
        : h.mode === 'bus' ? [UI.bus1[lang], fill(UI.bus2[lang], { t })]
        : h.mode === 'taxi' ? [fill(UI.taxi1[lang], { t }), UI.taxi2[lang]]
        : [fill(UI.car1[lang], { t })]
      const tm = h.mode === 'metro' || h.mode === 'bus' ? 'transit' : 'driving'
      out.push({ kind: 'transit', title: UI.homeTitle[lang], where: `${h.label} · ${UI[`m_${h.mode}`][lang]}`, path: [], walk: homeMin(h), stay: 0, gps: [], extra: lines, target: start,
        link: { href: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(h.label)}&destination=${encodeURIComponent(`Aéroport de Paris-Orly ${t}`)}&travelmode=${tm}`, label: UI.mapsLink[lang] } })
    } else if (trip.transit) out.push({ kind: 'transit', title: trip.transit.title, where: trip.transit.via[lang], path: [], walk: trip.transit.min, stay: 0, gps: [], extra: trip.transit.lines.map((l) => l[lang]), target: start })
    let at: Pt = start
    const goTo = (target: Pt, label: string) => { const p = legPath(at, target); at = target; return { path: p, gps: gpsOf(p, label, lang), walk: walkMinOf(p) } }
    const chosen = s.stops.map((x, i) => ({ ...x, i, place: places.find((p) => p.pid === x.pid)! })).filter((x) => x.place)
    const pub = chosen.filter((x) => zoneOf(x.place) !== 'airside'), air = chosen.filter((x) => zoneOf(x.place) === 'airside')
    const stopStep = (x: (typeof chosen)[number]) => {
      const name = labelOf(x.place, lang)
      const g = goTo(x.place, name)
      out.push({ kind: 'stop', title: name, where: `${typeOf(x.place, lang)} · ${where(x.place)} · ${zoneOf(x.place) === 'airside' ? UI.afterShort[lang] : UI.beforeShort[lang]}`, ...g, stay: x.min, stayEditable: 'stop', stopIdx: x.i, target: x.place })
    }
    pub.forEach(stopStep)
    // Security: the checkpoint of the gate's terminal that is quickest from here to the gate.
    const fromHere = dijkstra(nodeOf(at)), toGate = dijkstra(nodeOf(gate))
    const cp = checkpoints.filter((c) => c.terminal === trip.terminal).map((c) => ({ c, d: fromHere.dist[nodeOf(c)] + toGate.dist[nodeOf(c)] })).filter((x) => isFinite(x.d)).sort((a, b) => a.d - b.d)[0]?.c ?? checkpoints[0]
    const gs = goTo(cp, UI.toSec[lang])
    out.push({ kind: 'security', title: fill(UI.secTitle[lang], { n: cp.name }), where: `${cp.terminal} · ${UI.level[lang]} ${cp.l}`, ...gs, stay: s.secMin, stayEditable: 'security', target: cp,
      extra: [fill(UI.sec1[lang], { a: trip.airline }), UI.sec2[lang], UI.sec3[lang], ...(trip.schengen ? [UI.sec4[lang]] : [])] })
    // Non-Schengen: passport control right after security (desk of the gate's terminal that adds the least walking).
    if (!trip.schengen) {
      const fa = dijkstra(nodeOf(at))
      const desk = borders.filter((b) => b.terminal === trip.terminal).map((b) => ({ b, d: fa.dist[nodeOf(b)] + toGate.dist[nodeOf(b)] })).filter((x) => isFinite(x.d)).sort((a, b) => a.d - b.d)[0]?.b
      if (desk) {
        const gp = goTo(desk, UI.toPass[lang])
        out.push({ kind: 'passport', title: UI.passTitle[lang], where: `${trip.terminal} · ${UI.level[lang]} ${desk.l}`, ...gp, stay: PASSPORT_MIN, target: desk, extra: [UI.pass1[lang], UI.pass2[lang]] })
      }
    }
    air.forEach(stopStep)
    const gg = goTo(gate, fill(UI.toGate[lang], { g: trip.gate }))
    out.push({ kind: 'gate', title: `${UI.gate[lang]} ${trip.gate}`, where: `${trip.terminal} · ${UI.level[lang]} ${gate.l}`, ...gg, stay: 0, target: gate,
      extra: [fill(UI.gate1[lang], { b: trip.board, c: trip.close }), UI.gate2[lang]] })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.stops, s.secMin, s.home, trip.code, lang, startId])

  // --- Clock: planned time at each step, from now.
  const now = nowMin()
  // Times are clock times: a gate closing "00:20" seen at 23:10 is tomorrow.
  const close = toMin(trip.close) + (toMin(trip.close) < nowMin() - 180 ? 1440 : 0)
  const sched: { at: number; leave: number }[] = []
  // Before leaving, plan from the chosen start time; once on the way, from now.
  const planned = s.startAt && s.done === 0 ? toMin(s.startAt) : null
  let tcur = planned ?? now
  steps.forEach((st, i) => {
    if (i < s.done) { sched.push({ at: tcur, leave: tcur }); return }
    const at = tcur + st.walk
    sched.push({ at, leave: at + st.stay }); tcur = at + st.stay
  })
  const arrival = sched[sched.length - 1]?.at ?? now
  const margin = Math.round(close - arrival)
  // Free time for stops: what is left before the gate closes, minus a safety margin, if the stops took no time.
  const stopsMin = steps.reduce((a, x, i) => a + (x.kind === 'stop' && i >= s.done ? x.stay : 0), 0)
  const budget = Math.max(0, Math.floor(close - SAFETY_MIN - (arrival - stopsMin)))
  const changeStop = (idx: number, d: number) => set((x) => ({ ...x, stops: rebalance(x.stops, idx, d, budget) }))
  const finished = s.arrivedAt != null
  const cur = Math.min(s.done, steps.length - 1)
  const st = steps[cur]

  const allLegs = steps.map((x) => x.path).filter((p) => p.length > 1)
  const level = st.path.length ? st.path[0].l : st.target?.l ?? 0
  const [lvl, setLvl] = useState<number | null>(null)
  useEffect(() => setLvl(null), [cur])
  const shownLevel = lvl ?? level
  const markers = [
    { p: start, kind: 'start' as const },
    ...steps.filter((x) => x.kind === 'security').map((x) => ({ p: x.target!, kind: 'security' as const })),
    ...steps.filter((x) => x.kind === 'stop').map((x) => ({ p: x.target!, kind: 'stop' as const })),
    { p: gate, kind: 'gate' as const, label: trip.gate },
  ]

  // --- Food & shop options, with the detour they add.
  const secPt = steps.find((x) => x.kind === 'security')!.target!
  const options = useMemo(() => {
    const fStart = dijkstra(nodeOf(start)), fSec = dijkstra(nodeOf(secPt)), fGate = dijkstra(nodeOf(gate))
    const base = { pub: fStart.dist[nodeOf(secPt)], air: fSec.dist[nodeOf(gate)] }
    // Only what this traveller can really reach:
    // - after security: the airside area behind *his* checkpoint (same terminal, nearer to his checkpoint than to any other);
    // - before security: places in the terminals his walk from the metro goes through, with a short detour.
    const own = checkpoints.find((c) => c.x === secPt.x && c.y === secPt.y && c.l === secPt.l)
    const behindOwn = (p: Place) => {
      if (p.terminal !== trip.terminal || !own) return false
      const d = (c: Pt) => Math.hypot(c.x - p.x, c.y - p.y)
      return checkpoints.every((c) => c === own || d(own) <= d(c))
    }
    const onPath = new Set(legPath(start, secPt).map((q) => terminalOf(q.x, q.y)))
    return places.filter((p) => (p.kind === 'restaurant' || p.kind === 'shop') && p.name).map((p) => {
      const n = nodeOf(p), air = zoneOf(p) === 'airside'
      const extra = air ? fSec.dist[n] + fGate.dist[n] - base.air : fStart.dist[n] + fSec.dist[n] - base.pub
      return { p, air, detour: Math.max(0, Math.round(extra / WALK / 60)), d: details(p) }
    }).filter((o) => isFinite(o.detour) && (o.air ? behindOwn(o.p) : onPath.has(o.p.terminal as ReturnType<typeof terminalOf>) && o.detour <= 8)).sort((a, b) => a.detour - b.detour)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.code, secPt.x, secPt.y, startId])

  const addStop = (p: Place) => {
    set((x) => {
      const used = x.stops.reduce((a, y) => a + y.min, 0)
      // Suggested time, cut to what is left of the free time; if nothing is left, the others give some back.
      const stops = [...x.stops, { pid: p.pid, min: Math.max(5, Math.min(suggestedMin(p), budget - used)) }]
      return { ...x, stops: rebalance(stops, stops.length - 1, 0, budget) }
    })
    setPicker(null)
  }
  const confirm = () => { if (cur >= steps.length - 1) set((x) => ({ ...x, done: steps.length, arrivedAt: Date.now() })); else set((x) => ({ ...x, done: x.done + 1 })); setOpen(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const langBar = (
    <div className="g-lang">{trip.demo && <a className="g-home" href="/"><ChevronLeft size={16} /> {T('backApp')}</a>}{(['en', 'it', 'fr'] as GL[]).map((l) => <button key={l} className={l === lang ? 'on' : ''} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}</div>
  )

  if (finished) return (
    <main className="guide">
      {langBar}
      <section className="g-hero done">
        <SullyLive sequence={['jump', 'idle']} size={110} />
        <h1>{T('doneTitle', { g: trip.gate })}</h1>
        <p>{T('doneAt', { a: hm(parisMin(s.arrivedAt!)), b: trip.board, c: trip.close })}</p>
        <p>{T('bon', { t: trip.to })}</p>
      </section>
      <div className="g-card">
        <h3>{T('beforeBoard')}</h3>
        <ul className="g-list"><li>{T('bb1', { a: trip.airline })}</li><li>{T('bb2')}</li><li>{T('bb3')}</li><li>{T('bb4', { a: trip.airline })}</li></ul>
      </div>
      <button className="g-reset" onClick={() => set(() => ({ ...DEFAULT }))}><RotateCcw size={16} /> {T('restartTrip')}</button>
    </main>
  )

  const confirmLabel = st.kind === 'gate' ? T('cArrived', { g: trip.gate }) : st.kind === 'transit' ? T('cOrly') : st.kind === 'security' ? T('cSec') : st.kind === 'passport' ? T('cPass') : T('cNext')
  return (
    <main className="guide">
      {langBar}
      <section className="g-hero">
        <div className="g-flight"><Plane size={18} /> {trip.airline} {trip.code} → {trip.to}</div>
        {trip.demo && <div className="g-demo">{T('demoNote')}</div>}
        <div className="g-gate"><span>{T('gate')}</span><b>{trip.gate}</b><span>{trip.terminal}</span></div>
        <div className="g-times">
          <div><small>{T('dep')}</small><b>{trip.dep}</b></div>
          <div><small>{T('board')}</small><b>{trip.board}</b></div>
          <div><small>{T('close')}</small><b>{trip.close}</b></div>
        </div>
        {s.done === 0 && (
          <StartTime value={s.startAt} now={now} label={trip.transit || s.home ? T('startAt') : T('startAtAirport')} nowLabel={T('startNow')} onChange={(v) => set((x) => ({ ...x, startAt: v }))} />
        )}
        {s.done === 0 && <HomePanel home={s.home} T={T} onChange={(h) => set((x) => ({ ...x, home: h, stops: h?.mode !== x.home?.mode ? [] : x.stops }))} />}
        {s.done === 0 && !trip.fixedStart && !s.home && (
          <div className="g-from"><span>{T('startFrom')}</span>
            <div className="g-quick">{starts.map((x) => <button key={x.id} className={x.id === startId ? 'on' : ''} onClick={() => set((y) => ({ ...y, startId: x.id, stops: [] }))}>{x.label[lang === 'it' ? 'en' : lang]}</button>)}</div>
          </div>
        )}
        <div className={'g-margin ' + (margin >= 10 ? 'ok' : margin >= 0 ? 'tight' : 'late')}>
          <Clock size={16} /> {margin >= 0 ? T('ok', { a: hm(arrival), n: margin }) : T('late', { a: hm(arrival), n: -margin })}
        </div>
      </section>

      <section className="g-card g-current">
        <div className="g-stepn">{T('stepN', { i: cur + 1, n: steps.length })}</div>
        <div className="g-head">
          <span className={'g-ico big ' + st.kind}>{(() => { const I = ICONS[st.kind]; return <I size={22} /> })()}</span>
          <div>
            <h2>{st.title}</h2>
            {st.where && <div className="muted"><MapPin size={12} /> {st.where}</div>}
            <div className="g-when">{st.kind === 'transit' ? T('arriveAt', { a: hm(sched[cur].at) }) : T('walkArrive', { n: st.walk, a: hm(sched[cur].at) })}{st.stay ? T('leave', { a: hm(sched[cur].leave) }) : ''}</div>
          </div>
        </div>
        <div className="g-map">
          <MapView level={shownLevel} routes={[...allLegs.map((p) => ({ path: p, active: false })), ...(st.path.length > 1 ? [{ path: st.path, active: true }] : [])]} markers={markers} dot={st.kind === 'transit' ? start : st.path[0]} />
          <div className="g-levels">{[...new Set([...st.path.map((p) => p.l), level])].sort().map((l) => <button key={l} className={l === shownLevel ? 'on' : ''} onClick={() => setLvl(l)}>{T('lvl', { l })}</button>)}</div>
        </div>
        <Instructions st={st} youAre={T('youAre')} />
        <StayEdit st={st} set={set} label={st.stayEditable === 'security' ? T('secWait') : T('stayTime')} onStop={changeStop} />
        <button className="primary g-confirm" onClick={confirm}><Check size={20} /> {confirmLabel}</button>
        {cur > 0 && <button className="g-back" onClick={() => set((x) => ({ ...x, done: Math.max(0, x.done - 1) }))}>{T('prev')}</button>}
      </section>

      <section className="g-card">
        <h3>{T('all')}</h3>
        <ol className="g-timeline">
          {steps.map((x, i) => {
            const Icon = ICONS[x.kind]
            const isOpen = open === i
            return (
              <li key={i} className={i < cur ? 'past' : i === cur ? 'now' : ''}>
                <button className="g-row" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
                  <span className={'g-ico ' + x.kind}>{i < cur ? <Check size={14} /> : <Icon size={14} />}</span>
                  <span className="g-rowtxt"><b>{x.title}</b><small>{i < cur ? T('done') : `${hm(sched[i].at)}${x.stay ? ` → ${hm(sched[i].leave)} (${T('onSite', { n: x.stay })})` : ''} · ${x.kind === 'transit' ? T('rideMin', { n: x.walk }) : T('walkMin', { n: x.walk })}`}</small></span>
                  {x.kind === 'stop' && i >= cur && <span className="g-x" role="button" aria-label={T('remove')} onClick={(e) => { e.stopPropagation(); set((y) => ({ ...y, stops: y.stops.filter((_, k) => k !== x.stopIdx) })) }}><X size={16} /></span>}
                  {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {isOpen && <div className="g-rowbody"><Instructions st={x} youAre={T('youAre')} /><StayEdit st={x} set={set} label={x.stayEditable === 'security' ? T('secWait') : T('stayTime')} onStop={changeStop} /></div>}
              </li>
            )
          })}
        </ol>
        <div className="g-budget">
          <h4>{T('budget')}</h4>
          {budget <= 0 ? <p className="g-bad">{T('budgetNone')}</p> : <>
            <p>{T('budgetLine', { b: budget, s: SAFETY_MIN })}</p>
            {(() => {
              const used = s.stops.reduce((a, x, k) => a + (steps.some((y, i) => y.kind === 'stop' && y.stopIdx === k && i >= s.done) ? x.min : 0), 0)
              const stopSteps = steps.filter((y, i) => y.kind === 'stop' && i >= s.done)
              return <>
                <div className="g-bar" aria-hidden>{stopSteps.map((y) => <span key={y.stopIdx} style={{ flexGrow: y.stay }} title={y.title}>{y.stay >= 8 ? `${y.title} ${y.stay}′` : ''}</span>)}<i style={{ flexGrow: Math.max(0, budget - used) }} /></div>
                <p className={used > budget ? 'g-bad' : 'muted'}>{used > budget ? T('budgetOver', { u: used, r: used - budget }) : T('budgetUsed', { u: used, r: budget - used })}</p>
                {stopSteps.length > 0 && used !== budget && <button className="g-more" onClick={() => set((x) => ({ ...x, stops: spread(x.stops, budget) }))}>{T('budgetSpread')}</button>}
              </>
            })()}
            <p className="hint">{T('budgetHint')}</p>
          </>}
        </div>
        <div className="g-add">
          <button onClick={() => setPicker(picker === 'food' ? null : 'food')} className={picker === 'food' ? 'on' : ''}><Utensils size={16} /> {T('addFood')}</button>
          <button onClick={() => setPicker(picker === 'shop' ? null : 'shop')} className={picker === 'shop' ? 'on' : ''}><ShoppingBag size={16} /> {T('addShop')}</button>
        </div>
        {picker && (
          <div className="g-picker">
            <p className="hint">{T('pickHint', { g: trip.gate })}</p>
            {(['air', 'pub'] as const).map((side) => {
              const list = options.filter((o) => (picker === 'food' ? o.p.kind === 'restaurant' : o.p.kind === 'shop') && (side === 'air') === o.air)
              const shown = list
              return list.length ? (
                <div key={side}>
                  <h4>{side === 'air' ? T('after') : T('before')}</h4>
                  <ul className="g-opts">
                    {shown.map((o) => {
                      const I = o.d.icon
                      const already = s.stops.some((x) => x.pid === o.p.pid)
                      return (
                        <li key={o.p.pid}>
                          <button disabled={already} onClick={() => addStop(o.p)}>
                            <span className="g-ico stop"><I size={14} /></span>
                            <span className="g-rowtxt"><b>{labelOf(o.p, lang)}</b><small>{typeOf(o.p, lang)} · {where(o.p)} · {o.detour <= 1 ? T('onWay') : T('detour', { n: o.detour })} · {T('onSite', { n: suggestedMin(o.p) })}</small></span>
                            {already ? <Check size={16} /> : <Plus size={16} />}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null
            })}
          </div>
        )}
      </section>

      <section className="g-card">
        <h3>{T('stuck')}</h3>
        <ul className="g-list"><li>{T('stuck1', { g: trip.gate, t: trip.terminal })}</li><li>{T('stuck2')}</li><li>{T('stuck3')}</li><li>{T('stuck4')}</li></ul>
        <p className="hint">{T('note')}</p>
        <button className="g-reset" onClick={() => { if (ask(T('restartQ'))) set(() => ({ ...DEFAULT })) }}><RotateCcw size={16} /> {T('restart')}</button>
      </section>
    </main>
  )
}
const ask = (q: string) => { try { return window.confirm(q) } catch { return true } }

function Instructions({ st, youAre }: { st: GStep; youAre: string }) {
  return (
    <>
      {st.gps.length > 0 && (
        <ol className="g-gps">
          {st.gps.map((g, i) => { const I = GPS_ICON[g.kind as keyof typeof GPS_ICON] ?? Footprints; return <li key={i}><I size={16} /><span>{g.text}{g.sub ? <small> · {g.sub}</small> : null}</span></li> })}
          <li><MapPin size={16} /><span>{youAre} <b>{st.title}</b></span></li>
        </ol>
      )}
      {st.extra && <ul className="g-list">{st.extra.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {st.link && <a className="g-maps" href={st.link.href} target="_blank" rel="noreferrer"><Navigation size={16} /> {st.link.label}</a>}
    </>
  )
}

function StayEdit({ st, set, label, onStop }: { st: GStep; set: (f: (x: Saved) => Saved) => void; label: string; onStop: (idx: number, d: number) => void }) {
  if (!st.stayEditable) return null
  const change = (d: number) => (st.stayEditable === 'security' ? set((x) => ({ ...x, secMin: Math.max(5, x.secMin + d) })) : onStop(st.stopIdx!, d))
  return (
    <div className="g-stay">
      <span>{label}</span>
      <button aria-label="−" onClick={() => change(-5)}><Minus size={16} /></button>
      <b>{st.stay} min</b>
      <button aria-label="+" onClick={() => change(5)}><Plus size={16} /></button>
    </div>
  )
}

/** Departure time: type it (11h58, 1158, 11:58…) or tap a quick choice. */
function StartTime({ value, now, label, nowLabel, onChange }: { value?: string; now: number; label: string; nowLabel: string; onChange: (v?: string) => void }) {
  const shown = value ?? hm(now)
  const [text, setText] = useState(shown)
  const [editing, setEditing] = useState(false)
  useEffect(() => { if (!editing) setText(shown) }, [shown, editing])
  const parse = (t: string) => {
    const d = t.replace(/[^0-9]/g, '')
    if (!d) return undefined
    const h = d.length <= 2 ? Number(d) : Number(d.slice(0, d.length - 2)), m = d.length <= 2 ? 0 : Number(d.slice(-2))
    return h < 24 && m < 60 ? hm(h * 60 + m) : null
  }
  const commit = (t: string) => { const v = parse(t); if (v !== null) onChange(v); setEditing(false) }
  const base = Math.ceil(now)
  return (
    <div className="g-start">
      <label><span>{label}</span>
        <input type="text" inputMode="numeric" placeholder="11:55" value={text} aria-label={label}
          onFocus={(e) => { setEditing(true); e.target.select() }}
          onChange={(e) => { setText(e.target.value); const v = parse(e.target.value); if (v && e.target.value.replace(/[^0-9]/g, '').length >= 3) onChange(v) }}
          onBlur={(e) => commit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      </label>
      <div className="g-quick">
        <button className={!value ? 'on' : ''} onClick={() => onChange(undefined)}>{nowLabel}</button>
        {[5, 10, 15, 30].map((n) => { const v = hm(base + n); return <button key={n} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>+{n} min</button> })}
      </div>
    </div>
  )
}

/** "I'm leaving from home": address search, transport mode, adjustable travel time. */
function HomePanel({ home, T, onChange }: { home?: Home; T: (k: keyof typeof UI, v?: Record<string, string | number>) => string; onChange: (h?: Home) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [res, setRes] = useState<{ label: string; lat: number; lon: number }[] | null>(null)
  useEffect(() => {
    if (q.trim().length < 4) { setRes(null); return }
    let live = true
    const id = setTimeout(() => { geocode(q).then((r) => live && setRes(r)) }, 300)
    return () => { live = false; clearTimeout(id) }
  }, [q])
  if (!home && !open) return <button className="g-homebtn" onClick={() => setOpen(true)}><MapPin size={16} /> {T('fromHome')}</button>
  if (!home || open) return (
    <div className="g-from g-home-edit">
      <span>{T('fromHome')}</span>
      <div className="g-search"><Search size={16} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('homePh')} aria-label={T('homePh')} /></div>
      {res && res.length === 0 && <small>{T('homeNone')}</small>}
      {res && res.length > 0 && <ul className="g-sugg">{res.map((r) => <li key={r.label}><button onClick={() => { onChange({ label: r.label, lat: r.lat, lon: r.lon, mode: home?.mode ?? 'metro', adj: 0 }); setOpen(false); setQ('') }}>{r.label}</button></li>)}</ul>}
      <div className="g-quick">
        {home && <button onClick={() => setOpen(false)}>✕</button>}
        <button onClick={() => { onChange(undefined); setOpen(false) }}>{T('homeRemove')}</button>
      </div>
    </div>
  )
  const km = kmTo(home.lat, home.lon)
  return (
    <div className="g-from">
      <div className="g-homerow"><MapPin size={16} /><span>{home.label}</span><button onClick={() => setOpen(true)}>{T('homeEdit')}</button></div>
      <span>{T('homeHow')}</span>
      <div className="g-quick">{MODES.map((m) => <button key={m} className={m === home.mode ? 'on' : ''} onClick={() => onChange({ ...home, mode: m, adj: 0 })}>{T(`m_${m}`)} · {estimateMin(km, m)} min</button>)}</div>
      <div className="g-stay dark"><span>{T('homeTime')}</span>
        <button aria-label="−" onClick={() => onChange({ ...home, adj: home.adj - 5 })}><Minus size={16} /></button>
        <b>{homeMin(home)} min</b>
        <button aria-label="+" onClick={() => onChange({ ...home, adj: home.adj + 5 })}><Plus size={16} /></button>
      </div>
      <small className="g-demo">{T('homeEst')}</small>
      <button className="g-link" onClick={() => onChange(undefined)}>{T('homeRemove')}</button>
    </div>
  )
}
