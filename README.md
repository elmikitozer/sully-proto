# Sully, prototype Orly

Web app React + TypeScript (Vite). Vercel builds it from this repo on every push (`vercel.json`): `main` goes to https://sully-proto.vercel.app, every PR gets a preview link.

```bash
npm ci
npm run dev     # http://localhost:5173
npm run build   # type check + production build in dist/
npm run lint
```

## Code
- `prep_data.py`: turns Baptiste's data (`orly-3d-passation/visualiser/public/orly_*.json`) into `src/data.json`: floor plans of levels -1 to 2, walkable grid (zones minus walls, 1.5 m cells), POIs (security, food, toilets, info, gates), lifts.
- `src/router.ts`: multi-level Dijkstra on the grid, lifts link the levels, path smoothing.
- `src/model.ts`: demo flights, gates (real positions, made-up numbers), security checkpoint choice (walk + simulated queue), stops chosen by the traveller (`plan`, and `stopOptions`: each candidate place with the minutes it adds).
- `src/Stops.tsx`: stop picker (which café, which toilets), with the time each one adds. `src/departure.ts`: leaving from an address (national address base, transport mode, estimated time; start id `home`). `src/Voice.tsx`: voice search (browser speech recognition) in the search fields.
- `src/route.ts`: URL of each screen (`/`, `/flight/TO4758?from=m14&stop=212,87` (stops are place ids), `/flight/SL1204/go`), browser back button.
- `src/storage.ts`: what the app remembers between visits (language, start point, last trip).
- `src/App.tsx`, `src/MapView.tsx`: Home / Trip / Guidance screens, SVG map, FR/EN.

## Flights, profile, position
- `src/flights-data.ts`: the real Paris-Orly departure programme of Monday 7 Dec 2026 (flight number, airline, destination, scheduled time), replayed every day. The home screen suggests two departures about 2, 3 and 4 hours ahead and never one that has left. Not live: no delays, no cancellations. Gates are not published in advance, so `simGate` in `src/model.ts` gives each flight a plausible gate of its airline's terminal, shown as simulated; the traveller can type the real one in "My flight". A flight that is not in the programme is entered by hand (gate + boarding time).
- `src/profile.ts`: passenger profile ("Who's travelling?"). Sets walking speed, margin before boarding, time per lift, the security lane (Accès N° 1, reduced mobility) and which ideas come first.
- `src/Position.tsx`, `positionOf` in `src/model.ts`: "You are here". `/?from=p<pid>` (the link behind a QR code shown on each place page) opens the app positioned at that place, before or after security; the traveller can also pick what they see around them.

- Checked bag (`plan(..., { bag: true })` in `src/model.ts`): the trip starts at the nearest check-in zone of the terminal, with the usual bag-drop deadline (1 h before departure, an estimate). The airline's exact zone is not known.
- Directions (`walkSteps` in `src/App.tsx`): told by landmarks first ("turn left after Paul, past Relay"), distance in brackets.
- `src/rewards.ts`, `src/Rewards.tsx`: Extime Rewards mock-up. Fictional points stored on the device for using the app (guidance completed, offer opened, QR scanned, profile given). Not connected to the real programme.

## Data sources

- Floor plans and lifts: public parisaeroport.fr map, via `prep_data.py`.
- Every point of interest (gates, security checkpoints, passport control, check-in, shops, food outlets, toilets, services, transport), with its official name, category, terminal and public / restricted zone: the airport's public interactive plan (parisaeroport.fr/planpoi), read on 25 Nov 2026 into `data/adp_orly_poi.txt` and built by `tools/build_pois.py` into `src/pois.json`. Not open data: fine for a student prototype, ask ADP before any public launch. No ADP photo or description text is copied.
- Flights: public Orly departure boards read on 7 Dec 2026 (schedule snapshot). Airline terminals: airportsdata.net (updated 27 Nov 2026). Gates, queue times and offers are simulated.
- Photos of named shops and food outlets: Google Places API (New), through `api/photo.ts`. Set `GOOGLE_PLACES_KEY` in the Vercel project; without it the app shows its illustrations.
