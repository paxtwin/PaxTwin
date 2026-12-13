# Tests

Four suites. Run all before every release; a version is only tagged when all are green.

    npm install
    npm run test:engine     # engine (packages/engine/test)
    npm run test:core       # kernel, modules, library, offline sync (tests/*.test.ts)
    npm run test:ui         # browser smoke test of the built web app (needs Playwright)
    npm run test:desktop    # starts the built desktop app headless and checks it

## Engine tests (no browser needed)

Sixteen engine tests, including drawn queues, airline → flight overrides, baggage timing, remote stands and shared-queue dispatch. The big one simulates the full sample day (about 3,200 passengers) and checks every 10 simulated minutes that:
- nobody stands inside a wall, obstacle, counter or security lane
- well-wishers never enter a queue
- queues stay in order and each counter, kiosk or lane serves one party at a time
- shops, toilets and the lounge never exceed their capacity
- boarded + missed = all passengers, and fewer than 2% miss their flight
- down escalators carry nobody up, the lift is used, goodbyes happen
- the same seed always gives exactly the same day
- arriving and departing passengers never share space; Schengen arrivals never pass passport control and non-Schengen always do
- nobody leaves a belt before their bags are on it, each flight uses one belt, one party per spot round a belt
- customs stops few Schengen and more non-Schengen passengers
- welcomers meet their parties and all go home; keen shoppers spend more than budget travellers; passengers with long waits airside stop more often than those with short ones
- every field set on a party is listed in `PARTY_KEYS` (an unlisted one makes every party a slow object and the day about twice as slow)

Five behaviour tests (packages/engine/test/behaviour.test.js) run the first four hours with people as individuals and check every 30 s that:
- groups split up at APV, security and boarding, members are served at the same time on different lanes, no unit ever serves two people at once, and security counts people, not groups
- one member of a waiting group goes off alone and comes back, only while the group waits; venue occupancy never goes negative
- groups that can't sit together take separate seats nearby, and no seat is ever held by two parties
- fewer than 6 % of people walking or standing have a stranger closer than 0.45 m, and group members don't overlap
- well-wishers wait closer to walls, columns and benches than a random free spot would be

Six people tests (packages/engine/test/people.test.js): each person is a woman or a man at the share set, and the share changes nothing else; the ladies' and gents' sides never over-fill and ladies' queues are longer with equal places; with no ladies' places nobody goes in on the wrong side; parties leaving the desks walk along a drawn exit path (80 % of samples within 2 m of the line) and a path meant for another destination is not used; the shares who follow a path, leave it part-way or go their own way match the settings; broken paths and dimensions are dropped when a scenario is loaded.

Eight operations tests (packages/engine/test/operations.test.js): opening hours are parsed (auto, demand, closed, spans with positions, past midnight, bad text); a schedule opens a desk only in its hours and with the positions it names; shops take nobody in outside their hours; desks given to flights serve only their flight, are never double-booked, explicit desks are honoured and a shortfall is reported; lanes on demand keep at least one open and open more at the peak; broken machines get no new passengers and are repaired, and switching breakdowns off leaves the passengers unchanged; a dead bag drop bank sends people to a staffed desk; a day run in small steps equals one run straight through with every person.

Six template tests (packages/engine/test/templates.test.js): a service step of your own is inserted where it says, used by the share and kind of passenger it names (decided per passenger, so adding one changes nobody else), with its own process times and positions; a venue of your own behaves like a shop or food outlet in the results; seating made from a type is sat on; a prop blocks walking; and a step nobody can reach (a landside step placed past security) is skipped, reported under Problems found and doesn't slow the run.

Four tests for several days, problems and KPIs (packages/engine/test/kpis.test.js): times like 00:40+1 and the D2 clock; two days repeat the schedule, a flight limited to day 2 flies only then, hours apply each day and results come per day; a starved security queue is found with start, end, worst minute, a fix and a picture of that moment (and the normal layout is reported far less severely); IATA level of service grades, walking distance and the facility requirement.

