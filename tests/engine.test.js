// Engine tests. Run: node --test tests/
// Unit checks for geometry, grids and validation, then one full sample day with invariants checked every 10 minutes.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../engine.js');

const sample = () => S.defaultScenario();
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

// ---------------------------------------------------------------- geometry
test('serpentine queue geometry', () => {
  const q = { id: 'Q', x: 10, z: 10, rot: 0, L: 8, lanes: 4, w: 1.2, flip: false };
  const g = S.queueGeometry(q);
  // 4 lanes of ~7 m plus three U-turns of radius 0.6
  near(g.len, 4 * (8 - 1.2) + 3 * Math.PI * 0.6 + 0.6 * 2, 1.5, 'path length');
  const r = S.queueRect(q);
  const inside = p => { const l = S.toLocal(q, p[0], p[1]); return l[0] > r.x0 && l[0] < r.x1 && l[1] > r.z0 && l[1] < r.z1; };
  assert.ok(!inside(g.entry), 'entry point lies outside the lanes');
  assert.ok(!inside(g.exit), 'exit point lies outside the lanes');
  assert.ok(g.posts.length >= 10 && g.belts.length >= g.posts.length - 4, 'posts and belts generated');
  assert.equal(g.perRow, 1); assert.equal(S.queueGeometry(Object.assign({}, q, { w: 1.6 })).perRow, 2);
});

test('rotation helpers are inverse', () => {
  const o = { x: 3, z: 4, rot: 37 };
  const w = S.tf(o, 1.5, -2.25), l = S.toLocal(o, w[0], w[1]);
  near(l[0], 1.5, 1e-9, 'x'); near(l[1], -2.25, 1e-9, 'z');
});

test('party formation grows with luggage', () => {
  const base = { size: 2, mem: [{ bags: 0, bp: false }, { bags: 0, bp: false }], bags: 0, trolley: false };
  const bags = { size: 2, mem: [{ bags: 1, bp: false }, { bags: 1, bp: false }], bags: 2, trolley: false };
  const trol = Object.assign({}, bags, { trolley: true });
  const a = S.formation(base, 1).len, b = S.formation(bags, 1).len, c = S.formation(trol, 1).len;
  assert.ok(b > a, 'suitcases lengthen the party'); assert.ok(c > a, 'a trolley lengthens the party');
  assert.ok(S.formation(base, 2).len < a, 'pairs side by side are shorter than single file');
});

// ---------------------------------------------------------------- grid, fields, paths
test('flow field routes around an obstacle and A* finds a path', () => {
  const scn = S.normalize({ hall: { w: 30, d: 20, h: 6 }, objects: [{ id: 'O1', type: 'block', x: 15, z: 10, rot: 0, w: 2, d: 16 }], entrances: [{ id: 'E', x: 5, z: 20, rot: 0, width: 4 }] });
  const a = S.analyze(scn), g = a.grid;
  assert.ok(g.isBlocked(15, 10), 'block is blocked'); assert.ok(!g.isBlocked(5, 10), 'open floor is free');
  const f = g.field([[25, 10]]), k = g.idx(5, 10);
  assert.ok(isFinite(f.dist[k]), 'target reachable around the block');
  assert.ok(f.dist[k] * 0.5 > 20.5, 'distance is longer than the straight line');
  const path = g.astar(5, 10, 25, 10, 20000);
  assert.ok(path && path.length >= 2, 'A* path exists');
  let prev = [5, 10]; for (const p of path) { assert.ok(g.lineFree(prev, p), 'every path leg is clear'); prev = p; }
});

