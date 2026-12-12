// Kernel, module contract, project library (memory and SQLite), server API and offline-first sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kernel, MemoryStore, SyncClient, EventBus, apiCompatible, type Scenario, type Results, type SimModule, type SyncState } from '@paxtwin/core';
import { SqliteStore } from '@paxtwin/store';
import { startServer } from '../apps/server/src/server.ts';
import { computeFinance, FINANCE_DEFAULTS, financeModule } from '@paxtwin/module-finance';
import sortationModule from '@paxtwin/module-sortation';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const S = require(join(ROOT, 'packages/engine/dist/engine.js'));
const scenario = (): Scenario => S.defaultScenario();
const tmp = () => mkdtempSync(join(tmpdir(), 'paxtwin-'));

test('event bus: handlers in order, one failing handler does not stop the others, off()', () => {
  const errs: string[] = []; const bus = new EventBus(n => errs.push(n)); const seen: number[] = [];
  const off = bus.on('run:progress', p => seen.push(p.t));
  bus.on('run:progress', () => { throw new Error('boom'); });
  bus.on('run:progress', p => seen.push(p.t * 10));
  bus.emit('run:progress', { runId: 'r', kind: 'live', seed: 1, t: 5, inHall: 0 });
  off(); bus.emit('run:progress', { runId: 'r', kind: 'live', seed: 1, t: 6, inHall: 0 });
  assert.deepEqual(seen, [5, 50, 60]); assert.deepEqual(errs, ['run:progress', 'run:progress']);
});

test('kernel: registration rules, dependencies first, planned modules stay inactive, failures are contained', async () => {
  let s = scenario(); const order: string[] = [];
  const k = new Kernel({ getScenario: () => s });
  const mk = (id: string, extra: Partial<SimModule> = {}): SimModule => ({ id, name: id, version: '1.0.0', status: 'ready', api: '^1.0', summary: '', activate: () => { order.push(id); }, ...extra });
  k.register(mk('b', { requires: ['a'] })); k.register(mk('a')); k.register(sortationModule);
  k.register(mk('bad', { activate: () => { throw new Error('broken'); } }));
  assert.throws(() => k.register(mk('a')), /already registered/);
  assert.throws(() => k.register(mk('Not_Kebab')), /kebab-case/);
  assert.throws(() => k.register(mk('future', { api: '^2.0' })), /needs core API/);
  await k.activateAll();
  assert.deepEqual(order, ['a', 'b']);
  const L = Object.fromEntries(k.list().map(m => [m.id, m]));
  assert.equal(L.sortation.active, false); assert.equal(L.bad.active, false); assert.match(L.bad.error!, /broken/);
  assert.ok(apiCompatible('^1.0') && !apiCompatible('^1.1', '1.0') && apiCompatible('~1.0', '1.3'));
});

test('kernel: module data lives in scenario.modules[id], migrations upgrade old data, sections sorted, a failing section is reported', async () => {
  const s = scenario(); s.modules = { demo: { v: 1, rate: 10 } };
  const k = new Kernel({ getScenario: () => s });
  k.register({ id: 'demo', name: 'Demo', version: '2.0.0', status: 'ready', api: '^1.0', summary: '', dataVersion: 2,
    migrate: (old) => ({ ratePerHour: old.rate }),
    activate(ctx) {
      ctx.contribute('results.section', () => ({ title: 'Second', html: '<p>2</p>', order: 20 }));
      ctx.contribute('results.section', () => ({ title: 'First', html: '<p>1</p>', order: 10 }));
      ctx.contribute('results.section', () => { throw new Error('<oops>'); });
      ctx.updateData({ seen: true });
    } });
  await k.activateAll();
  assert.deepEqual(s.modules.demo, { v: 2, ratePerHour: 10, seen: true });
  const secs = k.resultsSections({} as Results, s);
  assert.deepEqual(secs.map(x => x.title), ['First', 'Second', 'Demo']); assert.match(secs[2].html, /&lt;oops>/);
});

