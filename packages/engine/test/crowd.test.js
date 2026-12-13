// Gates without a boarding queue: passengers bunch up loosely in front of the boarding-pass scanners (v5.4).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const noGateQueues = (detail) => { const s = S.defaultScenario(); s.params.detail = detail || 'groups'; s.queues = s.queues.filter(q => q.kind !== 'board'); return s; };
const totals = sim => Object.values(sim.flightStats).reduce((a, v) => ({ boarded: a.boarded + v.boarded, missed: a.missed + v.missed }), { boarded: 0, missed: 0 });

test('a gate without a boarding queue still boards everyone: the layout check only warns, and the day matches one with queues', () => {
  const s = noGateQueues();
  const w = S.analyze(s).warnings.filter(x => /has no boarding queue/.test(x.msg));
  assert.ok(w.length === 7 && w.every(x => x.level === 'warn' && /bunch up loosely/.test(x.msg)), 'a warning per gate, not an error');
  const t0 = Date.now(), a = S.create(s, {}); a.runUntil(S.hm('10:00'), 1e9); const ms = Date.now() - t0;
  const b = S.create((() => { const x = S.defaultScenario(); x.params.detail = 'groups'; return x; })(), {}); b.runUntil(S.hm('10:00'), 1e9);
  const ta = totals(a), tb = totals(b);
  assert.ok(ta.boarded > 0 && Math.abs(ta.boarded - tb.boarded) <= tb.boarded * 0.02, `boarded ${ta.boarded} vs ${tb.boarded} with queues`);
  // missed by 10:00 swing a lot between seeds: over seeds 1–8 "without minus with queues" ran from −14 to +13 in 5.9.0
  // (over +3 on 3 of 8 seeds) and from −13 to +9 in 5.9.1, so the margin is 10, not 3
  assert.ok(ta.missed <= tb.missed + 10, `missed ${ta.missed} vs ${tb.missed}`);
  assert.ok(ms < 60000, 'runs at normal speed: ' + ms + ' ms');
  const lines = a.queues.filter(q => q.o.loose);
  assert.ok(lines.length >= 14 && lines.every(q => q.kind === 'board' && q.g.belts.length === 0 && q.g.len >= 2 && q.g.len <= 4.5 + 1e-9), 'short loose lines, no barriers');
});

test('one line down the middle or one per scanner side, decided per flight by the share set', () => {
  for (const [share, want] of [[1, 'one'], [0, 'two']]) {
    const s = noGateQueues(); s.params.crowdOneLine = share; const sim = S.create(s, {}); sim.runUntil(S.hm('09:00'), 1e9);
    const used = sim.queues.filter(q => q.o.loose && q.maxPax > 0).map(q => q.o.crowd);
    assert.ok(used.length && used.every(m => m === want), `${share}: ${used}`);
  }
  const s = noGateQueues(), sim = S.create(s, {}); const modes = s.flights.map(f => sim.crowdMode(f.id));
  assert.ok(modes.includes('one') && modes.includes('two'), 'the default share gives both');
  assert.equal(S.create(noGateQueues(), {}).crowdMode(s.flights[3].id), sim.crowdMode(s.flights[3].id), 'the same every run');
});

test('the crowd bunches around the line, never right at the scanners, each crowd on its own side; people in a loose line stand a little to either side', () => {
  const s = noGateQueues('people'); s.params.crowdOneLine = 0; const sim = S.create(s, {}); sim.runUntil(S.hm('05:36'), 1e9);
  const gate = s.stations.find(o => o.id === 'G5'), side = q => Math.sign(q.g.path[1][0] - gate.x) * (gate.rot === 180 ? -1 : 1);
  for (const q of sim.queues.filter(q => q.o.loose && q.o.crowd === 'two' && q.targets[0].id === 'G5')) {
    const head = q.g.path[q.g.path.length - 1], ux = q.g.path[0][0] - head[0], uz = q.g.path[0][1] - head[1], ul = Math.hypot(ux, uz);
    const slots = sim.crowdSlots(q); assert.ok(slots.length > 50);
    for (const [x, z] of slots.slice(0, 60)) {
      assert.ok(((x - head[0]) * ux + (z - head[1]) * uz) / ul >= 1.6 - 0.2, 'not beside the scanner');
      assert.ok(!sim.G(q.lv).isBlocked(x, z));
    }
    const lat = slots.slice(0, 40).reduce((a, [x, z]) => a + ((x - head[0]) * -uz + (z - head[1]) * ux) / ul, 0) / 40, sv = Math.sign(-uz * (head[0] - gate.x) + ux * (head[1] - gate.z));
    assert.ok(lat * sv > 0, 'the crowd keeps to its line\'s side');
  }
  const xs = []; for (const q of sim.queues.filter(q => q.o.loose)) for (const p of q.list) if (q.g.len - p.s > 2.5) sim.drawItems(p, (t, x, z) => { if (t === 0) { const h = q.g.path[1], u = [q.g.path[0][0] - h[0], q.g.path[0][1] - h[1]], l = Math.hypot(...u); xs.push(((x - h[0]) * -u[1] + (z - h[1]) * u[0]) / l); } });
  assert.ok(xs.length >= 2 && Math.max(...xs) - Math.min(...xs) > 0.25, 'not ruler-straight: ' + xs.map(v => v.toFixed(2)));
});
