# Backend: central library, sync and server-side runs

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

`apps/server/openapi.yaml` (OpenAPI 3.1). Summary:

| | |
|---|---|
| `GET/POST /api/v1/projects`, `GET/POST /projects/{id}` | list, create, rename/archive |
| `GET/POST /projects/{id}/versions`, `GET /versions/{id}` | versions (list without scenario; one with) |
| `GET/POST /paramsets` | expert parameter sets (shared or per project) |
| `GET/POST /projects/{id}/runs`, `GET /runs/{id}` | upload results, or ask the server to run a version |
| `GET /sync/pull`, `POST /sync/push` | sync |
| `GET /health` | no token needed |

## Running it

```
npm run build:server
PAXTWIN_DB=/var/lib/paxtwin/library.db \
PAXTWIN_TOKENS="ana:<32+ random chars>,marko:<…>" \
PAXTWIN_ENGINE=$PWD/dist/server/engine.cjs \
HOST=127.0.0.1 PORT=8787 node dist/server/server.js
```

Put it behind the airport's reverse proxy for HTTPS (nginx, IIS ARR or Azure Application Gateway). Back up the
database file (SQLite online backup, or copy while stopped). Node 22.5 or later; no native modules.

## Security (foundation and next steps)

- Now: one bearer token per user, compared in constant time; HTTPS at the proxy; the server listens on
  localhost by default; request bodies capped (50 MB).
- Next: single sign-on with Microsoft Entra ID (OIDC) and roles (viewer / planner / admin); per-project access;
  audit log of who saved and ran what (the `author` field is already recorded); token rotation.

## Scaling up (when needed)

SQLite handles a team of planners comfortably. For more users or for the airport's data platform, the
`ProjectStore` interface gets a Postgres implementation (same tables: `projects`, `versions`, `paramsets`,
`runs` with JSONB documents, `changes` with a sequence). Server-side runs move from worker threads to a job
queue with several run workers. Neither changes the API or the desktop app.
