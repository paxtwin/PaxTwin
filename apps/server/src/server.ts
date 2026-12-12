// Central server: one place for projects, scenario versions, expert parameter sets and simulation results.
// Plain Node (node:http + node:sqlite): no framework, no native builds, runs on any server with Node 22+.
// Desktop apps work without it and sync when it is reachable. See docs/BACKEND.md and openapi.yaml.
//
//   PAXTWIN_DB=/var/lib/paxtwin/library.db PAXTWIN_TOKENS="alice:longrandomtoken,bob:…" node dist/server.js
//
// Security model (foundation): bearer API tokens per user, issued by the admin; HTTPS terminated by the
// reverse proxy in front (nginx / IIS / Azure App Gateway). Single sign-on (Entra ID / OIDC) is the next step.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Worker } from 'node:worker_threads';
import { timingSafeEqual } from 'node:crypto';
import { summarize, type Change, type Results, type Scenario } from '@paxtwin/core';
import { SqliteStore } from '@paxtwin/store';

export interface ServerOptions { db: string; tokens: Record<string, string> /* token → user */; port?: number; host?: string; enginePath?: string; maxBodyMb?: number; runWorkers?: number }

const json = (res: ServerResponse, code: number, body: unknown) => { const s = JSON.stringify(body); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(s); };
class HttpError extends Error { constructor(public code: number, msg: string) { super(msg); } }

async function readBody(req: IncomingMessage, maxMb: number): Promise<unknown> {
  const chunks: Buffer[] = []; let n = 0;
  for await (const c of req) { n += (c as Buffer).length; if (n > maxMb * 1024 * 1024) throw new HttpError(413, `body larger than ${maxMb} MB`); chunks.push(c as Buffer); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'body is not JSON'); }
}

function userOf(req: IncomingMessage, tokens: Record<string, string>): string {
  const h = req.headers.authorization ?? ''; const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  for (const [t, user] of Object.entries(tokens)) {
    const a = Buffer.from(t), b = Buffer.from(tok);
    if (a.length === b.length && timingSafeEqual(a, b)) return user;
  }
  throw new HttpError(401, 'missing or unknown API token');
}

/** Whole-day runs on the server, one worker thread each, a few at a time. */
class RunQueue {
  private running = 0; private waiting: Array<() => void> = [];
  constructor(private enginePath: string, private max: number) {}
  async run(scenario: Scenario): Promise<Results> {
    if (this.running >= this.max) await new Promise<void>(r => this.waiting.push(r));
    this.running++;
    try {
      return await new Promise<Results>((resolve, reject) => {
        const w = new Worker(`const { parentPort, workerData } = require('node:worker_threads'); const S = require(workerData.engine);
          const sim = S.create(workerData.scenario, { batch: true }); sim.runToEnd(); parentPort.postMessage(sim.results());`, { eval: true, workerData: { engine: this.enginePath, scenario } });
        w.once('message', resolve); w.once('error', reject); w.once('exit', c => { if (c) reject(new Error('run stopped with code ' + c)); });
      });
    } finally { this.running--; this.waiting.shift()?.(); }
  }
}