Three crowd tests (packages/engine/test/crowd.test.js): with no boarding queues the layout check only warns, everyone boards and the morning matches one with queues (boarded within 2 %, missed flights no more than 3 extra), at normal speed, through short loose lines without barriers; one line or one per scanner side as the share says (all one at 100 %, all two at 0 %, both at the default, the same every run); the crowd spots are never beside the scanners, not on anything that blocks walking, and keep to their line's side; people in a loose line are not ruler-straight.

Six priority tests (packages/engine/test/priority.test.js): priority passengers are about the airlines' priority share and, in group boarding, exactly the priority group; a fast-track security lane with its own queue serves only priority passengers, nobody skips security, and priority waits fall below a third of the others'; a priority-only check-in desk serves only priority passengers; a narrow priority boarding lane at a gate takes the priority passengers while the rest board through loose crowds; priority-only lounge and shop admit only priority passengers and the lounge is used; the layout check warns when every security unit is priority only.

The engine is TypeScript (packages/engine/src) and the tests run against the built engine (dist/engine.js), so `npm run test:engine` builds it first. 56 tests (two shape tests in packages/engine/test/shapes.test.js: a 4 m round column blocks a circle, less than a square and not its corners; a closed oval wall of 60 short pieces blocks its ring and not its inside, and a morning runs normally around it). Four gate tests (packages/engine/test/gates.test.js): a gate set to both takes arrivals when no departure boards there; an arrivals-only gate takes no departures; a forced clash is reported; the sample has no security or border gap and has both once its walls are removed; a later start shifts departing passengers by the minutes set. Six RiMEA checks (packages/engine/test/rimea.test.js): tests 1, 2–3 and 6, and small versions of the crowd tests: a 1 m door lets out no more than 2 people a second and two doors empty a room in 0.4–0.7 of the time of one (9); most people use the near exit and at least a fifth the far one once the near one jams (11); nobody overlaps beyond 6.25 people per m² before a narrow passage, and people waiting for stairs stand in rows, never more than two on a half-metre square (12, 13). Two test terminal checks (packages/engine/test/testterminal.test.js): no layout warnings and every kind of unit; a whole day in groups ends with everyone out, nobody unserved, every venue visited, the mezzanine lounge used and fewer than 60 missed flights (about 30 s). 68 tests.

## Type check
    npm run typecheck
Core packages, modules, store and desktop in strict mode; engine and interface in loose mode (their own tsconfig). No errors allowed.

