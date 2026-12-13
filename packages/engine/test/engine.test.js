// Engine tests. Run: node --test tests/
// Unit checks for geometry, grids and validation, then one full sample day with invariants checked every 10 minutes.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');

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

// ---------------------------------------------------------------- drawn queues
test('drawn queue: geometry, capacity and an editable copy of a prebuilt serpentine', () => {
  const L = { id: 'QL', x: 20, z: 20, rot: 0, L: 1, lanes: 1, w: 1.2, path: [[-5, 0], [3, 0], [3, 6]] }; // an L shape, 14 m
  const g = S.queueGeometry(L);
  near(g.len, 14, 1e-6, 'path length follows the drawn line');
  assert.ok(g.custom && g.belts.length >= 4, 'belts on both sides');
  assert.ok(S.queueDist(L, 20, 20) === 0 && S.queueDist(L, 23, 25) === 0, 'points on the line are inside');
  assert.ok(S.queueDist(L, 17, 25) > 2, 'the empty corner of the L is outside');
  // prebuilt → editable: same footprint, near-same length, shared belts not doubled
  const q = { id: 'Q', x: 10, z: 10, rot: 30, L: 8, lanes: 4, w: 1.2, flip: false };
  const c = Object.assign({}, q, { path: S.queueToPath(q) }), g0 = S.queueGeometry(q), g1 = S.queueGeometry(c);
  near(g1.len, g0.len, 4 * 1.0, 'length of editable copy');
  near(g1.entry[0], g0.entry[0], 0.05, 'same entry x'); near(g1.entry[1], g0.entry[1], 0.05, 'same entry z');
  near(g1.exit[0], g0.exit[0], 0.05, 'same exit x'); near(g1.exit[1], g0.exit[1], 0.05, 'same exit z');
  const keys = new Set(g1.belts.map(b => b.map(v => Math.round(v * 10)).join(',')));
  assert.equal(keys.size, g1.belts.length, 'no belt drawn twice');
  const r0 = S.queueRect(q), r1 = S.queueRect(c); near(r1.x0, r0.x0, 0.01, 'rect'); near(r1.z1, r0.z1, 0.01, 'rect');
});

test('drawn queue: a hand-drawn snake has one belt between lanes, and a side can be left open', () => {
  // three lanes, 1.2 m apart, drawn as one line: the lanes share the belt between them
  const snake = { id: 'QS', x: 0, z: 0, rot: 0, L: 1, lanes: 1, w: 1.2, path: [[0, 0], [10, 0], [10, 1.2], [0, 1.2], [0, 2.4], [10, 2.4]] };
  const bs = S.queueGeometry(snake).belts, dirOf = b => { const l = Math.hypot(b[2] - b[0], b[3] - b[1]); return [(b[2] - b[0]) / l, (b[3] - b[1]) / l, l]; };
  let doubled = 0;
  for (const a of bs) for (const b of bs) { if (a === b) continue; const [ux, uz, la] = dirOf(a), [vx, vz] = dirOf(b); if (Math.abs(ux * vz - uz * vx) > 0.03) continue; // parallel only
    const mx = (a[0] + a[2]) / 2, mz = (a[1] + a[3]) / 2, t = (mx - b[0]) * vx + (mz - b[1]) * vz, lb = dirOf(b)[2]; if (t < 0.1 || t > lb - 0.1 || la < 0.2) continue; // overlapping
    const side = Math.abs((mx - b[0]) * vz - (mz - b[1]) * vx); if (side > 0.01 && side < 0.5) doubled++; }
  assert.equal(doubled, 0, 'no two belts side by side between lanes');
  const along = (g, z) => g.belts.filter(b => Math.abs(b[1] - z) < 0.05 && Math.abs(b[3] - z) < 0.05).reduce((t, b) => t + Math.abs(b[2] - b[0]), 0);
  near(along(S.queueGeometry(snake), 0.6), 10, 0.7, 'the shared belt between lanes 1 and 2 runs the whole lane');
  // an L with the right-hand side of its first stretch open (it runs along kiosks): no belt there, the other side stays
  const L = { id: 'QO', x: 0, z: 0, rot: 0, L: 1, lanes: 1, w: 1.2, path: [[0, 0], [10, 0], [10, 6]] };
  const closed = S.queueGeometry(L), open = S.queueGeometry(Object.assign({}, L, { open: ['R1'] }));
  assert.ok(along(closed, 0.6) > 8, 'closed: a belt on the right of stretch 1');
  near(along(open, 0.6), 0, 0.01, 'open: no belt on the right of stretch 1');
  near(along(open, -0.6), along(closed, -0.6), 0.01, 'open: the left side is unchanged');
  const n = S.normalize(Object.assign(sample(), { queues: [Object.assign({}, L, { kind: 'manual', open: ['R1', 'X9', 3] })] }));
  assert.equal(n.queues[0].open, undefined, 'a list with unknown sides is dropped as a whole');
});

