# Changelog

## v3.6.0 — 2026-12-11
- Welcomers: friends and family come to meet arriving parties, timed by when they expect them out, wait in a "Welcomers" area, greet them and leave together. Share met, group size, how early they come and greeting time are settings (all arrivals, per airline, per flight).
- Arrival settings now follow the same airline → flight pattern as departures: blank on the airline = the value for all arrivals, a flight's ⚙ overrides both.
- Passenger kinds: business, holidaymaker, keen shopper, budget, nervous flyer, family. Each has its own appetite for shops, food and toilets and its own spend. Every five minutes of waiting airside, each passenger may decide to go somewhere, so the longer the wait, the likelier a visit; the toilet need grows with time since arriving. Mix and rates are settings.
- HTML report: key figures, findings ("what to look at"), flights and passengers per hour, people in the building over the day, waits against targets, utilisation of every unit, queues, departures, arrivals, belts, venues, passenger kinds, floor plans with the day's footfall. Self-contained, prints to PDF.
- Baseline comparison: keep the current layout as a baseline (or pick a saved scenario file), change things, and the report shows every key figure against it.
- Record the view as a video (WebM) for presentations.
- Sample terminal: meeting hall behind the customs doors; bigger toilets A.

## v3.5.0 — 2026-12-10
- Arrivals: arrival doors (air bridge or remote stand by bus), deboarding rate, one-way gates for Schengen, arrival passport control (booths, EU booth, e-gates) for non-Schengen, baggage carousels, random customs checks, arrivals exits.
- Bags: first bag after a set delay, then at the aircraft unloading rate; each carousel feeds bags at its own rate and shares it between the flights on it. One flight per carousel, several flights per carousel allowed. Passengers wait round the belt until their own bags are on it, then carry them out.
- Arrival settings for all flights, overridable per flight (doors open, deboarding, first bag, unloading, share with bags, bags per passenger, customs %, door, belt).
- Arrivals results: door-to-exit times, waiting at the belt, first/last bag and first/last passenger out per flight, belt use, customs checks. Also in the summary for Claude.
- Queues link to units by dragging from the queue's exit node in the plan; link lines are drawn. Shared queues now send the next party to the unit that has been free longest (or nearest, in link order, random).
- Live heat maps: people per m² right now, and a fading trail of where people walked in the last 10 minutes.
- Sample terminal: closed arrival corridors upstairs, separate arrivals escalators and stairs, baggage hall with three belts, passport control and customs; departures and arrivals never share space.
- Fix: passengers wedged in a dead end (bench rows, pillars) now plan a path out; missed flights in the sample fell from about 30 to 8.
- Station "Serves departing / arriving passengers" for passport, e-gate, APV and security units; exits can be marked for arrivals.

## v3.4.0 — 2026-12-10
- People: jointed figures (legs with knees, arms, head, hair) that walk, stand, sit on benches and push trolleys; children are smaller; natural winter clothing, skin and hair colours.
- "Natural look" colouring (switched on automatically in Walk, previous colouring comes back when you leave Walk).
- Luggage: wheeled suitcases with handles, cabin bags, backpacks, real baggage trolleys.
- Check-in and border staff are real figures in uniform.
- Materials: chrome queue posts and woven belts, stone counter tops with wood fronts, stainless conveyors, backlit counter number signs, kiosk screens, FIDS showing the scenario's departures, posters, plaster walls, ceiling tiles, asphalt outside, physically based sky, AgX tone mapping.
- Graphics: fast / realistic / cinematic. Cinematic adds ambient occlusion (contact shadows), 8K sun shadows and multisampled edges; labels and glass are left out of the occlusion.
- Labels on/off switch for clean presentation shots.
- New file gfx.js holds the look (people, luggage, textures), separate from the editor.

## v3.3.0 — 2026-12-10
- Follow a passenger: click "Follow a passenger" then click someone, or press F for a random one. Plan and 3D views track them; in Walk you ride along through their eyes or from behind. A card shows who they are, their flight and gate, what they are doing now, every step of their journey with waiting times, and time to departure. Esc stops.

## v3.2.0 — 2026-12-10
- Queues of any shape: Layout → Draw queue (click from where people join to the counters), or "Edit shape freely" on a prebuilt serpentine. Drag points, double-click a lane to add one, double-click a point to remove it. Belts, capacity and walking follow the drawn line.
- Airline → flight settings: every airline setting (load factor, check-in window, arrival profile, bags, SBD, documents, boarding model, strictness, …) can be overridden on a single flight (⚙ in the departures table).
- Flights have aircraft type and seats; blank pax = seats × load factor. Built-in table of common types (ICAO and IATA codes).
- Colour passengers by flight (flights in the terminal at the same time never share a colour), or highlight one flight by journey stage.
- Schedule import for AODB exports: column-mapping dialog, picks one day from multi-day files, airline from flight number, Schengen from ICAO airport codes, remembers the mapping.
- Results per flight include aircraft, seats, load factor and which settings were overridden.

## v3.1.0 — 2026-12-10
- Freeform walls: draw any polyline as a solid wall, glass wall or window wall (Layout → Draw wall). Corners and whole walls can be dragged, rotated, duplicated. People route around them.
- Outer walls: solid, glass façade or windows; can be switched off when you draw your own.
- Realistic graphics mode (default): soft shadows, environment lighting, tone mapping, terrazzo floor, ceiling light panels in walk mode, people with legs. "Fast" mode keeps the old look for slow PCs.
- Underlay roles glass and window are accepted.
- Version shown in the header, stored in saved scenarios and in reports.
- Fix: seated people stepped into benches when standing up.
- Thin walls are now always at least one grid cell thick for walking, so nobody slips through.
- Tests: engine suite (npm test) and browser smoke test (tests/ui_smoke.py). See TESTING.md.

## v3.0.0 — 2026-12-10
Two floors (escalators, stairs, lifts), shops, food, toilets, business lounge, props (FIDS, ads, totems, carpets), floor guidance lines, well-wisher goodbyes between entrance and APV, hold bags removed after drop.

## v2.0.0 — 2026-12-10
Whole departures journey: APV, security, passport (EU booths, e-gates, all booths), waiting areas with seats, gates, boarding models, missed flights. Arrivals schedule stored. Sample terminal.

## v1.1.0 — 2026-12-10
Underlay import (checkin-sim-underlay/1), obstacles and benches, well-wishers.

## v1.0.0 — 2026-12-10
Check-in hall: counters, self bag drop, bag tag kiosks, serpentine queues, snake effect, comfort, optimizer, 2D/3D/walk.
