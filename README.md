# PaxTwin

Passenger flow simulator for small and regional airports (under about 2 million passengers a year): design a
layout, simulate a day person by person, compare layouts, print technical drawings, and report to the board.

- **Web:** `npm run start:web` (also runs as a Claude artifact).
- **Desktop (Windows, macOS, Linux):** `npm run start:desktop`; installer: `npm run dist:win`.
- **Server (optional):** `npm run start:server`; see `docs/BACKEND.md`.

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

## How it is built

Developed by the PaxTwin team with AI assistance (Claude, by Anthropic); commits made with it carry a
`Co-Authored-By: Claude` line. Every build is tested before it is tagged: engine tests, browser checks, a
desktop smoke test and the RiMEA verification suite (`TESTING.md`, `docs/RIMEA.md`).
