// Unit templates: the airport's own kinds of service step, venue, seating and prop (v5.2).
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const fast = () => { const s = S.defaultScenario(); s.params.detail = 'groups'; return s; };
const sec = s => s.stations.find(x => x.kind === 'security');

function withWrap(share = 0.3, extra = {}) {
  const s = fast();
  s.templates = [{ id: 'WRAP', kind: 'service', name: 'Bag wrapping', flow: 'dep', after: 'start', share, who: 'bags', tPax: 60, positions: 2, indiv: false, ...extra }];
  s.stations.push({ id: 'S900', kind: 'tpl:WRAP', name: 'Wrap', x: 150, z: 30, rot: 0 });
  s.queues.push({ id: 'Q900', kind: 'tpl:WRAP', x: 150, z: 26, rot: 0, L: 8, lanes: 2, w: 1.2, targets: ['S900'] });
  return s;
}

test('templates are normalised, bad ones dropped, and become real kinds (names, defaults, queues)', () => {
  const s = S.normalize({ ...fast(), templates: [{ id: 'A', kind: 'service', name: 'Doc check', flow: 'dep', after: 'nowhere' }, { id: 'B', kind: 'nonsense' }, { kind: 'venue' }, { id: 'A', kind: 'prop' }] });
  assert.deepEqual(s.templates.map(t => t.id), ['A']);
  assert.equal(s.templates[0].after, 'security', 'an unknown position falls back to after security');
  assert.equal(S.STATION_TYPES['tpl:A'].name, 'Doc check'); assert.ok(S.QUEUE_KINDS.includes('tpl:A'));
  assert.equal(S.STATION_TYPES['tpl:A'].tPax, S.TPL_DEFAULTS.service.tPax);
});

test('a service step: the share and the filter decide who goes, at the chosen place in the route, without changing the passengers', () => {
  const a = S.create(withWrap(0.3), {}), b = S.create(fast(), {});
  a.runUntil(S.hm('07:00'), 1e9); b.runUntil(S.hm('07:00'), 1e9);
  const dep = sim => sim.done.concat(sim.active).filter(p => !p.arr && !p.escort && !p.greeter);
  // parties checking bags in have a desk or bag drop step (their bags are handed over there, so p.bags is 0 afterwards)
  const checksBags = p => p.route.some(k => k === 'manual' || k === 'sbd');
  const pa = dep(a), withBags = pa.filter(checksBags), wrapped = pa.filter(p => p.route.includes('tpl:WRAP'));
  assert.ok(wrapped.every(checksBags), 'only parties with bags');
  assert.ok(wrapped.every(p => p.route[0] === 'tpl:WRAP'), 'placed at the start, before check-in');
  const share = wrapped.length / withBags.length; assert.ok(Math.abs(share - 0.3) < 0.07, `share ${share}`);
  // same passengers: ids, sizes, arrival times
  const key = arr => arr.map(p => p.size + ':' + Math.round(p.tArr)).sort().join(','); // ids shift as well-wishers are numbered in between
  assert.equal(key(pa.filter(p => p.tArr < S.hm('05:00'))), key(dep(b).filter(p => p.tArr < S.hm('05:00'))));
  const R = a.results(); assert.ok(R.stages['tpl:WRAP'] && R.stages['tpl:WRAP'].pax > 20, 'served and reported');
  assert.equal(a.area(wrapped.find(p => p.stage === 0) || { route: ['tpl:WRAP'], stage: 0 }), 'landside');
});

test('a service step after security, for non-Schengen only, on an airline; arrivals after baggage claim', () => {
  const s = fast(); const st = sec(s);
  s.templates = [{ id: 'DOC', kind: 'service', name: 'Document check', flow: 'dep', after: 'security', share: 1, who: 'nonschengen', tPax: 15 },
    { id: 'VAT', kind: 'service', name: 'Tax refund', flow: 'arr', after: 'claim', share: 0.5, tPax: 40 }];
  s.stations.push({ id: 'S901', kind: 'tpl:DOC', name: 'Doc', x: st.x, z: st.z - 14, rot: 0, level: st.level });
  s.stations.push({ id: 'S902', kind: 'tpl:VAT', name: 'VAT', x: 30, z: 40, rot: 0, flow: 'arr' });
  const sim = S.create(s, {}); sim.runUntil(S.hm('08:00'), 1e9);
  const all = sim.done.concat(sim.active).filter(p => !p.escort && !p.greeter);
  const doc = all.filter(p => p.route.includes('tpl:DOC'));
  assert.ok(doc.length > 0 && doc.every(p => !p.arr && sim.ft[p.f].schengen === false));
  assert.ok(doc.every(p => p.route.indexOf('tpl:DOC') === p.route.indexOf('security') + 1));
  const vat = all.filter(p => p.route.includes('tpl:VAT'));
  assert.ok(vat.length > 0 && vat.every(p => p.arr));
  assert.ok(vat.filter(p => p.route.includes('claim')).every(p => p.route.indexOf('tpl:VAT') === p.route.indexOf('claim') + 1));
  // airline filter
  const s2 = fast(); s2.templates = [{ ...s.templates[0], who: 'all', airlines: 'A' }]; s2.stations.push(s.stations.find(x => x.id === 'S901'));
  const sim2 = S.create(s2, {}); sim2.runUntil(S.hm('06:00'), 1e9);
  const d2 = sim2.done.concat(sim2.active).filter(p => p.route.includes('tpl:DOC'));
  assert.ok(d2.length > 0 && d2.every(p => p.al === 'A'));
});

