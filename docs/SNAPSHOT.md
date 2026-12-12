# PaxTwin snapshot

**Read this first.** It says where the project stands, what was decided and what comes next.
**Keep it current:** whoever finishes a piece of work (a person or a Claude session) updates this file in the same commit.
That means the state line, the decisions, the priorities and anything else that changed. Then ARCHITECTURE.md and TESTING.md.

This file is internal: it stays in the private repository and is left out of the public copy (see *Going public*).

## State (last updated 2026-12-12, build 5.8.0)
- **Product:** PaxTwin, a passenger-flow simulator for small and regional airports (under about 2 million passengers a year).
  Its users are an airport's operations team, CEO and board. It runs in a browser, as an Electron desktop app with a local
  project library, and against an optional central server. In the code and the app it is still called "Terminal flow
  simulator"; renaming it is priority 1.
- **Build 5.8.0** is the latest. It added layers; gates for departures, arrivals or both; the security and border seal check;
  models of part of the airport; the stair pace; and the RiMEA suite. Every suite passes: engine 63, core 8, browser 99,
  typecheck and the desktop smoke test. RiMEA: 5 of 9 pass (docs/RIMEA.md).
- **Not released yet.** No R1 exists. The pilot site is Ljubljana Airport, where the user works in operations.

## Where things are
| What | Where |
| --- | --- |
| Code (private, working copy) | github.com/paxtwin/PaxTwin, branch `main` |
| Company material: customer layouts, real airport data, business plan, sales | github.com/paxtwin/internal (private). Never put these in PaxTwin. |
| Web version | Claude artifact `fd743609-52e4-420e-9e3c-07b59c8b5efc`, republished from `dist/web` (index.html, app.js, engine.js, worker.js) at each build |
| User manual | Claude Doc, project `6db0d00f-d329-4f3a-a825-87eccbb017d9`, body node `44296ccb-7c18` (https://claude.ai/artifact/EYcd7tSMMPnq2Ne8rvpBbv). Update it with every build. |
| Methodology document | Claude Doc / Word, outside the repository |
| Experts' parameter workbook | `tools/workbook/build.py` writes `Terminal simulator parameters v5.8.xlsx`. Its rows are the keys `importParams` in `apps/web/src/app.ts` accepts. Add a row for each new setting, then recalculate the file (xlsx skill's recalc). |
| Engine comparison | `node tools/compare_engines.js old/engine.js new/engine.js` (byte-identical check) |
| Domains | paxtwin.com, .eu, .net (registered). Not yet pointed anywhere. |

## Decisions
- **Focus on airports.** Stay a light, easy, enterprise-ready tool for small and regional airports, not a game. Other venues
  (concerts, fairs) are out of scope for now.
- **Name: PaxTwin.** No conflicting trademark was found in WIPO's brand database for classes 9 and 42. An EU trademark
  (classes 9 and 42, €900) is still to be filed; the EUIPO SME Fund 2027 can pay back 75% if applied for before filing.
  Call it a passenger flow simulator, not a live digital twin, until it takes live data.
- **Versions.** 5.x.y are build numbers until the first release. Releases are R1, R1.1, R2, …, and each names its build,
  e.g. "R1 (build 5.9.0)". Git tags stay `vX.Y.Z` for builds; add `R1` and so on as release tags.
- **Commits** are authored as `PaxTwin <dev@paxtwin.com>`. Commits made with Claude end with the line
  `Co-Authored-By: Claude <model> <noreply@anthropic.com>` and no session link. Commit or push only when the user asks.
- **Going public.** Never make paxtwin/PaxTwin public. At a release, publish a reviewed copy to a new public repository as
  one clean commit, leaving out this file and other internal notes and any session links. Each later release is copied the
  same way. The README's "Developed with AI assistance" line stays. A script for this is still to be written (priority 1).
- **Licence:** not chosen. Apache-2.0 is recommended (patent grant, enterprise-friendly); MIT is the simple alternative.
  Every dependency is permissive (THIRD_PARTY_NOTICES.md). Until a licence is chosen, the code stays private.
- **Vadere:** borrow ideas only, no code. Cite Kleinmeier, Zönnchen, Gödel, Köster, *Collective Dynamics* 4 (2019)
  wherever its ideas are used; this is already in THIRD_PARTY_NOTICES.md.

## Priorities (in order; the user can reorder)
1. **Rename to PaxTwin and set up for releases.** App title, window, installer and exe names, manual, workbook and README;
   add the release name (R1) next to the build number in the About box. Also write the public-copy script (*Going public*).
2. **UI improvement.** The main goal is a first-time user (an ops manager, a board member) getting a useful answer without
   help. Start by splitting `apps/web/src/app.ts` (≈12,000 formatted lines, shared module-level state): move state into
   one store, then put the panels (design, schedule, passengers, operations, results, templates, problems, flow map) in
   their own files. Then: a guided start (open the sample, run, read the report), clearer panels and wording, and a
   check of the layout on smaller screens. Keep the browser checks passing throughout.
