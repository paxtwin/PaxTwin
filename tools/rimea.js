#!/usr/bin/env node
// RiMEA verification tests (Guideline for Microscopic Evacuation Analysis, RiMEA e.V.), the ones that apply to a
// walking model. Builds each test's layout, places walkers, measures, and writes docs/RIMEA.md and docs/rimea.json.
// node tools/rimea.js [--quick] [--only T9,T11]   (quick: fewer people in the large tests; only: run just these and
// print them, without writing docs/RIMEA.md)
const fs = require('fs'), path = require('path');
const { S, scenario, place, run } = require('./rimea_lib.js');
const quick = process.argv.includes('--quick');
const oi = process.argv.indexOf('--only'), only = oi > 0 ? process.argv[oi + 1].split(',') : null;
const want = id => !only || only.includes(id);
const results = [];
const rec = (r) => { results.push(r); console.log(`${r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : 'N/A '} ${r.id} ${r.name}: ${r.result}`); };
// one random stream, started afresh for each test so a test gives the same result whichever others run with it
let seed = 7; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const reseed = id => { seed = 7 + parseInt(id.slice(1)) * 1000; };
const uni = (a, b) => a + (b - a) * rng();
// people spread over a rectangle on a staggered grid (no two closer than ~0.55 m)
const fill = (n, x0, z0, x1, z1, v0 = 0.8, v1 = 1.6) => { const out = [], cols = Math.max(1, Math.floor((x1 - x0) / 0.55)), rows = Math.ceil(n / cols), dz = (z1 - z0) / Math.max(1, rows); for (let i = 0; i < n; i++) { const c = i % cols, r = Math.floor(i / cols); out.push({ x: x0 + (c + 0.5 + (r % 2) * 0.25) * ((x1 - x0) / cols), z: z0 + (r + 0.5) * dz, v: uni(v0, v1) }); } return out; };
// people positions each second (every person of every party)
const positions = sim => { const pts = []; for (const p of sim.active) { if (p.state === 'gone' || p.rimea == null) continue; sim.drawItems(p, (t, x, z) => { if (t === 0) pts.push([x, z, p.lv]); }); } return pts; };
// highest people per m² in an area, over 1 × 1 m squares
// most people per m² in any square of cs metres (1 m: at a glance; 2 m: a crowd's density, since one 1 m square can
// hold up to 9 people standing 0.42 m apart without anyone overlapping)
const maxDensity = (pts, area, cs = 1) => { const c = {}; let m = 0; for (const [x, z] of pts) { if (x < area[0] || x > area[2] || z < area[1] || z > area[3]) continue; const k = Math.floor(x / cs) + ',' + Math.floor(z / cs); c[k] = (c[k] || 0) + 1; if (c[k] > m) m = c[k]; } return m / (cs * cs); };

