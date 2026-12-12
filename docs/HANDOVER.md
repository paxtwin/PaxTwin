# Handover: picking up development in a new session

For a developer (or a new Claude session) continuing from v5.8.0. Read this, then ARCHITECTURE.md and TESTING.md.

## What this is
A passenger-flow simulator for a small airport terminal (under 2 million passengers a year), for the airport's operations team, CEO and board. It runs in a browser, as an Electron desktop app with a local project library, and against an optional central server. Documents outside the repository: the user manual and the methodology document (Claude Docs), and the experts' parameter workbook (`Terminal simulator parameters v5.2.xlsx`, built by a separate script; its rows are the keys `importParams` in `apps/web/src/app.ts` accepts).

## Layout
| Where | What | Size (formatted lines) |
| --- | --- | --- |
| `packages/engine/src` | The simulation: 16 modules (util, catalogue, geometry, scenario, grid, analyze, sim/*). Built to one `dist/engine.js` (global `CheckinSim`). Loose TypeScript. | ~9,000 |
| `apps/web/src` | The interface: `app.ts` (most of it, one file), gfx, drawing (plans, DXF, problem pictures), flowmap, report (HTML report), worker, kernel. Bundled by esbuild; three.js from the import map. Loose TypeScript. | ~13,500 |
| `packages/core`, `store`, `modules/*` | Kernel, event bus, scenario types, sync client; SQLite library; modules (finance working; sortation, airside, staff specified in `docs/specs`). Strict TypeScript. | ~2,000 |
| `apps/desktop`, `apps/server` | Electron main/preload/runner; node:http server with `openapi.yaml`. Strict. | ~700 |
| tests | Engine 63 (node:test), core 8, browser 99 checks, RiMEA 9 tests (`npm run rimea`) (Playwright, Python), desktop smoke. | ~2,400 |

## Rules the code keeps
- **Deterministic engine.** One seeded random stream (mulberry32). Anything that must not change who the passengers are (sex, exit-path compliance, template steps, breakdowns off/on) is decided by hashing (`mix32(hashStr(...))`), never by drawing from the stream. Any engine change must leave the default day byte-identical unless the change is meant to alter behaviour: compare with `/tmp/cmp.js`-style runs (groups full day, people 4 hours) against the previous `dist/engine.js`.
- **New party fields** go in `PARTY_KEYS` (catalogue.ts) so parties keep one hidden class.
- **Results** are plain JSON from `sim.results()`; the interface and the modules only read them.
- **Problems** are episodes in `sim.prob` and become text + fix + snapshot in `problemList()`.
- **Presentation never changes the run** (flow map, colours, graphics levels).
- **Plain-language UI and docs**: short words, no jargon; the users are operations people and a board.

## Commands
    npm install
    npm run build            # engine, web, desktop, server, tests
    npm run typecheck        # strict core + loose engine and web
    npm test                 # engine + core
    npm run test:ui          # browser (≈20 min; needs Playwright + Pillow)
    npm run test:desktop     # Electron headless
    npm run dist:win:portable  # portable Windows exe (any OS)
    npm run dist:win         # NSIS installer (on Windows; needs Wine elsewhere)

## Known limits and next steps (in order of value)
1. **Walking model against RiMEA** (docs/RIMEA.md): exits need a flow limit (about 1.3–2 people per second per metre of door; test 9); people should switch to a farther exit when theirs is jammed (test 11); bodies must not overlap beyond about 6 people/m², and people waiting for stairs should queue in front of them instead of on one spot (tests 12, 13). Then build tests 4, 14 and 15. Watch: after the v5.8 stair pace, missed flights by 07:00 in the sample averaged 11.6 over ten runs against 7.7 in v5.7, while over the full day the average was 10.6 against 12.6. Stair trips got faster and nobody stands still more than 2 minutes in either version, so this looks like run-to-run spread; confirm with 20 seeds once the exit-capacity change is in. Lessons from Vadere's models are welcome; cite Kleinmeier et al. 2019 if its ideas are used.
2. **Split `apps/web/src/app.ts`** (≈12,000 formatted lines, shared module-level state). Move state into one store, then panels (design, schedule, passengers, operations, results, templates, problems, flow map) into their own files. Do this before large new UI features.
3. **Stricter types**: `noImplicitAny` module by module in the engine (util, geometry, catalogue first), then type the Sim state.
4. **Priority, next steps**: priority bags first on the arrivals belt; assistance for passengers with reduced mobility (escort, wheelchair waits); priority share by flight (not only by airline).
5. **Rostering module** (spec in `docs/specs/staff.md`): needs the multi-day runs (done) and the facility requirement per hour (done) as inputs.
6. **Signed Windows installer** (airport certificate); icon.
7. Methodology document: add templates, multi-day, problems, level of service, repeat runs, flow map.
8. Model gaps listed in the manual (transfers, PRM assistance, delays, evacuation, landside traffic).

## Release routine
Bump the version in `package.json`, `apps/web/src/app.ts` (APP_VERSION) and `apps/web/index.html`; CHANGELOG and TESTING; run all suites; commit and tag `vX.Y.Z`; deliver the source zip, a git bundle, the portable exe; republish the web artifact from `dist/web` (index.html, app.js, engine.js, worker.js).
