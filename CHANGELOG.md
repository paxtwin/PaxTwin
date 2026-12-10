# Changelog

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
