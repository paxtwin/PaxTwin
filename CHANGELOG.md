# Changelog

Versions before the first public release are build numbers. From the first release, releases are named R1, R1.1, R2, … and each names the build it was made from (see README).

## v5.12.1 — 2026-12-13
From the updated code review of 13 December 2026. No change to the simulation.

- **The sync token is never stored unencrypted without your say.** Where the computer has no key store to encrypt it (some Linux desktops), the server window shows a box. The token is kept in the settings file unencrypted only if you tick it; otherwise saving is refused with an explanation. With a key store, nothing changes: the token is encrypted.
- **The settings file is made readable by its owner only on every save**, not only when it is first created. A file left readable by others by an older version is corrected.
- **The seed comparison stops with an error when any seed's run fails** or gives no result. It no longer prints averages over the seeds that happened to work (`tools/compare_seeds.js`, with its own test).
- **RiMEA report regenerated for 5.12.0**: all 12 tests that apply still pass, with the same figures as before. The report now names the commit it was run from, and whether the engine had changes not yet committed.
- The desktop app's own smoke test checks the settings file and the token handling as well, so GitHub checks it on Windows (with a key store) before publishing.

## v5.12.0 — 2026-12-13
Openings in drawn queues (a lane along the desks), zoom that works, and the spreadsheet reader updated.

New
- **Openings in a queue's belt.** Double-click a belt of a drawn queue to open it there, and again to close it. The queue card lists the openings under *Openings in the belt*, with *Close* for each. *Openings at the desks it feeds* opens the belt in front of every desk that stands within 2.5 m of the belt. With openings, the waiting line ends at the first one. The person called walks on along the lane and steps out through the opening in front of their desk. The rest of the lane is a walkway, not waiting space, so the queue's capacity counts only the part up to the first opening. This draws the second sketch: a snake whose last stretch runs along the bag-drop desks. In a test on the sample's bag drop, the walk from the line to a free desk fell from 10.7 s to 6.2 s.
- Together with the open sides from 5.11.0 (untick a side that runs along kiosks), both layouts sent in can be drawn by hand with the queue tool. No preset is needed.

Fixed
- **Double-click on the plan did nothing.** Chromium and Electron don't count clicks in pointer events, so double-clicking a corner (remove), a lane (add a corner) or the last point of a drawing (finish) was never seen. It now works; Enter still finishes a drawing.
- **Zoom.**
  - The mouse wheel zooms in steps of about 15 % at the pointer, and a fast spin no longer jumps.
  - New zoom in and out buttons, and + and − keys, zoom about the centre.
  - You can zoom out to see the whole airport small, and in to about one desk.
  - Names on the plan keep a readable size when zoomed in.
- **Adding or removing a corner** of a drawn queue no longer shifts which stretch sides are open.
- **Spreadsheet reader** updated to SheetJS 0.20.3, which fixes the known security issues of 0.18.5. It now ships with the app (`assets/vendor/xlsx.full.min.js`) instead of coming from npm.
- GitHub no longer clicks through the compiled Windows app: its machines have no graphics card and the test failed run after run. It still runs the app's own smoke test on the built and the portable exe before publishing it. The full click-through (`tools/exe-test.mjs`) is run by hand or in a Claude session before a release.

## v5.11.0 — 2026-12-13
Drawing aids for walls, paths and queues, one belt between the lanes of a drawn snake, and pictures in the README.

New
- **Drawing aids.** While you draw a wall, path or queue, or drag a corner of a wall or queue, the plan shows the length of the piece and its angle (or the corner it makes) next to the pointer, and a length on every piece already placed. The next corner snaps:
  - across, up and down, or at 45°;
  - square to the last piece;
  - parallel or square to walls, paths and queues nearby;
  - to the same length as an earlier piece;
  - for queues, one or two lane widths from the last line;
  - in line with a corner.
  Dashed guide lines show what it snapped to, and a second label says why. Hold Shift for 45° steps only, Alt to draw freely on the grid.
- **One belt between lanes.** Where two stretches of a drawn queue run side by side (a snake), they now share one belt line instead of two close together. The posts and belts in 3D, on the plan and on drawings follow.
- **Open sides.** A drawn queue's card has *Belts along each stretch*: untick the left or right side of a stretch that runs along kiosks, desks or a wall, and no belt is drawn there. This changes only what is drawn; people still keep to the lane.
- **Equipment in the queue card**: the number of posts and belts and the metres of belt, with posts at most 2.4 m apart (2–3 m is the usual spacing for 3.5–3.9 m belts). Lanes under 1.2 m get a note that they are tight for wheelchairs, trolleys and luggage.
- **The README shows the app**: a short moving picture of the check-in hall in 3D and four screenshots, all from the sample terminal. `node tools/readme-shots.mjs` takes them again.

From the code review of 13 December 2026
- **No more silent skipping of required checks.** When no queue takes a passenger for check-in, APV, security, passport control, the one-way gate, customs or boarding, the run now records it: *Problems* lists it first ("Security: 693 departing passengers found no queue that would take them and went on without this step…", with the airlines and EU or non-EU), and the results carry `skippedSteps`. *Check layout* reports it beforehand as an error: no security queue, a queue limited to some airlines, or non-EU passengers on a non-Schengen flight with only EU booths or e-gates. Runs where everyone is served are unchanged (the sample runs byte-identically).
- **CI keys:** a job that installs or runs a pull request's code no longer holds an API key or a write token. The automatic fix runs only for main. The review runs main's copy of its script and reads the pull request only as a diff. Each key goes to the one step that needs it.
- **The sync token goes only over https** (plain http only to a server on this computer), and the app refuses an http address when you save it. The desktop app keeps the token encrypted by the system's key store (Windows DPAPI, macOS Keychain), and the settings file is readable by its owner only. A token saved by an older version is encrypted at the next start.
- **Runs must belong to a saved version of their project**: the project library refuses a run that points at a missing version or at one from another project.
- **Several windows:** menu items act on the window in front, open and save dialogs open over the window that asked, and each window saves its own size.
- The desktop app's file handler checks paths by folder, not by text prefix.

