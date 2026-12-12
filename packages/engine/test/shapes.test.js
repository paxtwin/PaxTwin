// Round columns and curved walls (v5.7).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');

test('a round column blocks a circle: less than a square of the same size, corners stay free', () => {
  const area = (type) => {
    const s = S.defaultScenario(); s.objects = (s.objects || []).concat([{ id: 'C1', type, x: 50, z: 30, rot: 0, w: 4, d: 4, level: 'L0' }]);
    const g = S.create(s, {}).G('L0'); let n = 0; for (let x = 46; x <= 54; x += 0.05) for (let z = 26; z <= 34; z += 0.05) if (g.isBlocked(x, z)) n++;
    return { m2: n * 0.0025, centre: g.isBlocked(50, 30), corner: g.isBlocked(51.8, 31.8) };
  };
  const r = area('rcolumn'), q = area('column');
  assert.ok(r.centre && q.centre); assert.ok(r.m2 < q.m2 - 2, `${r.m2} vs ${q.m2}`); assert.ok(!r.corner && q.corner, 'the square blocks its corner, the circle does not');
});

test('a closed oval wall made of short pieces blocks its ring, leaves its inside open, and a day runs normally around it', () => {
  const s = S.defaultScenario(); s.params.detail = 'groups';
  const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60 * Math.PI * 2; pts.push([+(30 + Math.cos(t) * 6).toFixed(2), +(45 + Math.sin(t) * 4).toFixed(2)]); }
  s.walls.push({ id: 'WOV', kind: 'wall', level: 'L0', points: pts, thickness: 0.25, curve: { type: 'oval', rx: 6, rz: 4, rot: 0 } });
  const sim = S.create(s, {}); const g = sim.G('L0');
  assert.ok(g.isBlocked(36, 45) && g.isBlocked(30, 49) && g.isBlocked(24, 45), 'the ring');
  assert.ok(!g.isBlocked(30, 45) && !g.isBlocked(33, 45), 'the inside');
  // compare with the same day without the oval: missed flights by 07:00 swing 0-28 by seed, but the oval itself added at most 3 over five seeds
  const missedBy7 = x => { x.runUntil(S.hm('07:00'), 1e9); return Object.values(x.flightStats).reduce((a, v) => a + v.missed, 0); };
  const s0 = S.defaultScenario(); s0.params.detail = 'groups'; const missed = missedBy7(sim), base = missedBy7(S.create(s0, {}));
  assert.ok(missed <= base + 8, `missed ${missed} with the oval, ${base} without`);
});