3. **Walking model against RiMEA** (docs/RIMEA.md):
   - exits need a flow limit of about 1.3–2 people per second per metre of door (test 9);
   - people should switch to a farther exit when theirs is jammed (test 11);
   - bodies must not overlap beyond about 6 people/m², and people waiting for stairs should queue in front of them rather
     than on one spot (tests 12 and 13);
   - then build tests 4, 14 and 15.

   Watch: after the 5.8 stair pace, missed flights by 07:00 in the sample averaged 11.6 over ten runs against 7.7 in 5.7.
   Over the full day the average was 10.6 against 12.6. Stair trips got faster, and nobody stands still more than 2
   minutes in either version, so this looks like run-to-run spread. Confirm with 20 seeds after the exit-capacity change.
4. **Calibrate against a real Ljubljana day.** Use measured process times, the show-up curve and queue lengths, kept in
   paxtwin/internal. Until this is done, results are "plausible", not "validated".
5. **Stricter types:** `noImplicitAny` module by module in the engine (util, geometry and catalogue first), then type the
   Sim state.
6. **Priority passengers, next steps:** priority bags first on the arrivals belt; assistance for passengers with reduced
   mobility; priority share by flight, not only by airline.
7. **Rostering module** (spec in `docs/specs/staff.md`).
8. **Signed Windows installer** (needs a certificate) and an icon.
9. **Methodology document:** add templates, multi-day runs, problems, level of service, repeat runs, the flow map, layers,
   gates and RiMEA.
10. **Model gaps listed in the manual:** transfers, PRM assistance, delays, evacuation, landside traffic, and passengers who
    leave airside and come back through security.

## Rules the code keeps
- **Deterministic engine.** One seeded random stream (mulberry32). Anything that must not change who the passengers are
  (sex, exit-path compliance, template steps, breakdowns off/on) is decided by hashing (`mix32(hashStr(...))`), never by
  drawing from the stream. An engine change must leave the default day byte-identical (`tools/compare_engines.js`) unless
  it is meant to change behaviour. If it is, compare missed flights and key waits over several seeds against the previous
  build, and record the result in the CHANGELOG.
- **Test limits:** when a test fails after a behaviour change, check the same measure on the previous build over several
  seeds before changing a limit. Change it only if the old build fails too on some seeds, and write down why.
- **New party fields** go in `PARTY_KEYS` (catalogue.ts), so parties keep one hidden class.
- **Results** are plain JSON from `sim.results()`; the interface and the modules only read them.
- **Problems** are episodes in `sim.prob` and become text, a fix and a picture in `problemList()`.
- **Presentation never changes the run:** the flow map, colours and graphics levels.
- **Plain-language UI and docs:** short words, no jargon. The users are operations people and a board.

## Layout
| Where | What | Size (formatted lines) |
| --- | --- | --- |
| `packages/engine/src` | The simulation: 16 modules (util, catalogue, geometry, scenario, grid, analyze, sim/*). Built to one `dist/engine.js` (global `CheckinSim`). Loose TypeScript. | ~9,000 |
| `apps/web/src` | The interface: `app.ts` (most of it, one file), gfx, drawing (plans, DXF, problem pictures), flowmap, report (HTML report), worker, kernel. Bundled by esbuild; three.js comes from the import map. Loose TypeScript. | ~13,500 |
| `packages/core`, `store`, `modules/*` | Kernel, event bus, scenario types, sync client; SQLite library; modules (finance works; sortation, airside and staff are specified in `docs/specs`). Strict TypeScript. | ~2,000 |
| `apps/desktop`, `apps/server` | Electron main, preload and runner; node:http server with `openapi.yaml`. Strict. | ~700 |
| tests | Engine 63 (node:test), core 8, browser 99 checks (Playwright, Python), desktop smoke test, RiMEA 9 (`npm run rimea`). | ~2,400 |

## Commands
    npm install
    npm run build              # engine, web, desktop, server, tests
    npm run typecheck          # strict core + loose engine and web
    npm test                   # engine (≈18 min) + core
    npm run test:ui            # browser (≈25 min; needs Playwright + Pillow)
    npm run test:desktop       # Electron headless
    npm run rimea              # RiMEA suite (≈10 min); writes docs/RIMEA.md
    npm run dist:win:portable  # portable Windows exe (any OS)
    npm run dist:win           # NSIS installer (on Windows; needs Wine elsewhere)

On a two-core machine, run the engine and browser suites one after the other. Run in parallel, the engine suite can hit
its time limit and report false failures.

## Release routine (for each build)
1. Bump the version in `package.json` and `package-lock.json`, `APP_VERSION` in `apps/web/src/app.ts`,
   `apps/web/index.html` and `VERSION` in `packages/engine/src/util.ts`.
2. Update CHANGELOG, TESTING, **this snapshot**, the manual and the workbook (if settings changed).
3. Run all suites.
4. Build the portable exe; commit, then tag `vX.Y.Z`.
5. Republish the web artifact. Give the user the exe, a source zip, a git bundle and anything else that changed.

Claude sessions can push branches to GitHub but not tags (the session proxy refuses them). The user pushes tags from a
bundle: `git clone BUNDLE x && cd x && git remote set-url origin https://github.com/paxtwin/PaxTwin.git && git push origin --tags`.
