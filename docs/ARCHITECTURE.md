# Architecture (v5)

PaxTwin: one simulator, three ways to run it, built from modules that share one scenario file.

```
                ┌──────────────────────── apps/web (the user interface) ────────────────────────┐
                │ app · gfx (three.js) · drawing · flowmap · report · worker · kernel (src/*.ts)│
                └───────────────┬─────────────────────────────┬──────────────────────────────────┘
                     browser / Claude artifact          apps/desktop (Electron)
                     localStorage, downloads           main: files, library (SQLite), runs, sync
                                                       preload: window.desktop (fixed, small API)
                                                                   │ optional HTTPS sync
                                                                   ▼
                                                       PaxTwin Backend Service (separate repository,
                                                       not open source; Node, SQLite → Postgres)
                                                       projects · versions · parameter sets · runs
 packages/engine   terminal flow engine (JS, runs everywhere: page, Web Worker, utility process, server worker)
 packages/core     kernel · event bus · module contract · scenario types · library interface · sync client
 packages/store    SQLite library (node:sqlite) used by the desktop app, and by the server as it is
 packages/modules  finance (preview) · sortation · airside · staff (planned: interfaces and specs)
```

## Principles

1. **Standalone first.** Everything works on one computer without a network: the web build in a browser,
   the desktop build fully offline (three.js, SheetJS and the font are bundled). The server adds sharing; it is
   never required.
2. **One scenario file.** Layout, flights, parameters and every module's data (`scenario.modules[id]`) travel
   together, are versioned together and are what the server stores. A module never keeps scenario data elsewhere.
3. **Modules talk through events and slots, not imports.** A module may depend on another's *id* (`requires`),
   reads shared data from the scenario and results, emits and listens to events, and contributes UI through named
   slots. That keeps modules replaceable and testable on their own.
4. **Immutable history.** Saved versions, parameter sets and runs are never edited; a change is a new record.
   This makes sync safe (nothing to overwrite) and gives an audit trail for board decisions ("which layout and
   which parameters produced this figure").
5. **Same results everywhere.** The engine is deterministic for a seed; a run on the desktop, in a browser or on
   the server gives the same numbers for the same scenario.

## Repository

| Path | What |
|---|---|
| `packages/engine/src` | The terminal engine in TypeScript, 16 modules (sim/* are the Sim methods by subject). Built to `packages/engine/dist/engine.js` (browser global, Web Worker, `require()`). Tests in `packages/engine/test`. |
| `packages/core/src` | `kernel.ts`, `events.ts`, `module.ts`, `scenario.ts`, `store.ts`, `memory-store.ts`, `sync.ts`, `platform.ts` |
| `packages/store/src/sqlite.ts` | The library on SQLite (WAL mode). |
| `packages/modules/*` | One folder per module. `finance` works; the others fix interfaces for the specs in `docs/specs`. |
| `apps/web` | The interface: `index.html` and `src/*.ts`, bundled to `app.js` and `worker.js`. `app.ts` holds the 3D scene, views, input, the run controls and start-up; `state.ts` the shared state (`store`); `util.ts` small helpers; `version.ts` the name, build and release; `start.ts` the start screen and its recent files; `logo.ts` the logo; `panels/*` one file per panel (design, schedule, passengers, operations, results, templates, problems, optimizer, library); `files.ts` saving, opening, reports, drawings, recording and the workbook import; `flowmap-view.ts` the flow map; and gfx, report, drawing, flowmap, worker, kernel. |
| `apps/desktop/src` | `main.ts` (window, `app://` scheme, menus, IPC, library, sync), `preload.ts`, `runner.ts`. |
| `tools/build.mjs` | Builds `dist/web`, `dist/desktop`, `build/tests` with esbuild. The server is built in its own repository. |
| `tools/public-copy.mjs` | Makes the public copy of a release (see *Going public* in docs/SNAPSHOT.md). |
| `tools/compare_seeds.js`, `tools/compare_engines.js` | Compare two engine builds: over many seeds of the sample day, or byte for byte. |
| `tools/rimea.js` | The RiMEA verification tests; writes docs/RIMEA.md. |
| `tests/*.test.ts` | Kernel, module, library and offline sync tests (syncing against the server is tested with the server). |

## Commands

```
npm install
npm run build            # everything
npm run start:desktop    # open the desktop app
npm run start:web        # http://localhost:8765
npm test                 # engine + core tests;  npm run test:ui, npm run test:desktop
npm run dist:win         # Windows installer (run on Windows, or on a CI runner with Windows)
```

## TypeScript

Everything is TypeScript. The engine was split into modules by a script (`tools/split_engine.py`, kept as the record), and checked by running full days with the old and the new engine: the results are byte-identical. In build 5.9.0 the interface was split the same way (`tools/split_app.cjs`: shared variables into `state.ts`, functions into panel files, every statement that runs at start-up left in `app.ts` in its order, references resolved by the TypeScript compiler) and checked with the browser suite. Engine and interface compile with loose settings (`strict: false`), the shared packages with `strict: true`. Next: turn on `noImplicitAny` module by module, starting with util, geometry and catalogue, then type the Sim state and the interface store (`apps/web/src/state.ts`).

## Visualisation in the desktop app

Electron is Chrome, so the browser's 3D capabilities are the same; what changes is control over the machine:

- **GPU choice and no throttling.** The app can ask for the discrete GPU and keeps rendering at full rate when the
  window is behind another one (`backgroundThrottling: false`). Software rendering is used automatically where
  there is no GPU (virtual desktops).
- **WebGPU.** Chrome 156 in Electron ships WebGPU; three.js's `WebGPURenderer` can replace `WebGLRenderer`
  without changing the scene code. That allows many more people on screen at once (compute-shader crowds) and
  better shadows and ambient occlusion. Planned as a "Graphics: high" option after the UI split.
- **Several windows.** Plan on one screen, 3D or walk-through on another, results on a third: one simulation,
  several views (Window → New window; synchronising them is next).
- **Exact video export.** Frames rendered at a fixed step and written to MP4 through FFmpeg on the machine, so
  board videos are smooth regardless of how fast the computer is (today's recorder captures the screen in real
  time).
- **Large plans offline.** DWG/DXF underlays, point clouds or photogrammetry of the real hall can be loaded from
  disk without size limits.
- **VR walk-through.** WebXR works in Electron with a headset connected to the PC.

## Future modules (beyond the four specified)

Landside traffic and parking; kerb and public transport; gates and boarding bridges; security staffing with
certification rules (linked to staff); emergency evacuation (the same crowd engine with exit routes);
energy and CO₂ of terminal systems; retail layout and revenue optimisation; weather and disruption scenarios
(de-icing, fog, strikes); capacity planning over years (demand forecast → design day → required units).
Each follows the module contract in `MODULE-SDK.md`.
