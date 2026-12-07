# Sully, prototype Orly

Web app React + TypeScript (Vite). Vercel builds it from this repo on every push (`vercel.json`): `main` goes to https://sully-proto.vercel.app, every PR gets a preview link.

```bash
npm ci
npm run dev     # http://localhost:5173
npm run build   # type check + production build in dist/
npm run lint
```

## Code
- `prep_data.py`: turns Baptiste's data (`orly-3d-passation/visualiser/public/orly_*.json`) into `data/floorplan.json`: floor plans of levels -1 to 2 (zone and structure polygons) and lifts. Run from the repo root.
- `tools/build_map.py`: builds `src/map.json`, the only map file the app loads, from `data/floorplan.json` and `src/pois.json` (see "Map and routes" below). Run from the repo root: `python3 tools/build_map.py` (about 40 s; needs numpy, scipy, scikit-image, shapely, networkx, pillow). `--debug DIR` writes a picture of each level's walkways.
- `src/router.ts`: Dijkstra on the walkway network, lifts link the levels, security checkpoints link the two zones; route smoothing, and `runsOf` (the straight stretches the directions are told by).
- `src/model.ts`: demo flights, gates (real positions, made-up numbers), security checkpoint choice (walk + simulated queue), stops chosen by the traveller (`plan`, and `stopOptions`: each candidate place with the minutes it adds).
- `src/Stops.tsx`: stop picker (which café, which toilets), with the time each one adds. `src/departure.ts`: leaving from an address (national address base, transport mode, estimated time; start id `home`). `src/Voice.tsx`: voice search (browser speech recognition) in the search fields.
- `src/route.ts`: URL of each screen (`/`, `/flight/TO4758?from=m14&stop=212,87` (stops are place ids), `/flight/SL1204/go`), browser back button.
- `src/storage.ts`: what the app remembers between visits (language, start point, last trip).
- `src/App.tsx`, `src/MapView.tsx`: Home / Trip / Guidance screens, SVG map, FR/EN.

## Map and routes
`tools/build_map.py` reads the floor plans once and writes what the app needs:
- **What is where.** Every zone polygon of the plan is sorted into public floor, restricted floor (after security) or outdoor ground (roads, forecourts, car parks), by hand for the big areas (`CFG` at the top of the script) and by containment for the rest. The public / restricted flag the airport gives each place is the reference.
- **Walkways.** The centre line of every corridor and hall, per level and per side of security, plus short cuts across open halls where two points see each other. Every place, lift and start point is tied to the nearest walkway. A route follows this network, so it stays in the corridors and never crosses a shop, a wall or the road outside.
- **Security.** The public side and the restricted side are linked only at the security checkpoints, one way. A lift links two levels only when both ends are on the same side. So a trip to a gate goes through a real checkpoint, and nothing in the restricted zone is offered as reachable "before security".
- **Assumed, not in the plan:** the stairs down to the bus gates (A01-A05, C09, C10), listed in `STAIRS`. The baggage reclaim halls (arrivals) are not linked to the public side.
- **Drawn shapes:** ground, building outline, public and restricted floors, rooms tinted by what they hold (shop, food, toilets, lounge, check-in desks), thin walls. `src/MapView.tsx` draws them; colours are the `--m-*` tokens in `src/index.css` (light and dark).

## Flights, profile, position
- `src/flights-data.ts`: the real Paris-Orly departure programme of Monday 7 Dec 2026 (flight number, airline, destination, scheduled time), replayed every day. The home screen suggests two departures about 2, 3 and 4 hours ahead and never one that has left. Not live: no delays, no cancellations. Gates are not published in advance, so `simGate` in `src/model.ts` gives each flight a plausible gate of its airline's terminal, shown as simulated; the traveller can type the real one in "My flight". A flight that is not in the programme is entered by hand (gate + boarding time).
- `src/profile.ts`: passenger profile ("Who's travelling?"). Sets walking speed, margin before boarding, time per lift, the security lane (Accès N° 1, reduced mobility) and which ideas come first.
- `src/Position.tsx`, `positionOf` in `src/model.ts`: "You are here". `/?from=p<pid>` (the link behind a QR code shown on each place page) opens the app positioned at that place, before or after security; the traveller can also pick what they see around them.

