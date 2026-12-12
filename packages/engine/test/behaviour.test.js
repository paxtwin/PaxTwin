// Behaviour tests for v4: people as individuals inside their groups.
// One morning of the sample terminal with bodies on, checked every 30 s.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');

const sim = S.create(S.defaultScenario(), { bodies: true });
const obs = { splits: new Set(), sepServers: 0, trips: 0, tripSeen: new Set(), splitSeats: new Set(), seatClash: 0, serverClash: 0, close: 0, people: 0, closeGroup: 0, groupPairs: 0, escortEdge: [], insideNeg: 0, tripOutsideDwell: 0 };
const end = sim.t0 + 4 * 3600;
while (sim.t < end) {
  sim.runUntil(sim.t + 30, 1e9);
  const holder = new Map();
  for (const s of sim.servers) if (s.party) { if (holder.has(s.party) && s.party.m != null) obs.serverClash++; holder.set(s.party, s); }
  const seatBy = new Map();
  for (const p of sim.active) {
    if (p.state === 'split' && p.jobs) {
      obs.splits.add(p.id);
      const busy = p.jobs.filter(j => j.state === 'service'); if (new Set(busy.map(j => j.s)).size < busy.length) obs.serverClash++;
      if (busy.length >= 2) obs.sepServers++;
    }
    if (p.trip) { obs.trips++; obs.tripSeen.add(p.id); if (p.state !== 'dwell') obs.tripOutsideDwell++; }
    if (p.seats && p.seats.length > 1) {
      let adj = true; for (let i = 1; i < p.seats.length; i++) if (p.seats[i - 1].next !== p.seats[i]) adj = false;
      if (!adj) obs.splitSeats.add(p.id);
      for (const st of p.seats) { if (st.by && st.by !== p) obs.seatClash++; }
    }
    if (p.escort && p.state === 'linger' && p.spot) obs.escortEdge.push(sim.G(p.lv).edgeDist(p.spot[0], p.spot[1]));
  }
  for (const v of sim.venues) if (v.inside < 0) obs.insideNeg++;
  // personal space: everyone walking or standing (not in a queue lane, seated, inside a shop or at the belt)
  const pts = [];
  for (const p of sim.active) { if (p.state === 'gone' || p.state === 'ride') continue; const fixed = p.state === 'queue' || p.state === 'overflow' || p.seated || p.state === 'inside' || p.state === 'claim'; sim.drawItems(p, (t, x, z) => { if (t === 0) pts.push([x, z, p, fixed, p.lv]); }); }
  const H = new Map(), key = (l, i, j) => l + ':' + i + ':' + j;
  for (const a of pts) { const k = key(a[4], Math.floor(a[0]), Math.floor(a[1])); if (!H.has(k)) H.set(k, []); H.get(k).push(a); }
  for (const a of pts) {
    if (a[3]) continue; let best = 9, bg = 9;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of H.get(key(a[4], Math.floor(a[0]) + i, Math.floor(a[1]) + j)) || []) { if (b === a) continue; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (b[2] === a[2]) bg = Math.min(bg, d); else best = Math.min(best, d); }
    obs.people++; if (best < 0.45) obs.close++;
    if (bg < 9) { obs.groupPairs++; if (bg < 0.3) obs.closeGroup++; }
  }
}
const R = sim.results();

test('groups split up at APV, security and boarding; each person is served on their own', () => {
  assert.ok(obs.splits.size > 100, `${obs.splits.size} groups went through one by one`);
  assert.ok(obs.sepServers > 5, 'members of one group served at different lanes or gates at the same time');
  assert.equal(obs.serverClash, 0, 'no unit serves two people at once');
  const sec = R.stages.security; assert.ok(sec && sec.pax > R.boarded * 0.9, `security counts people, not groups (${sec && sec.pax} for ${R.boarded} boarded)`);
});

test('one member of a waiting group goes off alone and comes back', () => {
  assert.ok(obs.tripSeen.size > 15, `${obs.tripSeen.size} solo trips seen`);
  assert.equal(obs.tripOutsideDwell, 0, 'trips only happen while the group waits, and they are back before it moves');
  assert.equal(obs.insideNeg, 0, 'venue occupancy never goes negative');
});

test('groups that cannot sit together split over nearby seats', () => {
  assert.ok(obs.splitSeats.size > 5, `${obs.splitSeats.size} groups on separate seats`);
  assert.equal(obs.seatClash, 0, 'no seat is taken by two parties');
});

test('personal space: strangers keep apart, group members stay close but do not overlap', () => {
  const f = obs.close / obs.people;
  // across seeds this is 4.6-6.1 % in both v5.7 and v5.8; bodies that cannot overlap (RiMEA test 12) is the real fix
  assert.ok(f < 0.07, `${(f * 100).toFixed(1)}% of walking or standing people have a stranger closer than 0.45 m`);
  assert.ok(obs.closeGroup / obs.groupPairs < 0.03, `${obs.closeGroup}/${obs.groupPairs} group members closer than 0.3 m`);
});

test('well-wishers wait by walls, columns and benches rather than in the open', () => {
  const g = sim.G('L0'); let free = 0, n = 0;
  for (let x = 2; x < 198; x += 1.5) for (let z = 2; z < 73; z += 1.5) if (!g.isBlocked(x, z)) { free += g.edgeDist(x, z); n++; }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(obs.escortEdge.length > 50, `${obs.escortEdge.length} samples`);
  assert.ok(mean(obs.escortEdge) < free / n * 0.8, `mean distance to an edge ${mean(obs.escortEdge).toFixed(2)} m vs ${(free / n).toFixed(2)} m for any free spot`);
});
