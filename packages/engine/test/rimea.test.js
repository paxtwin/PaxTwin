// RiMEA tests that the walking model passes, kept as a quick regression check (the full set: npm run rimea).
const test = require('node:test');
const assert = require('node:assert/strict');
const { scenario, place, run } = require('../../../tools/rimea_lib.js');

test('RiMEA 1: 40 m of corridor at 1.33 m/s takes 26–34 s', () => {
  const sim = place(scenario({ w: 44, d: 2, exits: [{ x: 43.6, z: 1, width: 2, rot: 90 }] }), [{ x: 1.8, z: 1, v: 1.33 }]), p = sim.active[0], x0 = p.x; let t = null;
  run(sim, 200, sm => { if (t == null && p.x >= x0 + 40) t = sm.t - p.t0; }); assert.ok(t >= 26 && t <= 34, t);
});
test('RiMEA 2 and 3: 10 m of stairs up in 10.84–14.17 s, down in 7.22–9.44 s', () => {
  for (const [dir, lo, hi] of [['up', 10.84, 14.17], ['down', 7.22, 9.44]]) {
    const rise = 3, len = Math.sqrt(100 - rise * rise);
    const s = scenario({ w: 30, d: 10, levels: [{ id: 'L0', name: 'G', elev: 0 }, { id: 'L1', name: 'U', elev: rise }], exits: [{ x: dir === 'up' ? 25 : 2, z: 5, width: 2, rot: 90, level: dir === 'up' ? 'L1' : 'L0' }], connectors: [{ id: 'ST', kind: 'stairs', name: 'S', from: 'L0', to: 'L1', x: 15, z: 5, rot: 90, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
    const sim = place(s, [{ x: dir === 'up' ? 6 : 24, z: 5, v: 1.33, lv: dir === 'up' ? 'L0' : 'L1' }]), p = sim.active[0]; let d = null;
    run(sim, 300, () => { if (d == null && p.ride) d = p.ride.t1 - p.ride.t0; }); assert.ok(d >= lo && d <= hi, dir + ' ' + d);
  }
});
test('RiMEA 6: 20 people round a corner without passing through the walls', () => {
  const s = scenario({ w: 12, d: 12, walls: [[[0, 10], [10, 10], [10, 0]]], exits: [{ x: 11, z: 0.2, width: 2, rot: 0 }] });
  const ws = []; for (let i = 0; i < 20; i++) ws.push({ x: 0.5 + (i % 10) * 0.95, z: i < 10 ? 10.6 : 11.4, v: 1.0 + (i % 5) * 0.1 });
  const sim = place(s, ws); let out = 0;
  run(sim, 300, sm => { for (const p of sm.active) if (p.state !== 'gone') sm.drawItems(p, (t, x, z) => { if (t === 0 && !((z >= 9.9 && x <= 12) || (x >= 9.9 && z <= 12))) out++; }); });
  assert.equal(out, 0); assert.ok(!sim.active.some(p => p.rimea != null && p.state !== 'gone'));
});