// Test 1: keeping the walking speed in a corridor (2 m × 40 m, one person at 1.33 m/s: 26–34 s)
if (want('T1')) { reseed('T1');
  const s = scenario({ w: 44, d: 2, exits: [{ x: 43.6, z: 1, width: 2, rot: 90 }] });
  const sim = place(s, [{ x: 1.8, z: 1, v: 1.33 }]), p = sim.active[0], x0 = p.x; let t = null;
  run(sim, 200, sm => { if (t == null && p.x >= x0 + 40) t = sm.t - p.t0; });
  rec({ id: 'T1', name: 'Walking speed in a corridor', criterion: '40 m at 1.33 m/s in 26–34 s', result: `${t} s`, pass: t >= 26 && t <= 34 });
}
// Tests 2 and 3: keeping the walking speed on stairs, up (10.84–14.17 s) and down (7.22–9.44 s), 10 m along the slope
for (const [id, dir, lo, hi] of [['T2', 'up', 10.84, 14.17], ['T3', 'down', 7.22, 9.44]].filter(t => want(t[0]))) {
  const rise = 3, len = Math.sqrt(100 - rise * rise);
  const s = scenario({ w: 30, d: 10, levels: [{ id: 'L0', name: 'Ground', elev: 0 }, { id: 'L1', name: 'Upper', elev: rise }], exits: [{ x: dir === 'up' ? 25 : 2, z: 5, width: 2, rot: 90, level: dir === 'up' ? 'L1' : 'L0' }],
    connectors: [{ id: 'ST', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 15, z: 5, rot: 90, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
  const sim = place(s, [{ x: dir === 'up' ? 6 : 24, z: 5, v: 1.33, lv: dir === 'up' ? 'L0' : 'L1' }]), p = sim.active[0]; let d = null;
  run(sim, 300, () => { if (d == null && p.ride) d = p.ride.t1 - p.ride.t0; });
  rec({ id, name: `Walking speed on stairs, ${dir}`, criterion: `10 m along the stairs at 1.33 m/s in ${lo}–${hi} s`, result: d == null ? 'never reached the stairs' : `${d.toFixed(1)} s`, pass: d != null && d >= lo && d <= hi });
}
// Test 4: the fundamental diagram: walking speed at 0.5–5 people per m² in a corridor that has no end (whoever
// reaches the end comes back in at the start); speed and density are both measured in the middle 10 m. The corridor
// is not even (people coming back in bunch up at the start, and the last metres thin out because nobody is seen
// ahead across the wrap), so the speed is compared with Weidmann's at the density measured there, not the one set.
if (want('T4')) { reseed('T4');
  const W = 4, L = 40, X0 = 2, weid = r => 1.34 * (1 - Math.exp(-1.913 * (1 / r - 1 / 5.4)));
  const rows = [], dens = quick ? [0.5, 1, 2, 3] : [0.5, 1, 2, 3, 4, 5];
  for (const rho of dens) {
    const n = Math.round(rho * W * L), ws = [], cols = Math.max(1, Math.round(Math.sqrt(n * L / W))), nr = Math.ceil(n / cols);
    for (let i = 0; i < n; i++) { const c = i % cols, r = Math.floor(i / cols); ws.push({ x: X0 + (c + 0.5) * L / cols, z: 0.25 + (r + 0.5) * (W - 0.5) / nr + (rng() - 0.5) * 0.05, v: uni(1.2, 1.45) }); }
    const sim = place(scenario({ w: X0 + L + 4, d: W, exits: [{ x: X0 + L + 3.8, z: W / 2, width: W, rot: 270 }] }), ws);
    const t0 = sim.t, prev = new Map(); let dist = 0, time = 0, dsum = 0, dn = 0;
    for (let s = 1; s <= 90; s++) {
      sim.runUntil(t0 + s, 1e9);
      if (s > 30) { let c = 0; for (const p of sim.active) if (p.rimea != null && p.state !== 'gone' && p.x > 17 && p.x < 27) c += p.size; dsum += c / (10 * W); dn++; }
      for (const p of sim.active) {
        if (p.rimea == null || p.state === 'gone') continue;
        if (p.x > X0 + L) { p.x -= L; if (p.body) for (const b of p.body) if (b) b.x -= L; p.path = null; p.rescue = null; prev.delete(p); continue; }
        const o = prev.get(p); if (s > 30 && o != null && p.x > 17 && p.x < 27) { dist += p.x - o; time++; }
        prev.set(p, p.x);
      }
    }
    const m = dsum / dn; rows.push({ rho, measured: +m.toFixed(2), v: dist / time, w: weid(m) });
  }
  const byM = rows.slice().sort((a, b) => a.measured - b.measured);
  const falls = byM.every((r, i) => i === 0 || r.v <= byM[i - 1].v + 0.03), near = rows.filter(r => r.measured <= 4).every(r => Math.abs(r.v - r.w) <= 0.2);
  rec({ id: 'T4', name: 'Fundamental diagram', criterion: 'speed falls as the crowd gets denser; and (our check) within 0.2 m/s of Weidmann\'s curve at the density measured, up to 4 people/m²', result: rows.map(r => `set ${r.rho}/m², measured ${r.measured.toFixed(1)}/m²: ${r.v.toFixed(2)} m/s (Weidmann ${r.w.toFixed(2)})`).join('; '), pass: falls && near, data: rows });
}
// Test 6: 20 people round a corner (2 m wide corridors, 10 m before and after): nobody passes through a wall
if (want('T6')) { reseed('T6');
  // L-shaped corridor in a 12 × 12 hall: along the top (z 10–12), then down the right side (x 10–12)
  const s = scenario({ w: 12, d: 12, walls: [[[0, 10], [10, 10], [10, 0]]], exits: [{ x: 11, z: 0.2, width: 2, rot: 0 }] });
  const sim = place(s, fill(20, 0.3, 10.3, 9.7, 11.7, 1.0, 1.4)); let outside = 0, maxOut = 0;
  const inside = (x, z) => (z >= 10 - 0.1 && z <= 12 && x >= 0 && x <= 12) || (x >= 10 - 0.1 && x <= 12 && z >= 0 && z <= 12);
  const T = run(sim, 300, sm => { for (const [x, z] of positions(sm)) if (!inside(x, z)) { outside++; maxOut = Math.max(maxOut, Math.min(Math.abs(z - 10), Math.abs(x - 10))); } });
  const left = sim.active.filter(p => p.rimea != null && p.state !== 'gone').length;
  rec({ id: 'T6', name: 'Round a corner', criterion: '20 people turn the corner without passing through the walls', result: `${outside} positions inside a wall (largest overlap ${maxOut.toFixed(2)} m); all out after ${T} s${left ? ', ' + left + ' still inside' : ''}`, pass: outside === 0 && left === 0 });
}
// Test 7: walking speeds of the population against the guideline's table (Weidmann): adults 0.46–1.61 m/s
if (want('T7')) { reseed('T7');
  const s = S.defaultScenario(); s.params.detail = 'groups'; const sim = S.create(s, {}); sim.runUntil(S.hm('09:00'), 1e9);
  const v = sim.done.concat(sim.active).filter(p => !p.escort && !p.greeter).map(p => p.speed); const lo = Math.min(...v), hi = Math.max(...v), mean = v.reduce((a, b) => a + b, 0) / v.length;
  rec({ id: 'T7', name: 'Walking speeds of the population', criterion: 'speeds within the guideline table: 0.46 (reduced mobility) to 1.61 m/s', result: `${v.length} parties: ${lo.toFixed(2)}–${hi.toFixed(2)} m/s, mean ${mean.toFixed(2)}`, pass: lo >= 0.46 - 1e-9 && hi <= 1.61 + 1e-9 });
}
// Test 9: a crowd leaves a large room by four exits, then by two: the time with four is 0.4–0.6 of the time with two
if (want('T9')) { reseed('T9');
  const n = quick ? 400 : 1000, W = 30, D = 20, ex = [{ x: 5, z: 0.2, width: 1, rot: 0 }, { x: 25, z: 0.2, width: 1, rot: 0 }, { x: 5, z: 19.8, width: 1, rot: 180 }, { x: 25, z: 19.8, width: 1, rot: 180 }];
  const t = [];
  for (const exits of [ex, ex.slice(0, 2)]) { const s = scenario({ w: W, d: D, exits }); const sim = place(s, fill(n, 1, 1, W - 1, D - 1)); t.push(run(sim, 3000)); }
  const ratio = t[0] / t[1], flow = n / (t[0] * 4); // people per second per metre of door
  rec({ id: 'T9', name: 'Leaving a large room (four exits, then two)', criterion: 'time with four exits ÷ time with two between 0.4 and 0.6; and (our check) no more than 2 people per second per metre of door', result: `${n} people: ${t[0]} s with four exits, ${t[1]} s with two, ratio ${ratio.toFixed(2)}; ${flow.toFixed(1)} people/s per metre of door`, pass: ratio >= 0.4 && ratio <= 0.6 && flow <= 2 });
}
// Test 11: choice of exit: people start near exit 1; exit 2 is further away. More use exit 1, but at least 20 % exit 2
if (want('T11')) { reseed('T11');
  const n = quick ? 400 : 1000, W = 30, D = 20; const s = scenario({ w: W, d: D, exits: [{ x: 0.2, z: 10, width: 1, rot: 90 }, { x: 29.8, z: 10, width: 1, rot: 270 }] });
  const sim = place(s, fill(n, 1, 1, 12, D - 1)); const via = [0, 0];
  run(sim, 4000, sm => { for (const p of sm.active) if (p.rimea != null && p.state === 'gone' && !p.counted) { p.counted = true; via[p.x < W / 2 ? 0 : 1]++; } });
  for (const p of sim.done) if (p.rimea != null && !p.counted) { p.counted = true; via[p.x < W / 2 ? 0 : 1]++; }
  const sh = via[1] / Math.max(1, via[0] + via[1]);
  rec({ id: 'T11', name: 'Choice of exit', criterion: 'exit 1 used more than exit 2, and exit 2 by at least 20 %', result: `exit 1: ${via[0]}, exit 2: ${via[1]} (${Math.round(sh * 100)} %)`, pass: via[0] > via[1] && sh >= 0.2 });
}
// Test 12: a bottleneck: 150 people go from room 1 through a narrow corridor into room 2 and out: crowding only in room 1
if (want('T12')) { reseed('T12');
  // room 1: x 0–10, corridor x 10–12 (1 m wide), room 2: x 12–22; all 10 m deep. The 150 start spread over room 1, not
  // packed at its far end (that put up to 7 on one square metre before anyone moved)
  const s = scenario({ w: 22, d: 10, walls: [[[10, 0], [10, 4.5], [12, 4.5], [12, 0]], [[10, 10], [10, 5.5], [12, 5.5], [12, 10]]], exits: [{ x: 21.8, z: 5, width: 1, rot: 270 }] });
  const sim = place(s, fill(150, 0.5, 0.5, 8, 9.5)); let d1 = 0, d2 = 0; // spread over room 1 (about 2 per m²)
  let c1 = 0; run(sim, 1000, sm => { const pts = positions(sm); d1 = Math.max(d1, maxDensity(pts, [0, 0, 10, 10])); c1 = Math.max(c1, maxDensity(pts, [0, 0, 10, 10], 2)); d2 = Math.max(d2, maxDensity(pts, [12.6, 0, 22, 10])); });
  rec({ id: 'T12', name: 'Effect of a bottleneck', criterion: 'crowding before the bottleneck (room 1), not after it (room 2); and (our check) a crowd never denser than 6.5 people/m² over 2 m × 2 m, the most people fit standing 0.42 m apart', result: `highest density: room 1 ${d1} people/m² in a 1 m square, ${c1.toFixed(1)} over 2 m; room 2 ${d2} people/m²`, pass: d1 > d2 && d2 <= 2 && c1 <= 6.5 });
}
// Test 13: a jam before stairs: 150 people walk from a room along a corridor to stairs going up: more than 3 people/m²
if (want('T13')) { reseed('T13');
  const rise = 3, len = Math.sqrt(100 - rise * rise);
  const s = scenario({ w: 40, d: 10, levels: [{ id: 'L0', name: 'Ground', elev: 0 }, { id: 'L1', name: 'Upper', elev: rise }], walls: [[[10, 0], [10, 4], [24, 4]], [[10, 10], [10, 6], [24, 6]]], exits: [{ x: 38, z: 5, width: 2, rot: 270, level: 'L1' }],
    connectors: [{ id: 'ST', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 24 + len / 2 + 0.7, z: 5, rot: 270, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
  const sim = place(s, fill(150, 0.5, 0.5, 9, 9.5)); let dr = 0, ds = 0;
  let cr = 0, cs2 = 0; run(sim, 1500, sm => { const pts = positions(sm).filter(p => p[2] === 'L0'); dr = Math.max(dr, maxDensity(pts, [8, 3, 11, 7])); ds = Math.max(ds, maxDensity(pts, [20, 3.5, 25, 6.5])); cr = Math.max(cr, maxDensity(pts, [8, 3, 11, 7], 2)); cs2 = Math.max(cs2, maxDensity(pts, [20, 3.5, 25, 6.5], 2)); });
  rec({ id: 'T13', name: 'Jam in front of stairs', criterion: 'more than 3 people/m² at the room exit and in front of the stairs; and (our check) a crowd never denser than 6.5 people/m² over 2 m × 2 m', result: `highest density in a 1 m square: room exit ${dr}, in front of the stairs ${ds} people/m²; over 2 m: ${cr.toFixed(1)} and ${cs2.toFixed(1)}`, pass: dr > 3 && ds > 3 && cr <= 6.5 && cs2 <= 6.5 });
}
// Test 14: route choice over two floors. The person starts on the upper floor and its exit is on the same floor
// behind a long wall; the way round the wall is long, the way down the stairs, across and up again is shorter but
// has two flights of stairs. The guideline asks only that the route taken is written down.
if (want('T14')) { reseed('T14');
  const rise = 3, len = Math.sqrt(100 - rise * rise);
  const s = scenario({ w: 40, d: 30, levels: [{ id: 'L0', name: 'Ground', elev: 0 }, { id: 'L1', name: 'Upper', elev: rise }],
    walls: [{ level: 'L1', points: [[20, 0], [20, 26]] }], exits: [{ x: 38, z: 2, width: 2, rot: 270, level: 'L1' }],
    connectors: [{ id: 'SA', kind: 'stairs', name: 'Stairs A', from: 'L0', to: 'L1', x: 12, z: 6, rot: 0, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 },
      { id: 'SB', kind: 'stairs', name: 'Stairs B', from: 'L0', to: 'L1', x: 28, z: 6, rot: 0, w: 2, len, dir: 'both', speed: 0.45, headway: 0.5, capacity: 1, cycle: 0 }] });
  const sim = place(s, [{ x: 4, z: 2, v: 1.33, lv: 'L1' }]), p = sim.active[0]; let viaStairs = false, maxZ = 0;
  const T = run(sim, 600, () => { if (p.lv === 'L0' || p.state === 'ride') viaStairs = true; if (p.lv === 'L1') maxZ = Math.max(maxZ, p.z); });
  const route = viaStairs ? 'down the stairs, across the ground floor and up again' : maxZ > 25 ? 'round the end of the wall on the upper floor' : 'unclear';
  rec({ id: 'T14', name: 'Route choice over two floors', criterion: 'the route taken is written down (the guideline asks for no particular route); and (our check) the person gets out', result: `took ${T} s, ${route}. The model takes the quickest way by its flow fields; on the floor of the exit it does not consider leaving the floor and coming back`, pass: p.state === 'gone' || T < 600 });
}
// Test 15: a large crowd round a corner: 300 people walk from a room into a 3 m wide corridor that turns 90°.
// Nobody passes through a wall, everyone gets out, and (our check) never more than 6.25 people/m²
if (want('T15')) { reseed('T15');
  const n = quick ? 150 : 300;
  // room x 0–14, z 0–14; corridor along the top from x 14 to 24 (z 11–14), then down the right (x 21–24) to an exit at the bottom
  const s = scenario({ w: 24, d: 14, walls: [[[14, 0], [14, 11], [21, 11], [21, 0]]], exits: [{ x: 22.5, z: 0.2, width: 3, rot: 0 }] });
  const sim = place(s, fill(n, 0.5, 0.5, 13.5, 13.5, 0.9, 1.5)); let inWall = 0, dmax = 0;
  const T = run(sim, 2000, sm => { const pts = positions(sm); for (const [x, z] of pts) if (x > 14.1 && x < 20.9 && z < 10.9) inWall++; dmax = Math.max(dmax, maxDensity(pts, [0, 0, 24, 14])); });
  const left = sim.active.filter(p => p.rimea != null && p.state !== 'gone').length;
  rec({ id: 'T15', name: 'A large crowd round a corner', criterion: `${n} people turn the corner without passing through the walls and all get out; and (our check) never more than 6.25 people/m²`, result: `${inWall} positions inside a wall; ${left ? left + ' still inside after ' + T + ' s' : 'all out after ' + T + ' s'}; highest density ${dmax} people/m²`, pass: inWall === 0 && left === 0 && dmax <= 6.25 });
}
// not run, with the reason
for (const [id, name, why] of [
  ['T5', 'Reaction times', 'evacuation alarms and reaction times are not part of the model (passengers react to boarding calls instead)'],
  ['T8', 'Parameter analysis', 'a sensitivity study rather than a pass/fail test; repeat runs give the spread of results'],
  ['T10', 'Assigned exit routes', 'people choose their own exit (the nearest, or a quicker one when theirs is jammed); assigning each person an exit is not part of the model'],
]) if (want(id)) rec({ id, name, criterion: '', result: 'not run: ' + why, pass: null });

results.sort((a, b) => parseInt(a.id.slice(1)) - parseInt(b.id.slice(1)));
if (only) process.exit(results.every(r => r.pass !== false) ? 0 : 1);
const ver = require('../package.json').version, when = new Date().toISOString().slice(0, 10);
// the source the walking model came from: the commit, and whether the engine had changes not yet committed
const git = a => { try { return require('child_process').execFileSync('git', a, { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).trim(); } catch (e) { return ''; } };
const commit = git(['rev-parse', '--short', 'HEAD']) || 'unknown', dirty = !!git(['status', '--porcelain', '--', 'packages/engine/src']);
const source = `commit ${commit}${dirty ? ' with engine changes not yet committed' : ''}`;
const md = `# RiMEA verification tests\n\nVersion ${ver}, ${source}, ${when}${quick ? ' (quick run: 400 people instead of 1000 in tests 9 and 11)' : ''}. Run with \`npm run rimea\`.\n\nRiMEA (Richtlinie für Mikroskopische Entfluchtungsanalysen, *Guideline for Microscopic Evacuation Analysis*, RiMEA e.V.) lists standard tests that a pedestrian simulator should pass. These are the ones that apply to this simulator's walking model, built as described in the guideline and its published test reports; where the guideline leaves a size open the layout used is stated in \`tools/rimea.js\`. They check the walking model, not the airport processes (check-in, security, boarding), which are calibrated against measured data instead.\n\n| Test | What | Pass if | Result | |\n|---|---|---|---|---|\n` +
  results.map(r => `| ${r.id} | ${r.name} | ${r.criterion || '–'} | ${r.result} | ${r.pass === true ? '✅ pass' : r.pass === false ? '❌ fail' : '– not run'} |`).join('\n') +
  `\n\nPassed ${results.filter(r => r.pass === true).length} of ${results.filter(r => r.pass !== null).length} tests run; ${results.filter(r => r.pass === null).length} not run.\n`;
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'RIMEA.md'), md);
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'rimea.json'), JSON.stringify({ version: ver, commit, engineChanged: dirty, date: when, quick, results }, null, 1));
console.log('\nwritten docs/RIMEA.md');
