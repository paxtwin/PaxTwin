# PaxTwin snapshot

**Read this first.** It says where the project stands, what was decided and what comes next.
**Keep it current:** whoever finishes a piece of work (a person or a Claude session) updates this file in the same commit.
That means the state line, the decisions, the priorities and anything else that changed. Then ARCHITECTURE.md and TESTING.md.

This file is internal: it stays in the private repository and is left out of the public copy (see *Going public*).

## State (last updated 2026-12-13, build 5.12.1; AGPL-3.0; server in its own repository; GitHub tests the compiled Windows app; bugs and roadmap are GitHub issues)
- **Product:** PaxTwin, a passenger-flow simulator for small and regional airports (under about 2 million passengers a year).
  Its users are an airport's operations team, CEO and board. It runs in a browser, as an Electron desktop app with a local
  project library, and against an optional central server. The app, installer, workbook and docs now carry the name.
- **Build 5.11.0** is the latest. It adds drawing aids, one shared belt in drawn snakes, open sides and pictures in the README.
  The drawing aids work while drawing walls, paths and queues and while dragging wall and queue corners: length and angle
  at the pointer, lengths on placed pieces, and snapping. Snapping covers 0/45/90°, square to the last piece, parallel or
  square to nearby lines, equal lengths, one or two lane widths, and in line with corners, with dashed guides and a
  reason label. Alt draws freely; Shift gives 45° steps. Drawn snakes get one belt between lanes; each stretch side can be
  left open (*Belts along each stretch*). The queue card lists posts, belts and metres of belt and warns under 1.2 m. The
  README shows a 3D GIF and four screenshots of the sample (`tools/readme-shots.mjs`). It also takes up the code review of
  13 December (paxtwin/internal `codereview-131226.md`): skipped required checks are reported, CI keys never sit next to
  pull-request code, the sync token goes only over https and is kept encrypted, runs must point at a version of their
  project, menus and dialogs follow the right window. Every suite passes: engine 70, core 13, browser 123, typecheck.
  Engine results are byte-identical to 5.10.0 apart from the new, empty `skippedSteps` in the results.
- **Build 5.10.0** was the one before. The app follows the design system in paxtwin/internal `design/`: the real logo, mark,
  favicon and app icon; Manrope served from the app's own files (no Google); the clock in HH:MM; "passengers" in full;
  "project" instead of "airport" on the start screen and in the File menu. Reports follow `reports.md` (fixed order, 8 key
  figures with median and range or "single run", method, provenance with the scenario SHA-256, the exact disclaimer, A4
  print with a 20 mm margin). Drawings follow `drawings.md` (ISO 5457 frame and grid reference, ISO 7200 title block with
  revisions, ISO scales, ISO 128 line widths, osifont lettering, ISO 129 dimensions, black on white, DXF in metres with
  ISO 13567-style layers). North is set in Design → Building → Hall (degrees clockwise from the top of the plan) and
  shows on the plan and on drawings. It is licensed AGPL-3.0, the server lives in its own repository, and "Custom assets" replaces "Your unit types".
  Every suite passes: engine 68, core 12, browser 121, typecheck, desktop smoke test, app test on the built desktop app 21 of 21.
- **Build 5.9.2** The app now follows `docs/specs/ux-modules.md` rules 4, 5 and 10: a bare start
  screen with recent files that reopen in their last workspace (it replaces Getting started), the top bar in the agreed
  order with one main ink button per workspace (*Check layout*, *Run the day*), and yellow only for the clock, the logo
  and the workspace switch. In the desktop app File and Edit are in the window's own menu. New: a test terminal
  (File → *New test project*): a fictional airport on three floors with every kind of unit, template and the cost
  module, for trying changes. Engine: well-wishers no longer get stuck at the facade when there are several entrances
  (the sample, with one, runs byte-identically). Every suite passes: engine 68, core 13, browser 115, typecheck,
  desktop smoke test; RiMEA 12 of 12, unchanged.
- **Build 5.9.1** It closed the walking-model gaps found in 5.9.0: people in a crowd no longer walk
  backwards in a jam (doors now run at their full flow, and fewer passengers get stuck on the way and miss their flight), and
  the crowd ahead is measured per m² of open floor. Missed flights over 20 seeds: 10.1 a day against
  14.4 in 5.9.0. Every suite passes: engine 66, core 13, browser 107, typecheck; RiMEA 12 of 12.