// ---------------------------------------------------------------- openings in the belt (a feeder lane along the desks)
// Sketch 2 from the users: a snake whose last stretch runs past the bag-drop desks, with an opening in front of each desk
test('drawn queue: openings in the belt by the desks; the line ends at the first one and people walk on to their desk', () => {
  const W = [[172, 8.8], [159, 8.8], [159, 7.6], [172, 7.6], [172, 6.4], [159, 6.4], [159, 5.2], [174, 5.2]], ox = 165, oz = 7;
  const desksX = [159.4, 162.2, 165, 167.8], gapS = x => +(13 * 3 + 1.2 * 3 + (x - 159)).toFixed(2);
  const scn = gaps => { const s = sample(), q = s.queues.find(q => q.id === 'Q4');
    Object.assign(q, { x: ox, z: oz, rot: 0, path: W.map(p => [p[0] - ox, p[1] - oz]) }); if (gaps) q.gaps = gaps; s.flights = s.flights.slice(0, 10); return s; };
  const gaps = desksX.map(x => ({ s: gapS(x), side: 'L' }));
  const qOf = s => S.normalize(s).queues.find(q => q.id === 'Q4');
  const g0 = S.queueGeometry(qOf(scn())), g1 = S.queueGeometry(qOf(scn(gaps)));
  const beltLen = g => g.belts.reduce((t, b) => t + Math.hypot(b[2] - b[0], b[3] - b[1]), 0);
  near(beltLen(g0) - beltLen(g1), 4, 0.6, 'four 1 m openings cut from the belt');
  assert.equal(g1.gaps.length, 4, 'four openings');
  g1.gaps.forEach((o, i) => { near(o.x, desksX[i], 0.01, 'opening ' + (i + 1) + ' faces its desk'); near(o.z, 4.6, 0.01, 'opening in the belt on the desk side'); });
  near(g1.len, gapS(desksX[0]), 0.01, 'the waiting line ends at the first opening');
  near(g1.fullLen, g0.len, 0.01, 'the whole lane is still there to walk');
  assert.deepEqual(g1.end, g0.exit, 'the far end is unchanged');
  // the editor checks openings: bad entries are dropped, and a box queue cannot have any
  const n = qOf(scn([{ s: 3, side: 'L' }, { s: -1, side: 'L' }, { s: 4, side: 'X' }, { s: 5, side: 'R', w: 0.1 }, { s: 6.456, side: 'R', w: 1.5 }]));
  assert.deepEqual(n.gaps, [{ s: 3, side: 'L' }, { s: 5, side: 'R' }, { s: 6.46, side: 'R', w: 1.5 }], 'invalid openings dropped, a too narrow width falls back to 1 m');
  const box = S.normalize(Object.assign(sample(), {})); box.queues[0].gaps = [{ s: 2, side: 'L' }];
  assert.equal(S.normalize(box).queues[0].gaps, undefined, 'no openings on a box queue');
  // a day: everyone at bag drop is served, each leaves through an opening, and the walk from the line is shorter
  const day = s => { const sim = S.create(s, { batch: true }); sim.runUntil(sim.t1, 1e9); while (!sim.finished()) sim.runUntil(sim.t + 600, 1e9); return sim; };
  const walk = sim => { const w = []; for (const p of sim.done.concat(sim.active)) for (const r of p.rec || []) if (r.kind === 'sbd' && r.tStart != null && r.tDisp != null) w.push(r.tStart - r.tDisp); return w; };
  const a = day(scn()), b = day(scn(gaps)), wa = walk(a), wb = walk(b), mean = l => l.reduce((t, x) => t + x, 0) / l.length;
  assert.equal(wb.length, wa.length, 'the same parties are served at bag drop');
  assert.deepEqual(b.results().skippedSteps, {}, 'nobody skips a step');
  assert.ok(mean(wb) < mean(wa) * 0.8, `walk to a free desk is shorter: ${mean(wa).toFixed(1)} s -> ${mean(wb).toFixed(1)} s`);
  // the route the gapRoute gives: on along the lane, out through the opening of the desk
  const q = b.queues.find(q => q.id === 'Q4'), sv = { x: desksX[2], z: 2.85 }, r = b.gapRoute(q, sv), last = r[r.length - 1];
  near(last[0], desksX[2], 0.01, 'leaves through the opening in front of desk 3'); near(last[1], 4.6, 0.01, 'in the belt line');
  assert.ok(r.every(p => p[1] > 4.5), 'never cuts through a belt');
});

