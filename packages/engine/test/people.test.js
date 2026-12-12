// People: women and men, ladies' and gents' toilets, exit paths after desks and kiosks.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const fast = () => { const s = S.defaultScenario(); s.params.detail = 'groups'; return s; };
const everyone = sim => sim.active.concat(sim.done).filter(p => p.mem);

test('each person is a woman or a man, at the share set, without changing anything else', () => {
  const a = fast(); const sa = S.create(a, {}); sa.runUntil(S.hm('08:00'), 1e9);
  let f = 0, n = 0; for (const p of everyone(sa)) for (const m of p.mem) { n++; assert.ok(m.sex === 'f' || m.sex === 'm'); if (m.sex === 'f') f++; }
  assert.ok(Math.abs(f / n - 0.5) < 0.04, `share ${f / n}`);
  const b = fast(); b.params.femaleShare = 0.8; const sb = S.create(b, {}); sb.runUntil(S.hm('08:00'), 1e9);
  let f2 = 0, n2 = 0; for (const p of everyone(sb)) for (const m of p.mem) { n2++; if (m.sex === 'f') f2++; }
  assert.ok(Math.abs(f2 / n2 - 0.8) < 0.04, `share ${f2 / n2}`);
  // same passengers, same arrival times: the share only relabels people
  const ids = s => everyone(s).filter(p => !p.escort && !p.greeter).map(p => p.id + ':' + p.size + ':' + Math.round(p.tArr)).sort().join(',');
  // (with toilets in the plan, who queues where changes, and with it later random draws; without them nothing else may change)
  const noWc = s => { s.venues = s.venues.filter(v => v.kind !== 'toilet'); return s; };
  const c = noWc(fast()); const sc = S.create(c, {}); sc.runUntil(S.hm('07:00'), 1e9);
  const d = noWc(fast()); d.params.femaleShare = 0.8; const sd = S.create(d, {}); sd.runUntil(S.hm('07:00'), 1e9);
  assert.equal(ids(sc), ids(sd));
});

test('toilets: ladies\' and gents\' sides never over-fill, queue on their own, women stay longer', () => {
  const scn = fast(); const sim = S.create(scn, {}); let bad = 0;
  while (sim.t < S.hm('14:00')) {
    sim.runUntil(sim.t + 30, 1e9);
    for (const v of sim.venues) if (v.kind === 'toilet') { if (v.inF < 0 || v.inM < 0 || v.inF > v.o.capF || v.inM > v.o.capM) bad++; }
  }
  assert.equal(bad, 0);
  const R = sim.results(), wc = R.venues.filter(v => v.kind === 'toilet');
  assert.ok(wc.length && wc.every(v => v.ladies && v.gents));
  assert.ok(wc.every(v => v.ladies.capacity + v.gents.capacity === v.capacity), 'capacity = ladies + gents');
  const lq = wc.reduce((a, v) => a + v.ladies.queueMeanMin, 0), gq = wc.reduce((a, v) => a + v.gents.queueMeanMin, 0);
  assert.ok(lq > gq, `ladies queue longer with equal places and 1.5× time (${lq} vs ${gq})`);
});

test('toilets: with no ladies\' places women wait and nobody is let in on the wrong side', () => {
  const scn = fast(); scn.venues.filter(v => v.kind === 'toilet').forEach(v => { v.capF = 0; v.capM = 8; v.capacity = 8; });
  const sim = S.create(scn, {}); let femIn = 0;
  while (sim.t < S.hm('09:00')) { sim.runUntil(sim.t + 30, 1e9); for (const v of sim.venues) if (v.kind === 'toilet') femIn += v.inF; }
  assert.equal(femIn, 0);
});

