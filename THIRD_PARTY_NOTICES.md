# Third-party software and data

The simulator's own code (engine, interface, desktop app, server, modules, tools and tests) was written for this project. It uses the following third-party components. All of them are open source under permissive licences; none is GPL or AGPL.

## Shipped with the app

| Component | Used for | Licence |
|---|---|---|
| three.js 0.170 (incl. GLTFLoader from its examples) | 3D view, model import | MIT |
| Electron 45 (bundles Chromium, Node.js, FFmpeg and others; their notices ship as `LICENSES.chromium.html` inside the desktop app) | desktop app | MIT (Chromium parts BSD-style and others; FFmpeg LGPL-2.1, linked dynamically) |
| SheetJS xlsx 0.18.5 (community edition) | reading and writing the experts' spreadsheet | Apache-2.0 |
| Manrope font (@fontsource/manrope; the web version loads it from Google Fonts) | interface font | SIL Open Font Licence 1.1 |

## Used only to build or test

| Component | Licence |
|---|---|
| esbuild | MIT |
| TypeScript | Apache-2.0 |
| electron-builder | MIT |
| @types/node | MIT |
| Playwright (browser tests) | Apache-2.0 |
| Pillow (browser test pictures) | MIT-CMU (HPND) |
| openpyxl (building the experts' workbook) | MIT |

## Methods and reference values

- IATA Level of Service bands (Airport Development Reference Manual, 10th edition), as published in the literature; only the numerical bands are used.
- RiMEA (Richtlinie für Mikroskopische Entfluchtungsanalysen), RiMEA e.V.: the verification tests in `tools/rimea.js` follow its test descriptions; results in `docs/RIMEA.md`.
- Pedestrian speeds after Weidmann (1993); Fruin's level of service; the social-force idea (Helbing & Molnár, 1995) for bodies in a crowd.
- Ideas compared with the open-source Vadere framework (Kleinmeier, Zönnchen, Gödel, Köster: *Vadere: An open-source simulation framework to promote interdisciplinary understanding*, Collective Dynamics 4, 2019). No Vadere code is included.