// ---------------------------------------------------------------- required checks (code review 2026-12-13)
test('a required check with no queue for some passengers is a layout error, and a run reports who skipped it', () => {
  const errs = s => S.analyze(s).warnings.filter(w => w.level === 'error').map(w => w.msg);
  assert.deepEqual(errs(sample()), [], 'the sample covers every check');
  const noSec = sample(); noSec.queues = noSec.queues.filter(q => q.kind !== 'security');
  assert.ok(errs(noSec).some(m => /departing passengers .* to Security/.test(m)), 'no security queue');
  const euOnly = sample(); euOnly.queues = euOnly.queues.filter(q => q.kind !== 'passport'); // EU booths and e-gates only
  const m = errs(euOnly); assert.ok(m.some(x => /departing non-EU passengers/.test(x)) && m.some(x => /arriving non-EU passengers/.test(x)), 'non-EU passengers have no booth: ' + m.join(' | '));
  const noE = sample(); noE.queues = noE.queues.filter(q => q.kind !== 'egate' || q.level); // e-gate queue gone: EU passengers still have booths
  assert.ok(!errs(noE).some(x => /EU passengers/.test(x) && !/non-EU/.test(x)), 'EU passengers fall back to booths');
  const oneAl = sample(); const sq = oneAl.queues.filter(q => q.kind === 'security'); for (const q of sq) q.airlines = ['A'];
  assert.ok(errs(oneAl).some(x => /Security/.test(x) && /\bB\b/.test(x) && !/\bA,/.test(x)), 'security for one airline only names the others');
  // the run: passengers who skip security are counted and head the problem list
  noSec.flights = noSec.flights.slice(0, 3); noSec.arrivals = [];
  const sim = S.create(noSec, { batch: true }); sim.runUntil(sim.t1, 1e9);
  const pr = sim.problemList(), r = sim.results();
  assert.equal(pr[0].type, 'skip', 'skipping a check is the worst problem');
  assert.ok(r.skippedSteps['security:dep'] > 0, 'the results count them');
  assert.equal(r.skippedSteps['security:dep'], pr[0].value);
});

test('a terminal where every queue is drawn by hand runs cleanly', () => {
  const s = sample(); s.params.demandScale = 0.5; s.flights = s.flights.slice(0, 8);
  for (const q of s.queues) q.path = S.queueToPath(q);
  const A = S.analyze(s); assert.deepEqual(A.warnings.filter(w => w.level === 'error').map(w => w.msg), []);
  const sim = S.create(s, { batch: true }); let worst = 0, checks = 0;
  while (sim.t < sim.t1) {
    sim.runUntil(sim.t + 600, 1e9);
    for (const q of sim.queues) for (const p of q.list) if (p.state === 'queue' && p.s > 0) { const at = S.pathAt(q.g, p.s); worst = Math.max(worst, S.queueDist(q.o, at[0], at[1])); checks++; } // where the party stands on its lane
  }
  sim.runToEnd(); const r = sim.results();
  assert.ok(checks > 50, 'people were queuing: ' + checks);
  assert.ok(worst < 0.8, 'queuing people stay inside the drawn lanes, worst ' + worst.toFixed(2) + ' m outside');
  assert.equal(r.stillInHall, 0); assert.ok(r.boarded > 0.97 * r.passengers, `boarded ${r.boarded} of ${r.passengers}`);
});