- Checked bag (`plan(..., { bag: true })` in `src/model.ts`): the trip starts at the nearest check-in zone of the terminal, with the usual bag-drop deadline (1 h before departure, an estimate). The airline's exact zone is not known.
- Directions (`walkSteps` in `src/App.tsx`): told by landmarks first ("turn left after Paul, past Relay"), distance in brackets.
- `src/rewards.ts`, `src/Rewards.tsx`: Extime Rewards mock-up. Fictional points stored on the device for using the app (guidance completed, offer opened, QR scanned, profile given). Not connected to the real programme.

## Data sources

- Floor plans and lifts: public parisaeroport.fr map, via `prep_data.py` (`data/floorplan.json`), then `tools/build_map.py`.
- Every point of interest (gates, security checkpoints, passport control, check-in, shops, food outlets, toilets, services, transport), with its official name, category, terminal and public / restricted zone: the airport's public interactive plan (parisaeroport.fr/planpoi), read on 25 Nov 2026 into `data/adp_orly_poi.txt` and built by `tools/build_pois.py` into `src/pois.json`. Not open data: fine for a student prototype, ask ADP before any public launch. No ADP photo or description text is copied.
- Flights: public Orly departure boards read on 7 Dec 2026 (schedule snapshot). Airline terminals: airportsdata.net (updated 27 Nov 2026). Gates, queue times and offers are simulated.
- Photos of named shops and food outlets: Google Places API (New), through `api/photo.ts`. Set `GOOGLE_PLACES_KEY` in the Vercel project; without it the app shows its illustrations.

## Brand (Sully logo)

- Source: `data/brand/logo.jpg` (flat image, navy background). `python3 tools/brand_assets.py` (numpy, scipy, pillow) cuts it into `public/brand/`: the dog in two layers (body, tail), the head (icons), the clay wordmark, the plane.
- `src/Sully.tsx`: `SullyDog` (moods `idle`, `happy`, `think`, `sleep`, `alert`), `SullyHead`, `Wordmark`, `Lockup` (the logo rebuilt live: trail, plane, dog). Animations are CSS, in `src/index.css` under "Sully, the dog", and stop with reduced motion.
- Colours and type are the tokens at the top of `src/index.css`: navy `#0d1033`, orange `#f08a35`, cream `#fbf1e1`, gold `#f2b632`; Fredoka for titles, Nunito for text. One dark theme.
- Extra poses (talk, trot, point, proud, sleep) were generated with ChatGPT from the logo: raw files in `data/brand/poses/`, cleaned by `python3 tools/brand_poses.py` into `public/brand/dog-<pose>.webp`. Each is one flat image, so they move as a whole; only the logo dog wags its tail.
- Real moves: `tools/brand_blink.py` paints closed eyelids over the logo dog (`dog-blink`, `dog-wink`: blink every ~4 s, wink every ~11 s). `tools/brand_puppet.py` cuts the talking pose into a puppet (`talk-body`, `talk-tail`, `talk-jaw`, `talk-arm`): the jaw chatters while `SullySays` types its bubble, the paw waves, the tail wags. Both need opencv-python-headless / scipy.
- AI video clips (Kling, green background) live in `data/brand/clips/`. `python3 tools/brand_clips.py <clip.mp4> public/brand/<name>-sheet.webp` keys the green, finds the cleanest loop and writes a sprite strip; `SullyRun` plays the run cycle with CSS `steps()` (works on every browser, iPhone included), `RunIn` makes him run in from the screen edge before the sitting dog takes over.
- Live dog from video: `python3 tools/brand_video.py <clip> public/brand/video/<name>.mp4 [--loop]` keys a green-screen clip into a "stacked alpha" H.264 MP4 (colour on top, mask below, one fixed scale for all clips). `src/SullyLive.tsx` plays a sequence of clips on one WebGL canvas (last one loops; a tap plays wink or jump). Clip sizes are listed in `CLIPS` there.
