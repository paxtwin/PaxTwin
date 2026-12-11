// Several days, problems found during a run, and the KPIs the professional tools report (v5.2).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const fast = () => { const s = S.defaultScenario(); s.params.detail = 'groups'; return s; };

test('time: "+N" days, the day shown in front, before midnight shown as day 0', () => {
  assert.equal(S.hm('00:40+1'), 86400 + 2400); assert.equal(S.hm('06:30'), 23400); assert.equal(S.hm('23:59+2'), 2 * 86400 + 86340);
  assert.equal(S.fmtT(86400 + 3600), 'D2 01:00:00'); assert.equal(S.fmtT(3600), '01:00:00'); assert.equal(S.fmtT(-3600), 'D0 23:00:00');
});

test('two days: the schedule repeats, a flight limited to day 2 flies only then, opening hours apply every day, results per day', () => {
  const s = fast(); s.params.days = 2;
  const shop = s.venues.find(v => v.kind === 'shop'); shop.hours = '06:00-08:00';
  s.flights.push({ id: 'X9', airline: 'A', std: '07:10', acType: 'A320', seats: 150, schengen: true, days: '2' });
  const sim = S.create(s, {});
  const ids = sim.scn.flights.map(f => f.id);
  assert.ok(ids.includes('A101') && ids.includes('A101/D2') && ids.includes('X9/D2') && !ids.includes('X9'));
  const v = sim.venues.find(x => x.o.id === shop.id); let d1 = 0, d2 = 0, late = 0, last = 0;
  while (!sim.finished()) { sim.runUntil(sim.t + 60, 1e9); const n = v.visits - last; last = v.visits; const tt = ((sim.t % 86400) + 86400) % 86400;
    if (tt > S.hm('08:01') || tt < S.hm('05:59')) late += n; else if (sim.t < 86400) d1 += n; else d2 += n; }
  assert.ok(d1 > 0 && d2 > 0, `visits day 1 ${d1}, day 2 ${d2}`); assert.equal(late, 0, 'shop hours hold on both days');
  const R = sim.results();
  assert.equal(R.byDay.length, 2); assert.equal(R.days, 2);
  assert.ok(R.byDay[1].departing > R.byDay[0].departing, 'day 2 has the extra flight');
  assert.ok(R.byDay.every(d => d.boarded + d.missed === d.departing));
  assert.ok(R.flights.find(f => f.id === 'X9/D2').boarded > 100);
});

test('problems: a starved security queue is found, with when, where, a fix and a picture of that moment', () => {
  const s = fast(); const lanes = s.stations.filter(x => x.kind === 'security'); lanes.slice(1).forEach(x => { x.active = false; }); lanes[0].hours = '00:00-23:59@1';
  const sim = S.create(s, {}); sim.runUntil(S.hm('08:00'), 1e9);
  const P = sim.results().problems, w = P.find(p => p.type === 'wait' && p.kind === 'security');
  assert.ok(w, 'security wait problem'); assert.ok(w.value > w.target && w.t1 > w.t0 && w.peakT >= w.t0 && w.peakT <= w.t1);
  assert.match(w.text, /Security queue/); assert.ok(w.fix.length > 10);
  assert.ok(w.snap && w.snap.pts.length > 30 && w.snap.box.length === 4, 'snapshot with people');
  const inBox = []; for (let i = 0; i < w.snap.pts.length; i += 3) inBox.push(w.snap.pts[i] >= w.snap.box[0] - 3 && w.snap.pts[i] <= w.snap.box[2] + 3);
  assert.ok(inBox.every(Boolean)); assert.ok(w.snap.pts.filter((_, i) => i % 3 === 2).some(k => k === 1), 'people marked as queueing');
  assert.ok(P.some(p => p.type === 'missed'), 'missed flights reported per flight');
  // the normal layout (all six lanes) is reported far less severely (the sample is a little short at its first wave)
  const ok = S.create(fast(), {}); ok.runUntil(S.hm('08:00'), 1e9);
  const w2 = ok.results().problems.find(p => p.type === 'wait' && p.kind === 'security');
  assert.ok(!w2 || w2.value < w.value / 3, `normal ${w2 && w2.value} vs starved ${w.value}`);
});

test('IATA level of service: bands, grades from the waits and queue space; walking; facility requirement', () => {
  const sim = S.create(fast(), {}); sim.runToEnd(); const R = sim.results();
  const sec = R.los.find(l => l.kind === 'security'), man = R.los.find(l => l.kind === 'manual');
  assert.deepEqual(sec.waitBand, [5, 10]); assert.deepEqual(man.waitBand, [10, 20]); assert.deepEqual(sec.spaceBand, [1.0, 1.2]);
  const g = (v, lo, hi) => v < lo ? 'over-design' : v <= hi ? 'optimum' : 'sub-optimum';
  for (const l of R.los.filter(x => x.waitP95 != null)) assert.equal(l.gradeWait, g(l.waitP95, l.waitBand[0], l.waitBand[1]), l.name);
  for (const l of R.los) if (l.gradeWait === 'sub-optimum' || l.gradeSpace === 'sub-optimum') assert.equal(l.grade, 'sub-optimum');
  assert.ok(R.los.some(l => l.kind === 'holdroom' && l.spacePerPax > 0));
  assert.ok(R.walking.departures.meanM > 50 && R.walking.departures.p95M >= R.walking.departures.meanM && R.walking.departures.meanMin > 0.5);
  const fsec = R.facility.find(f => f.kind === 'security');
  assert.ok(fsec.secPerPax > 10 && fsec.secPerPax < 80, `security s/person ${fsec.secPerPax}`);
  const peak = fsec.hours.find(h => h.hour === fsec.peakHour); assert.equal(peak.demand, fsec.peakDemand);
  for (const h of fsec.hours) assert.equal(h.need, Math.max(h.demand ? 1 : 0, Math.ceil(h.demand * fsec.secPerPax / 3600 / 0.85)));
  const served = fsec.hours.reduce((a, h) => a + h.served, 0), demand = fsec.hours.reduce((a, h) => a + h.demand, 0);
  assert.ok(Math.abs(served - demand) <= demand * 0.02, 'nearly everyone who queued was served');
});
