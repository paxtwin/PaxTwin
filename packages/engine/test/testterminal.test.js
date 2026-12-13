// The test terminal (v5.9.2): a fictional airport on three floors that uses every kind of unit. It must stay free of
// layout errors and run a whole day with everyone out of the building, so it can be used to try changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');

test('test terminal: three floors, every kind of unit, no layout warnings', () => {
  const s = S.normalize(S.testTerminal());
  assert.equal(s.levels.length, 3);
  assert.deepEqual(S.analyze(s).warnings, []);
  const kinds = new Set(s.stations.map(o => o.kind));
  for (const k of Object.keys(S.STATION_TYPES).filter(k => !k.startsWith('tpl:'))) assert.ok(kinds.has(k), 'no ' + k);
  const conn = new Set(s.connectors.map(o => o.kind)); for (const k of Object.keys(S.CONNECTOR_TYPES)) assert.ok(conn.has(k), 'no ' + k);
  const ven = new Set(s.venues.map(o => o.kind)); for (const k of ['shop', 'food', 'toilet', 'lounge']) assert.ok(ven.has(k), 'no ' + k);
  const obj = new Set(s.objects.map(o => o.type)); for (const k of Object.keys(S.OBJ_TYPES).filter(k => !k.startsWith('tpl:'))) assert.ok(obj.has(k), 'no ' + k);
  assert.ok(s.counters.some(c => c.mode === 'sbd') && s.kiosks.length && s.templates.length === 7 && s.modules.finance);
});

test('test terminal: a whole day (groups) ends with everyone out, the mezzanine used, few missed flights', () => {
  const s = S.normalize(S.testTerminal()); s.params.detail = 'groups';
  const sim = S.create(s); sim.runToEnd(); const R = sim.results();
  assert.ok(sim.finished());
  assert.equal(R.stillInHall, 0);
  assert.equal(R.unserved, 0);
  assert.ok(R.boarded > 3500, 'boarded ' + R.boarded);
  assert.ok(R.missedFlight < 60, 'missed ' + R.missedFlight); // about 18 on seed 11
  for (const v of R.venues) assert.ok(v.visitors > 0, v.name + ' had no visitors');
  assert.ok(R.venues.find(v => v.level === 'L2' && v.kind === 'lounge').visitors > 50);
  for (const k of ['tpl:WRAP', 'tpl:DOCS', 'security', 'passport', 'arr-claim', 'arr-customs']) assert.ok(R.stages[k] && R.stages[k].pax > 0, k);
});
