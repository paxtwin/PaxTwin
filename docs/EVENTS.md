# Event catalogue

Defined in `packages/core/src/events.ts` (`CoreEvents`). Payloads are plain objects; times are seconds after
midnight of the simulated day unless noted.

| Event | Emitted by | When | Payload |
|---|---|---|---|
| `app:ready` | kernel host (web / desktop) | modules started | `platform`, `version` |
| `scenario:loaded` | interface | a scenario is opened from a file, the library, local storage or the server | `scenario`, `source` |
| `scenario:changed` | interface, modules | after an edit (`what` = `layout`, `data`, `ops`, `params` or a module id) | `scenario`, `what` |
| `run:started` | interface, desktop, server | a simulation starts | `runId`, `kind` (`live`/`batch`), `seed`, `scenario` |
| `run:progress` | interface | at most once per simulated minute on live runs | `runId`, `t`, `inHall` |
| `run:finished` | interface, desktop, server | a whole day is done | `runId`, `results`, `scenario` |
| `results:render` | interface | results panel / report being built | `results`, `scenario` |
| `project:saved` | desktop | a version is saved to the library | `projectId`, `versionId` |
| `sync:status` | sync client | state changes | `state` (`off`/`idle`/`syncing`/`offline`/`error`), `pending`, `message` |
| `module:registered` | kernel | a module is registered | `id` |
| `module:error` | kernel | a module failed to start, render or compute | `id`, `error` |

## Planned module events

| Event | Emitted by | Used by | Payload |
|---|---|---|---|
| `terminal:bag-dropped` | terminal | sortation | `t`, `flight`, `unit`, `bags` |
| `terminal:boarding-started` | terminal | airside, staff | `t`, `flight`, `gate` |
| `terminal:unit-open` / `terminal:unit-closed` | terminal | staff, finance | `t`, `unit`, `kind`, `positions` |
| `sortation:bag-late` | sortation | airside, report | `t`, `flight`, `bag`, `minutesLate` |
| `airside:on-block` / `airside:off-block` | airside | terminal (arrivals timing), staff | `t`, `flight`, `stand` |
| `airside:stand-changed` | airside | terminal (gate and bus boarding) | `flight`, `from`, `to` |
| `staff:roster-ready` | staff | finance | `days`, `costPerDay` |

Rule of thumb: an event says what happened, not what someone should do. The terminal module does not know that
sortation exists; it announces bag drops, and sortation listens.
