// Priority passengers and units, queues and venues for them only (v5.5).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
// the sample terminal with a shorter security serpentine (16 m), so the last lane has room for a line of its own
const base = () => { const s = S.defaultScenario(); s.params.detail = 'groups'; const q = s.queues.find(q => q.kind === 'security'); q.L = 16; q.z = 12; return s; };
const fastTrack = s => {
  const q = s.queues.find(q => q.kind === 'security'), lanes = s.stations.filter(o => o.kind === 'security'), ft = lanes[lanes.length - 1];
  ft.priority = true; q.targets = q.targets.filter(t => t !== ft.id);
  s.queues.push({ id: 'QFT', name: 'Fast track', kind: 'security', level: ft.level, x: ft.x, z: ft.z, rot: ft.rot || 0, w: 1.0, path: [[0, ft.d / 2 + 8.2], [0, ft.d / 2 + 1.2]], targets: [ft.id], airlines: ['*'], priority: true });
  return ft;
};
const all = sim => sim.done.concat(sim.active).filter(p => !p.arr && !p.escort && !p.greeter);
// who visited which venue
const watchVenues = sim => { const seen = {}; const orig = sim.enterVenue; sim.enterVenue = function (p, v) { (seen[v.o.id] || (seen[v.o.id] = { pri: 0, other: 0 }))[p.pri ? 'pri' : 'other'] += p.size; return orig.call(this, p, v); }; return seen; };

test('priority passengers are the airline\'s priority share; with nothing marked priority only, nothing changes', () => {
  const a = S.create(base(), {}); a.runUntil(S.hm('09:00'), 1e9); const R = a.results();
  assert.ok(R.priority.pax > 0 && R.priority.share > 0.04 && R.priority.share < 0.12, 'share ' + R.priority.share);
  assert.equal(R.priority.units.length, 0);
  // in group boarding the priority passengers are the priority group, as before
  for (const p of all(a)) { const T = a.ft[p.f]; if (T && T.model !== 'free') assert.equal(p.pri, p.group === 0); }
});

test('fast track: a priority-only security lane with its own queue serves priority passengers only, and they wait far less', () => {
  const s = base(); const ft = fastTrack(s);
  assert.equal(S.analyze(s).warnings.filter(w => w.level === 'error').length, 0);
  const sim = S.create(s, {}); sim.runUntil(S.hm('10:00'), 1e9); const P = sim.results().priority;
  let wrong = 0, skipped = 0, used = 0;
  for (const p of all(sim)) { for (const r of p.rec) if (r.res === ft.id) { if (p.pri) used += p.size; else wrong += p.size; } if (p.route.includes('security') && p.stage > p.route.indexOf('security') && !p.rec.some(r => r.kind === 'security')) skipped += p.size; }
  assert.equal(wrong, 0, 'nobody else through the fast track'); assert.equal(skipped, 0, 'nobody skips security'); assert.ok(used > 50);
  assert.ok(P.stages.security.pri.mean < 2 && P.stages.security.pri.mean < P.stages.security.other.mean / 3, JSON.stringify(P.stages.security));
  assert.deepEqual(P.units.map(u => u.id).sort(), ['QFT', ft.id].sort());
});

test('a priority-only check-in desk serves only priority passengers; they may still use the others', () => {
  const s = base(); const c = s.counters.find(c => c.mode === 'manual'); c.priority = true;
  const sim = S.create(s, {}); sim.runUntil(S.hm('09:00'), 1e9);
  let wrong = 0, there = 0, elsewhere = 0;
  for (const p of all(sim)) for (const r of p.rec) if (r.kind === 'manual') { if (r.res === c.id) { if (p.pri) there++; else wrong++; } else if (p.pri) elsewhere++; }
  assert.equal(wrong, 0); assert.ok(there > 0, 'used by priority passengers'); assert.ok(elsewhere >= 0);
});

test('a priority boarding lane at a gate: priority passengers use it, everyone else bunches up at the scanners', () => {
  const s = base(); const g = s.stations.find(o => o.id === 'G1');
  // the gate's serpentine is replaced by one narrow priority lane in front of one scanner; the rest of the space stays open
  s.queues = s.queues.filter(q => !(q.kind === 'board' && q.targets.includes('G1')));
  const q = { id: 'QP1', name: 'G1 priority', kind: 'board', level: g.level, x: g.x, z: g.z, rot: g.rot || 0, w: 0.9, path: [[-0.55, g.d / 2 + 6], [-0.55, g.d / 2 + 1]], targets: ['G1'], airlines: ['*'], priority: true }; s.queues.push(q);
  assert.ok(S.analyze(s).warnings.some(w => /only boarding queue is priority only/.test(w.msg)));
  const sim = S.create(s, {}); sim.runUntil(S.hm('10:00'), 1e9);
  assert.ok(sim.queues.some(x => x.o.loose && x.targets[0].id === 'G1'), 'loose lines for the rest');
  let wrongQ = 0, priQ = 0, crowd = 0;
  for (const p of all(sim)) for (const r of p.rec) if (r.kind === 'board' && sim.gateOf[p.f] === 'G1') { if (r.q === q.id) { if (p.pri) priQ++; else wrongQ++; } else if (/~c/.test(r.q)) crowd++; }
  assert.equal(wrongQ, 0); assert.ok(priQ > 0 && crowd > priQ, `priority lane ${priQ}, crowd ${crowd}`);
  const t = Object.values(sim.flightStats).reduce((a, v) => a + v.missed, 0); assert.ok(t <= 12, 'missed ' + t);
});

test('priority-only lounge and shop: only priority passengers go in, and a priority lounge takes the priority passengers', () => {
  const s = base(); s.venues.find(v => v.id === 'V1').priority = true; s.venues.find(v => v.id === 'V2').priority = true;
  const sim = S.create(s, {}); const seen = watchVenues(sim); sim.runUntil(S.hm('11:00'), 1e9);
  for (const id of ['V1', 'V2']) assert.equal((seen[id] || { other: 0 }).other, 0, id + ' others');
  assert.ok((seen.V1 || { pri: 0 }).pri > 0, 'lounge used'); assert.ok((seen.V3 || { other: 0 }).other > 0, 'others still eat');
});

test('the layout check warns when a step is priority only everywhere', () => {
  const s = base(); s.stations.filter(o => o.kind === 'security').forEach(o => { o.priority = true; });
  const w = S.analyze(s).warnings.map(w => w.msg);
  assert.ok(w.some(m => /Every Security unit is priority only/.test(m)) && w.some(m => /feeds only priority-only units/.test(m)), w.join(' | '));
});