test('a template venue: people choose it, capacity holds, spend counted as what it behaves like', () => {
  const s = fast(); const st = sec(s);
  s.templates = [{ id: 'PH', kind: 'venue', name: 'Pharmacy', need: 0.2, capacity: 6, dwellMin: 3, dwellMax: 8, spend: 15, like: 'shop' }];
  const shop = s.venues.find(v => v.kind === 'shop');
  s.venues.push({ id: 'V901', kind: 'tpl:PH', name: 'Pharmacy', x: shop.x, z: shop.z + 10, rot: 0, area: shop.area, level: shop.level });
  const sim = S.create(s, {}); let over = 0;
  while (sim.t < S.hm('09:00')) { sim.runUntil(sim.t + 30, 1e9); const v = sim.venues.find(x => x.o.id === 'V901'); if (v.inside > 6) over++; }
  const R = sim.results(), v = R.venues.find(x => x.id === 'V901');
  assert.equal(over, 0); assert.ok(v.visitors > 10, `${v.visitors} visitors`); assert.ok(v.spend > 0); assert.equal(v.like, 'shop');
});

test('template seating gives its number of seats; a template prop blocks walking unless walkable', () => {
  const s = fast(); const z = s.zones.find(x => x.kind === 'schengen') || s.zones[0];
  s.templates = [{ id: 'CH', kind: 'seat', name: 'Chairs', seats: 5, w: 3, d: 0.8 }, { id: 'PL', kind: 'prop', name: 'Sculpture', w: 3, d: 3 }, { id: 'RUG', kind: 'prop', name: 'Rug', w: 3, d: 3, walkable: true }];
  // two open spots on the ground floor (nothing there in the sample layout)
  const g0 = S.create(fast(), {}).G('L0'), free = [];
  for (let x = 10; x < 160 && free.length < 2; x += 1) for (let zz = 20; zz < 60 && free.length < 2; zz += 1) { let ok = true; for (let dx = -2; dx <= 2 && ok; dx++) for (let dz = -2; dz <= 2; dz++) if (g0.isBlocked(x + dx, zz + dz)) { ok = false; break; } if (ok && !free.some(f => Math.hypot(f[0] - x, f[1] - zz) < 8)) free.push([x, zz]); }
  s.objects.push({ id: 'O901', type: 'tpl:CH', x: z.x, z: z.z, rot: 0, w: 3, d: 0.8, level: z.level }, { id: 'O902', type: 'tpl:PL', x: free[0][0], z: free[0][1], rot: 0, w: 3, d: 3 }, { id: 'O903', type: 'tpl:RUG', x: free[1][0], z: free[1][1], rot: 0, w: 3, d: 3 });
  const sim = S.create(s, {});
  assert.equal(sim.seats.filter(x => x.o.id === 'O901').length, 5);
  const g = sim.G('L0'); assert.ok(g.isBlocked(free[0][0], free[0][1]), 'sculpture blocks'); assert.ok(!g.isBlocked(free[1][0], free[1][1]), 'rug is walkable');
});

test('a step nobody can reach (landside step placed airside) is skipped and reported, and the run does not bog down', () => {
  const s = S.defaultScenario(); s.params.detail = 'groups';
  s.templates = [{ id: 'T1', kind: 'service', name: 'Wrap', flow: 'dep', after: 'start', share: 0.2, who: 'bags' }]; S.registerTemplates(s);
  const st = Object.assign({ id: 'S900', kind: 'tpl:T1', x: 91.5, z: 40.5, rot: 0, active: true, hours: 'auto', level: 'L0' }, JSON.parse(JSON.stringify(S.STATION_TYPES['tpl:T1'])), { name: 'Wrap' });
  s.stations.push(st); s.queues.push({ id: 'Q900', name: 'Wrap queue', kind: 'tpl:T1', level: 'L0', x: 91.5, z: 45.8, rot: 0, L: 6, lanes: 3, w: 1.2, flip: false, airlines: ['*'], targets: ['S900'] });
  assert.ok(S.analyze(s).warnings.some(w => w.level === 'error' && (w.ids || []).includes('Q900')), 'the layout check flags it');
  const sim = S.create(s, {}); const t0 = Date.now(); sim.runUntil(S.hm('06:00'), 1e9);
  assert.ok(Date.now() - t0 < 30000, 'no bogging down: ' + (Date.now() - t0) + ' ms');
  const R = sim.results(); assert.ok(!(R.stages['tpl:T1'] && R.stages['tpl:T1'].pax > 0), 'nobody served there');
  const u = R.problems.find(p => p.type === 'unreach' && p.id === 'Q900'); assert.ok(u && u.value > 0 && /cannot walk/.test(u.text) && /landside/.test(u.fix));
  assert.ok(!sim.active.some(p => p.q && p.q.o.id === 'Q900'), 'nobody left walking to it');
});
