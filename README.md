# Terminal flow simulator

Passenger-flow simulation for small airport terminals (under about 2 million passengers a year): design a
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