test('underlay validation', () => {
  assert.throws(() => S.validateUnderlay({ schema: 'x', units: 'm', layers: [] }), /schema/);
  assert.throws(() => S.validateUnderlay({ schema: 'checkin-sim-underlay/1', units: 'mm', layers: [] }), /units/);
  assert.throws(() => S.validateUnderlay({ schema: 'checkin-sim-underlay/1', units: 'm', layers: [{ name: 'a', role: 'roof' }] }), /role/);
  assert.throws(() => S.validateUnderlay({ schema: 'checkin-sim-underlay/1', units: 'm', layers: [{ name: 'a', role: 'wall', polylines: [[[0, 0]]] }] }), /fewer than 2/);
  const ok = S.validateUnderlay({ schema: 'checkin-sim-underlay/1', units: 'm', layers: [{ name: 'w', role: 'wall', polylines: [[[0, 0], [10, 0]]] }, { name: 'c', role: 'obstacle', polygons: [[[1, 1], [2, 1], [2, 2]]] }] });
  assert.equal(ok.points, 5);
  const big = S.validateUnderlay({ schema: 'checkin-sim-underlay/1', units: 'm', layers: [{ name: 'room', role: 'obstacle', polygons: [[[0, 0], [100, 0], [100, 100], [0, 100]]] }] });
  assert.equal(big.warnings.length, 1, 'huge solid polygon is flagged');
});

// ---------------------------------------------------------------- spatial checks
test('sample terminal has no layout errors', () => {
  const a = S.analyze(sample());
  const errors = a.warnings.filter(w => w.level === 'error');
  assert.deepEqual(errors.map(e => e.msg), []);
});

test('spatial check catches overlaps, unreachable queues and things off their floor', () => {
  const s1 = sample(); const q = s1.queues[0]; s1.queues[1].x = q.x; s1.queues[1].z = q.z;
  assert.ok(S.analyze(s1).warnings.some(w => w.level === 'error' && /overlaps/.test(w.msg)), 'overlap');
  const s2 = sample(); s2.objects.push({ id: 'OX', type: 'block', x: s2.queues[0].x - 6, z: 10, rot: 0, w: 1, d: 30, level: 'L0' }); s2.objects.push({ id: 'OY', type: 'block', x: s2.queues[0].x, z: 16, rot: 0, w: 14, d: 1, level: 'L0' });
  assert.ok(S.analyze(s2).warnings.length > S.analyze(sample()).warnings.length, 'walling in adds warnings');
  const s3 = sample(); s3.venues[0].x = 150; // first-floor lounge moved outside the first floor
  assert.ok(S.analyze(s3).warnings.some(w => /sticks out/.test(w.msg)), 'off its floor');
});

test('old single-floor scenarios still load and run', () => {
  // a v1-style file: one hall, counters and queues only, no floors, stations or venues
  const s = sample();
  const v1 = { hall: { w: 100, d: 75, h: 12 }, entrances: [{ id: 'E1', x: 50, z: 75, rot: 0, width: 12 }], exits: [{ id: 'X1', x: 0, z: 8, rot: 90, width: 6 }],
    counters: s.counters.map(c => Object.assign({}, c, { x: c.x - 100 })), kiosks: [], queues: s.queues.filter(q => q.kind === 'manual' || q.kind === 'sbd').map(q => Object.assign({}, q, { x: q.x - 100 })),
    airlines: s.airlines, flights: s.flights.slice(0, 3), params: { seed: 3, demandScale: 0.3 } };
  const sim = S.create(v1, { batch: true }); sim.runToEnd();
  const r = sim.results();
  assert.ok(r.passengers > 50, 'passengers generated');
  assert.equal(r.stillInHall, 0, 'everyone left');
  assert.ok(sim.done.every(p => p.state === 'gone'), 'all done');
});

test('same seed gives the same day', () => {
  const s = sample(); s.params.demandScale = 0.15; s.flights = s.flights.slice(0, 6);
  const a = S.create(s, { batch: true }); a.runToEnd();
  const b = S.create(s, { batch: true }); b.runToEnd();
  assert.deepEqual(a.results(), b.results());
});

