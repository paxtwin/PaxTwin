#!/usr/bin/env node
// RiMEA verification tests (Guideline for Microscopic Evacuation Analysis, RiMEA e.V.), the ones that apply to a
// walking model. Builds each test's layout, places walkers, measures, and writes docs/RIMEA.md and docs/rimea.json.
// node tools/rimea.js [--quick]   (quick: fewer people in the large tests)
const fs = require('fs'), path = require('path');
const { S, scenario, place, run } = require('./rimea_lib.js');
const quick = process.argv.includes('--quick');
const results = [];
const rec = (r) => { results.push(r); console.log(`${r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : 'N/A '} ${r.id} ${r.name}: ${r.result}`); };
const rng = (seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)(7);
const uni = (a, b) => a + (b - a) * rng();
// people spread over a rectangle on a staggered grid (no two closer than ~0.55 m)
const fill = (n, x0, z0, x1, z1, v0 = 0.8, v1 = 1.6) => { const out = [], cols = Math.max(1, Math.floor((x1 - x0) / 0.55)), rows = Math.ceil(n / cols), dz = (z1 - z0) / Math.max(1, rows); for (let i = 0; i < n; i++) { const c = i % cols, r = Math.floor(i / cols); out.push({ x: x0 + (c + 0.5 + (r % 2) * 0.25) * ((x1 - x0) / cols), z: z0 + (r + 0.5) * dz, v: uni(v0, v1) }); } return out; };
// people positions each second (every person of every party)
const positions = sim => { const pts = []; for (const p of sim.active) { if (p.state === 'gone' || p.rimea == null) continue; sim.drawItems(p, (t, x, z) => { if (t === 0) pts.push([x, z, p.lv]); }); } return pts; };
// highest people per m² in an area, over 1 × 1 m squares
const maxDensity = (pts, area) => { const c = {}; let m = 0; for (const [x, z] of pts) { if (x < area[0] || x > area[2] || z < area[1] || z > area[3]) continue; const k = Math.floor(x) + ',' + Math.floor(z); c[k] = (c[k] || 0) + 1; if (c[k] > m) m = c[k]; } return m; };