- **Build 5.9.0** renamed the product, added the About box and the public-copy script, split the
  interface into a store and panel files, added a "Getting started" guide and a closable side panel for small screens,
  and brought the walking model in line with RiMEA (exit door flow, switching exits, no overlap, stair queues).
  The engine is also about 1.8× faster (a full day per person 82 s → 45 s), with byte-identical results.
  Every suite passes: engine 66, core 13, browser 107, typecheck and the desktop smoke test. RiMEA: 12 of 12 run tests pass; 5, 8 and 10 are not part of the model (docs/RIMEA.md).
- **Not released yet.** No R1 exists. The pilot site is Ljubljana Airport, where the user works in operations.

## Where things are
| What | Where |
| --- | --- |
| Code (private, working copy) | github.com/paxtwin/PaxTwin, branch `main` |
| Server | github.com/paxtwin/PaxTwin-BackendService (private, all rights reserved), branch `main`. The app is its submodule `paxtwin/`; build and test with `npm test` there. Server decisions go in this file too. |
| CI and the Windows exe to test | `.github/workflows/ci.yml`: every push to main and every pull request runs every suite (other branches: open a pull request or start it by hand under Actions; docs-only changes don't run); on main, if they pass, the portable exe is built (run artifact, 30 days; from main also the *Latest build* pre-release on GitHub). If a suite fails, Claude opens a fix pull request on `claude/ci-fix-<run>` (needs the `ANTHROPIC_API_KEY` repository secret; skipped without it). After the build, `tools/exe-test.mjs` tests the real exe on Windows (screenshots kept with the run); the release waits for it. Pull requests and pushes to main get a code review from OpenAI (`tools/ai-review.mjs`, secret `OPENAI_API_KEY`, optional variable `OPENAI_MODEL`; never blocks). |
| Test terminal (fictional, three floors, every kind of unit; for trying changes) | `packages/engine/src/testterminal.ts`, `CheckinSim.testTerminal()`, File → *New test project*. Keep it free of layout errors and running a full day; its figures are invented. |
| Company material: customer layouts, real airport data, business plan, sales | github.com/paxtwin/internal (private). Never put these in PaxTwin. |
| Competitors, maturity and business model (Dec 2026) | paxtwin/internal `market/competitors-and-maturity.md`. Read it before product or priority decisions. |
| UX rules for several modules in one app | `docs/specs/ux-modules.md`. Read it before adding a workspace, a module panel or a module's results. |
| Design system: logo files, colours, type, components, **Reports** and **Technical drawings** rules | paxtwin/internal, `design/` (add that repository to the session): `design/README.md` first, then `system/` (tokens, components, fonts, `reports.md`, `drawings.md`), `logo/` and `mockups/` (start, Staff and Simulate screens as HTML with screenshots). Copy what the app ships into this repo; never link to internal. Live version: Claude artifact `bdc90e3a-e2ca-4ca4-95c5-45eb0d75842d`. |
| Web version | Claude artifact `fd743609-52e4-420e-9e3c-07b59c8b5efc`, republished from `dist/web` (index.html, app.js, engine.js, worker.js) at each build |
| User manual | Claude Doc, project `6db0d00f-d329-4f3a-a825-87eccbb017d9`, body node `44296ccb-7c18` (https://claude.ai/artifact/EYcd7tSMMPnq2Ne8rvpBbv). Update it with every build. |
| Methodology document | Claude Doc / Word, outside the repository |
| Experts' parameter workbook | `tools/workbook/build.py` writes `PaxTwin parameters v5.9.xlsx` (version read from package.json). Its rows are the keys `importParams` in `apps/web/src/files.ts` accepts. Add a row for each new setting, then recalculate the file (xlsx skill's recalc). |
| Engine comparison | `node tools/compare_engines.js old/engine.js new/engine.js` (byte-identical check); `node tools/compare_seeds.js old.js new.js --seeds 20` (missed flights and waits per seed, for behaviour changes) |
| Public copy | `npm run public-copy -- --check` lists what would be left out and flags lines to review; `npm run public-copy -- <dir>` writes the one-commit copy. Leaves out this file, CLAUDE.md, `.claude/` and paths in `.publicignore`; stops on session links, keys and private email addresses. |
| Brand and fonts the app ships | `apps/web/assets` (copied from paxtwin/internal `design/`; never link to internal): `brand/` logo files, `fonts/` Manrope and osifont with their licences. Built into the page as data URLs and copied to `assets/`. The app icon `apps/desktop/icons/icon.png` is made from the mark by `node tools/make-icon.mjs`. |
| Version and release name | `package.json` `version` and `release` (empty until R1). The build injects both into the app (About box, report, installer name). Only the engine's `VERSION` in `packages/engine/src/util.ts` is still set by hand. |
| Domains | paxtwin.com, .eu, .net (registered). Not yet pointed anywhere. |

## Decisions
- **2026-12-13: a required check with no queue is reported, not modelled differently.** Passengers who find no queue
  for check-in, APV, security, passport, one-way gate, customs or boarding still go on (as before), but the run
  records them (`prob.skip`, the *Problems* list, `results.skippedSteps`), and *Check layout* reports it beforehand as
  an error, per airline and for EU and non-EU passengers. Stopping them instead would change results without telling
  anyone why; a visible error says it. Steps from templates are not counted (they may be optional).
- **2026-12-13: CI keys.** No job that installs or runs a pull request's code holds a key or a write token. The automatic
  fix runs only for main; the OpenAI review runs main's script and reads the pull request as a diff only.
- **2026-12-13: sync.** The token is sent only over https (http only to localhost); the desktop app stores it with
  Electron's `safeStorage` (`tokenEnc`) and writes `settings.json` with mode 600. Scoped, expiring tokens are the
  server's job (PaxTwin Backend Service).
- **2026-12-13: run → version.** `saveRun` checks that the version exists and belongs to the project, in both stores.
  Runs applied by sync are not checked (they may arrive before their version). No foreign key was added to the
  SQLite table: SQLite cannot add one to an existing table without copying it.
- **2026-12-13: belts of a drawn queue are drawing only.** `mergeBelts` in `geometry.ts` merges belts that run parallel
  within 0.45 m (or 0.4 × lane width), on the centre line between them. `q.open` (for example `["R1"]`) lists stretch
  sides with no belt: L or R as people walk, stretches numbered from 1 where people join. Neither changes the
  simulation: people keep to the lane either way, so the sample runs byte-identically. Inserting a corner keeps both
  halves of an open stretch open; removing one keeps the joined stretch open only if both were (`shiftStretches`).
- **2026-12-13: openings (`q.gaps`) do change the simulation, and only for queues that have them.** `q.gaps` =
  `[{ s, side: 'L'|'R', w? }]` (metres along the centre line from where people join; width 1 m by default). The belt is
  cut there. The waiting line ends at the first opening: `queueGeometry` then returns `len` = that point (the waiting
  length, used for packing and capacity), `exit` = the head's place, `fullLen` = the whole line and `end` = the far
  end. The person called walks on along the lane (`p.via`, `gapRoute`) to the opening nearest their desk (or the far
  end if that is nearer) and steps out. Split groups (security and the like) still leave from the head straight to the
  unit. Openings are for drawn queues only; normalize drops them elsewhere. The link handle on the plan and the
  drawings use `end` and `fullLen`. Without openings the sample runs byte-identically, so no 20-seed comparison was
  needed. The user wants layouts drawn with the tools, not preset serpentines; the palette's box queues stay until
  the user says otherwise.
- **2026-12-13: the sync token is not stored in plain text without consent.** Without a key store (`safeStorage`
  unavailable), `sync.configure` refuses a token unless the server window's box is ticked (`allowPlain`). A plain token
  saved by an older version is left as it was and still used. `writeSettings` sets the file to 0600 on every save.
- **2026-12-13: comparisons fail closed.** `tools/compare_seeds.js` exits 1 if any seed's run fails or lacks `missed`
  and `boarded`, and prints no table then. RiMEA reports name their commit (`docs/rimea.json`: `commit`, `engineChanged`).
- **2026-12-13: GitHub no longer drives the compiled app** (user). Clicking through the app failed run after run on its
  Windows machines (no graphics card: 3D frames and the whole day too slow), so GitHub runs only the app's own smoke test
  on the built and the portable exe (`exe-test.mjs --smoke-only`). The full click-through is run by hand or in a Claude
  session before a release. The app is not slowed down or changed for slow machines.
- **2026-12-13: new features get local tests even though GitHub's browser checks don't block** (user). Write the engine
  test and the browser test for each new feature, and run them in this session before saying it is done.
- **2026-12-13: SheetJS is vendored** as `apps/web/assets/vendor/xlsx.full.min.js` (0.20.3, from the user; sha256
  cc015130…3c6f41), loaded on demand by `loadXLSX()` in both the web and desktop builds. There is no npm `xlsx` any
  more. To update it, replace the file and run the UI test (it imports `params-filled.xlsx`).
- **2026-12-13: plan zoom** is from `min(2, fit × 0.5)` to 120 px a metre. The wheel zooms at the pointer, at most one
  step per event. Buttons and + / − zoom ×1.4 about the centre. Labels keep their size on screen, growing at most a
  third.
- **2026-12-13: double-clicks on the plan are counted by time and place** (`isDouble`: 450 ms, 6 px), because
  pointerdown's `detail` is 0 in Chromium and Electron.
- **2026-12-13: mouse drawing snaps by aids, the API does not.** `__app.drawQueue`, `drawPath` and `drawWall` keep
  plain grid snapping, so tests and scripts place exactly the points they give.
- **2026-12-13: the server is a separate private repository, paxtwin/PaxTwin-BackendService** (user's decision). It holds
  this repository as the git submodule `paxtwin/` and uses `packages/core`, `packages/store` and the engine from it as
  they are. **Shared storage:** the local SQLite library (`packages/store`) stays here under AGPL: every desktop app
  needs it, so moving it out would break the public app. The server reuses it; that is allowed because the copyright
  holder licenses its own code to itself (keep the contributor agreement, or outside code in `packages/store` or
  `packages/core` would bind the server to the AGPL). The team database that replaces SQLite on the server later
  (Postgres, users, permissions, audit) is written in the server repository. A change to the records or the library is
  made here first, then the server's submodule is moved and its tests run. The server has no CI yet (its checkout needs
  a token for this private repository).
- **2026-12-13: the Roster spec (`docs/specs/staff.md`) stays out of the public copy** (`.publicignore`); Roster is
  closed (open core). The `module-staff` interface stays public because the app loads it.
- **2026-12-13: "project", not "airport", for files** (user's choice): *Open project*, *Try the sample project*, *New test
  project*. The words stay neutral for the other PaxTwin modules. "Airport" stays where it means the place (airport code,
  report text).
- **2026-12-13: the design system lives in paxtwin/internal `design/`; the app ships copies** of the logo files and fonts
  in `apps/web/assets`. Report and drawing rules come from `design/system/reports.md` and `drawings.md`. The mockups' figures
  are sample data, never results.
- **2026-12-13: north is a project setting** (`hall.north`, degrees clockwise from the top of the plan; user's request).
  The plan is never turned: plan north stays up the sheet and true north is drawn beside it when set, as `drawings.md` asks.
  The engine ignores it, so results do not change.
- **2026-12-13: the exe test clicks the 3D, walk and plan buttons without waiting for a still page** (`force`):
  GitHub's Windows machines draw the test project's 3D view too slowly for Playwright's stability wait.
  The whole-day check there allows 15 min (a day takes over 8 min on those machines); the Windows job may take 45 min,
  about 90 billed minutes per push to main (Windows counts double).
- **2026-12-13: Unix line endings everywhere** (`.gitattributes`). The Windows build on GitHub failed because a build
  step expected `\n`; keep build patterns tolerant of `\r\n` anyway.
- **2026-12-13: drawings use osifont (LGPL-3 with the font exception),** the only non-permissive component; the font
  exception keeps drawings and the app free of its terms. Its licence ships next to it.
- **2026-12-13: GitHub issues track bugs and the roadmap.** Labels: bug, enhancement, roadmap, engine, interface,
  release, reports, ci, documentation. Milestones: *R1 — first public release*, *After R1*. Issue forms in
  `.github/ISSUE_TEMPLATE`. No airport data in issues (it belongs in paxtwin/internal). This file keeps the order and the reasons.
- **2026-12-13: no AI keys on GitHub for now** (user's choice). The automatic fix and the OpenAI review stay in `ci.yml`
  but skip themselves until `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` are added.
- **2026-12-13: CI saves minutes** (free plan). Checks run on main, pull requests and by hand only; the Windows build only
  on main; docs-only changes start no run. To test a branch before main, open a pull request.
- **2026-12-13: the browser checks don't hold up the exe on GitHub.** They still run and show their result, but a few wait on
  drawing speed and GitHub's machines have no graphics card; the compiled app runs its own smoke test on Windows before it
  is published.
- **Product family (decided 2026-12-12).** PaxTwin is the umbrella brand and one platform:
  - **PaxTwin Flow**: the passenger flow simulator and validator (today's app). Call the app just "PaxTwin" until a
    second module ships, then "PaxTwin Flow".
  - **PaxTwin Roster**: staffing needs, shift plans and a light roster (see priority 9).
  - **PaxTwin Baggage**: hold-baggage sortation and screening simulation (`docs/specs/sortation.md`), only if
    airports ask for it.
  - **No cargo module:** cargo management is a different business and stretches the "Pax" name.
  - **The closed loop is the point:** build a roster, then test it in a simulation of next day, week or season
    with the expected traffic, and adjust.
  - **One repository, one platform:** all module code lives in this repo as `packages/modules/<id>`, sharing the
    engine, the scenario file, the kernel and the design system. Never a separate codebase per product.
  - **Market only what works:** no module is announced before it runs on the sample airport.
  - **UX first:** simplicity of use is the differentiator; every module follows `docs/specs/ux-modules.md`.
  - **Bare start screen** (2026-12-12): open, try the sample, recent files. No questions or module cards; help
    lives inside the workspaces.
- **Focus on airports.** Stay a light, easy, enterprise-ready tool for small and regional airports, not a game. Other venues
  are out of scope for now.
  - **Plan B (2026-12-12, not started):** if airports do not bite by checkpoint 2, try other buildings with
    timetabled crowds: ferry and cruise terminals first, then stadium and arena entry, then stations. Never festival
    or concert crowd safety (density, crush, evacuation) or protests: bought for safety, and the walking model is too
    fast at 4–5/m². Details in paxtwin/internal, market analysis.
  - **Keep the walking layer general:** `sim/bodies.ts` and `sim/movement.ts` are almost free of airport terms; keep
    them so. The flight is the timetable unit in `sim/arrivals.ts`, `queues.ts`, `core.ts`, `journey.ts` and
    `results.ts` (about 140 mentions). If plan B starts, the first job is to generalise "flight" to "departure"
    (a sailing, a kick-off) there; do not add new airport terms elsewhere meanwhile.
- **Name: PaxTwin.** No conflicting trademark was found in WIPO's brand database for classes 9 and 42. An EU trademark
  (classes 9 and 42, €900) is still to be filed; the EUIPO SME Fund 2027 can pay back 75% if applied for before filing.
  Call it a passenger flow simulator, not a live digital twin, until it takes live data.
- **Versions.** 5.x.y are build numbers until the first release. Releases are R1, R1.1, R2, …, and each names its build,
  e.g. "R1 (build 5.9.0)". Git tags stay `vX.Y.Z` for builds; add `R1` and so on as release tags.
- **Commits** are authored as `PaxTwin <dev@paxtwin.com>`. Commits made with Claude end with the line
  `Co-Authored-By: Claude <model> <noreply@anthropic.com>` and no session link. Commit or push only when the user asks.
- **Going public.** Never make paxtwin/PaxTwin public. At a release, publish a reviewed copy to a new public repository as
  one clean commit, leaving out this file and other internal notes and any session links. Each later release is copied the
  same way. The README's "Developed with AI assistance" line stays. `tools/public-copy.mjs` does this; it never pushes.
- **Licence (decided 2026-12-12, applied 2026-12-13):** AGPL-3.0-only for the client (browser and desktop app):
  `LICENSE`, `license` in every package.json, a line in the About box and `LICENSE.txt` shipped with the app. The backend
  (the server and the enterprise parts: AODB, time-and-attendance and Entra/AD integration, central calibration, the
  shared team database) lives in **github.com/paxtwin/PaxTwin-BackendService** (private, all rights reserved) and never
  in this repository. Ask outside contributors to sign a contributor agreement before merging, so the
  copyright stays with one owner. Every dependency is permissive (THIRD_PARTY_NOTICES.md).
- **Renamed in 5.9.** Packages are `@paxtwin/*`; the app id is `com.paxtwin.app`. Environment variables are `PAXTWIN_*`
  (the old `TFS_*` still work). The desktop app copies the project library from the old "Terminal flow simulator" folder
  the first time it starts, so users keep their projects.
- **Walking model (5.9).** Exit doors let through `exitFlow` people per second per metre (default 1.5, RiMEA 1.3–2). A
  share `exitSwitch` (default 40%) of arriving passengers will switch once to a farther exit when theirs is clearly
  jammed; the rest keep the nearest door. Who looks again is decided by hashing. People do not walk into each other closer
  than about 0.4 m (more for groups and trolleys), and speed falls with the crowd ahead (Weidmann). People waiting for
  stairs and escalators take places on a 0.5 m grid in front of them, ordered by walking distance.
- **Walking model (5.9.1).** In a dense crowd (2 people/m² or more ahead) people are pushed aside but never walk
  backwards; in a looser one a step back keeps personal space (strangers under 0.45 m stay below 7%); someone at an open exit uses it;
  the crowd ahead is counted per m² of open floor (`Grid.coneOpen`). RiMEA crowd densities are judged over 2 m × 2 m
  (6.5 people/m² at most), since a 1 m square can hold 9 people standing 0.42 m apart without overlapping.
- **Engine speed (5.9).** Speed-ups must leave results byte-identical (`tools/compare_engines.js`, plus a full day per
  person on a few seeds). Every field set on a party must be in `PARTY_KEYS` (catalogue.ts): parties are copies of one
  template, and one unlisted field turns them all into slow objects (that alone cost 1.7×). The full-day engine test
  checks it.
- **Vadere:** borrow ideas only, no code. Cite Kleinmeier, Zönnchen, Gödel, Köster, *Collective Dynamics* 4 (2019)
  wherever its ideas are used; this is already in THIRD_PARTY_NOTICES.md.

## Priorities (in order; the user can reorder)
Open bugs and roadmap items are **GitHub issues** (milestones *R1 — first public release* and *After R1*); the
numbers below link each priority to its issue. Close the issue in the commit that finishes it (`Fixes #n`) and tick it here.

Done in 5.9: ~~rename and release set-up~~, ~~interface split, guided start, small screens~~, ~~walking model against
RiMEA (tests 9, 11, 12, 13; new tests 4, 14, 15)~~. Missed flights over 20 seeds: 14.4 a day against 12.6 in 5.8, within
the spread (±8). Lesson: the crowd slow-down must count only people on the move; counting people seated at venues
nearly doubled missed flights. Always run `tools/compare_seeds.js` with 20 seeds after a walking change, not 3.

1. **Release R1.** (#1; steps #2–#6) Set `release` to "R1" in package.json and make the public copy. ~~Review the
   pilot-airport mentions that `public-copy --check` flags~~ cleaned in 5.10.0 (the check now flags none). File the
   trademark first if it is to be named in the README. When the public repository exists, add a *Source code* link to
   the About box (AGPL section 13: people using the web version over a network must be offered the source). Before that:
   - ~~**Licence and boundary:** (#2)~~ done in 5.10.0: `LICENSE` (AGPL-3.0), the server moved to
     paxtwin/PaxTwin-BackendService, the Roster spec left out of the public copy.
   - ~~**Brand:** (#3, #4)~~ done in 5.10.0. Was: use the design system's logo files in the top bar, About box, favicon and the installer and exe icon.
     Serve Manrope from the app's own files, never from fonts.googleapis.com (GDPR: a Munich court ruled against
     Google-hosted fonts in 2022), with its OFL file; update THIRD_PARTY_NOTICES.md.
   - ~~**Report template** (#5)~~ done in 5.10.0. Was: (design system, Reports): fixed order (header, key figures, what to look at, detail, method and
     assumptions), a provenance block (release and build, engine version, scenario SHA-256, seeds, number of runs,
     workbook version, calibration status), the exact disclaimer on the last page and in every page footer, median and
     range over seeds or a "single run" label, Manrope embedded, A4 print CSS with a 20 mm left margin, readable in
     greyscale.
   - ~~**Drawing export to ISO** (#6)~~ done in 5.10.0. Still to check by hand: open a DXF in a CAD program (layers,
     line types, text height) and print a drawing at 100 % to check the scale bar. Was: (design system, Technical drawings; `apps/web/src/drawing.ts`): left border 20 mm (now
     10); centring marks and a 50 mm grid reference (letters and numbers 3.5 mm); title block fields for legal owner,
     revision index with a revision table, sheet n/m, approved by, document type, language and the fixed status line
     "Planning drawing from a simulation model. Not for construction. Check dimensions on site."; line widths from the
     ISO series only, wide twice narrow (now 0.1–0.45 mixed); text at least 2.5 mm (now 1.7–2.8); osifont instead of
     Arial (add the font file and its licence; get it from github.com/hikikomori82/osifont); black on white by
     default with colour as an option (now blue dimensions, red belts, green paths); scales 1:20, 1:50, 1:100, 1:200,
     1:500, 1:1000, 1:2000 only (drop 1:25 and 1:250); DXF with `$INSUNITS` and the layer names in the design system.
2. **Interface, next steps.** (#7, #8, #9) ~~Align the app with `docs/specs/ux-modules.md` (start screen, top bar order, one main
   button per workspace, yellow rule)~~ done in 5.9.2. ~~Real logo files and Manrope from the app's own files~~ done in 5.10.0. In Design the clock and time bar show the time Simulate will open at; they do not change the
   plan. The Staff screens wait for Roster (priority 9). Then a wording pass over every panel with an operations user; the store fields in
   `apps/web/src/state.ts` are typed loosely (`any`) and should get real types; `app.ts` (~1,900 lines) still holds the
   3D view, selection and run controls and could be split further. Layouts under 1,000 px wide work but are cramped.
3. **Walking model, remaining gaps** (#10) (the test 4 and test 9 gaps were closed in 5.9.1). Test 4 cannot get the middle of
   its corridor denser than about 3.2 people/m², so speeds at 4–5 people/m² are untested; a corridor fed from one end
   would reach them. Each person switches exit at most once. In test 14 people follow the documented route but never
   weigh leaving the floor by another stair. Jams stand at about 6 people/m² at a bottleneck (5 in 5.9.0), within
   what experiments show (about 6–7).
4. **Calibrate against a real Ljubljana day.** (#11) Use measured process times, the show-up curve and queue lengths, kept in
   paxtwin/internal. Until this is done, results are "plausible", not "validated". With RiMEA passing, this is now the
   biggest gap against the established tools (CAST, ArcPORT): see the market analysis in paxtwin/internal.
5. **Engine speed, next step.** (#12) Half of a per-person day is now the body layer (`stepBodies`, ~22 s of 45). Each body
   holds 14 decimal fields that V8 keeps as separate small heap objects; moving them into flat number arrays (one slot
   per body) should give roughly another 1.3–1.5×. It touches `drawItems` and one reader in `apps/web/src/app.ts`.
6. **Stricter types:** (#13) `noImplicitAny` module by module in the engine (util, geometry and catalogue first), then type the
   Sim state.
7. **Plugins** (#14) (after the engine work; agreed 2026-12-12). Build on the module kernel (`docs/MODULE-SDK.md`):
   load plugin bundles from outside the build (desktop plugins folder, server registration, a Plugins screen), signing,
   more slots (panels, palette tiles, layout checks, CSV tables) and a developer kit with a test harness. About 4–5
   weeks. Plugins that change the simulation itself are out for now. Open: who may write plugins, and whether the
   browser version loads them at all.
8. **Priority passengers, next steps:** (#15) priority bags first on the arrivals belt; assistance for passengers with reduced
   mobility; priority share by flight, not only by airline.
9. **PaxTwin Roster, in stages** (#16) (spec `docs/specs/staff.md`, UX `docs/specs/ux-modules.md`). Start only after R1, the
   Ljubljana calibration and outside interest from airports (checkpoint 2 in paxtwin/internal). Stages:
   1. Staffing needs from the simulation: people per role every 15 minutes, and opening plans for lanes, desks and
      gates (the engine already records open positions).
   2. Shift plan without names: fewest shifts covering the need, with user-set minimum staffing and safety margins.
   3. Light roster with names under the airport's own rules (EU working-time floor plus national rules and
      collective agreements as settings), exported to Excel or the airport's HR system. Server version only:
      employee data stays on the airport's server.
   4. The closed loop: *Test roster* runs the day with the roster's staff as limits and compares it with the plan.
   Not in scope: real-time reassignment, staff mobile app, payroll or time-clock integration. Solver: the spec's
   HiGHS (WebAssembly), or Google OR-Tools or Timefold Community (both Apache-2.0) if HiGHS falls short.
10. **Signed Windows installer** (#17) (needs a certificate). The icon comes from the design system (`paxtwin-mark.svg`).
11. **Methodology document:** (#18) add templates, multi-day runs, problems, level of service, repeat runs, the flow map, layers,
   gates and RiMEA.
12. **Model gaps listed in the manual:** (#19) transfers, PRM assistance, delays, evacuation, landside traffic, and passengers who
    leave airside and come back through security.
13. ~~Queues that feed a row of desks along their last stretch~~ **done in 5.12.0** (openings, `q.gaps`). Next, if
    users ask: show the openings on the plan with a mark of their own (today the belt is just cut), and let split groups
    use them too.
14. ~~Plan labels grow with the zoom~~ **done in 5.12.0.**
15. **User manual:** add the drawing aids, open stretch sides, openings in belts, zoom buttons and the equipment line (the manual is kept outside this
    repository).
16. **Code review of 13 December (updated for 5.12.0), still open** (paxtwin/internal `codereview-131226.md`):
    - ~~Seed comparison fails closed, settings file permissions and token fallback, RiMEA for 5.12.0~~ **done in 5.12.1.**
    - **Main-branch protection and required checks** (user's decision): the review asks for pull requests and required
      checks before merging to main. Today Claude sessions push to main when the user says so, and the browser checks
      and the click-through don't block (user's decisions of 2026-12-13). Turning protection on would mean every change
      goes through a pull request.
    - **Stricter TypeScript in the engine and the web app**: turn on `noImplicitAny` and `strictNullChecks` step by step,
      starting with new and changed files, in commits that change no behaviour.
    - **Calibration against measured airport data**: reference scenarios with measured inputs and expected ranges
      (arrival profiles, service times, security throughput, boarding curves). Needs the pilot airport's data; see
      the model-validity table in the review. RiMEA checks walking only, not the airport processes.
    - The other 11 audit warnings are in the Windows build tools (electron-builder and its tar, glob, minimatch); they
      are not in the app. `npm audit fix` would also pull in TypeScript 7: upgrade electron-builder on purpose instead.
    - No multi-window test yet (open a second window, check a menu action reaches the window in front).
    - Move the backend's submodule to the current build when the user asks.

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
| `packages/engine/src` | The simulation: 17 modules (util, catalogue, geometry, scenario, testterminal, grid, analyze, sim/*). Built to one `dist/engine.js` (global `CheckinSim`). Loose TypeScript. | ~9,000 |
| `apps/web/src` | The interface: `app.ts` (3D view, selection, run controls, wiring), `state.ts` (the one store), `panels/*` (design, schedule, passengers, operations, results, templates, problems, optimizer, library), `files.ts` (open, save, import), `start.ts` (start screen, recent files), `logo.ts`, `version.ts`, gfx, drawing, flowmap, report, worker, kernel. Bundled by esbuild; three.js comes from the import map. Loose TypeScript. | ~13,500 |
| `packages/core`, `store`, `modules/*` | Kernel, event bus, scenario types, sync client; SQLite library; modules (finance works; sortation, airside and staff are specified in `docs/specs`). Strict TypeScript. | ~2,000 |
| `apps/desktop` | Electron main, preload and runner. Strict. The server is in paxtwin/PaxTwin-BackendService. | ~600 |
| tests | Engine 68 (node:test), core 12 (with the public-copy tests; the server and sync test moved to the server's repository), browser 121 checks (Playwright, Python), desktop smoke test, RiMEA 12 (`npm run rimea`; `--only 9,11` runs some without writing docs). | ~2,700 |

## Commands
    npm install
    npm run build              # engine, web, desktop, tests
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
1. Bump the version in `package.json` and `package-lock.json` (and `release` for a release), and `VERSION` in
   `packages/engine/src/util.ts`. The app, report and installer take theirs from package.json.
2. Update CHANGELOG, TESTING, **this snapshot**, the manual and the workbook (if settings changed).
3. Run all suites, the compiled-app click-through (`tools/exe-test.mjs`, by hand or in a Claude session) and, for a
   release or after any change to walking, `npm run rimea` (about 10 minutes); commit the regenerated `docs/RIMEA.md`.
4. Build the portable exe; commit, then tag `vX.Y.Z` (and `R1` etc. for a release). For a release, also run
   `npm run public-copy`.
5. Republish the web artifact. Give the user the exe, a source zip, a git bundle and anything else that changed.

Claude sessions can push branches to GitHub but not tags (the session proxy refuses them). The user pushes tags from a
bundle: `git clone BUNDLE x && cd x && git remote set-url origin https://github.com/paxtwin/PaxTwin.git && git push origin --tags`.