// ---------------------------------------------------------------- the whole sample day, with invariants
test('full sample day: everyone accounted for, nobody inside walls or lanes, capacities respected', () => {
  const sim = S.create(sample(), { batch: true });
  const problems = [];
  const note = m => { if (problems.length < 25) problems.push(S.fmtT(sim.t) + ' ' + m); };
  const free = new Set(['walk', 'dwell', 'linger', 'overflow', 'bye', 'vqueue', 'conn']);
  let checks = 0;
  const t0 = Date.now();
  while (!sim.finished()) {
    sim.runUntil(sim.t + 600);
    checks++;
    for (const p of sim.active) {
      // people standing or walking in the open are never inside a wall, counter, bench or other obstacle
      if (free.has(p.state) && !p.seated && sim.G(p.lv).isHard(p.x, p.z)) note(`party ${p.id} (${p.state}/${p.goal}) inside an obstacle at ${p.x.toFixed(1)},${p.z.toFixed(1)} on ${p.lv}`);
      // well-wishers never stand in queue lanes
      if (p.escort) for (const q of sim.queues) { if (q.lv !== p.lv) continue; const l = S.toLocal(q.o, p.x, p.z), r = S.queueRect(q.o); if (l[0] > r.x0 + 0.1 && l[0] < r.x1 - 0.1 && l[1] > r.z0 + 0.1 && l[1] < r.z1 - 0.1) note(`well-wisher ${p.id} inside queue ${q.id}`); }
    }
    // queues keep their order and spacing (the snake never overlaps itself)
    for (const q of sim.queues) for (let i = 1; i < q.list.length; i++) { const a = q.list[i - 1], b = q.list[i]; if (b.s > a.s - a.len - sim.P.gap + 0.05) note(`queue ${q.id}: parties ${a.id}/${b.id} overlap`); }
    // one party per server
    const seen = new Set(); for (const s of sim.servers) if (s.party) { if (seen.has(s.party)) note(`party ${s.party.id} at two servers`); seen.add(s.party); }
    // venues never over capacity
    for (const v of sim.venues) if (v.inside < 0 || v.inside > v.o.capacity) note(`${v.o.name} holds ${v.inside} of ${v.o.capacity}`);
  }
  const secs = (Date.now() - t0) / 1000;
  const r = sim.results();
  assert.deepEqual(problems, [], 'invariant breaches');
  // accounting: every passenger generated either boarded or missed
  assert.equal(r.boarded + r.missedFlight, r.passengers, 'boarded + missed = passengers');
  assert.equal(r.stillInHall, 0);
  assert.equal(r.unserved, 0, 'everyone found a counter');
  assert.ok(r.missedFlight / r.passengers < 0.02, `missed flights under 2% (got ${r.missedFlight})`);
  // flows go where they should
  const esc = r.connectors.find(c => c.id === 'T1'), down = r.connectors.find(c => c.id === 'T2');
  assert.ok(esc.ridersUp > 1000, 'the up escalator carries most departing passengers');
  assert.equal(down.ridersUp, 0, 'nobody rides the down escalator upwards');
  assert.ok(r.connectors.find(c => c.kind === 'lift').ridersUp > 0, 'lift users exist');
  assert.ok(r.goodbyes > 100, 'well-wishers say goodbye');
  for (const v of r.venues) assert.ok(v.visitors > 0, `${v.name} gets visitors`);
  for (const k of ['manual', 'sbd', 'kiosk', 'apv', 'security', 'egate', 'passport', 'board']) assert.ok(r.stages[k] && r.stages[k].pax > 0, `${k} used`);
  assert.ok(r.stages.security.p95 < 30, 'security 95% wait is sane');
  // report shape stays stable for the Claude skill
  for (const k of ['passengers', 'boarded', 'missedFlight', 'journeyMin', 'stages', 'queues', 'resources', 'flights', 'zones', 'venues', 'connectors', 'comfort', 'wellWishers']) assert.ok(k in r, `results has ${k}`);
  assert.ok(checks > 50, 'checked through the day');
  console.log(`  full day: ${r.passengers} pax, ${r.boarded} boarded, ${r.missedFlight} missed, ${secs.toFixed(1)} s`);
  assert.ok(secs < 60, `a full day simulates in under a minute (took ${secs.toFixed(1)} s)`);
});
