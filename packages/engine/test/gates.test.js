// Gates used for departures, arrivals or both; the security and border seal; models that start later (v5.8).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const hhmm = t => { const m = Math.round(t / 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const base = () => { const s = S.defaultScenario(); s.params.detail = 'groups'; return s; };

test('a gate set to "both" is also an arrival door: arrivals get off there when no departure is boarding', () => {
  const s = base(); const g = s.stations.find(o => o.kind === 'gate'); g.use = 'both';
  s.stations = s.stations.filter(o => o.kind !== 'arrdoor' || o.area === 'nonschengen'); // no other Schengen arrival door
  const sim = S.create(s, {}); sim.runUntil(S.hm('12:00'), 1e9);
  const here = Object.entries(sim.doorOf).filter(([, d]) => d === g.id).map(([f]) => f);
  assert.ok(here.length > 0, 'arrivals use the shared gate');
  for (const f of here) { const st = sim.arrStats[f]; assert.ok(!sim.gateBoarding(g.id, st.open, st.open + 1200) || (sim.prob.clash || []).some(c => c.arr === f), f + ' deplanes during a boarding without a reported clash'); }
  const got = sim.done.concat(sim.active).filter(p => p.arr && !p.greeter && here.includes(p.f)); assert.ok(got.length > 0 && got.every(p => p.route.length > 0));
});

test('a gate set to arrivals only takes no departures; a forced clash shows under Problems found', () => {
  const s = base(); const gates = s.stations.filter(o => o.kind === 'gate'); gates[0].use = 'arr';
  const sim = S.create(s, {}); assert.ok(!Object.values(sim.gateOf).includes(gates[0].id), 'no departure at an arrivals-only gate');
  assert.ok(!S.analyze(s).warnings.some(w => (w.ids || []).includes(gates[0].id) && /no boarding queue/.test(w.msg)));
  // force an arriving flight onto a gate while a departure boards there
  const s2 = base(); const g = s2.stations.find(o => o.kind === 'gate'); g.use = 'both';
  const sim0 = S.create(s2, {}); const dep = Object.keys(sim0.gateOf).find(f => sim0.gateOf[f] === g.id), T = sim0.ft[dep];
  const arr = s2.arrivals[0]; arr.door = g.id; arr.sta = hhmm(T.start + 300); arr.schengen = true;
  const sim2 = S.create(s2, {}); sim2.runUntil(T.close + 1800, 1e9);
  const P = sim2.results().problems.find(p => p.type === 'clash');
  assert.ok(P && P.text.includes(arr.id) && /boarding through the same door/.test(P.text) && /departures-only/.test(P.fix), P && P.text);
});

test('the security seal: the sample is sealed; without its walls the airside and the non-Schengen side are open', () => {
  assert.ok(!S.analyze(base()).warnings.some(w => /gap/i.test(w.msg)));
  const s = base(); s.underlay = null; const w = S.analyze(s).warnings.filter(w => w.level === 'error').map(w => w.msg);
  assert.ok(w.some(m => /^Security gap/.test(m)) && w.some(m => /^Border gap/.test(m)), w.join(' | '));
  const s3 = base(); s3.stations = s3.stations.filter(o => !((o.kind === 'passport' || o.kind === 'passport-eu' || o.kind === 'egate') && o.level === 'L1'));
  assert.ok(S.analyze(s3).warnings.some(w => /^Border gap/.test(w.msg)));
});

test('a model that starts later: departing passengers come in that many minutes later', () => {
  const a = S.create(base(), {}), s = base(); s.params.upstreamMin = 35; const b = S.create(s, {});
  const ta = a.arrivals.filter(x => !x.arr && !x.escort), tb = b.arrivals.filter(x => !x.arr && !x.escort);
  assert.equal(ta.length, tb.length); const d = tb.reduce((t, x) => t + x.t, 0) / tb.length - ta.reduce((t, x) => t + x.t, 0) / ta.length;
  assert.ok(Math.abs(d - 35 * 60) < 1, 'shift ' + d);
});
