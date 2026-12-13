// Kernel, module contract, project library (memory and SQLite) and the sync client offline.
// The server itself and syncing against it are tested in PaxTwin-BackendService.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kernel, MemoryStore, SyncClient, EventBus, apiCompatible, serverUrlProblem, type Scenario, type Results, type SimModule, type SyncState } from '@paxtwin/core';
import { SqliteStore } from '@paxtwin/store';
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
  const p = await store.createProject({ name: 'T1 check-in' });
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
  // a run must point at a saved version of its own project
  await assert.rejects(store.saveRun({ projectId: p.id, versionId: 'no-such-version', seed: 1, where: 'desktop', status: 'done', engineVersion: '5' }), /no such version/);
  await assert.rejects(store.saveRun({ projectId: 'another-project', versionId: v2.id, seed: 1, where: 'desktop', status: 'done', engineVersion: '5' }), /another project/);
  const up = await store.updateProject(p.id, { name: 'T1 check-in (winter)' });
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
    assert.equal(ps.length, 1); assert.equal(ps[0].name, 'T1 check-in (winter)'); assert.equal((await b.listVersions(ps[0].id)).length, 3); b.close();
  } finally { rmSync(d, { recursive: true, force: true }); }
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

test('sync sends its token only over https (plain http only to this computer)', async () => {
  assert.equal(serverUrlProblem('https://sim.example.com'), null);
  assert.equal(serverUrlProblem('http://localhost:8080'), null); assert.equal(serverUrlProblem('http://127.0.0.1:9'), null);
  assert.match(serverUrlProblem('http://sim.example.com') || '', /https/);
  assert.match(serverUrlProblem('sim.example.com') || '', /not a web address/);
  const local = new MemoryStore(); let sent = 0;
  const c = new SyncClient(local, null, { pushed: 0, pulled: 0 }, () => {}, (async () => { sent++; return { ok: true, status: 200, json: async () => ({}) }; }) as never);
  assert.throws(() => c.configure({ url: 'http://sim.example.com', token: 'secret', every: 0 }), /https/);
  const old = new SyncClient(local, { url: 'http://sim.example.com', token: 'secret', every: 0 }, { pushed: 0, pulled: 0 }, () => {}, (async () => { sent++; return { ok: true, status: 200, json: async () => ({}) }; }) as never);
  const r = await old.syncNow(); // a setting saved by an older version
  assert.equal(r.ok, false); assert.equal(sent, 0, 'the token was never sent');
});