// Test 1: keeping the walking speed in a corridor (2 m × 40 m, one person at 1.33 m/s: 26–34 s)
{
  const s = scenario({ w: 44, d: 2, exits: [{ x: 43.6, z: 1, width: 2, rot: 90 }] });
  const sim = place(s, [{ x: 1.8, z: 1, v: 1.33 }]), p = sim.active[0], x0 = p.x; let t = null;
  run(sim, 200, sm => { if (t == null && p.x >= x0 + 40) t = sm.t - p.t0; });
  rec({ id: 'T1', name: 'Walking speed in a corridor', criterion: '40 m at 1.33 m/s in 26–34 s', result: `${t} s`, pass: t >= 26 && t <= 34 });
}
// Tests 2 and 3: keeping the walking speed on stairs, up (10.84–14.17 s) and down (7.22–9.44 s), 10 m along the slope
for (const [id, dir, lo, hi] of [['T2', 'up', 10.84, 14.17], ['T3', 'down', 7.22, 9.44]]) {
  const rise = 3, len = Math.sqrt(100 - rise * rise);
  const s = scenario({ w: 30, d: 10, levels: [{ id: 'L0', name: 'Ground', elev: 0 }, { id: 'L1', name: 'Upper', elev: rise }], exits: [{ x: dir === 'up' ? 25 : 2, z: 5, width: 2, rot: 90, level: dir === 'up' ? 'L1' : 'L0' }],
    connectors: [{ id: 'ST', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 15, z: 5, rot: 90, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
  const sim = place(s, [{ x: dir === 'up' ? 6 : 24, z: 5, v: 1.33, lv: dir === 'up' ? 'L0' : 'L1' }]), p = sim.active[0]; let d = null;
  run(sim, 300, () => { if (d == null && p.ride) d = p.ride.t1 - p.ride.t0; });
  rec({ id, name: `Walking speed on stairs, ${dir}`, criterion: `10 m along the stairs at 1.33 m/s in ${lo}–${hi} s`, result: d == null ? 'never reached the stairs' : `${d.toFixed(1)} s`, pass: d != null && d >= lo && d <= hi });
}
// Test 6: 20 people round a corner (2 m wide corridors, 10 m before and after): nobody passes through a wall
{
  // L-shaped corridor in a 12 × 12 hall: along the top (z 10–12), then down the right side (x 10–12)
  const s = scenario({ w: 12, d: 12, walls: [[[0, 10], [10, 10], [10, 0]]], exits: [{ x: 11, z: 0.2, width: 2, rot: 0 }] });
  const sim = place(s, fill(20, 0.3, 10.3, 9.7, 11.7, 1.0, 1.4)); let outside = 0, maxOut = 0;
  const inside = (x, z) => (z >= 10 - 0.1 && z <= 12 && x >= 0 && x <= 12) || (x >= 10 - 0.1 && x <= 12 && z >= 0 && z <= 12);
  const T = run(sim, 300, sm => { for (const [x, z] of positions(sm)) if (!inside(x, z)) { outside++; maxOut = Math.max(maxOut, Math.min(Math.abs(z - 10), Math.abs(x - 10))); } });
  const left = sim.active.filter(p => p.rimea != null && p.state !== 'gone').length;
  rec({ id: 'T6', name: 'Round a corner', criterion: '20 people turn the corner without passing through the walls', result: `${outside} positions inside a wall (largest overlap ${maxOut.toFixed(2)} m); all out after ${T} s${left ? ', ' + left + ' still inside' : ''}`, pass: outside === 0 && left === 0 });
}
// Test 7: walking speeds of the population against the guideline's table (Weidmann): adults 0.46–1.61 m/s
{
  const s = S.defaultScenario(); s.params.detail = 'groups'; const sim = S.create(s, {}); sim.runUntil(S.hm('09:00'), 1e9);
  const v = sim.done.concat(sim.active).filter(p => !p.escort && !p.greeter).map(p => p.speed); const lo = Math.min(...v), hi = Math.max(...v), mean = v.reduce((a, b) => a + b, 0) / v.length;
  rec({ id: 'T7', name: 'Walking speeds of the population', criterion: 'speeds within the guideline table: 0.46 (reduced mobility) to 1.61 m/s', result: `${v.length} parties: ${lo.toFixed(2)}–${hi.toFixed(2)} m/s, mean ${mean.toFixed(2)}`, pass: lo >= 0.46 - 1e-9 && hi <= 1.61 + 1e-9 });
}
// Test 9: a crowd leaves a large room by four exits, then by two: the time with four is 0.4–0.6 of the time with two
{
  const n = quick ? 400 : 1000, W = 30, D = 20, ex = [{ x: 5, z: 0.2, width: 1, rot: 0 }, { x: 25, z: 0.2, width: 1, rot: 0 }, { x: 5, z: 19.8, width: 1, rot: 180 }, { x: 25, z: 19.8, width: 1, rot: 180 }];
  const t = [];
  for (const exits of [ex, ex.slice(0, 2)]) { const s = scenario({ w: W, d: D, exits }); const sim = place(s, fill(n, 1, 1, W - 1, D - 1)); t.push(run(sim, 3000)); }
  const ratio = t[0] / t[1], flow = n / (t[0] * 4); // people per second per metre of door
  rec({ id: 'T9', name: 'Leaving a large room (four exits, then two)', criterion: 'time with four exits ÷ time with two between 0.4 and 0.6; and (our check) no more than 2 people per second per metre of door', result: `${n} people: ${t[0]} s with four exits, ${t[1]} s with two, ratio ${ratio.toFixed(2)}; ${flow.toFixed(1)} people/s per metre of door`, pass: ratio >= 0.4 && ratio <= 0.6 && flow <= 2 });
}
// Test 11: choice of exit: people start near exit 1; exit 2 is further away. More use exit 1, but at least 20 % exit 2
{
  const n = quick ? 400 : 1000, W = 30, D = 20; const s = scenario({ w: W, d: D, exits: [{ x: 0.2, z: 10, width: 1, rot: 90 }, { x: 29.8, z: 10, width: 1, rot: 270 }] });
  const sim = place(s, fill(n, 1, 1, 12, D - 1)); const via = [0, 0];
  run(sim, 4000, sm => { for (const p of sm.active) if (p.rimea != null && p.state === 'gone' && !p.counted) { p.counted = true; via[p.x < W / 2 ? 0 : 1]++; } });
  for (const p of sim.done) if (p.rimea != null && !p.counted) { p.counted = true; via[p.x < W / 2 ? 0 : 1]++; }
  const sh = via[1] / Math.max(1, via[0] + via[1]);
  rec({ id: 'T11', name: 'Choice of exit', criterion: 'exit 1 used more than exit 2, and exit 2 by at least 20 %', result: `exit 1: ${via[0]}, exit 2: ${via[1]} (${Math.round(sh * 100)} %)`, pass: via[0] > via[1] && sh >= 0.2 });
}
// Test 12: a bottleneck: 150 people go from room 1 through a narrow corridor into room 2 and out: crowding only in room 1
{
  // room 1: x 0–10, corridor x 10–12 (1 m wide), room 2: x 12–22; all 10 m deep
  const s = scenario({ w: 22, d: 10, walls: [[[10, 0], [10, 4.5], [12, 4.5], [12, 0]], [[10, 10], [10, 5.5], [12, 5.5], [12, 10]]], exits: [{ x: 21.8, z: 5, width: 1, rot: 270 }] });
  const sim = place(s, fill(150, 0.5, 0.5, 4.5, 9.5)); let d1 = 0, d2 = 0;
  run(sim, 1000, sm => { const pts = positions(sm); d1 = Math.max(d1, maxDensity(pts, [0, 0, 10, 10])); d2 = Math.max(d2, maxDensity(pts, [12.6, 0, 22, 10])); });
  rec({ id: 'T12', name: 'Effect of a bottleneck', criterion: 'crowding before the bottleneck (room 1), not after it (room 2); and (our check) never more than 6.25 people/m², where real crowds stop', result: `highest density: room 1 ${d1} people/m², room 2 ${d2} people/m²`, pass: d1 > d2 && d2 <= 2 && d1 <= 6.25 });
}
// Test 13: a jam before stairs: 150 people walk from a room along a corridor to stairs going up: more than 3 people/m²
{
  const rise = 3, len = Math.sqrt(100 - rise * rise);
  const s = scenario({ w: 40, d: 10, levels: [{ id: 'L0', name: 'Ground', elev: 0 }, { id: 'L1', name: 'Upper', elev: rise }], walls: [[[10, 0], [10, 4], [24, 4]], [[10, 10], [10, 6], [24, 6]]], exits: [{ x: 38, z: 5, width: 2, rot: 270, level: 'L1' }],
    connectors: [{ id: 'ST', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 24 + len / 2 + 0.7, z: 5, rot: 270, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
  const sim = place(s, fill(150, 0.5, 0.5, 9, 9.5)); let dr = 0, ds = 0;
  run(sim, 1500, sm => { const pts = positions(sm).filter(p => p[2] === 'L0'); dr = Math.max(dr, maxDensity(pts, [8, 3, 11, 7])); ds = Math.max(ds, maxDensity(pts, [20, 3.5, 25, 6.5])); });
  rec({ id: 'T13', name: 'Jam in front of stairs', criterion: 'more than 3 people/m² at the room exit and in front of the stairs; and (our check) never more than 6.25', result: `highest density: room exit ${dr}, in front of the stairs ${ds} people/m²`, pass: dr > 3 && ds > 3 && dr <= 6.25 && ds <= 6.25 });
}
// not run, with the reason
for (const [id, name, why] of [
  ['T4', 'Fundamental diagram', 'needs a ring corridor where people walk round for ever; the simulator has no such endless corridor yet'],
  ['T5', 'Reaction times', 'evacuation alarms and reaction times are not part of the model (passengers react to boarding calls instead)'],
  ['T8', 'Parameter analysis', 'a sensitivity study rather than a pass/fail test; repeat runs give the spread of results'],
  ['T10', 'Assigned exit routes', 'people go to the nearest exit; assigning each person an exit is not part of the model'],
  ['T14', 'Route choice over two floors', 'not built yet'],
  ['T15', 'A large crowd round a corner', 'not built yet']]) rec({ id, name, criterion: '', result: 'not run: ' + why, pass: null });

results.sort((a, b) => parseInt(a.id.slice(1)) - parseInt(b.id.slice(1)));
const ver = require('../package.json').version, when = new Date().toISOString().slice(0, 10);
const md = `# RiMEA verification tests\n\nVersion ${ver}, ${when}${quick ? ' (quick run: 400 people instead of 1000 in tests 9 and 11)' : ''}. Run with \`npm run rimea\`.\n\nRiMEA (Richtlinie für Mikroskopische Entfluchtungsanalysen, *Guideline for Microscopic Evacuation Analysis*, RiMEA e.V.) lists standard tests that a pedestrian simulator should pass. These are the ones that apply to this simulator's walking model, built as described in the guideline and its published test reports; where the guideline leaves a size open the layout used is stated in \`tools/rimea.js\`. They check the walking model, not the airport processes (check-in, security, boarding), which are calibrated against measured data instead.\n\n| Test | What | Pass if | Result | |\n|---|---|---|---|---|\n` +
  results.map(r => `| ${r.id} | ${r.name} | ${r.criterion || '–'} | ${r.result} | ${r.pass === true ? '✅ pass' : r.pass === false ? '❌ fail' : '– not run'} |`).join('\n') +
  `\n\nPassed ${results.filter(r => r.pass === true).length} of ${results.filter(r => r.pass !== null).length} tests run; ${results.filter(r => r.pass === null).length} not run.\n`;
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'RIMEA.md'), md);
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'rimea.json'), JSON.stringify({ version: ver, date: when, quick, results }, null, 1));
console.log('\nwritten docs/RIMEA.md');