test('cost and income: from what the run used; per passenger; placeholders flagged', () => {
  const sim = S.create({ ...scenario(), params: { ...scenario().params, detail: 'groups' } }, {}); sim.runUntil(S.hm('09:00'), 1e9);
  const r = sim.results() as Results;
  const f = computeFinance(r, FINANCE_DEFAULTS);
  assert.ok(f.placeholders);
  const desk = f.lines.find(l => l.item === 'Check-in agents')!;
  const deskH = r.resources.filter(x => x.kind === 'counter' && x.mode === 'manual').reduce((a, x) => a + x.openHours * (x.positions || 1), 0);
  assert.ok(Math.abs(desk.amount - deskH * 28) < 1e-6);
  assert.equal(f.lines.find(l => l.item === 'Passenger service charge')!.amount, r.boarded * 14);
  assert.ok(Math.abs(f.net - (f.income - f.cost)) < 1e-9 && f.cost > 0 && f.income > 0);
  const g = computeFinance(r, { ...FINANCE_DEFAULTS, rateSecurity: 0, staffPerLane: 0 });
  assert.ok(g.cost < f.cost && !g.placeholders);
  assert.equal(financeModule.status, 'preview');
});

async function libraryRules(store: MemoryStore | SqliteStore) {
  const p = await store.createProject({ name: 'LJU T1 check-in' });
  const v1 = await store.saveVersion({ projectId: p.id, label: '12 desks', appVersion: '5.0.0', scenario: scenario() });
  const s2 = scenario(); s2.counters = s2.counters.slice(0, 8);
  const v2 = await store.saveVersion({ projectId: p.id, label: '8 desks', appVersion: '5.0.0', scenario: s2, parentId: v1.id });
  assert.notEqual(v1.hash, v2.hash);
  const v1b = await store.saveVersion({ projectId: p.id, label: 'same again', appVersion: '5.0.0', scenario: JSON.parse(JSON.stringify(scenario())) });
  assert.equal(v1b.hash, v1.hash, 'same scenario, same hash (key order does not matter)');
  const list = await store.listVersions(p.id);
  assert.equal(list.length, 3); assert.ok(!('scenario' in list[0]), 'lists do not carry the whole scenario');
  assert.equal((await store.getVersion(v2.id))!.scenario.counters.length, 8);
  const run = await store.saveRun({ projectId: p.id, versionId: v2.id, seed: 7, where: 'desktop', status: 'running', engineVersion: '5' });
  await store.updateRun(run.id, { status: 'done', summary: { passengers: 100, boarded: 99, missedFlight: 1 } });
  assert.equal((await store.listRuns(p.id, { versionId: v2.id }))[0].status, 'done');
  const up = await store.updateProject(p.id, { name: 'LJU T1 check-in (winter)' });
  assert.equal(up.rev, 2);
  await assert.rejects(store.saveVersion({ projectId: 'nope', label: 'x', appVersion: '5', scenario: scenario() }), /no such project/);
  const ch = await store.changesSince(0);
  assert.deepEqual([...new Set(ch.changes.map(c => c.entity))].sort(), ['project', 'run', 'version']);
}

