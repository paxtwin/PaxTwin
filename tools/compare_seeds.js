#!/usr/bin/env node
// Compares two engine builds over many seeds of the sample day: missed flights, boarded, key waits and walking times.
// Use it after any change meant to alter behaviour (docs/SNAPSHOT.md, "Rules the code keeps").
//   node tools/compare_seeds.js old/engine.js new/engine.js [--seeds 20] [--jobs 3] [--detail people|groups]
// Each seed runs in its own process; the table shows the mean over seeds, the spread (sd) and the difference.
const { spawn } = require('child_process');
const path = require('path');

if (process.argv[2] === '--one') { // child: one day with one engine
  const [, , , eng, seed, detail] = process.argv;
  const S = require(path.resolve(eng)), s = S.defaultScenario(); s.params.seed = +seed; s.params.detail = detail;
  const sim = S.create(s, {}); while (!sim.finished()) sim.runUntil(sim.t + 600, 1e9);
  const R = sim.results(), st = R.stages || {}, w = k => (st[k] ? st[k].meanWait : null);
  const missed7 = (R.flights || []).filter(f => f.std <= '07:00').reduce((a, f) => a + (f.missed || 0), 0);
  const out = { missed: R.summary ? R.summary.missedFlight : R.missedFlight, missedBy7: missed7, boarded: R.summary ? R.summary.boarded : R.boarded,
    waitManual: w('manual'), waitSecurity: w('security'), waitBoard: w('board'), walkDep: R.walking && R.walking.departures && R.walking.departures.meanM,
    arrDoorToExit: R.arrivalsSummary ? R.arrivalsSummary.doorToExitMin.mean : (R.arrivals && R.arrivals.doorToExitMin ? R.arrivals.doorToExitMin.mean : null) };
  process.stdout.write(JSON.stringify(out));
  return;
}

const args = process.argv.slice(2), opt = { seeds: 20, jobs: 3, detail: 'people' }, eng = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === '--seeds') opt.seeds = +args[++i]; else if (a === '--jobs') opt.jobs = +args[++i]; else if (a === '--detail') opt.detail = args[++i]; else eng.push(a); }
if (eng.length !== 2) { console.error('usage: node tools/compare_seeds.js old/engine.js new/engine.js [--seeds 20] [--jobs 3] [--detail people|groups]'); process.exit(2); }

const jobs = []; for (let s = 1; s <= opt.seeds; s++) for (const e of [0, 1]) jobs.push({ s, e });
const res = [{}, {}];
let next = 0, running = 0;
const one = j => new Promise(ok => {
  const c = spawn(process.execPath, [__filename, '--one', eng[j.e], String(j.s), opt.detail]); let out = '', err = '';
  c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d);
  c.on('close', code => { try { res[j.e][j.s] = JSON.parse(out); } catch (e) { console.error(`seed ${j.s} engine ${j.e}: ${err || code}`); } ok(); });
});
const pump = () => new Promise(done => {
  const go = () => { if (next >= jobs.length && !running) return done(); while (running < opt.jobs && next < jobs.length) { running++; one(jobs[next++]).then(() => { running--; process.stderr.write('.'); go(); }); } };
  go();
});
pump().then(() => {
  process.stderr.write('\n');
  const keys = Object.keys(res[0][1] || res[1][1] || {});
  const stat = xs => { xs = xs.filter(x => x != null && isFinite(x)); const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / (n || 1); const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)); return { n, m, sd }; };
  const f = v => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)).padStart(8);
  console.log(`${opt.seeds} seeds, ${opt.detail}\n${'measure'.padEnd(16)}${'old'.padStart(8)}${'± sd'.padStart(8)}${'new'.padStart(8)}${'± sd'.padStart(8)}${'change'.padStart(9)}`);
  for (const k of keys) {
    const a = stat(Object.values(res[0]).map(r => r[k])), b = stat(Object.values(res[1]).map(r => r[k]));
    console.log(`${k.padEnd(16)}${f(a.m)}${f(a.sd)}${f(b.m)}${f(b.sd)}${(b.m - a.m >= 0 ? '+' : '') + (b.m - a.m).toFixed(2).padStart(8)}`);
  }
  console.log('per seed (old → new missed): ' + Object.keys(res[0]).map(s => `${s}:${res[0][s].missed}→${res[1][s] ? res[1][s].missed : '?'}`).join(' '));
});