Fixed
- **The app test on GitHub's Windows machine** timed out pausing the simulation. At ×300 without a graphics card, the page took over 30 s to answer the click. The simulation takes at most 30 ms of a frame, but drawing one frame there can take seconds. The test now allows 2 minutes, says how long frames take while playing, and fails if the pause takes over 60 s. It no longer forces the click.

## v5.10.0 — 2026-12-13
The app now follows the design guidelines (colours, font, logo, reports and drawings).

Licence and server
- **PaxTwin is free software under the GNU AGPL-3.0** (`LICENSE`). The licence is named in every package, in the About box, and `LICENSE.txt` and the third-party notices ship with the app.
- **The server moved to its own private repository** (PaxTwin Backend Service). The app works fully without it, as before; the desktop app's own project library and its sync client stay in the app. The server's install guide and API description moved with it; `docs/BACKEND.md` here now says what the app expects from a server.
- Clean-up for the public copy: no pilot-airport names in code, tests or specs, and no pointers to the company's private files.

New
- **Real logo, mark, favicon and app icon.** The top bar shows the mark, the start screen the full logo; both switch for the dark theme. The desktop app and the Windows exe have the PaxTwin icon (`tools/make-icon.mjs` makes it from the mark).
- **Reports in the agreed layout** (issue #5). Always in the same order: up to 8 key figures, findings, charts and tables, *Method and assumptions*, *Provenance* and the disclaimer. Each key figure shows the median and range of the last repeat runs of the same scenario, or says *single run*. Times are in whole minutes, numbers with thousands separators, words instead of abbreviations ("passengers", not "pax"). *Provenance* lists the PaxTwin and engine versions, the scenario file and its SHA-256, seeds and runs, the workbook, when it was made, and whether the model has been checked against a real day. Printing gives A4 pages with a 20 mm left margin for filing, the scenario name at the top of each page from the second, the disclaimer and "Page n of m" at the bottom. The font is part of the file, so the report looks the same on any computer.
- **Drawings to ISO standards** (issue #6). A sheet frame with a 20 mm filing margin, centring marks and a grid reference (1, 2, 3… and A, B, C…); a title block with a revision table (drawing number, title, revision, sheet n of m, owner, document type, date, language, created and approved by, scale, units, status); ISO scales only (1:20 to 1:2000); two line widths, wide twice narrow, by paper size; dashed and chain lines for queue centre lines, zones and the structural grid; text in osifont (ISO 3098 lettering) at 2.5, 3.5, 5 and 7 mm; dimensions with oblique ticks; a legend that lists only what is on the sheet; plan north and a scale bar. Black on white; colour can be switched on. New fields in the drawing dialogue: owner, drawing number (made up as PTW-<airport code>-<floor>-001 if left empty), revision, approved by, airport code and language. The DXF uses metres, named layers in the style of ISO 13567 (walls, glazing, doors, desks, units, furniture, queues, posts, exits, zones, grid, underlay, dimensions, text) with their line types, and the zip has a `layers.txt` that explains them.
- **North can be set** in Design → Building → Hall: the angle of north, clockwise from the top of the plan. The plan shows a north arrow at the top right. Drawings show plan north and, when it differs, true north with its angle; the DXF has a true-north line at the datum.

Changed
- **"Project" instead of "airport"** on the start screen and in the File menu: *Open project*, *Try the sample project*, *New sample project*, *New test project (three floors)*, *Open project (.json)*, *Save project (.json)*. The same in the desktop app's menu.
- **Manrope is served from the app's own files**, never from Google (the font licence ships with it). The app loads no fonts from the internet.
- **The clock shows hours and minutes** (HH:MM).
- **"Passengers" in full** everywhere on screen, in charts and in exports ("passenger-minutes", "seconds per passenger", "people per m²"). Spreadsheets with the old column names still import.
- **"Custom assets"** instead of "Your unit types" in Design → Add and in its dialogue (*Make a custom asset…*).
- Queue labels on the plan and the Markdown summary say "passengers" in full too.
- Colours from the design system for grades (over-design grey, optimum green, sub-optimum red), the selected library row and the time bar. Yellow stays only for the clock, the logo and the workspace switch.

Fixed
- **The Windows exe was not built on GitHub**: the Windows machine checks files out with Windows line endings, and the step that replaced the Google font link expected Unix ones. That step is gone (the font is in the app now), and `.gitattributes` keeps Unix line endings on every machine.
- **The app test on GitHub's Windows machine** timed out switching to the walk view: without a graphics card the 3D view of the test project draws so few frames that the click waited for a still button for over 30 s. It now clicks the view buttons straight away; what counts as a pass is unchanged. With this, the exe builds on GitHub again (16 of 17 checks passed on the first run).
- The same test allows 15 min (was 8) for the whole sample day, which takes over 8 min on GitHub's Windows machines, says how far the day got if it is not done, and no longer fails when Windows keeps a temporary file of the closed app locked. The Windows job may take 45 min (was 30).

Checks
- Engine 68, core 12 (the server and sync test moved with the server), browser 121 (new: logo in the About box, nothing loaded from Google, the clock in HH:MM, drawings to ISO, true north on drawings and in the DXF, the report template), typecheck, desktop smoke test, app test on the built desktop app 21 of 21.

## v5.9.2 — 2026-12-12
New
- **Start screen** (as agreed in `docs/specs/ux-modules.md`, rule 4): the logo, *Open airport*, *Try the sample airport*, the recent files and the line "Decision support only, not for safety-critical decisions." Nothing else, and no top bar. Each recent file shows its name, the workspace it was last open in and when; it reopens in that workspace, as it was left (a copy is kept in the browser, or on the computer in the desktop app). The logo in the top bar goes back to it. It replaces *Getting started*.
- **Test terminal** (File → *New test terminal (three floors)*): a fictional airport of about 4 million passengers a year for trying changes on something closer to a real building than the sample. Ground floor: a check-in hall with 32 desks in airline groups, 8 bag drops and 10 bag tag kiosks, bag wrapping, three entrances (main, taxi and bus, railway station), boarding pass gates, eight security lanes and a fast-track lane, the baggage hall with four belts, customs and the meeting hall. First floor: a Schengen pier with five gates, passport control, a non-Schengen pier with four gates and a second document check for long haul, duty free, cafés, a restaurant, a pharmacy, a play area, toilets and a small lounge. Mezzanine: the business lounge and a food court, reached by escalators and a lift. Six airlines (network, low cost, holidays, long haul, two regional with a bus door), 30 departures and 22 arrivals between 05:15 and 14:30, and cost and income figures. It uses every kind of unit, object and template, has no layout errors, and a full day ends with everyone out of the building (seed 11, every person: 4,107 departing passengers boarded, 11 missed their flight; about 95 s on the test machine).

Changed
- **Top bar** in the agreed order: logo, Design / Simulate, the clock, the time bar, what is being looked at in plain words (airport, one day, departures and arrivals), the menus and view buttons, then the main action last as the one dark button: *Check layout* in Design, *Run the day* in Simulate. *Play* is now an ordinary button. The clock and time bar show in both workspaces; a time set in Design is where Simulate opens.
- **Desktop app:** File and Edit are in the window's own menu, not in the page. Shortcuts handled by the page (undo, delete, rotate…) are shown in the menu and keep working as before, also in text fields.
- **Yellow** only for the clock, the logo and the workspace switch: the selection in the plan and 3D is now blue, the selected row in Operations and the live card of a selected unit are no longer yellow.

Fixed
- File → *New sample terminal* left the 3D views and the walk view broken until the next reload ("paths is not iterable").
- Well-wishers leaving by one of several entrances could stop at the facade short of the one they had picked and stay there for the rest of the day. They now leave by the entrance they reach. With one entrance (the sample) nothing changes: results are byte-identical (`tools/compare_engines.js`).

CI
- **GitHub Actions** (`.github/workflows/ci.yml`): every push runs the typecheck and the engine, core, browser and desktop suites. When all pass, the Windows portable exe is built and kept with the run; from main it also goes on the *Latest build* pre-release. When one fails, Claude reads the log, fixes the cause on a new branch and opens a pull request for review (needs the `ANTHROPIC_API_KEY` repository secret).
- **The compiled app is tested on Windows** (`tools/exe-test.mjs`): after the build, GitHub starts the real `PaxTwin.exe` and uses it as a person would — start screen, the window's File and Edit menus, the test terminal, Check layout, play, 3D, walk and plan views, a whole day with results, back to the recent files — then runs the app's own smoke test on the app and on the portable exe. Screenshots are kept with the run. The exe only goes on *Latest build* if these pass; if they fail, Claude is asked to fix it as above.
- **Code review by a second AI** (`tools/ai-review.mjs`): every pull request, and every push to main, is reviewed by OpenAI's model, which is given the project rules. The review is posted on the pull request or on the commit and ends with *OK* or *changes needed*. It never blocks a build. Needs the `OPENAI_API_KEY` secret; the model can be chosen with the `OPENAI_MODEL` repository variable (default `gpt-5`).
- The first GitHub run failed two browser checks that pass locally (the follow camera and the video recording) because GitHub's machine draws few frames without a graphics card and used its own Google Chrome. GitHub now uses Playwright's Chromium, like local runs, and those two checks wait up to 15 s for the result instead of a fixed pause. What counts as a pass is unchanged.
- **Fewer build minutes** (free plan: 2,000 a month for a private repository, Windows counted double): the checks run on pushes to main, on pull requests and by hand, no longer on every branch push (a commit pushed to a branch and then to main used to run twice); the Windows exe is built and tested only for main or by hand; changes to docs and .md files alone start no run.

Checks
- Engine 68 (two new: the test terminal has no layout warnings and uses every kind of unit; a whole day ends with everyone out, the mezzanine used and few missed flights), core 13, browser 115 (the Getting started checks are replaced by the start screen, top bar, main buttons, yellow and test terminal checks), typecheck, desktop smoke test (also checks the start screen and that File and Edit are in the window's menu). RiMEA 12 of 12, results unchanged.

## v5.9.1 — 2026-12-12
Changed (walking)
- **People in a dense crowd no longer walk backwards** (2 people per m² or more ahead of them). They get pushed aside but hold their place; in a looser crowd a step back still keeps personal space. Before, a jam at a door slowly shoved those at the back away along the wall, sometimes 20 m, and in the sample day some passengers on their way to a café, seat or gate got stuck the same way and missed their flight.
- **Someone standing at an open exit goes through it**, whichever exit they had in mind.
- **The crowd ahead is measured per m² of floor people can stand on**, not counting walls, so a crowd along a wall or in a corridor is not taken for a thinner one.
- **People waiting for stairs and escalators** no longer walk through each other on the way to their place in the queue.
- Results of the sample day over 20 seeds against 5.9.0 (`tools/compare_seeds.js`): missed flights 10.1 a day against 14.4 (lower on 14 seeds, higher on 6; spread between seeds about ±7), mostly fewer passengers stuck on the way to a café, seat or gate; manual check-in wait −0.35 min, security +0.22 min, boarding unchanged; walking distance per departing passenger +1.5 m; arrivals' door-to-exit time unchanged.

RiMEA
- Test 9: doors now pass 1.5 people per second per metre for as long as a crowd stands at them (1,000 people out in 173 s with four exits, was 301 s; the figure in the report is 1.4 people/s per metre, was 0.8).
- Test 4 compares speed with Weidmann's at the density measured where the speed is measured. The corridor with no end bunches people at its start, so the middle is thinner than the density set; compared at the measured density, speeds are within 0.12 m/s of Weidmann's (within 0.04 from 2 to 3.2 people/m²). The corridor cannot be made denser than about 3.2 people/m² in the middle, so 4–5 people/m² are not really tested.
- Tests 12 and 13 judge a crowd's density over 2 m × 2 m squares (limit 6.5 people/m², the most that fit standing 0.42 m apart). A single 1 m square can hold up to 9 people without anyone overlapping, and 5.9.0 already reached 7 there on 3 of 5 seeds. Jams now stand a little closer: about 6 people/m² at the bottleneck (was about 5).
- Engine tests: the quick test 9 also checks that a door is used to the full (at least 1 person a second through a 1 m door). The check that gates without a boarding queue miss no more flights than with one allows 10 more by 10:00, not 3: over seeds 1–8 the difference ran from −14 to +13 in 5.9.0 itself.

## v5.9.0 — 2026-12-12
New
- **PaxTwin.** The app, window, page title, installer and portable exe (*PaxTwin Setup 5.9.0.exe*), desktop shortcut, reports, technical drawings, the experts' workbook (*PaxTwin parameters v5.9.xlsx*), the server and the README now carry the name. The desktop app's library moves to the PaxTwin folder: on the first start it copies the library and settings from the old *Terminal flow simulator* folder (the old folder is left as it was). Environment variables are now `PAXTWIN_DB`, `PAXTWIN_TOKENS` and so on; the old `TFS_*` names still work.
- **About box** (click the version in the top bar): product, release, build and engine. Build number and release name now come from `package.json` alone (`version`, and `release` once there is one, e.g. "R1"); the build puts them into the app, the installer names and the workbook. Before the first release it says *not released yet*.
- **Getting started** (top bar): three steps from the sample airport to an answer: look at it (also in 3D), run the whole day, open the results or the report for the board. Opens by itself the first time PaxTwin is opened; once closed it stays closed until asked for.
- **Exits let only so many people through**: 1.5 people per second per metre of door by default (Passengers → *People through an exit door each second*; workbook row *exitFlow*). Before, anyone within 1.3 m of an exit was out at once.
- **People walk to another exit when theirs is jammed**: 40 % of people by default (Passengers → *Walk to another exit…*; workbook *exitSwitch*) look again every few seconds and take a farther exit when the walk plus the wait there is clearly shorter; the rest keep to the nearest. Each person switches once at most. Who looks again is decided per person, so changing the share changes nobody else.
- **Crowds**: people walk slower when the crowd walking in front of them is dense (Weidmann's speed for the density, as in the guideline; people sitting or standing at a café, shop or gate do not slow those walking past), and two people never come closer than about 0.42 m centre to centre (more for groups and trolleys), so a crush stays below about 6 people per m². Someone stuck head to head with a person coming the other way, along a wall, squeezes past.
- **Waiting for stairs, escalators and lifts**: people stand in rows in front of the entry (about 4 per m²) and move up as those in front go, instead of all on one spot; a long wait backs up along the corridor. Stairs and escalators take whoever stands nearest; lifts still fill in arrival order.
- **RiMEA**: 12 of the guideline's tests now run and all 12 pass (5 of 9 in 5.8): leaving a room by four exits and by two (test 9), choice of exit (11), bottleneck (12), jam before stairs (13), and three new ones: the fundamental diagram (4, speed against density in a corridor without end), route choice over two floors (14) and a large crowd round a corner (15). See docs/RIMEA.md. `node tools/rimea.js --only T9,T11` runs some; each test now has its own random stream.
- Results of the sample day over 20 seeds against 5.8 (`tools/compare_seeds.js`): missed flights 14.4 a day against 12.6 (spread between seeds about ±8, so within run-to-run variation; higher on 11 seeds, lower on 8, equal on 1); manual check-in wait +0.13 min, security +0.06, boarding unchanged; walking distance per departing passenger and arrivals' door-to-exit time unchanged. A first version counted people seated or standing at venues and gates as a crowd ahead and nearly doubled missed flights (24.1); that was fixed before release.

Faster
- A full sample day runs about 1.8× faster with every person (82 s → 45 s on the test machine) and 1.9× faster with groups only (25 s → 13 s). Results are byte-identical to before (`tools/compare_engines.js`, and the full day per person on three seeds).
  - Every party was a slow "dictionary" object in V8: parties were built field by field, and a few fields were missing from `PARTY_KEYS`. Parties are now copies of one template with every field listed; the full-day engine test fails if a field is set that is not listed.
  - Route search (A*) uses reusable flat arrays instead of maps and sets (the same search order, so the same routes).
  - The comfort sample reuses its grid and skips the exact distance for people who cannot be the nearest.

Changed
- The interface code is split: shared state in `apps/web/src/state.ts`, one file per panel in `apps/web/src/panels/`, saving and reports in `files.ts`; `app.ts` went from about 3,450 to 1,900 lines. Nothing it does changed (all browser checks pass on it unchanged). The split was made by a script (`tools/split_app.cjs`) using the TypeScript compiler, so no reference was changed by hand.
- Small screens: the right-hand panel no longer opens over the plan when switching between Design and Simulate; it opens for a selection or with Panel, and has a × (and Esc) to close it.
- "Spatial check" is now called "Layout check".

Tools
- `tools/public-copy.mjs` (`npm run public-copy`): makes the public copy of a release as one commit in a separate repository, without the internal notes, and refuses while any file holds a session or artifact link, a key or a private email address. Nothing is pushed.
- `tools/compare_seeds.js`: compares two engine builds over many seeds of the sample day (missed flights, boarded, waits, walking).

Tests
- Engine: small versions of RiMEA 9, 11, 12 and 13. 66 tests.
- Core: the public-copy script on throwaway repositories (5 tests).
- Browser: name, About box, Getting started, the right panel on a small screen. 107 checks.

## v5.8.0 — 2026-12-12
New
- **Layers** (Design: the layers button on the tool rail; Simulate: Layers): Building (floor, walls, doors, columns, stairs and lifts), Areas (waiting areas, shops and services), Equipment (desks, kiosks, checks, gates, arrival units), Queues, Connections (which queue feeds which unit), Paths, Furniture and props, Dimensions, CAD underlay, People. Each on or off, in the plan and 3D; a hidden layer can't be clicked; its labels hide with it. Remembered on this computer.
- **Gates for departures, arrivals or both** (gate card: Used for). *Both* is one shared door such as an air bridge: arriving passengers get off through it on the terminal side. An arrival is only sent to a shared gate when no departure is boarding there; if a flight is set to it anyway, the clash shows under Problems found with what to change. *Arrivals only* takes no boarding. Arrival doors are unchanged.
- **Security and border seal** in the layout check: walking from the entrances (stairs and lifts both ways, escalators only their way, every unit blocks the way), no waiting area airside, gate or boarding queue may be reachable without passing security; and the non-Schengen side may not be reachable from the Schengen side without passport control. Gaps are errors with what to close.
- **Models of part of the airport**: Schedule → *Time spent before this model starts (min)*: for a model of, say, the gate area only, departing passengers come in that many minutes after they would reach the terminal.
- **RiMEA verification tests** (`npm run rimea`, report in docs/RIMEA.md): 9 of the guideline's tests run, 5 pass (corridor speed, stairs up and down, round a corner, population speeds), 4 fail: exits have no flow limit (test 9), nobody switches to a farther, emptier exit (11), and in a crush people overlap to impossible densities (12, 13). The airport queues use their own queue model and are not affected; these limits matter for free crowds such as an evacuation.
- **Stairs** now follow each walker's own pace along the sloped length (about 60 % of it going up, 85 % going down) instead of a fixed 0.45 m/s for everyone; this passes RiMEA tests 2 and 3. Results of layouts with stairs change slightly (in the sample, missed flights over five seeds averaged 12.6 before and 10.6 now; the difference is within run-to-run spread).
- THIRD_PARTY_NOTICES.md lists every third-party component and its licence (all permissive).

Fixes
- Someone walking back to their party's seat could crash the run when the path search came back empty.

Tests
- Engine: gates both/arrivals-only/clash, the seal, the later start; RiMEA 1, 2, 3 and 6 as quick checks. 63 tests.
- Browser: layers (building and equipment only; a hidden queue can't be clicked), gate card Used for, the later-start setting, no gaps in the sample. 99 checks.
- The personal-space check now averages five moments between 2.5 and 3.5 hours (limit 10%) instead of one moment (limit 6%): a single moment swung between 1% and 12% in both v5.7 and v5.8 depending on whether a busy doorway happened to be caught (averages 5.6% and 6.5%). The engine's own personal-space test (every 30 s over four hours) has its limit raised from 6% to 7%: over three seeds it measured 4.6–6.1% in v5.7 and 5.1–6.1% in v5.8, so v5.7 too would have failed 6% on some seeds.
- The exit-path test allows up to 30 missed flights by 09:00 instead of 12: over five seeds it measured 4–15 in v5.7 and 4–25 in v5.8. A path that strands people would cost hundreds.
- The oval-wall test compares missed flights with the same day without the oval (at most 8 more) instead of a fixed 5: by 07:00 the count swings 0–28 between seeds in both versions, while the oval itself added at most 3.
- Facility requirement: positions needed and capacity per hour now use the seconds per person shown in the report (to 0.1 s), so the sums can be redone by hand.

## v5.7.0 — 2026-12-12
New
- **Round columns** (Props → Round column): any diameter, or an oval with different width and depth. People walk around a circle (with 0.5 m walking cells this matters from about 2–3 m across; a 4 m round pillar blocks about 3 m² less than a square one); drawn round in the plan, 3D, flow map, problem pictures, technical drawings and CAD export.
- **Curved walls** (Building → Curved wall): click the start, the end, then a point the curve passes through. **Round or oval walls** (Building → Round or oval wall): click the centre, then the size (Shift for a circle). Both are made of short straight pieces (about every half metre), so the simulation and every export handle them as ordinary walls; they remember their shape, move and turn as one piece, an oval's radii can be changed on its card, and *Edit as corners* turns either into an ordinary wall.
- **Labels by type**: a menu (Simulate: Labels; Design: the labels button on the tool rail) switches each kind on or off — entrances and exits, check-in desks and kiosks, queues, waiting areas, checks and other units, gates, shops and services, stairs and lifts. Works in the plan too (before, the plan always showed every label). L still switches all on or off. Remembered on this computer.

Tests
- Engine: round column blocks a circle; a closed oval wall blocks its ring, not its inside, and a day runs around it. 56 tests.
- Browser: oval wall from two clicks and resized on its card, curved wall through three clicks, the three shapes blocking walking, labels by type from Design and Simulate. 94 checks.

## v5.6.0 — 2026-12-12
New
- **Click a passenger** (Simulate, plan or 3D): the person nearest the pointer gets an orange ring and a card that updates as the day plays — party and flight, who this person is in the party (person 2 of 3, woman, man, girl or boy), what they carry and how fast they walk, priority, passport and e-gates, boarding group, distance walked, what they are doing now and for how long, and every step with its wait. The camera stays put; Follow them rides along, Close or Esc closes. A click away from people still selects the unit under the pointer.

Tests
- Browser: a click on a person in the plan opens the right person's card (person 2 of a party), the card's contents, the camera staying put, Follow them, Esc, and a click on a person in 3D. 88 checks.

## v5.5.0 — 2026-12-12
New
- **Priority passengers** (business class, frequent flyers, fast-track holders): each airline's priority share, carried through the whole journey. In group boarding they are exactly the passengers who already boarded first (same random draws, so nobody changes); arriving passengers have a priority share too.
- **Priority only** on any unit, queue or venue (card → Who): check-in desks, bag drops and kiosks, boarding-pass printing, APV, security, passport booths and e-gates, gates, unit types of your own, queues (fast track), lounges, shops, food and toilets. A priority-only unit serves only priority passengers; a priority-only queue admits only them, and they take it whenever it is open; a priority-only venue admits only them, and a priority-only lounge takes every priority passenger with time to spare. Priority passengers may still use everything else.
- A gate whose only boarding queue is a priority lane: everyone else bunches up loosely in front of the scanners (v5.4); if there is no room, everyone uses the priority queue rather than being stranded.
- Layout check warnings: a step where every unit or every queue is priority only (everyone else would skip it), a normal queue feeding only priority-only units, the only toilets of an area priority only, a gate whose only boarding queue is priority only.
- Results and HTML report: **Priority passengers** — waits per process (mean and 95 %) for priority passengers against everyone else, kerb to aircraft, and which units are priority only. Labels, technical drawings and problem pictures mark priority-only items with ★; people can be coloured by priority.

Example (sample terminal, serpentine shortened to make room, last security lane made fast track with its own line): priority passengers' security wait 12.5 → 0.4 min on average; everyone else 11.5 → 15.2 min, as they lose a lane.

Unchanged
- With nothing marked priority only, results are byte-identical to v5.4.0 apart from the new priority section.

Tests
- Engine: six priority tests (who is priority, fast track, priority desk, priority boarding lane with crowds for the rest, priority lounge and shop, warnings). 54 tests.
- Browser: priority set on a lane's and a queue's card, a run where fast track pays off and Results shows it, colouring by priority. 82 checks.

## v5.4.0 — 2026-12-12
New
- **Gates without a boarding queue** now work, the way many small airports board without barriers: passengers bunch up loosely in front of the boarding-pass scanners. Per flight they form either one loose line down the middle or one per scanner side (share set under Passengers → Airside, default 40 % one line); the lines are short (4.5 m, cut before walls and seats), people in them stand a little to either side, and whoever doesn't fit stands around the end of the line, on its side, nearest first — never right beside the scanners. No barriers are drawn and nothing blocks walking. The layout check now warns about a gate without a queue instead of calling it an error.
- Before: with no boarding queue nobody boarded, almost every passenger "missed" their flight and the run was 5 times slower.

Unchanged
- Layouts whose gates have boarding queues give byte-identical results to v5.3.0 (full day, groups; 4 hours, every person).

Tests
- Engine: three crowd tests (everyone boards and the day matches one with queues; one or two lines by the share set, same every run; crowd spots never beside the scanners and on their line's side; people in a loose line not ruler-straight). 48 tests.
- Browser: the warning level, the two settings saved, a morning without gate queues boards everyone through loose lines. 79 checks.

## v5.3.0 — 2026-12-11
New
- **Flow map** (Simulate → plan view → Flow map): the floor as specialist pedestrian tools present it — black background, walls solid white, units outlined in white, entrances and exits in teal, only the heat map on top (dark purple → red → orange → pale yellow), no passengers, labels or furniture. Any heat kind: people per m² now, walked in the last 10 minutes, crowding or footfall over the run. Only the presentation changes; the run underneath still simulates every person and gives the same results. Pan, zoom, floors and Record work as usual; switching to 3D or Walk turns it off.
- **Save PNG**: the flow map as a 2000-pixel picture with caption, scale bar and colour key.
- **HTML report**: a whole-run footfall flow map for each floor people used.
- The problem list shows unreachable queues with their own icon.

Tests
- Browser: the plan turns black with the flow map on (measured on screen), the PNG has a black background, white outlines and coloured footfall, leaving the plan view switches it off, the report carries a flow map per floor. 76 checks.

## v5.2.0 — 2026-12-11
New
- **Your own unit types** (palette → Your unit types): service steps inserted into the journey (where, who, what share, process times, staffed positions, one at a time or whole group), venues (capacity, stay, appetite, spend, behaves like a shop or food), seating and props. Changes apply to every unit made from a type; who uses a service step is fixed per passenger.
- **3D models**: import a .glb (or self-contained .gltf, up to 25 MB) for a unit type; its size is read (millimetre/centimetre models recognised), fit by stretching or keeping proportions; models travel inside scenario files and the project library (the web version stores them in the browser's IndexedDB).
- **Several days**: Schedule → Days to simulate (1–14); flights repeat daily unless limited with "Flies on days"; times like 00:40+1; opening hours apply every day; the clock shows D2, D3 … (D0 before midnight of day 1); results by day.
- **Problems found, with pictures**: queues over target for 3+ minutes, full queues, long toilet queues, crowding over 2 people/m² in open space (every-person detail), missed flights per flight; each with start, end, worst minute, what to try, and a plan picture of that moment with everyone as a dot. Opens by itself after "Run the whole day now"; in the Results panel and the HTML report; "Show on the plan".
- **KPIs like the professional tools**: IATA level of service (ADRM 10th edition bands for waits and space; holdrooms with seated share), walking distance and time, throughput and facility requirement per process and hour (positions needed at ≤ 85 % busy vs open), results by day; all results tables as CSV (zipped).
- **Repeat runs**: 2–30 seeds in the background with mean and 95 % confidence range per key figure, and level-of-service grades across runs.
- **User manual** (Claude Doc, exportable to Word/PDF).
- **Windows installer** (unsigned NSIS, per-user).

Code
- **Everything is TypeScript now.** The engine is split into 16 modules (`packages/engine/src`: util, catalogue, geometry, scenario, grid, analyze, sim/core, arrivals, passengers, operations, problems, journey, queues, movement, bodies, results) and built to the same single engine.js; a full day with the TypeScript engine gives byte-identical results to the former JavaScript one (both detail modes). The interface is `apps/web/src/*.ts`, bundled to app.js and worker.js. Engine and interface are type-checked in loose mode (strict mode is the next step); core packages are strict.
- The whole-day run keeps going when the window is in the background (it no longer depends on animation frames).

Fixes
- "Colour → women and men" crashed the 3D people drawing (a local variable hid the colour function); found by the TypeScript port.
- Editing a unit type after its first change was lost (templates were recreated on every change).
- A queue nobody can walk to (for example a landside step placed past security) made the run crawl: everyone sent there searched for a way again and again and never arrived. Passengers now skip a queue they cannot reach (or use another of the same kind), the run reports it under Problems found with what to change, and a failed path search is not repeated for a minute.
- The strict type check of the core packages no longer picks up the loosely typed engine and interface.

## v5.1.0 — 2026-12-11
- **Exit paths are preferred routes, not rails.** A share of passengers keeps to a drawn exit path (default 75 %), some of them cut across after a random point (default 15 % of those), and the rest take their own shortest way. Defaults under Passengers → Exit paths; each path can set its own shares in its card (blank = default). Who does what is fixed per passenger (from a hash, no random draws), so changing a path doesn't change who the passengers are.
- Results, the HTML report and the summary for Claude show per path how many followed it, left it part-way or went their own way; the path card shows the running count.
- Experts' spreadsheet: `exitPathFollow`, `exitPathLeave`.

## v5.0.0 — 2026-12-11
A desktop app, a module system and the foundation for a central server. The web version keeps working as before.

New in the simulator
- **Exit paths after desks and kiosks.** Draw the route people take when they leave a desk, kiosk or unit (toolbar "Exit path", key E). It picks up the desks along it; set where it leads (any next step, security, bag drop, exit …). Parties follow it, then carry on as usual. Shown as a green dashed line with arrows on the plan and on technical drawings (DXF layer EXIT_PATHS).
- **Women and men.** Each person is a woman or a man (share set under Passengers → Women and men; default 50 %). Toilets have a ladies' and a gents' side with their own places and queues; women stay 1.5× as long by default (studies of public toilets report about 90 s against 60 s), so ladies' queues form first. Groups take turns when a side is too small for all of them; each side lets people in in order of arrival, and someone queueing outside the toilets leaves when their flight is called. Results and the report show ladies' and gents' queues separately. In 3D, women are a little shorter on average and most have longer hair; "Colour → women and men" shows who is who.
- **Custom dimensions on layouts.** Dimension tool (D in Design): drag between two points; ends snap to corners, posts and wall points (hold Alt to place freely). Edit the text or the offset in the card. Printed on technical drawings and exported to DXF (layer DIMS). The measure tool snaps the same way.
- **Modules.** File → Modules… lists what the simulator is built from: the terminal model (ready), **cost and income** (preview, working), **baggage sortation**, **apron/taxiways/runway** and **staff rostering** (planned: specified, interfaces fixed).
- **Cost and income** for the simulated day: staff hours and equipment the run used against passenger and security charges, desk rent and concessions; net per departing passenger. Rates under Passengers → Cost and income or in the experts' spreadsheet (`module.finance.*`). Placeholder rates are flagged until set.

Desktop app (Electron 45, Chrome 156, Node 24)
- Same interface, works fully offline (three.js, SheetJS and the font are inside the app).
- Native save and open dialogs; whole-day runs in a separate process so the window stays smooth.
- **Project library** (File → Project library…, Ctrl+L): projects, saved versions of a layout (never overwritten), and every whole-day run kept with the version it came from. Stored on the computer (SQLite).
- **Server connection** (optional): sync projects, versions and results with a central server; works offline and catches up later.
- Windows installer with `npm run dist:win`.

Server (foundation)
- Node server with SQLite: projects, versions, expert parameter sets, runs; can run simulations itself in worker threads; sync endpoint for the desktop app; bearer tokens per user. API in `apps/server/openapi.yaml`.

Code
- TypeScript monorepo: `packages/core` (kernel, event bus, module contract, scenario and library types, sync), `packages/store` (SQLite), `packages/engine`, `packages/modules/*`, `apps/web`, `apps/desktop`, `apps/server`. Build with esbuild (`npm run build`). Docs in `docs/`: architecture, module SDK, event catalogue, backend, module specs.
- The engine stays JavaScript for now (typed through `index.d.ts`); it is ported to TypeScript in slices behind the existing tests.

Fixes
- Parties walking to their welcomers could get stuck against a barrier after passing a doorway waypoint too early; they now re-plan their path when wedged (every arriving passenger leaves in the sample day; the day ends three hours earlier).
- A party that planned "toilets, then shop" could walk into a shop after it closed; closed venues are now skipped on arrival.
- Editing a field in the selection card and pressing Escape could redraw the card twice and raise an error.
- The starting scenario is normalised, so scenarios saved by older versions open with the new fields.
- Desk-allocation test no longer counts parties arriving less than 45 minutes before departure as allocation failures; the "small steps = one run" test now stops exactly at the end time.

## v4.2.0 — 2026-12-11
- Technical drawings of a layout (File → Technical drawing): a scaled plan on A4–A1 (1:50 to 1:1000, or fitted), with a frame, coordinate ticks from a datum you choose, a title block (title, project, floor, scale, date, drawn by, drawing no.), scale bar, legend and plan arrow. Walls at true thickness, desks and units with their sizes, queue belts and numbered posts, IN/OUT arrows, and dimensions: overall size of each queue, lane width, lanes × length, belt length, posts and capacity, and the coordinates of each queue's first post.
- Second and third sheets: bill of materials for queue barriers (belt metres and posts per queue and in total), a schedule of units with centre coordinates, size and rotation, and the coordinates of every belt post from the datum.
- Saved as a printable page (print or save as PDF at 100 % for a true scale), SVG, CAD (DXF R12 in metres on separate layers, with the post coordinates as CSV, zipped) or CSV alone. Area: the selected items, what is in view, or the whole floor.
- Parameters from the experts' spreadsheet: File → Import parameters from experts (.xlsx) reads every filled "Our value" cell (global settings, unit process times and breakdowns, venues, passenger-type multipliers, targets, per-airline settings), applies them, lists what changed and what was not used; one Ctrl+Z undoes the import.
- Passenger-type multipliers can now be set per scenario.

## v4.1.0 — 2026-12-11
Every person, in every run.
- Each passenger is their own instance from the entrance to the aircraft or the exit: their own body, walking pace, personal space and toilet need. A group walks at the pace of its slowest member and only as fast as its members get through the crowd, so crowding now slows people down in the results, not only on screen.
- The live view, "Run the whole day", the HTML report and the optimiser all use the same model and give the same figures (tested: a day run in small steps equals one run straight through). Passengers → Simulation → Detail can switch to "groups only" for quick screening.
- Faster engine: a full sample day with every person takes about a minute (groups only: about 25 s, down from 40).

Opening hours and allocation.
- Hours for every desk, kiosk, unit and shop: auto (follows the flights), demand, closed, or times with staffed positions, e.g. 04:30-09:00@3, 09:00-13:00@1.
- Check-in desks given to each flight: per airline (Schedule → Airlines → Check-in desks: shared by the airline / given to each flight, desks per flight) or per flight (⚙: number of desks or exactly which, e.g. 4-5). Desks are handed out from the airline's pool without double booking, sticking to the same desks where possible; shortfalls are reported. Agents call passengers for a free desk's flight out of a shared line.
- Lanes on demand: a supervisor opens another security (or APV, passport, e-gate) lane when the expected wait passes 70% of the target, staff arrive after 5 minutes, and a lane closes after 10 quiet minutes; at least one stays open.
- Gates keep their per-flight allocation (set or automatic).
- Shops, cafés and toilets have opening hours (last entry 10 minutes before closing).
- Sample terminal: airline C checks in by flight (2 desks each), security lanes open on demand, duty free and café-bar have hours.

Equipment reliability.
- Self bag drops, bag tag kiosks, e-gates, APV gates, security lanes and one-way gates break down now and then (mean hours between breakdowns, mean minutes to repair, per unit, editable in Operations). Each machine has its own random stream, so breakdowns don't change who the passengers are.
- A passenger caught mid-transaction is finished by staff (+120 s); nobody new is sent to a broken machine; if a whole bag drop bank is down for 8 minutes, the people waiting are sent to a staffed desk. Per-passenger problems (fail %) work as before.
- Red markers above broken machines, "Out of order" in the HUD, live status of the selected unit (open, staffed positions, its flight, broken until when).
- Results and the HTML report: desks and gates by flight (timeline coloured by airline), lanes opened on demand over the day, breakdowns timeline and table, new findings.

## v4.0.0 — 2026-12-11
Two workspaces instead of one mixed panel.
- **Design**: the building and what is in it. Left: Add (palette of everything you can place, by category: check-in, queues, departure checks, gates and waiting, arrivals, building, shops and services, props), Outline (everything on the floor, by type; click to find it), Building (floors, hall, underlay). Right: Inspector (only the building fields: size, position, rotation, floor, links) and the spatial check.
- Drag a tile from the palette onto the plan to place it exactly there, or click it to drop it mid-view.
- Canvas tools: select (V), pan (H, or hold Space, or right-drag), measure (M), draw wall (W), draw queue (Q), snap on/off (G) with 0.1 / 0.5 / 1 m steps, grid and rulers, labels (L), fit (0).
- Grid with 1 m and 5 m lines (coarser when zoomed out), rulers along the top and left with a cursor mark, scale bar, cursor position, metres or feet.
- Live dimensions on the selected item (width and depth, or each wall segment), and the overall size of a multi-selection.
- Several at once: Shift+click, box select, Ctrl+A for the floor; move together, align left/centre/right/top/middle/bottom, distribute evenly or with equal gaps, duplicate, delete, nudge, rotate.
- Redo (Ctrl+Shift+Z / Ctrl+Y). Edit menu. Keyboard shortcut sheet (?).
- **Simulate**: operations and running the day. Left: Schedule, Passengers (behaviour, targets, run settings), Operations (new: every counter, kiosk, unit, queue, shop and lift in one table with mode, open/closed, positions, hours, process times, problem rates; open or close a whole group at once). Right: Results, Optimise, Selected (the operations fields of whatever you click). The layout is locked while simulating.
- Play controls, colouring, heat maps, follow and record only appear in Simulate. People are hidden while designing.
- File menu tidied: scenario, underlay, queue definitions, schedule, HTML report, run data, summary for Claude.

People behave as individuals inside their groups.
- APV gates, security, passport booths, e-gates and boarding: each member goes through on their own, at the next free lane or booth, then waits for the others a couple of metres beyond, by a wall if there is one, and the group carries on together. Check-in counters, bag drop and kiosks stay one transaction per party.
- Security problems (extra checks) are per person now; defaults 10 % with 60 s.
- While a group waits airside, often just one of them goes off to the toilets, to fetch coffee or to look round the shop, and comes back. The others keep their seat. Children don't go alone. On the boarding call they come straight back.
- Seats: groups of up to four look for seats side by side; if there are none, most split over free seats close together (families less often). People prefer a seat with a free seat between them and a stranger.
- Personal space: every person has a body. Strangers keep about 0.75 m apart, members of a group about 0.45 m, people in a queue lane about 0.5 m; bodies slide along walls instead of through them.
- Walking groups go side by side when there is room, three in a shallow V with the middle one slightly behind, and fall into single file when it is crowded.
- Keep right: people coming the other way drift to their right, so opposing streams form lanes; stepping round someone standing in the way is mostly on the right.
- Edges: people who stand and wait (well-wishers, welcomers, groups regrouping after a check, people without a seat) prefer spots by a wall, column, barrier or bench to the middle of the hall.
- Fast runs (whole day, optimiser, HTML report, replay) skip the body layer, which only changes what you see, so they are as quick as before.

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
