// Operations: opening schedules, desks given to flights, lanes opened on demand, equipment breakdowns, every-person detail.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const fast = () => { const s = S.defaultScenario(); s.params.detail = 'groups'; return s; };

test('opening hours: auto, demand, closed, spans with staffed positions; bad text is flagged', () => {
  assert.equal(S.parseHours('auto'), null); assert.equal(S.parseHours(''), null);
  assert.deepEqual(S.parseHours('demand'), { demand: true }); assert.deepEqual(S.parseHours('closed'), { closed: true });
  assert.deepEqual(S.parseHours('05:00-09:00@3, 09:00-13:30'), { spans: [[18000, 32400, 3], [32400, 48600, null]] });
  assert.deepEqual(S.parseHours('22:00-02:00').spans[0], [79200, 93600, null], 'past midnight');
  assert.ok(S.parseHours('sometimes').bad);
});

test('a schedule opens a unit only in its hours and with the positions it names', () => {
  const scn = fast(); const c = scn.counters.find(x => x.id === 'C8'); c.positions = 2; c.hours = '04:00-06:00@1, 06:00-08:00@2';
  const sim = S.create(scn, {}); const r = sim.res.C8; let maxBusyEarly = 0, busyAfter = 0, openLate = false;
  while (sim.t < S.hm('10:00')) {
    sim.runUntil(sim.t + 30, 1e9);
    const busy = r.servers.filter(s => s.party).length;
    if (sim.t > S.hm('04:01') && sim.t < S.hm('05:59')) maxBusyEarly = Math.max(maxBusyEarly, r.servers.filter(s => !s.off).length);
    if (sim.t > S.hm('08:10') && busy && r.servers.every(s => s.off)) busyAfter++;
    if (sim.t > S.hm('08:01') && r.openNow) openLate = true;
  }
  assert.equal(maxBusyEarly, 1, 'one position staffed 04:00-06:00');
  assert.ok(!openLate, 'closed after 08:00');
  assert.equal(busyAfter, 0);
});

test('shops close: nobody goes in outside the opening hours', () => {
  const scn = fast(); scn.venues.find(v => v.id === 'V2').hours = '06:00-07:00';
  const sim = S.create(scn, {}); const v = sim.venues.find(x => x.o.id === 'V2'); let early = 0, late = 0, inHours = 0, last = 0;
  while (sim.t < S.hm('10:00')) { sim.runUntil(sim.t + 30, 1e9); const d = v.visits - last; last = v.visits; if (sim.t < S.hm('06:00')) early += d; else if (sim.t > S.hm('07:00')) late += d; else inHours += d; }
  assert.equal(early, 0); assert.equal(late, 0); assert.ok(inHours > 0, `${inHours} visits in its hour`);
});

test('desks given to each flight: own desks only, no double booking, explicit desks honoured, shortfall reported', () => {
  const scn = fast(); // sample: airline C checks in by flight, 2 desks each, on desks 4-7
  const f = scn.flights.find(x => x.airline === 'C'); f.over = { ciList: '6-7' };
  const sim = S.create(scn, {}); let wrong = 0;
  while (!sim.finished()) { sim.runUntil(sim.t + 20, 1e9); for (const id of ['C4', 'C5', 'C6', 'C7']) for (const s of sim.res[id].servers) { const p = s.party; if (p && p.f && !(sim.ciOf[p.f] || []).includes(id)) wrong++; } }
  assert.equal(wrong, 0, 'passengers only at their own flight\'s desks');
  assert.deepEqual(sim.ciOf[f.id], ['C6', 'C7']);
  for (const id of ['C4', 'C5', 'C6', 'C7']) { const a = (sim.res[id].alloc || []).slice().sort((x, y) => x[0] - y[0]); for (let i = 1; i < a.length; i++) assert.ok(a[i][0] >= a[i - 1][1], `${id} not given to two flights at once`); }
  const R = sim.results(); assert.ok(R.operations.deskAllocation.length >= 4);
  // everyone who came before check-in closed gets through (a party turning up under 45 min before departure may miss it)
  const lateBy = {}; for (const p of sim.done.concat(sim.active)) if (!p.arr && !p.escort && !p.greeter && p.al === 'C' && p.tArr > sim.ft[p.f].std - 45 * 60) lateBy[p.f] = (lateBy[p.f] || 0) + p.size;
  const c = R.flights.filter(x => x.airline === 'C'); assert.ok(c.every(x => x.boarded >= x.pax - 3 - (lateBy[x.id] || 0)), 'airline C passengers all get through: ' + c.map(x => `${x.id} ${x.boarded}/${x.pax} late ${lateBy[x.id] || 0}`).join(', '));
  // too few desks: shortfall is reported
  const s2 = fast(); s2.airlines.find(a => a.code === 'C').ciDesks = 3; const sim2 = S.create(s2, {});
  assert.ok(sim2.allocShort.length > 0, 'not enough desks for 3 each');
});