export function startServer(o: ServerOptions) {
  const store = new SqliteStore(o.db, { hub: true });
  const runs = o.enginePath ? new RunQueue(o.enginePath, o.runWorkers ?? 2) : null;
  const maxMb = o.maxBodyMb ?? 50;

  const routes: Array<[string, RegExp, (m: RegExpMatchArray, body: any, user: string, q: URLSearchParams) => Promise<unknown>]> = [
    ['GET', /^\/api\/v1\/health$/, async () => ({ ok: true, store: store.kind, runs: !!runs })],
    ['GET', /^\/api\/v1\/projects$/, async (_m, _b, _u, q) => store.listProjects({ includeArchived: q.get('archived') === '1' })],
    ['POST', /^\/api\/v1\/projects$/, async (_m, b) => { if (!b.name) throw new HttpError(400, 'name is required'); return store.createProject(b); }],
    ['GET', /^\/api\/v1\/projects\/([\w-]+)$/, async (m) => (await store.getProject(m[1])) ?? Promise.reject(new HttpError(404, 'no such project'))],
    ['POST', /^\/api\/v1\/projects\/([\w-]+)$/, async (m, b) => store.updateProject(m[1], b)],
    ['GET', /^\/api\/v1\/projects\/([\w-]+)\/versions$/, async (m) => store.listVersions(m[1])],
    ['POST', /^\/api\/v1\/projects\/([\w-]+)\/versions$/, async (m, b, user) => {
      if (!b.scenario || !Array.isArray(b.scenario.counters)) throw new HttpError(400, 'scenario is missing or not a terminal scenario');
      return store.saveVersion({ projectId: m[1], label: b.label ?? 'Untitled', note: b.note, parentId: b.parentId, appVersion: b.appVersion ?? 'api', scenario: b.scenario, author: user });
    }],
    ['GET', /^\/api\/v1\/versions\/([\w-]+)$/, async (m) => (await store.getVersion(m[1])) ?? Promise.reject(new HttpError(404, 'no such version'))],
    ['GET', /^\/api\/v1\/paramsets$/, async (_m, _b, _u, q) => store.listParamSets(q.get('project') ?? undefined)],
    ['POST', /^\/api\/v1\/paramsets$/, async (_m, b, user) => store.saveParamSet({ ...b, author: user })],
    ['GET', /^\/api\/v1\/projects\/([\w-]+)\/runs$/, async (m, _b, _u, q) => store.listRuns(m[1], { versionId: q.get('version') ?? undefined })],
    ['GET', /^\/api\/v1\/runs\/([\w-]+)$/, async (m) => (await store.getRun(m[1])) ?? Promise.reject(new HttpError(404, 'no such run'))],
    // results computed elsewhere (desktop) and uploaded
    ['POST', /^\/api\/v1\/projects\/([\w-]+)\/runs$/, async (m, b, user) => {
      if (!b.versionId) throw new HttpError(400, 'versionId is required');
      if (b.results) return store.saveRun({ projectId: m[1], versionId: b.versionId, seed: b.seed ?? 7, where: b.where ?? 'desktop', status: 'done', results: b.results, summary: summarize(b.results), engineVersion: b.engineVersion ?? '?', finishedAt: new Date().toISOString(), author: user });
      // or run here
      if (!runs) throw new HttpError(501, 'this server does not run simulations (no engine configured)');
      const v = await store.getVersion(b.versionId); if (!v) throw new HttpError(404, 'no such version');
      const rec = await store.saveRun({ projectId: m[1], versionId: v.id, seed: v.scenario.params?.seed ?? 7, where: 'server', status: 'running', engineVersion: 'server', author: user });
      runs.run(v.scenario).then(r => store.updateRun(rec.id, { status: 'done', results: r, summary: summarize(r), finishedAt: new Date().toISOString() }))
        .catch(e => store.updateRun(rec.id, { status: 'failed', error: String(e?.message ?? e), finishedAt: new Date().toISOString() }));
      return rec;
    }],
    ['GET', /^\/api\/v1\/sync\/pull$/, async (_m, _b, _u, q) => store.changesSince(Number(q.get('since') ?? 0), Math.min(500, Number(q.get('limit') ?? 200)))],
    ['POST', /^\/api\/v1\/sync\/push$/, async (_m, b) => { if (!Array.isArray(b.changes)) throw new HttpError(400, 'changes[] expected'); return store.applyChanges(b.changes as Change[]); }],
  ];

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST' }); return res.end(); }
      const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
      if (!route) throw new HttpError(404, 'not found');
      const user = url.pathname === '/api/v1/health' ? 'anonymous' : userOf(req, o.tokens);
      const body = req.method === 'POST' ? await readBody(req, maxMb) : undefined;
      json(res, 200, await route[2](url.pathname.match(route[1])!, body, user, url.searchParams));
    } catch (e) {
      const code = e instanceof HttpError ? e.code : 500;
      json(res, code, { error: e instanceof Error ? e.message : String(e) });
      if (code === 500) console.error(e);
    }
  });
  server.listen(o.port ?? 8787, o.host ?? '127.0.0.1');
  return { server, store, close: () => new Promise<void>(r => server.close(() => { store.close(); r(); })) };
}

// command line. Settings come from PAXTWIN_* environment variables; the older TFS_* names still work.
const env = (name: string) => process.env['PAXTWIN_' + name] ?? process.env['TFS_' + name];
if (process.argv[1] && /server\.(js|mjs|ts)$/.test(process.argv[1])) {
  const tokens = Object.fromEntries((env('TOKENS') ?? '').split(',').filter(Boolean).map(p => { const [u, t] = p.split(':'); return [t, u]; }));
  if (!Object.keys(tokens).length) { console.error('Set PAXTWIN_TOKENS="user:token,…" (tokens of 32+ random characters).'); process.exit(1); }
  const port = Number(process.env.PORT ?? 8787);
  startServer({ db: env('DB') ?? 'library.db', tokens, port, host: process.env.HOST ?? '127.0.0.1', enginePath: env('ENGINE'), runWorkers: Number(env('RUN_WORKERS') ?? 2) });
  console.log(`PaxTwin server on http://${process.env.HOST ?? '127.0.0.1'}:${port}`);
}
