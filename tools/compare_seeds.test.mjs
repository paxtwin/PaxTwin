// Tests for the seed comparison: it fails (exit 1) when any seed's run fails or gives no result, instead of
// printing means over the seeds that happened to work. Uses a tiny stand-in engine so it runs in a second or two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const tool = join(dirname(fileURLToPath(import.meta.url)), 'compare_seeds.js');
const dir = mkdtempSync(join(tmpdir(), 'cmpseeds-'));
// a stand-in engine: a "day" that finishes at once; failSeed makes that seed throw, bare leaves out the results
const engine = (name, { failSeed = 0, bare = false } = {}) => {
  const f = join(dir, name);
  writeFileSync(f, `module.exports = {
    defaultScenario: () => ({ params: {} }),
    create: s => { if (s.params.seed === ${failSeed}) throw new Error('engine broke on seed ' + s.params.seed);
      return { t: 0, finished: () => true, runUntil() {}, results: () => (${bare} ? {} : { summary: { missedFlight: s.params.seed, boarded: 100 },
        stages: { manual: { meanWait: 1 }, security: { meanWait: 2 }, board: { meanWait: 3 } }, flights: [], walking: { departures: { meanM: 50 } },
        arrivalsSummary: { doorToExitMin: { mean: 9 } } }) }; } };`);
  return f;
};
const run = (a, b, seeds = 3) => spawnSync(process.execPath, [tool, a, b, '--seeds', String(seeds), '--jobs', '2'], { encoding: 'utf8' });

test('all seeds ran: the table is printed and the exit code is 0', () => {
  const r = run(engine('ok1.js'), engine('ok2.js'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^3 seeds/m); assert.match(r.stdout, /missed\s+2\.00/); assert.match(r.stdout, /1:1→1 2:2→2 3:3→3/);
});

test('one seed fails in one engine: no table, exit code 1, and it says which', () => {
  const r = run(engine('ok3.js'), engine('bad.js', { failSeed: 2 }));
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /measure/);
  assert.match(r.stderr, /comparison incomplete: 1 run\(s\) failed, 1 of 6 results missing/);
  assert.match(r.stderr, /seed 2, new engine: exit code 1 .*engine broke on seed 2/);
});

test('an engine whose results lack the measures also fails the comparison', () => {
  const r = run(engine('bare.js', { bare: true }), engine('ok4.js'), 2);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /seed 1, old engine: no missed/);
});