test('lanes on demand: one lane at quiet times, more at the peak, never all closed', () => {
  const sim = S.create(fast(), {}); let minOn = 9, maxOn = 0;
  const lanes = ['S5', 'S6', 'S7', 'S8', 'S9', 'S10'].map(id => sim.res[id]);
  while (!sim.finished()) { sim.runUntil(sim.t + 60, 1e9); const on = lanes.filter(r => r.dOn).length; if (sim.t > sim.t0 + 600) { minOn = Math.min(minOn, on); maxOn = Math.max(maxOn, on); } }
  assert.ok(minOn >= 1, 'at least one lane open'); assert.ok(maxOn >= 3, `up to ${maxOn} open at the peak`);
  const st = sim.results().operations.staffing[0]; assert.ok(st.changes >= 4 && st.laneHours < 6 * (sim.t1 - sim.t0) / 3600, `${st.changes} changes, ${st.laneHours} lane-hours`);
  assert.ok(sim.results().stages.security.p95 < 30);
});

test('breakdowns: broken machines serve nobody, are repaired, do not change who the passengers are', () => {
  const sim = S.create(fast(), {}); let servedBroken = 0;
  const started = new Map();
  while (!sim.finished()) { sim.runUntil(sim.t + 5, 1e9); for (const s of sim.servers) if (s.down && s.party && !started.has(s.party)) { started.set(s.party, 1); if (s.party.state === 'toServer' && !s.party.help) servedBroken++; } }
  const R = sim.results(), B = R.operations.breakdowns;
  assert.ok(B.count >= 5, `${B.count} breakdowns`); assert.equal(servedBroken, 0, 'no new passenger sent to a broken machine');
  assert.ok(B.events.every(e => e.t1 > e.t0), 'every breakdown ends');
  const off = fast(); off.params.breakdowns = false; const sim2 = S.create(off, {}); sim2.runToEnd();
  assert.equal(sim2.results().operations.breakdowns.count, 0);
  assert.equal(sim2.results().passengers, R.passengers, 'same passengers either way');
});

test('a dead bag drop bank: people waiting are sent to a staffed desk', () => {
  const scn = fast(); for (const c of scn.counters) if (c.mode === 'sbd') { c.mtbf = 0.5; c.mttr = 90; }
  const sim = S.create(scn, {}); sim.runToEnd(); const R = sim.results();
  assert.ok(R.operations.breakdowns.count > 10);
  assert.ok(R.operations.breakdowns.sentToDesk > 0 || R.stages.manual.pax > 1600, `sent to desk ${R.operations.breakdowns.sentToDesk}`);
  assert.equal(R.stillInHall, 0);
});

test('every person: a day run in small steps equals one run straight through', () => {
  const a = S.create(S.defaultScenario(), {}), b = S.create(S.defaultScenario(), {}), end = a.t0 + 2 * 3600;
  a.runUntil(end, 1e9); while (b.t < end) b.runUntil(Math.min(end, b.t + 7), 1e9);
  const ra = a.results(), rb = b.results();
  assert.equal(ra.passengers, rb.passengers); assert.deepEqual(ra.stages, rb.stages); assert.ok(a.bodiesOn && b.bodiesOn);
});
