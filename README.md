# PaxTwin

Passenger flow simulator for small and regional airports (under about 2 million passengers a year): design a
layout, simulate a day person by person, compare layouts, print technical drawings, and report to the board.

![The sample terminal's check-in hall in 3D while the day runs: passengers walk in, queue and check in](docs/img/simulate.gif)

| Lay out the hall | See what went wrong, worst first |
| --- | --- |
| ![Design mode: the plan with check-in, bag drop and security, and the Inspector showing a queue's capacity and equipment](docs/img/design.png) | ![After a day: each problem with a picture of the spot at its worst minute](docs/img/problems.png) |
| **Results for the whole day** | **Walk around it in 3D** |
| ![Simulate mode after a whole day: passengers, missed flights, waits and queue spill-over](docs/img/results.png) | ![The 3D view of the check-in desks and queues](docs/img/3d.png) |

All pictures come from the built-in sample terminal; `node tools/readme-shots.mjs` takes them again after the look
changes (`npm run build:web` first).

- **Web:** `npm run start:web` (also runs as a Claude artifact).
- **Desktop (Windows, macOS, Linux):** `npm run start:desktop`; installer: `npm run dist:win`.
- **Server (optional):** a separate product, PaxTwin Backend Service, for shared projects and server runs. The app works
  fully without it; `docs/BACKEND.md` says what the app expects from it.

```
npm install
npm run build
npm test && npm run test:ui && npm run test:desktop
```

Documentation: `docs/ARCHITECTURE.md` (how it fits together), `docs/MODULE-SDK.md` (writing a module),
`docs/EVENTS.md`, `docs/BACKEND.md`, `docs/specs/` (sortation, airside, staff, finance), `TESTING.md`,
`CHANGELOG.md`. The model and methodology document is kept separately (Word / Claude Docs).

## Versions

Until the first public release, versions are build numbers (5.8.0 and so on), not releases. From the first
release, releases are named R1, R1.1, R2, …; the build number stays in use underneath (in the app's About box,
the CHANGELOG and the git tags), so every release also names the build it was made from, e.g. *R1 (build 5.9.0)*.
Both live in `package.json` (`version`, and `release` once there is one); the build puts them into the app, the
installer names and the workbook.

## Licence

PaxTwin is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public
License, version 3, as published by the Free Software Foundation (`LICENSE`). It is distributed in the hope that it will
be useful, but without any warranty. Copyright © 2026 PaxTwin. Third-party parts and their licences:
`THIRD_PARTY_NOTICES.md`. Contributions are welcome under a contributor agreement, so the project keeps one copyright
holder.

## How it is built

Developed by the PaxTwin team with AI assistance (Claude, by Anthropic); commits made with it carry a
`Co-Authored-By: Claude` line. Every build is tested before it is tagged: engine tests, browser checks, a
desktop smoke test and the RiMEA verification suite (`TESTING.md`, `docs/RIMEA.md`).