// ---------------------------------------------------------------- airline → flight settings
test('flights inherit airline settings and can override them', () => {
  const s = sample(), A = s.airlines[0], f = s.flights.find(x => x.airline === A.code);
  assert.equal(S.flightParams(s, f).boardModel, A.boardModel, 'inherits');
  f.over = { boardModel: 'free', ciOpen: 180 };
  const fp = S.flightParams(s, f); assert.equal(fp.boardModel, 'free'); assert.equal(fp.ciOpen, 180); assert.equal(fp.groups, A.groups, 'others still inherited');
  assert.equal(S.flightParams(s, s.flights.find(x => x.airline === A.code && x !== f)).boardModel, A.boardModel, 'sibling flight unaffected');
  assert.equal(S.flightParams(s, f).showMean, s.params.showMean, 'blank on airline falls back to scenario value');
  // pax: given number wins, blank → seats × load factor
  const g = { id: 'X1', airline: A.code, std: '10:00', acType: '738', pax: '', over: { loadFactor: 0.5 } };
  assert.equal(S.flightPax(s, g), Math.round(189 * 0.5)); g.seats = 100; assert.equal(S.flightPax(s, g), 50); g.pax = 77; assert.equal(S.flightPax(s, g), 77);
  // the simulation uses the flight's values
  const s2 = sample(); s2.params.demandScale = 0.3; s2.flights = s2.flights.slice(0, 4); const f2 = s2.flights[3]; f2.over = { boardModel: 'free', showMean: 150, showSd: 5, ciOpen: 180 };
  const sim = S.create(s2, { batch: true });
  assert.equal(sim.ft[f2.id].model, 'free');
  const arr = sim.arrivals.filter(a => a.f === f2.id).map(a => (S.hm(f2.std) - a.t) / 60);
  assert.ok(Math.min(...arr) > 130, 'passengers of that flight come ~150 min early: earliest ' + Math.min(...arr).toFixed(0));
  sim.runToEnd(); assert.equal(sim.results().stillInHall, 0);
});

// ---------------------------------------------------------------- arrivals
test('baggage timing: first bag delay, more bags take longer, a shared belt slows both flights', () => {
  const base = () => { const s = sample(); s.flights = []; s.arrivals = [{ id: 'X1', airline: 'A', sta: '10:00', pax: 150, schengen: true, door: 'D1', carousel: 'B1', over: {} }]; return s; };
  const run = s => { const sim = S.create(s, { batch: true }); sim.runToEnd(); return sim.results().arrivals.flights; };
  const one = run(base())[0];
  assert.equal(one.firstBag, '10:12', 'first bag 12 min after arrival (default)');
  const s2 = base(); s2.arrivals[0].over = { bagFirst: 20 }; assert.equal(run(s2)[0].firstBag, '10:20', 'per-flight first-bag override');
  const s3 = base(); s3.arrivals[0].over = { arrBagShare: 1, arrBagsPerPax: 2 }; const heavy = run(s3)[0];
  assert.ok(heavy.bags > one.bags && heavy.lastBag > one.lastBag, `more bags, later last bag (${one.bags}→${heavy.bags}, ${one.lastBag}→${heavy.lastBag})`);
  const s4 = base(); s4.arrivals.push({ id: 'X2', airline: 'B', sta: '10:00', pax: 150, schengen: true, door: 'D2', carousel: 'B1', over: {} });
  s4.stations.find(o => o.id === 'B1').feedRate = 10; const both = run(s4);
  const s5 = base(); s5.stations.find(o => o.id === 'B1').feedRate = 10; const alone = run(s5)[0];
  assert.ok(both[0].lastBag > alone.lastBag || both[1].lastBag > alone.lastBag, 'two flights on one belt share its feed');
  assert.equal(both[0].carousel, both[1].carousel);
});

test('remote stand: passengers come in by the busload', () => {
  const s = sample(); s.flights = []; s.params.busCap = 50;
  s.stations.find(o => o.id === 'D1').mode = 'bus';
  s.arrivals = [{ id: 'X1', airline: 'A', sta: '10:00', pax: 150, schengen: true, door: 'D1', carousel: '', over: {} }];
  const sim = S.create(s, { batch: true }); const t = sim.arrivals.filter(a => a.arr && !a.greeter).map(a => a.t).sort((a, b) => a - b);
  const groups = []; for (const x of t) { if (!groups.length || x - groups[groups.length - 1][0] > 60) groups.push([x]); else groups[groups.length - 1].push(x); }
  assert.ok(groups.length >= 3 && groups.length <= 4, `${groups.length} busloads`);
  sim.runToEnd(); assert.equal(sim.results().arrivals.stillInside, 0);
});

