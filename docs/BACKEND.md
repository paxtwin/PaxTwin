# Working with a server: shared library, sync and server-side runs

The server is a separate product (PaxTwin Backend Service), kept in its own repository with its install guide,
security notes and the full API description (`openapi.yaml`). This page says what the app expects from it.

## What it is for

- One place where the airport keeps **projects** (a question being studied, e.g. "check-in hall winter 2027"),
  their **scenario versions**, the **parameter sets** agreed with the experts, and every **run** with its results.
- Colleagues see each other's work; a board figure can always be traced to the layout version, parameter set,
  engine version and seed that produced it.
- Long or many runs (optimiser sweeps, 30 seeds for confidence intervals) can run on the server.

## The app stays standalone

The desktop app keeps its own library in SQLite (`library.db` in the user data folder) and works without any
server. With a server configured (File → Server connection…), it syncs in the background:

1. Everything is written locally first. The app never waits for the network.
2. **Push:** local records changed since the last push are sent (`POST /sync/push`).
3. **Pull:** records the server has received since our cursor come back (`GET /sync/pull?since=`).
4. A device never sends back what it pulled (changes are marked local/remote). The server, as hub, offers
   everything it has to everyone.
5. **Conflicts:** versions, parameter sets and runs are immutable, so two people working offline both keep
   their work (two versions). Only a project's name, notes and archive flag can change; the copy with the higher
   revision wins, then the later time.
6. If the server is unreachable the state shows *offline* and the next sync catches up.

The web build (browser or Claude artifact) keeps the scenario in the browser and saves files; it can be pointed
at the server later through the same API.

## API

The app's sync client (`packages/core/src/sync.ts`) uses these endpoints (OpenAPI 3.1 with the server). Summary:

| | |
|---|---|
| `GET/POST /api/v1/projects`, `GET/POST /projects/{id}` | list, create, rename/archive |
| `GET/POST /projects/{id}/versions`, `GET /versions/{id}` | versions (list without scenario; one with) |
| `GET/POST /paramsets` | expert parameter sets (shared or per project) |
| `GET/POST /projects/{id}/runs`, `GET /runs/{id}` | upload results, or ask the server to run a version |
| `GET /sync/pull`, `POST /sync/push` | sync |
| `GET /health` | no token needed |

## Who keeps what

- **This repository (AGPL-3.0):** the app, the local project library (`packages/store`, SQLite) and the sync client
  (`packages/core`). Every desktop app has its own complete library and needs no server.
- **The server (separate, not open source):** the shared library for a team, users and sign-in, server-side runs, and
  later the airport integrations (flight data, staff systems, single sign-on). It uses `packages/core` and
  `packages/store` from this repository as they are, so both sides read and write the same records.
