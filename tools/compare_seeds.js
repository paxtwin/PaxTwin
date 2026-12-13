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
  out.seed = +seed; process.stdout.write(JSON.stringify(out, (k, v) => v === undefined ? null : v)); // a measure the run lacks is null, not left out
  return;
}

const args = process.argv.slice(2), opt = { seeds: 20, jobs: 3, detail: 'people' }, eng = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === '--seeds') opt.seeds = +args[++i]; else if (a === '--jobs') opt.jobs = +args[++i]; else if (a === '--detail') opt.detail = args[++i]; else eng.push(a); }
if (eng.length !== 2) { console.error('usage: node tools/compare_seeds.js old/engine.js new/engine.js [--seeds 20] [--jobs 3] [--detail people|groups]'); process.exit(2); }

const jobs = []; for (let s = 1; s <= opt.seeds; s++) for (const e of [0, 1]) jobs.push({ s, e });
const res = [{}, {}], failed = [];
// the measures compared; every seed must give a result with at least missed and boarded, or the comparison stops with
// an error (a missing seed would bias the means unseen). A measure a layout lacks (no manual check-in, say) is null.
const REQUIRED = ['missed', 'missedBy7', 'boarded', 'waitManual', 'waitSecurity', 'waitBoard', 'walkDep', 'arrDoorToExit'];
let next = 0, running = 0;
const one = j => new Promise(ok => {
  const c = spawn(process.execPath, [__filename, '--one', eng[j.e], String(j.s), opt.detail]); let out = '', err = '';
  c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d);
  c.on('close', code => {
    let r = null; try { r = JSON.parse(out); } catch (e) { }
    const bad = code !== 0 ? `exit code ${code}` : !r || typeof r !== 'object' ? 'no result' : r.seed !== j.s ? `result is for seed ${r.seed}` : ['missed', 'boarded'].filter(k => !Number.isFinite(r[k])).map(k => 'no ' + k).join(', ');
    if (bad) failed.push(`seed ${j.s}, ${j.e ? 'new' : 'old'} engine: ${bad}${err ? ' · ' + (err.split('\n').find(l => /^\w*Error\b/.test(l)) || err.trim().split('\n').pop()) : ''}`); else res[j.e][j.s] = r;
    ok();
  });
});
const pump = () => new Promise(done => {
  const go = () => { if (next >= jobs.length && !running) return done(); while (running < opt.jobs && next < jobs.length) { running++; one(jobs[next++]).then(() => { running--; process.stderr.write('.'); go(); }); } };
  go();
});
pump().then(() => {
  process.stderr.write('\n');
  const missing = []; for (let sd = 1; sd <= opt.seeds; sd++) for (const e of [0, 1]) if (!res[e][sd]) missing.push(sd + (e ? ' new' : ' old'));
  if (failed.length || missing.length) {
    console.error(`comparison incomplete: ${failed.length} run(s) failed, ${missing.length} of ${opt.seeds * 2} results missing`);
    for (const f of failed) console.error('  ' + f);
    process.exit(1);
  }
  const keys = REQUIRED;
  const stat = xs => { xs = xs.filter(x => x != null && isFinite(x)); const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / (n || 1); const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)); return { n, m, sd }; };
  const f = v => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)).padStart(8);
  console.log(`${opt.seeds} seeds, ${opt.detail}\n${'measure'.padEnd(16)}${'old'.padStart(8)}${'± sd'.padStart(8)}${'new'.padStart(8)}${'± sd'.padStart(8)}${'change'.padStart(9)}`);
  for (const k of keys) {
    const a = stat(Object.values(res[0]).map(r => r[k])), b = stat(Object.values(res[1]).map(r => r[k]));
    console.log(`${k.padEnd(16)}${f(a.m)}${f(a.sd)}${f(b.m)}${f(b.sd)}${(b.m - a.m >= 0 ? '+' : '') + (b.m - a.m).toFixed(2).padStart(8)}`);
  }
  console.log('per seed (old → new missed): ' + Object.keys(res[0]).map(s => `${s}:${res[0][s].missed}→${res[1][s] ? res[1][s].missed : '?'}`).join(' '));
});