## Core tests (tests/core.test.ts, tools/*.test.mjs)
`tools/compare_seeds.test.mjs` (with a stand-in engine, a second or two): the seed comparison prints its table and exits 0 when every seed ran; when one seed fails, or an engine gives no results, it prints no table, says which seed and why, and exits 1.
Event bus (order, a failing handler doesn't stop others); kernel (registration rules, dependencies first, planned modules not started, failures contained, module data in `scenario.modules`, data migrations, results sections in order, a failing section reported); cost and income (amounts equal hours × rates, income follows boarded passengers, placeholders flagged); the project library rules on the in-memory store and on SQLite (versions immutable, same scenario = same hash, lists without whole scenarios, reopen keeps everything); sync with the server down (app carries on, state "offline"). The public-copy script (tools/public-copy.test.mjs, on throwaway repositories): globs, what stops a copy (session and artifact links, keys, private email addresses) and what does not; a clean repository copied as one commit without the internal files, a second release as one more commit with a deleted file gone; a session link stops the copy and nothing is written; .publicignore and --check.

## Desktop smoke test
`npm run test:desktop` builds the desktop app, starts Electron headless (Xvfb on Linux, software 3D) and checks: the interface loads from inside the app with no console errors, the desktop bridge and modules are present, 3D draws, a project and a version are saved to the library, a day runs in the separate process and its run is kept. Then the settings file: after a save it is readable by its owner only, even if it was not before; the sync token is stored encrypted where there is a key store, and where there is none (as here, on Linux without a secret service) saving it is refused until the person ticks that it may be kept unencrypted. The settings found are put back afterwards.

## Compiled app test
    node tools/exe-test.mjs <PaxTwin.exe or electron> [app folder] [--portable <portable exe>] [--shots <folder>] [--smoke-only]
Run it by hand, or in a Claude session, before a release: on GitHub's Windows machines (no graphics card) clicking through the 3D views and a whole day is too slow and failed run after run, so GitHub runs only `--smoke-only`, the app's own smoke test on the built exe and on the portable exe. Here (Linux): `npm run build && xvfb-run -a node tools/exe-test.mjs node_modules/electron/dist/electron dist/desktop` (22 checks).
Drives the built app with Playwright, as a person would: the start screen, the window's File and Edit menus (and that the page has none), File > New test terminal with no layout errors, Undo and Redo, Check layout, Simulate, Play moving the clock, the 3D, walk and plan views, a whole day of the sample airport with results, and the logo going back to the recent files; no errors in the window. Then it runs the app's own `--smoke` check on the app and on the portable exe. On GitHub this runs on Windows after each build (`npm i --no-save playwright-core@1.63.0` first). Locally on Linux: `npm run build:desktop && xvfb-run -a node tools/exe-test.mjs node_modules/electron/dist/electron dist/desktop`.

## Browser smoke test
    pip install playwright && npm run test:ui    # builds dist/web, then python3 apps/web/test/ui_smoke.py

Opens the app in headless Chrome and clicks through it: opens in Design with palette and tools and no play controls, Simulate shows its own tabs, loads without errors, strangers keep apart in the browser too, dragging a café from the palette onto the plan lands where dropped, the inspector hides operations fields in Design, box select and align top, the measure tool, redo, the layout can't be dragged while simulating, the operations table closes a counter and switches off all kiosks, sets a kiosk's own hours, flags hours it can't read, switches breakdowns off and undoes all of it, results show desks and gates by flight, lanes on demand and breakdowns, a technical drawing at 1:100 with posts, a printable page with the bill of materials, a DXF and post coordinates, the experts' spreadsheet imports global, unit, target, airline and passenger-type values and one undo removes it, all three views, realistic graphics, dragging and undo, adding a floor and a venue, drawing a freeform wall (and checking people can't walk through it), drawing a queue by hand and turning a prebuilt one into an editable shape, overriding an airline setting on one flight, blank pax worked out from seats, colouring by flight, an AODB-style CSV (other column names, two days, ICAO airports), following a passenger in plan and walk view, linking a queue to a counter by dragging, the baggage belt card, live heat maps, arrivals in the results, welcomers and passenger kinds in the results, an HTML report compared with a baseline, a video recording, underlay import (good and bad file), CSV schedule import, save then reopen a scenario unchanged, results panel.

v5.0 adds to the browser test: a dimension dragged with the mouse (12 m), an exit path picking up the desks along it and its "leads to" setting, both printed on the drawing and in the DXF layers, the toilet card's ladies' and gents' places (capacity follows), colouring by women and men, the cost-and-income section in the results, the Modules list, and module parameters kept in the scenario. 60 checks.

v5.2 adds: a unit type of your own (service step: name, place in the journey, who, share), a 3D model imported for it (size read from the file), the type in the palette, placed with a linked queue, the model drawn, moved to a free landside spot without layout errors; a whole-day run that opens the problem report with pictures by itself, passengers using the new step, level of service, walking and facility requirement in the results, the results tables as a CSV zip, and two repeat runs with 95 % ranges. The browser test serves the bundled build (dist/web). 72 checks.

v5.3 adds the flow map: with it on, at least half of the middle of the view is black (under a tenth without), the heat is chosen and Save PNG appears; the PNG has a black background, white outlines and coloured footfall; switching to 3D turns it off; the HTML report has a flow map picture per floor. 76 checks.

v5.4 adds gates without a boarding queue: a warning (not an error) in the layout check, the two settings offered and saved, and a morning without gate queues that boards everyone through loose lines. 79 checks.

v5.5 adds priority: a security lane and a queue set to priority only on their cards, a run where priority passengers wait under a third of the others at security with the Priority passengers table in Results, and colouring people by priority. 82 checks.

v5.6 adds clicking a passenger: real mouse clicks on a person in a queue in the plan and in 3D open their card (the right member of the party), which names who they are, what they carry, their walking pace, passport and what they are doing; the camera stays put; Follow them follows; Esc closes. 88 checks.

v5.7 adds shapes and labels: a round or oval wall from two real clicks and resized on its card (stays centred), a curved wall through three clicks (passes through the middle click), a round column, the oval wall and the curved wall blocking walking with the oval's inside open, and labels by type (none, then only gates, from the Design rail; all again from Simulate). 94 checks.

v5.8 adds layers (only building and equipment; a hidden queue can't be clicked), the gate card's Used for, the later-start setting and no security or border gap in the sample. 99 checks.

v5.9 adds the name (page title and top bar), the About box (product, release, build), Getting started (opens by itself the first time with three steps, the results buttons wait for a run, 3D and back, closes and stays closed, opens again from the top bar) and the right-hand panel on a small screen (stays shut when switching workspace, opens for a selection, Esc closes it). 107 checks.

v5.9.2 replaces the Getting started checks with the start screen (shown first without the top bar; only the logo, Open airport, Try the sample airport, the recent files and the disclaimer; the sample opens in Design and is listed; the logo goes back to it; a recent file reopens in the workspace it was left in), the top bar order (logo, workspace switch, clock, time bar, what is shown, main action last), one ink button per workspace (Check layout, Run the day), yellow only on the clock, the logo and the workspace switch, and the test terminal (three floors, every kind of unit and template, the cost module, no layout errors). 115 checks. The desktop smoke test also checks that the start screen shows and that File and Edit are not in the page (they are in the window's menu).

v5.10.0 follows the design system: the wording checks use *Open project*, *Try the sample project*, *New sample project* and *New test project*. New checks: the About box shows the logo; no font or file comes from Google; the clock shows HH:MM; a drawing uses osifont, the fixed status line, a drawing number such as PTW-XXX-L0-001 and *Sheet n / m*, and its DXF is in metres with named layers (A-QUEU-BELT, A-ANNO-DIMS, A-CIRC-EXIT); the report has *Method and assumptions*, *Provenance* with the SHA-256, the exact disclaimer, A4 print and *single run* or a median, and never says "pax". True north set in Design shows on the drawing and in the DXF, and not when unset. 121 checks.

v5.11.0 adds the drawing aids and open queue sides: the queue card lists posts and belts, and unticking the left (outer) side of the first stretch records it and drops those belts; a queue drawn with the mouse with a corner a little off square ends up square. The engine tests add a hand-drawn snake (no two belts side by side between lanes, the shared belt runs the whole lane) and an open side (no belt there, the other side unchanged, a bad list dropped). 123 checks.

v5.12.0 adds zoom and openings in belts. Zoom: the buttons and + / − keys zoom ×1.4 about the centre, the wheel zooms at the pointer, and zooming stops at both limits. Openings: a corner added by double-click keeps an open side open on both halves; double-clicking a belt opens it there (1 m less belt, listed in the card) and again closes it; *Openings at the desks it feeds* opens the belt in front of two desks beside the last stretch; *Close* removes one; undo takes it all back; a double-click ends a drawing. The engine test draws the second sketch (a snake whose last stretch runs past four bag-drop desks). It checks that four 1 m openings are cut, each facing its desk, and that the line ends at the first opening. Bad openings are dropped, and a box queue has none. A day serves the same parties with nobody skipping a step, and the walk to a free desk is shorter. The route never cuts through a belt. 133 browser checks, 71 engine tests.

The test terminal itself: `node -e "const S=require('./packages/engine/dist/engine.js'); const s=S.normalize(S.testTerminal()); console.log(S.analyze(s).warnings)"` must print `[]`; a full day must finish with nobody left in the building.

## RiMEA
    npm run rimea
Runs the RiMEA verification tests that apply to the walking model (about 10 minutes) and writes docs/RIMEA.md and docs/rimea.json. See that report for what passes and what doesn't. `node tools/rimea.js --only T9,T11` runs just those and writes nothing; each test starts its own random stream, so it gives the same result whichever others run with it. `PAXTWIN_ENGINE=old/engine.js` runs them against another build. Two measures to know: test 4 compares speed with Weidmann's at the density measured in the middle of its corridor (the density set is not reached there); tests 12, 13 judge a crowd's density over 2 m × 2 m squares, since one 1 m square can hold 9 people standing 0.42 m apart.