test('exit paths: parties leaving the desks follow the drawn path, and only to where it goes', () => {
  const scn = fast(); const desks = scn.counters.filter(c => c.mode === 'manual').map(c => c.id);
  scn.paths = [{ id: 'P1', name: 'Behind the desks', level: 'L0', points: [[172, 4.2], [128, 4.2], [118, 10], [104, 16]], units: desks, next: '' }]; scn.params.exitPathFollow = 1; scn.params.exitPathLeave = 0;
  const pts = scn.paths[0].points, segD = (x, z) => { let best = 1e9; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return best; };
  const sim = S.create(scn, {}); let seen = 0, near = 0;
  while (sim.t < S.hm('09:00')) { sim.runUntil(sim.t + 20, 1e9); for (const p of sim.active) if (p.xpath) { seen++; if (segD(p.x, p.z) < 2) near++; } }
  assert.ok(seen > 50, `people seen on the path: ${seen}`);
  assert.ok(near > seen * 0.8, `they walk along the drawn line (${near} of ${seen} within 2 m)`);
  const used = Object.values(sim.pathUse || {}).reduce((a, b) => a + b, 0); assert.ok(used > 20, `path uses ${used}`);
  // a path for people going to the lounge only is never taken here (nobody's next step is 'lounge')
  const s2 = fast(); s2.paths = [{ id: 'P2', level: 'L0', points: [[172, 4.2], [128, 4.2]], units: desks, next: 'claim' }];
  const sim2 = S.create(s2, {}); sim2.runUntil(S.hm('08:00'), 1e9);
  assert.equal(Object.values(sim2.pathUse || {}).reduce((a, b) => a + b, 0), 0);
  // missed flights by 09:00 here vary 4-25 by seed in both v5.7 and v5.8; a path that strands people would cost hundreds
  const R = sim.results(); assert.ok(R.missedFlight <= 30, `missed ${R.missedFlight}`);
});

test('exit paths are preferred, not compulsory: shares follow, leave part-way, take their own way; per-path setting wins', () => {
  const run = (setup, until = '08:00') => { const scn = fast(); const desks = scn.counters.filter(c => c.mode === 'manual').map(c => c.id);
    scn.paths = [{ id: 'P1', name: 'Behind', level: 'L0', points: [[172, 4.2], [128, 4.2], [118, 10], [104, 16]], units: desks, next: '' }]; setup(scn);
    const sim = S.create(scn, {}); let on = 0; while (sim.t < S.hm(until)) { sim.runUntil(sim.t + 20, 1e9); for (const p of sim.active) if (p.xpath) on++; }
    return { st: sim.results().exitPaths[0], on }; };
  const a = run(s => { s.params.exitPathFollow = 0.75; s.params.exitPathLeave = 0.2; });
  const kept = (a.st.followed + a.st.leftEarly) / a.st.offered;
  assert.ok(a.st.offered > 300 && Math.abs(kept - 0.75) < 0.06, `followed share ${kept}`);
  assert.ok(a.st.leftEarly > 0 && a.st.leftEarly < 0.25 * (a.st.followed + a.st.leftEarly), `left part-way ${a.st.leftEarly}`);
  assert.equal(a.st.offered, a.st.followed + a.st.leftEarly + a.st.shortcut);
  const none = run(s => { s.params.exitPathFollow = 0.75; s.paths[0].follow = 0; });
  assert.equal(none.on, 0, 'a path set to 0 % is used by nobody'); assert.equal(none.st.followed + none.st.leftEarly, 0);
  const all = run(s => { s.params.exitPathFollow = 0.2; s.paths[0].follow = 1; s.paths[0].leave = 0; });
  assert.equal(all.st.shortcut, 0); assert.equal(all.st.leftEarly, 0); assert.ok(all.on > a.on);
});

test('dimensions and exit paths survive normalising and are dropped when broken', () => {
  const s = S.defaultScenario();
  s.dims = [{ id: 'D1', level: 'L0', points: [[0, 0], [5, 0]] }, { id: 'Dx', points: [[0, 0]] }];
  s.paths = [{ id: 'P1', level: 'L0', points: [[0, 0], [3, 3]] }, { id: 'Px', points: [] }];
  const n = S.normalize(s);
  assert.deepEqual(n.dims.map(d => d.id), ['D1']); assert.equal(n.dims[0].offset, 0.6);
  assert.deepEqual(n.paths.map(p => p.id), ['P1']); assert.deepEqual(n.paths[0].units, []);
});