test('shared queue: longest-free unit takes the next party, not always the nearest', () => {
  const run = pol => { const s = sample(); s.airlines.find(a => a.code === 'C').ciAlloc = 'airline'; s.arrivals = []; s.flights = s.flights.filter(f => f.airline === 'C').slice(0, 3); s.queues.find(q => q.id === 'Q2').dispatch = pol; const sim = S.create(s, { batch: true }); sim.runToEnd(); return ['C4', 'C5', 'C6', 'C7'].map(id => sim.res[id].served); };
  const near = run('nearest'), fair = run('free'), spread = a => Math.max(...a) - Math.min(...a);
  assert.ok(spread(fair) < spread(near), `served per counter: nearest ${near}, longest-free ${fair}`);
  const ord = run('order'); assert.ok(ord[0] >= ord[3], `in link order fills the first counter first: ${ord}`);
});

// ---------------------------------------------------------------- the whole sample day, with invariants
test('full sample day: everyone accounted for, nobody inside walls or lanes, capacities respected', () => {
  const sim = S.create(sample(), { batch: true });
  const problems = [];
  const note = m => { if (problems.length < 25) problems.push(S.fmtT(sim.t) + ' ' + m); };
  const free = new Set(['walk', 'dwell', 'linger', 'overflow', 'bye', 'vqueue', 'conn', 'claim', 'await', 'greet']);
  // where each flow may be: arrivals stay in their corridors upstairs and in the baggage hall (x < 55) downstairs; departures never go there
  const arrZone = p => p.lv === 'L1' ? (p.z < 3.3 || p.z > 71.7 || (p.x < 7.1 && (p.z < 16.6 || p.z > 58.4))) : p.x < 55.2;
  let checks = 0;
  const keys = new Set(S.PARTY_KEYS);
  const t0 = Date.now();
  while (!sim.finished()) {
    sim.runUntil(sim.t + 600);
    checks++;
    for (const p of sim.active) {
      // people standing or walking in the open are never inside a wall, counter, bench or other obstacle
      const sitting = p.seated || (p.seat && p.spot && Math.hypot(p.x - p.spot[0], p.z - p.spot[1]) < 1.4); // sitting down or about to
      if (free.has(p.state) && !sitting && sim.G(p.lv).isHard(p.x, p.z)) note(`party ${p.id} (${p.state}/${p.goal}) inside an obstacle at ${p.x.toFixed(1)},${p.z.toFixed(1)} on ${p.lv}`);
      // well-wishers never stand in queue lanes
      if (p.escort) for (const q of sim.queues) { if (q.lv !== p.lv) continue; const l = S.toLocal(q.o, p.x, p.z), r = S.queueRect(q.o); if (l[0] > r.x0 + 0.1 && l[0] < r.x1 - 0.1 && l[1] > r.z0 + 0.1 && l[1] < r.z1 - 0.1) note(`well-wisher ${p.id} inside queue ${q.id}`); }
    }
    // every field set on a party is in PARTY_KEYS: an unlisted one turns all parties into slow objects (about 2× slower)
    for (const p of sim.active) for (const k in p) if (!keys.has(k)) note(`party field "${k}" is missing from PARTY_KEYS (catalogue.ts)`);
    for (const p of sim.active) {
      if (p.state === 'ride' || p.state === 'conn') continue;
      if (p.arr && !arrZone(p)) note(`arriving party ${p.id} (${p.state}/${p.goal}) outside the arrivals area at ${p.x.toFixed(1)},${p.z.toFixed(1)} on ${p.lv}`);
      if (!p.arr && arrZone(p)) note(`departing party ${p.id} (${p.state}/${p.goal}) inside the arrivals area at ${p.x.toFixed(1)},${p.z.toFixed(1)} on ${p.lv}`);
    }
    // one party per spot round a carousel
    for (const c of sim.carousels) { const by = new Set(); for (const sl of c.slots) if (sl.by) { if (by.has(sl.by)) note(`party ${sl.by.id} holds two spots at ${c.o.name}`); by.add(sl.by); } }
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
  for (const k of ['passengers', 'boarded', 'missedFlight', 'journeyMin', 'stages', 'queues', 'resources', 'flights', 'zones', 'venues', 'connectors', 'comfort', 'wellWishers', 'arrivals']) assert.ok(k in r, `results has ${k}`);
  // arrivals: everyone gets out; the right checks for the right passengers; bags never collected before they are on the belt
  const A = r.arrivals, arr = sim.done.filter(p => p.arr);
  assert.ok(A.passengers > 1000, 'arrivals generated'); assert.equal(A.exited, A.passengers, 'every arriving passenger leaves the building');
  let schPass = 0, nonSchOneway = 0, early = 0, wrongBelt = 0, custS = 0, nS = 0, custN = 0, nN = 0;
  for (const p of arr) {
    const f = sim.scn.arrivals.find(x => x.id === p.f), sch = f.schengen !== false, kinds = p.rec.map(x => x.kind);
    if (sch && kinds.some(k => /passport|egate/.test(k))) schPass++;
    if (!sch && kinds.includes('oneway')) nonSchOneway++;
    const c = p.rec.find(x => x.kind === 'claim'); if (c) { if (c.tEnd < p.bagReady - 0.01) early++; if (c.car !== sim.carOf[p.f]) wrongBelt++; }
    if (sch) { nS += p.size; if (kinds.includes('customs')) custS += p.size; } else { nN += p.size; if (kinds.includes('customs')) custN += p.size; }
  }
  assert.equal(schPass, 0, 'Schengen arrivals never pass passport control'); assert.equal(nonSchOneway, 0, 'non-Schengen arrivals go through passport control, not the one-way gate');
  assert.equal(early, 0, 'nobody leaves the belt before their bags arrive'); assert.equal(wrongBelt, 0, 'each flight uses one carousel');
  assert.ok(custS / nS < 0.04 && custN / nN > custS / nS, `customs picks few Schengen and more non-Schengen passengers (${custS}/${nS}, ${custN}/${nN})`);
  for (const f of A.flights) assert.ok(f.carousel && f.firstBag && f.lastBag >= f.firstBag, `${f.id} has a belt and bag times`);
  // welcomers come, meet their party and leave with them
  assert.ok(A.welcomers.total > 100 && A.welcomers.metPassengers > 100, `welcomers meet passengers (${JSON.stringify(A.welcomers)})`);
  assert.equal(sim.active.filter(p => p.greeter).length, 0, 'every welcomer goes home');
  assert.ok(A.welcomers.p95WaitMin < 45, 'welcomers do not wait for ever');
  // characters: keen shoppers spend more than budget travellers; the longer the wait airside, the more often people stop somewhere
  const per = Object.fromEntries(r.personas.map(x => [x.id, x]));
  assert.ok(per.shopper.spendPerPax > 2 * per.budget.spendPerPax, `shoppers ${per.shopper.spendPerPax} vs budget ${per.budget.spendPerPax} per pax`);
  const dep = sim.done.filter(p => p.boarded && !p.lounge), stops = p => Object.values(p.need || {}).reduce((a, b) => a + b, 0), waitMin = p => { const w = p.rec.find(x => x.kind === 'wait'); return w ? (w.tEnd - w.tReq) / 60 : 0; };
  const short = dep.filter(p => waitMin(p) < 30), long = dep.filter(p => waitMin(p) > 75), avg = a => a.reduce((s2, p) => s2 + stops(p), 0) / Math.max(1, a.length);
  assert.ok(short.length > 50 && long.length > 50 && avg(long) > 1.5 * avg(short), `stops per party: ${avg(short).toFixed(2)} with under 30 min airside, ${avg(long).toFixed(2)} with over 75 min`);
  assert.ok(checks > 50, 'checked through the day');
  console.log(`  full day: ${r.passengers} departing (${r.boarded} boarded, ${r.missedFlight} missed), ${A.passengers} arriving (door to exit ${A.doorToExitMin.mean} min), ${secs.toFixed(1)} s`);
  assert.ok(secs < 150, `a full day with every person simulates in under 2.5 minutes (took ${secs.toFixed(1)} s)`);
});
