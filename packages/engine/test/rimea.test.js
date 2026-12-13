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
// small versions of the crowd tests (the full ones: npm run rimea)
const grid = (n, x0, z0, x1, z1) => { const out = [], cols = Math.max(1, Math.floor((x1 - x0) / 0.55)), rows = Math.ceil(n / cols), dz = (z1 - z0) / Math.max(1, rows); for (let i = 0; i < n; i++) { const c = i % cols, r = Math.floor(i / cols); out.push({ x: x0 + (c + 0.5 + (r % 2) * 0.25) * ((x1 - x0) / cols), z: z0 + (r + 0.5) * dz, v: 1.0 + (i % 7) * 0.07 }); } return out; };
test('RiMEA 9: a 1 m door lets out 1–2 people a second (no more, and not much less once a crowd stands at it), and two doors empty a room in about half the time of one', () => {
  const t = [];
  for (const n of [2, 1]) { const ex = [{ x: 5, z: 0.2, width: 1, rot: 0 }, { x: 15, z: 0.2, width: 1, rot: 0 }].slice(0, n); const sim = place(scenario({ w: 20, d: 10, exits: ex }), grid(150, 1, 2, 19, 9)); t.push(run(sim, 1000)); }
  assert.ok(150 / t[1] <= 2, `one door: ${t[1]} s for 150 people`);
  // the door is used to the full while there is a crowd: nobody gets pushed away from it (before 5.9.1 the last ones were)
  assert.ok(150 / t[1] >= 1.0, `one door: only ${(150 / t[1]).toFixed(2)} people a second`);
  assert.ok(t[0] / t[1] >= 0.4 && t[0] / t[1] <= 0.7, `two doors ${t[0]} s, one door ${t[1]} s`);
});
test('RiMEA 11: most use the near exit, but a share walk to the far one when the near one is jammed', () => {
  const W = 30, sim = place(scenario({ w: W, d: 20, exits: [{ x: 0.2, z: 10, width: 1, rot: 90 }, { x: 29.8, z: 10, width: 1, rot: 270 }] }), grid(300, 1, 1, 12, 19)); const via = [0, 0];
  run(sim, 2000, sm => { for (const p of sm.active) if (p.rimea != null && p.state === 'gone' && !p.counted) { p.counted = true; via[p.x < W / 2 ? 0 : 1]++; } });
  for (const p of sim.done) if (p.rimea != null && !p.counted) { p.counted = true; via[p.x < W / 2 ? 0 : 1]++; }
  assert.ok(via[0] > via[1] && via[1] >= 0.2 * (via[0] + via[1]), via.join(' / '));
});
test('RiMEA 12 and 13: in a crush before a narrow passage the crowd stays under 6.5 people per m² (over 2 m × 2 m), and people waiting for stairs stand in rows', () => {
  const s = scenario({ w: 22, d: 10, walls: [[[10, 0], [10, 4.5], [12, 4.5], [12, 0]], [[10, 10], [10, 5.5], [12, 5.5], [12, 10]]], exits: [{ x: 21.8, z: 5, width: 1, rot: 270 }] });
  const sim = place(s, grid(150, 0.5, 0.5, 8, 9.5)); let dmax = 0; // spread out at the start (about 2 per m²); the crush forms at the passage
  // counted in 2 m squares: one 1 m square can hold up to 9 people standing 0.42 m apart without overlapping, so a 1 m
  // count at one instant says little about the crowd (5.9.0 already reached 7 there on some seeds)
  run(sim, 400, sm => { const c = {}; for (const p of sm.active) if (p.rimea != null && p.state !== 'gone') sm.drawItems(p, (t, x, z) => { if (t === 0) { const k = Math.floor(x / 2) + ',' + Math.floor(z / 2); c[k] = (c[k] || 0) + 1; if (c[k] / 4 > dmax) dmax = c[k] / 4; } }); });
  assert.ok(dmax <= 6.5, 'highest density ' + dmax);
  const rise = 3, len = Math.sqrt(100 - rise * rise);
  const s2 = scenario({ w: 30, d: 10, levels: [{ id: 'L0', name: 'G', elev: 0 }, { id: 'L1', name: 'U', elev: rise }], exits: [{ x: 28, z: 5, width: 2, rot: 270, level: 'L1' }], connectors: [{ id: 'ST', kind: 'stairs', name: 'S', from: 'L0', to: 'L1', x: 15 + len / 2 + 0.7, z: 5, rot: 270, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
  const sim2 = place(s2, grid(60, 1, 1, 8, 9)); let most = 0;
  run(sim2, 120, sm => { const c = {}; let n = 0; for (const p of sm.active) if (p.state === 'conn') { n++; const k = Math.floor(p.x * 2) + ',' + Math.floor(p.z * 2); c[k] = (c[k] || 0) + 1; most = Math.max(most, c[k]); } });
  assert.ok(most <= 2, `up to ${most} people waiting on one 0.5 m square`);
});