test('project library rules: memory store', async () => { await libraryRules(new MemoryStore()); });
test('project library rules: SQLite store, and it reopens with everything kept', async () => {
  const d = tmp(), f = join(d, 'lib.db');
  try {
    const a = new SqliteStore(f); await libraryRules(a); a.close();
    const b = new SqliteStore(f); const ps = await b.listProjects();
    assert.equal(ps.length, 1); assert.equal(ps[0].name, 'LJU T1 check-in (winter)'); assert.equal((await b.listVersions(ps[0].id)).length, 3); b.close();
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('server + sync: two desktops offline, then sync; nothing lost, names resolved by revision, nothing sent back twice', async () => {
  const d = tmp(), port = 18000 + Math.floor(Math.random() * 2000);
  const srv = startServer({ db: join(d, 'server.db'), tokens: { 'tok-alice-0123456789abcdef0123456789': 'alice', 'tok-bob-0123456789abcdef0123456789ab': 'bob' }, port, enginePath: join(ROOT, 'packages/engine/dist/engine.js') });
  const url = `http://127.0.0.1:${port}`;
  try {
    // no token, wrong token
    assert.equal((await fetch(url + '/api/v1/projects')).status, 401);
    assert.equal((await fetch(url + '/api/v1/projects', { headers: { authorization: 'Bearer nope' } })).status, 401);
    assert.equal((await fetch(url + '/api/v1/health')).status, 200);

    const A = new SqliteStore(join(d, 'alice.db')), B = new SqliteStore(join(d, 'bob.db'));
    const st = (): SyncState => ({ pushed: 0, pulled: 0 });
    const sa = new SyncClient(A, { url, token: 'tok-alice-0123456789abcdef0123456789', every: 0 }, st(), () => {}, fetch as never);
    const sb = new SyncClient(B, { url, token: 'tok-bob-0123456789abcdef0123456789ab', every: 0 }, st(), () => {}, fetch as never);

    // Alice works offline: a project with two versions
    const p = await A.createProject({ name: 'Check-in hall' });
    await A.saveVersion({ projectId: p.id, label: 'today', appVersion: '5', scenario: scenario() });
    const r1 = await sa.syncNow(); assert.ok(r1.ok); assert.equal(r1.pushed, 2);
    // Bob pulls it, adds his own version, renames the project
    const r2 = await sb.syncNow(); assert.ok(r2.ok); assert.equal(r2.pulled, 2);
    await B.saveVersion({ projectId: p.id, label: 'Bob: 10 desks', appVersion: '5', scenario: scenario() });
    await B.updateProject(p.id, { name: 'Check-in hall (Bob)' });
    // meanwhile Alice adds a version too
    await A.saveVersion({ projectId: p.id, label: 'Alice: kiosks moved', appVersion: '5', scenario: scenario() });
    await sb.syncNow(); await sa.syncNow(); await sb.syncNow();
    for (const s of [A, B]) {
      const vs = (await s.listVersions(p.id)).map(v => v.label).sort();
      assert.deepEqual(vs, ['Alice: kiosks moved', 'Bob: 10 desks', 'today']);
      assert.equal((await s.getProject(p.id))!.name, 'Check-in hall (Bob)');
    }
    // a device does not offer back what it pulled
    const again = await sa.syncNow(); assert.equal(again.pushed, 0); assert.equal(again.pulled, 0);

    // run on the server
    const H = { authorization: 'Bearer tok-alice-0123456789abcdef0123456789', 'content-type': 'application/json' };
    const sc = scenario(); sc.params.detail = 'groups'; sc.flights = sc.flights.slice(0, 2); sc.arrivals = [];
    const v = await (await fetch(`${url}/api/v1/projects/${p.id}/versions`, { method: 'POST', headers: H, body: JSON.stringify({ label: 'two flights', scenario: sc }) })).json() as { id: string; author: string };
    assert.equal(v.author, 'alice');
    const run = await (await fetch(`${url}/api/v1/projects/${p.id}/runs`, { method: 'POST', headers: H, body: JSON.stringify({ versionId: v.id }) })).json() as { id: string; status: string };
    assert.equal(run.status, 'running');
    let done: { status: string; summary?: { passengers: number } } = run;
    for (let i = 0; i < 240 && done.status === 'running'; i++) { await new Promise(r => setTimeout(r, 500)); done = await (await fetch(`${url}/api/v1/runs/${run.id}`, { headers: H })).json() as typeof done; }
    assert.equal(done.status, 'done'); assert.ok(done.summary!.passengers > 100);
    // bad input
    assert.equal((await fetch(`${url}/api/v1/projects/${p.id}/versions`, { method: 'POST', headers: H, body: JSON.stringify({ label: 'x', scenario: { nope: 1 } }) })).status, 400);
    A.close(); B.close();
  } finally { await srv.close(); rmSync(d, { recursive: true, force: true }); }
});

test('sync when the server is down: the app carries on and reports offline', async () => {
  const states: string[] = []; const bus = new EventBus();
  bus.on('sync:status', s => states.push(s.state));
  const local = new MemoryStore(); await local.createProject({ name: 'x' });
  const c = new SyncClient(local, { url: 'http://127.0.0.1:9', token: 't', every: 0 }, { pushed: 0, pulled: 0 }, () => {}, fetch as never, bus);
  const r = await c.syncNow();
  assert.equal(r.ok, false); assert.deepEqual(states, ['syncing', 'offline']);
  assert.equal((await local.listProjects()).length, 1);
});
