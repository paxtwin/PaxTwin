// The test terminal: a larger, fictional regional airport (about 4 million passengers a year) that uses every kind of
// unit and every module at once, so a change can be tried on something closer to a real building than the sample.
// Three floors: the ground floor holds the check-in hall, security and the baggage hall; the first floor is airside
// with a Schengen pier to the north, passport control across the middle and a non-Schengen pier to the south; a
// mezzanine over the central market holds the business lounge and a food court with a view of the apron.
// Airlines and figures are invented. Built in code, like the sample, so it stays in step with the engine.
import { AIRLINE_DEFAULTS, CONNECTOR_TYPES, OBJ_TYPES, STATION_TYPES, VENUE_TYPES } from './catalogue';
import { defaultScenario } from './scenario';
import { clone } from './util';

export function testTerminal() {
  const base = defaultScenario();
  const W = 280, D = 110, X = 130; // hall size; X: the wall between security and the check-in hall
  const r2 = v => +v.toFixed(2);

  // ---------------- check-in: 32 desks along the back wall, in airline groups; bag tag kiosks by the east wall
  const counters = [];
  const cx = i => r2(X + 20 + (i - 0.5) * 2.8);
  const groups: any[] = [
    [1, 5, 'manual', ['D'], 'Long haul'], [6, 14, 'manual', ['C'], 'Holiday flights'], [15, 16, 'manual', ['A'], 'Airline A'],
    [17, 24, 'sbd', ['A', 'B'], 'Bag drop'], [25, 28, 'manual', ['B'], 'Airline B'], [29, 32, 'manual', ['E', 'F'], 'Regional']];
  for (const g of groups) for (let i = g[0]; i <= g[1]; i++) {
    const sbd = g[2] === 'sbd';
    counters.push({ id: 'C' + i, name: String(i), x: cx(i), z: 1.5, rot: 0, mode: g[2], airlines: g[3].slice(), hours: 'auto', positions: 1, tPax: sbd ? 35 : 70, tBag: sbd ? 45 : 22, tBP: 30, cv: 0.4, failRate: sbd ? 0.07 : 0 });
  }
  const kiosks = [];
  for (let i = 0; i < 10; i++) kiosks.push({ id: 'K' + (i + 1), name: 'K' + (i + 1), x: W - 0.65, z: r2(22 + i * 1.8), rot: 90, active: true, tPax: 25, tBag: 22, cv: 0.35, failRate: 0.03 });

  const st = (kind, id, name, x, z, rot, extra?) => Object.assign({ id, kind, name, x, z, rot, active: true, hours: 'auto' }, clone(STATION_TYPES[kind] || {}), extra || {}, { name });
  const stations = [];
  // boarding pass gates in the wall to security, then nine security lanes (the last one fast track)
  for (let i = 0; i < 5; i++) stations.push(st('apv', 'S' + (i + 1), 'APV ' + (i + 1), X, 5 + i * 2, 270));
  for (let i = 0; i < 8; i++) stations.push(st('security', 'S' + (10 + i), 'Lane ' + (i + 1), 100, r2(4 + i * 3.6), 270, { hours: 'demand' }));
  stations.push(st('security', 'S18', 'Fast track', 100, 34.6, 270, { priority: true }));
  // first floor: passport control across the middle (outbound to the non-Schengen pier)
  [8, 10, 12, 14].forEach((x, i) => stations.push(st('egate', 'S' + (20 + i), 'E-gate ' + (i + 1), x, 66, 180)));
  [20, 23.4].forEach((x, i) => stations.push(st('passport-eu', 'S' + (24 + i), 'EU booth ' + (i + 1), x, 66, 180)));
  [30, 33.4, 36.8, 40.2].forEach((x, i) => stations.push(st('passport', 'S' + (26 + i), 'Booth ' + (i + 1), x, 66, 180)));
  // gates: five on the Schengen pier (north), four on the non-Schengen pier (south)
  [14, 27, 40, 53, 66].forEach((x, i) => stations.push(st('gate', 'G' + (i + 1), 'A' + (i + 1), x, 5, 0)));
  [17, 35, 53, 71].forEach((x, i) => stations.push(st('gate', 'G' + (i + 6), 'B' + (i + 1), x, 105, 180)));
  // arrivals: a door from each air bridge into a closed corridor, a bus door for the remote stands
  [14, 27, 40, 53, 66].forEach((x, i) => stations.push(st('arrdoor', 'D' + (i + 1), 'Arrival door A' + (i + 1), x, 0.3, 0, { area: 'schengen' })));
  stations.push(st('arrdoor', 'D6', 'Bus door, remote stands', 80, 0.3, 0, { area: 'schengen', mode: 'bus' }));
  [17, 35, 53, 71].forEach((x, i) => stations.push(st('arrdoor', 'D' + (i + 7), 'Arrival door B' + (i + 1), x, 109.7, 180, { area: 'nonschengen' })));
  // ground floor, arrivals: one-way gates (Schengen), passport control (non-Schengen), belts, customs
  [23.7, 25.2, 26.7].forEach((z, i) => stations.push(st('oneway', 'S' + (40 + i), 'One-way gate ' + (i + 1), 10, z, 90)));
  [64, 66.5, 69].forEach((z, i) => stations.push(st('passport', 'S' + (43 + i), 'Arrivals booth ' + (i + 1), 10, z, 90, { flow: 'arr' })));
  stations.push(st('passport-eu', 'S46', 'Arrivals EU booth', 10, 71.5, 90, { flow: 'arr' }));
  [73.3, 74.4].forEach((z, i) => stations.push(st('egate', 'S' + (47 + i), 'Arrivals e-gate ' + (i + 1), 10, z, 90, { flow: 'arr' })));
  [22, 36, 50, 64].forEach((x, i) => stations.push(st('carousel', 'B' + (i + 1), 'Belt ' + (i + 1), x, 36, 0)));
  [40, 44].forEach((x, i) => stations.push(st('customs', 'S' + (50 + i), 'Customs ' + (i + 1), x, 83, 180)));
  // the airport's own units (templates): bag wrapping before check-in, a second document check for long haul
  stations.push(st('tpl:WRAP', 'S60', 'Bag wrapping', 262, 62, 0));
  stations.push(st('tpl:DOCS', 'S61', 'Document check, long haul', 62, 74, 180));

  const q = (id, name, kind, x, z, rot, L, lanes, w, flip, targets, extra?) => Object.assign({ id, name, kind, x, z, rot, L, lanes, w, flip, airlines: ['*'], targets, capOverride: 0 }, extra || {});
  const mid = (a, b) => r2((cx(a) + cx(b)) / 2);
  const queues = [
    q('Q1', 'Long haul check-in', 'manual', mid(1, 5), 10, 0, 12, 5, 1.2, false, ['C1', 'C2', 'C3', 'C4', 'C5']),
    q('Q2', 'Holiday flights check-in', 'manual', mid(6, 14), 10, 0, 22, 5, 1.2, false, ['C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12', 'C13', 'C14']),
    q('Q3', 'Airline A check-in', 'manual', mid(15, 16), 9.4, 0, 4.5, 4, 1.2, false, ['C15', 'C16']),
    q('Q4', 'Bag drop A + B', 'sbd', mid(17, 24), 9.4, 0, 18, 4, 1.2, true, ['C17', 'C18', 'C19', 'C20', 'C21', 'C22', 'C23', 'C24']),
    q('Q5', 'Airline B check-in', 'manual', mid(25, 28), 9.4, 0, 9, 4, 1.2, false, ['C25', 'C26', 'C27', 'C28']),
    q('Q6', 'Regional check-in', 'manual', mid(29, 32), 9.4, 0, 9, 4, 1.2, false, ['C29', 'C30', 'C31', 'C32']),
    q('Q7', 'Bag tag kiosks', 'kiosk', W - 7, 30, 90, 16, 3, 1.2, false, kiosks.map(k => k.id)),
    q('Q8', 'APV', 'apv', X + 4.5, 9, 270, 10, 5, 1.2, false, ['S1', 'S2', 'S3', 'S4', 'S5']),
    q('Q9', 'Security', 'security', 111.6, 16, 270, 24, 6, 1.2, true, ['S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S17']),
    q('Q10', 'Fast track', 'security', 111.6, 34.6, 270, 7, 1, 1.2, false, ['S18'], { priority: true }),
    q('Q11', 'E-gates', 'egate', 11, 61.7, 180, 8, 3, 1.2, false, ['S20', 'S21', 'S22', 'S23']),
    q('Q12', 'Passport EU', 'passport-eu', 21.7, 61.7, 180, 6.4, 3, 1.2, false, ['S24', 'S25']),
    q('Q13', 'Passport all', 'passport', 35.1, 61.1, 180, 12, 4, 1.2, false, ['S26', 'S27', 'S28', 'S29'])
  ];
  stations.filter(s => s.kind === 'gate').forEach((g, i) => {
    const top = g.rot === 0;
    queues.push(q('Q' + (20 + i), 'Gate ' + g.name, 'board', g.x, top ? 8.2 : 101.8, top ? 0 : 180, 7, 2, 1.2, false, [g.id]));
  });
  queues.push(q('Q30', 'One-way gates', 'oneway', 5, 25.2, 0, 6, 1, 1.4, false, ['S40', 'S41', 'S42']));
  queues.push(q('Q31', 'Arrivals passport', 'passport', 5, 63.4, 0, 7, 3, 1.2, false, ['S43', 'S44', 'S45']));
  queues.push(q('Q32', 'Arrivals passport EU', 'passport-eu', 5, 69.8, 0, 6, 1, 1.2, false, ['S46']));
  queues.push(q('Q33', 'Arrivals e-gates', 'egate', 5.4, 74, 0, 6, 1, 1.2, false, ['S47', 'S48']));
  queues.push(q('Q34', 'Customs', 'customs', 42, 76.5, 90, 4.5, 1, 1.2, false, ['S50', 'S51']));
  queues.push(q('Q35', 'Bag wrapping', 'tpl:WRAP', 262, 58, 0, 6, 2, 1.2, false, ['S60']));
  queues.push(q('Q36', 'Document check', 'tpl:DOCS', 62, 69.8, 180, 5, 2, 1.2, false, ['S61']));

  // what is on the first floor and above
  const L1 = { level: 'L1' }, up = o => Object.assign(o, L1);
  stations.filter(o => ['egate', 'passport-eu', 'passport', 'gate', 'arrdoor', 'tpl:DOCS'].includes(o.kind) && o.flow !== 'arr').forEach(up);
  queues.filter(o => ['egate', 'passport-eu', 'passport', 'board', 'tpl:DOCS'].includes(o.kind) && !/^Arrivals/.test(o.name)).forEach(up);
  const zones = [
    { id: 'Z1', name: 'Schengen departures', kind: 'schengen', level: 'L1', x: 47, z: 33, rot: 0, w: 82, d: 46 },
    { id: 'Z2', name: 'Non-Schengen departures', kind: 'nonschengen', level: 'L1', x: 47, z: 86, rot: 0, w: 82, d: 26 },
    { id: 'Z3', name: 'Welcomers', kind: 'meet', level: 'L0', x: 30, z: 99, rot: 0, w: 26, d: 14 }
  ];

  // ---------------- furniture, signs and finishes
  const objects = [];
  let oi = 1; const ob = (type, name, x, z, rot?, w?, d?, level?) => objects.push({ id: 'O' + (oi++), type, name, x, z, rot: rot || 0, w: w || (OBJ_TYPES[type] || {}).w || 1, d: d || (OBJ_TYPES[type] || {}).d || 1, level: level || 'L0' });
  // check-in hall: entrance mats, information, flight screens, seats, planters, a café counter and a charging pillar
  ob('carpet', 'Entrance mat', 205, 108, 0, 16, 4); ob('carpet', 'Entrance mat', 165, 108, 0, 8, 4);
  ob('desk', 'Information', 205, 72, 180); ob('fids', 'Departures FIDS', 205, 40, 180); ob('fids', 'Departures FIDS', 205, 40.4, 0);
  ob('fids', 'Departures FIDS', 170, 52, 180); ob('fids', 'Departures FIDS', 240, 52, 180);
  for (const x of [160, 164, 246, 250]) ob('bench', 'Bench', x, 80);
  for (const x of [156, 254]) ob('planter', 'Planter', x, 82.2);
  ob('totem', 'Wayfinding totem', 190, 92); ob('totem', 'Wayfinding totem', 225, 92); ob('totem', 'To security', 150, 30);
  ob('ad', 'Ad lightbox', 145, 60, 90); ob('ad', 'Ad lightbox', 276, 70, 270);
  ob('tpl:CAFE', 'Coffee to go', 232, 96, 180); ob('tpl:CHARGE', 'Charging pillar', 180, 80); ob('tpl:CHARGE', 'Charging pillar', 230, 80);
  ob('guide', 'Guide line to security', 165, 22, 0, 46, 0.2);
  ob('sign', 'Check-in sign', 158, 30); ob('sign', 'Bag drop sign', 214, 30);
  for (const x of [192, 216]) ob('rcolumn', 'Round column', x, 72, 0, 0.9, 0.9);
  ob('column', 'Column', 266, 84, 0, 0.8, 0.8);
  ob('fidsHang', 'Security FIDS', 112, 41, 0, 3, 0.3);
  // station hall between the railway and check-in (landside, ground floor)
  ob('desk', 'Car hire', 85, 75, 0, 6, 1); ob('block', 'Cash machine', 120, 70, 270, 0.8, 0.8); ob('tpl:CAFE', 'Landside café', 100, 64, 0);
  for (const z of [84, 90]) ob('bench', 'Bench', 112, z, 90);
  ob('carpet', 'Station entrance mat', 100, 108, 0, 8, 4); ob('fids', 'Departures FIDS', 100, 92, 180);
  // first floor, Schengen: seat rows near the gates, a quiet corner, signs and screens
  for (const z of [12, 12.7, 18, 18.7]) for (const x of [11, 14, 24, 27, 37, 40, 50, 53, 63, 66]) ob('bench', 'Seats', x, z, z % 1 ? 180 : 0, 2.4, 0.6, 'L1');
  for (const x of [76, 79, 82]) ob('tpl:CHAIR', 'Quiet seats', x, 24, 270, 2.4, 0.8, 'L1');
  ob('carpet', 'Quiet corner carpet', 79, 24, 0, 10, 8, 'L1');
  ob('fidsHang', 'Gate FIDS', 33, 10.5, 0, 3, 0.3, 'L1'); ob('fidsHang', 'Gate FIDS', 59, 10.5, 0, 3, 0.3, 'L1'); ob('fids', 'Gate FIDS', 46, 48, 0, 2.2, 0.4, 'L1');
  ob('totem', 'Gates A', 88, 30, 0, 0.5, 0.5, 'L1'); ob('totem', 'Passport control', 52, 56, 0, 0.5, 0.5, 'L1'); ob('totem', 'Gates B', 30, 72, 0, 0.5, 0.5, 'L1');
  ob('ad', 'Ad lightbox', 30, 50, 0, 1.4, 0.3, 'L1'); ob('ad', 'Ad lightbox', 92, 30, 270, 1.4, 0.3, 'L1');
  ob('guide', 'Guide line to passport control', 52, 58, 0, 26, 0.2, 'L1');
  ob('tpl:CHARGE', 'Charging pillar', 45, 22, 0, 0.6, 0.6, 'L1'); ob('tpl:CHARGE', 'Charging pillar', 45, 90, 0, 0.6, 0.6, 'L1');
  // first floor, non-Schengen
  for (const z of [92, 92.7, 98, 98.7]) for (const x of [12, 15, 29, 32, 47, 50, 65, 68]) ob('bench', 'Seats', x, z, z % 1 ? 180 : 0, 2.4, 0.6, 'L1');
  ob('fidsHang', 'Gate FIDS', 44, 103, 180, 3, 0.3, 'L1');
  // mezzanine: lounge carpet, food court tables, seats at the apron window
  ob('carpet', 'Lounge carpet', 54, 26, 0, 24, 14, 'L2');
  for (const x of [72, 75, 78, 81, 84]) for (const z of [22, 26]) ob('table', 'Table', x, z, 0, 0.9, 0.9, 'L2');
  for (const x of [72, 76, 80, 84]) ob('tpl:CHAIR', 'Window seats', x, 16, 0, 2.4, 0.8, 'L2');
  // baggage hall and meeting hall, ground floor
  for (const x of [29, 43, 57]) for (const z of [20, 52]) ob('bench', 'Seats', x, z, 90, 2.4, 0.6);
  ob('fids', 'Baggage FIDS', 14, 24, 90, 2.2, 0.4); ob('fids', 'Baggage FIDS', 14, 46, 90, 2.2, 0.4);
  ob('block', 'Lost and found', 64, 70, 270, 4, 2.5); ob('ad', 'Ad lightbox', 68, 20, 270, 1.4, 0.3);
  ob('guide', 'Guide line to exit', 49, 96, 90, 16, 0.2);
  ob('barrier', 'Meeting rail', 46, 99, 90, 14, 0.1); ob('fids', 'Arrivals FIDS', 30, 90, 0, 2.2, 0.4);
  for (const x of [20, 24, 36, 40]) ob('bench', 'Seats', x, 106, 0, 2.4, 0.6);
  ob('desk', 'Taxi and bus information', 62, 104, 0, 4, 1);

  // ---------------- shops, food, toilets, lounges (first floor and mezzanine)
  const venues = [
    { id: 'V1', kind: 'shop', name: 'Walk-through duty free', area: 'schengen', level: 'L1', x: 62, z: 40, rot: 180, w: 18, d: 10, hours: '04:30-21:00', capacity: 60 },
    { id: 'V2', kind: 'food', name: 'Café-bar', area: 'schengen', level: 'L1', x: 30, z: 36, rot: 180, w: 12, d: 8, hours: '04:00-22:00' },
    { id: 'V3', kind: 'food', name: 'Restaurant', area: 'schengen', level: 'L1', x: 12, z: 38, rot: 90, w: 12, d: 10, hours: '06:00-21:00', capacity: 80, dwellMin: 25, dwellMax: 45 },
    { id: 'V4', kind: 'toilet', name: 'Toilets A north', area: 'schengen', level: 'L1', x: 46, z: 28, rot: 180, w: 8, d: 6, capacity: 16 },
    { id: 'V5', kind: 'toilet', name: 'Toilets A east', area: 'schengen', level: 'L1', x: 90, z: 40, rot: 270, w: 6, d: 6, capacity: 10 },
    { id: 'V6', kind: 'tpl:PHARM', name: 'Pharmacy', area: 'schengen', level: 'L1', x: 44, z: 46, rot: 180, w: 6, d: 5 },
    { id: 'V7', kind: 'tpl:PLAY', name: 'Children’s play area', area: 'schengen', level: 'L1', x: 78, z: 34, rot: 180, w: 8, d: 6 },
    { id: 'V8', kind: 'shop', name: 'Duty free B', area: 'nonschengen', level: 'L1', x: 40, z: 81, rot: 180, w: 14, d: 8, hours: '05:00-21:00' },
    { id: 'V9', kind: 'food', name: 'Café B', area: 'nonschengen', level: 'L1', x: 84, z: 86, rot: 270, w: 10, d: 10, capacity: 40 },
    { id: 'V10', kind: 'toilet', name: 'Toilets B', area: 'nonschengen', level: 'L1', x: 20, z: 82, rot: 180, w: 8, d: 6, capacity: 12 },
    { id: 'V11', kind: 'lounge', name: 'Business lounge', area: 'schengen', level: 'L2', x: 54, z: 26, rot: 180, w: 24, d: 14, capacity: 140 },
    { id: 'V12', kind: 'food', name: 'Food court', area: 'schengen', level: 'L2', x: 78, z: 34, rot: 180, w: 16, d: 8, hours: '05:00-21:00', capacity: 90 },
    { id: 'V13', kind: 'lounge', name: 'Non-Schengen lounge', area: 'nonschengen', level: 'L1', x: 66, z: 81, rot: 180, w: 14, d: 8, capacity: 50 }
  ].map(v => Object.assign(clone(VENUE_TYPES[v.kind] || {}), v));
  const connectors = [
    // ground floor to first floor, after security
    { id: 'T1', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 84.6, z: 14, rot: 0, len: 10 },
    { id: 'T2', kind: 'escalator', name: 'Escalator up', from: 'L0', to: 'L1', x: 87.2, z: 14, rot: 0, dir: 'up' },
    { id: 'T3', kind: 'escalator', name: 'Escalator up 2', from: 'L0', to: 'L1', x: 88.6, z: 14, rot: 0, dir: 'up' },
    { id: 'T4', kind: 'lift', name: 'Lift', from: 'L0', to: 'L1', x: 80, z: 30, rot: 0 },
    // first floor to the mezzanine
    { id: 'T5', kind: 'escalator', name: 'Escalator to the lounge', from: 'L1', to: 'L2', x: 80.6, z: 50, rot: 0, dir: 'up' },
    { id: 'T6', kind: 'escalator', name: 'Escalator from the lounge', from: 'L1', to: 'L2', x: 82, z: 50, rot: 0, dir: 'down' },
    { id: 'T7', kind: 'lift', name: 'Lounge lift', from: 'L1', to: 'L2', x: 86, z: 50, rot: 0 },
    // arrivals: down from the corridors to the ground floor
    { id: 'T8', kind: 'escalator', name: 'Arrivals escalator A', from: 'L0', to: 'L1', x: 1.6, z: 9.6, rot: 0, dir: 'down' },
    { id: 'T9', kind: 'stairs', name: 'Arrivals stairs A', from: 'L0', to: 'L1', x: 4.6, z: 9.6, rot: 0, len: 10 },
    { id: 'T10', kind: 'escalator', name: 'Arrivals escalator B', from: 'L0', to: 'L1', x: 1.6, z: 100.4, rot: 180, dir: 'down' },
    { id: 'T11', kind: 'stairs', name: 'Arrivals stairs B', from: 'L0', to: 'L1', x: 4.6, z: 100.4, rot: 180, len: 10 },
    { id: 'T12', kind: 'lift', name: 'Arrivals lift B', from: 'L0', to: 'L1', x: 7.5, z: 88, rot: 90 }
  ].map(c => Object.assign(clone(CONNECTOR_TYPES[c.kind]), c));

  // ---------------- the building: partitions as an underlay, with gaps where units sit in the line
  const gapsAlong = (axis, at, from, to, units) => {
    const iv = units.map(u => { const c = axis === 'z' ? u.z : u.x; return [c - u.w / 2, c + u.w / 2]; }).sort((a, b) => a[0] - b[0]);
    const segs = []; let cur = from;
    for (const v of iv) { if (v[0] - cur > 0.05) segs.push([cur, v[0]]); cur = Math.max(cur, v[1]); }
    if (to - cur > 0.05) segs.push([cur, to]);
    return segs.map(s => axis === 'z' ? [[at, r2(s[0])], [at, r2(s[1])]] : [[r2(s[0]), at], [r2(s[1]), at]]);
  };
  const apvs = stations.filter(s => s.kind === 'apv'), pc = stations.filter(s => s.z === 66 && s.level === 'L1');
  const arrLine = stations.filter(s => s.x === 10 && (s.flow === 'arr' || s.kind === 'oneway'));
  const grid = []; for (let x = 12; x < W; x += 12) grid.push([[x, 0], [x, D]]);
  const col = ([x, z]) => [[x - 0.4, z - 0.4], [x + 0.4, z - 0.4], [x + 0.4, z + 0.4], [x - 0.4, z + 0.4]];
  const hallCols = []; for (const x of [156, 180, 228, 252]) for (const z of [36, 60, 84]) hallCols.push([x, z]);
  const underlay = { schema: 'checkin-sim-underlay/1', name: 'Test terminal, three floors', source: 'built in', units: 'm', hall: { w: W, d: D, h: 16 },
    layers: [
      { name: 'Grid', role: 'reference', color: '#c3c9cf', polylines: grid, level: 'L0' },
      { name: 'Ground floor walls', role: 'wall', color: '#3b4754', thickness: 0.3, level: 'L0', polylines: [].concat(
        gapsAlong('z', X, 0, 45, apvs), [[[70, 0], [70, D]], [[70, 45], [X, 45]]],
        gapsAlong('z', 10, 0, D, arrLine), [[[0, 52], [10, 52]], [[10, 88], [46, 88]], [[52, 88], [70, 88]]]) },
      { name: 'Ground floor columns', role: 'obstacle', color: '#8d939b', level: 'L0', polygons: hallCols.concat([[30, 72], [58, 72], [90, 60]]).map(col) },
      { name: 'First floor grid', role: 'reference', color: '#c3c9cf', polylines: grid.filter(g => g[0][0] < 96), level: 'L1' },
      { name: 'First floor walls', role: 'wall', color: '#3b4754', thickness: 0.3, level: 'L1', polylines: [].concat(
        gapsAlong('x', 66, 0, 96, pc), [[[96, 0], [96, D]]], [[[7, 3.2], [7, 16.5], [0, 16.5]], [[7, 106.8], [7, 93.5], [0, 93.5]]]) },
      { name: 'Arrival corridors', role: 'glass', color: '#5b8db8', thickness: 0.15, level: 'L1', polylines: [[[7, 3.2], [96, 3.2]], [[7, 106.8], [96, 106.8]]] },
      { name: 'First floor columns', role: 'obstacle', color: '#8d939b', level: 'L1', polygons: [[24, 26], [70, 26], [24, 90], [58, 90]].map(col) }
    ] };

  // ---------------- airlines and the day: a morning bank, a midday lull, an afternoon bank
  const A = (o) => Object.assign({}, AIRLINE_DEFAULTS, o);
  const airlines = [
    A({ code: 'A', name: 'Airline A (network)', color: '#257de0', loungeShare: 0.1, sbd: true, sbdShare: 0.65, etagShare: 0.35, bagless: 0.35, bagsPerPax: 1.1, euShare: 0.85, bpShare: 0.05, boardModel: 'groups', groups: 4, priorityShare: 0.12, callInterval: 4, strict: true, ignoreShare: 0.25 }),
    A({ code: 'B', name: 'Airline B (low cost)', color: '#f47230', sbd: true, sbdShare: 0.5, etagShare: 0.2, bagless: 0.55, bagsPerPax: 1.0, euShare: 0.8, bpShare: 0.1, boardModel: 'zones', groups: 2, priorityShare: 0.15, callInterval: 5, strict: true, ignoreShare: 0.3, loungeShare: 0 }),
    A({ code: 'C', name: 'Airline C (holidays)', color: '#00b894', ciAlloc: 'flight', ciDesks: 3, bagless: 0.1, bagsPerPax: 1.35, euShare: 0.7, bpShare: 0.15, boardModel: 'free', groups: 1, priorityShare: 0, strict: false, ignoreShare: 0, loungeShare: 0.02, showMean: 150, ciOpen: 180, ciClose: 45 }),
    A({ code: 'D', name: 'Airline D (long haul)', color: '#6a4ce2', bagless: 0.08, bagsPerPax: 1.6, euShare: 0.45, bpShare: 0.25, boardModel: 'groups', groups: 5, priorityShare: 0.15, callInterval: 5, strict: true, ignoreShare: 0.2, loungeShare: 0.12, showMean: 170, ciOpen: 210, ciClose: 60 }),
    A({ code: 'E', name: 'Airline E (regional)', color: '#00838f', bagless: 0.45, bagsPerPax: 1.0, euShare: 0.9, bpShare: 0.2, boardModel: 'free', groups: 1, priorityShare: 0.05, strict: false, ignoreShare: 0, loungeShare: 0.04, showMean: 90 }),
    A({ code: 'F', name: 'Airline F (regional)', color: '#c2185b', bagless: 0.4, bagsPerPax: 1.0, euShare: 0.88, bpShare: 0.15, boardModel: 'free', groups: 1, priorityShare: 0.05, strict: false, ignoreShare: 0, loungeShare: 0.04, showMean: 90 })
  ];
  const ac = { A: 'A20N', B: 'B38M', C: 'A321', D: 'B752', E: 'AT76', F: 'DH8D' };
  const dep: any[] = [
    ['A', '05:55', 1], ['B', '06:00', 1], ['E', '06:05', 1], ['C', '06:10', 0], ['A', '06:25', 1], ['D', '06:40', 0], ['B', '06:45', 1], ['F', '06:50', 1],
    ['A', '07:05', 1], ['C', '07:15', 0], ['B', '07:30', 1], ['E', '07:40', 1], ['A', '07:55', 1], ['C', '08:10', 0], ['B', '08:25', 1], ['A', '08:45', 1],
    ['F', '09:20', 1], ['A', '09:50', 1], ['D', '10:15', 0], ['B', '10:40', 1], ['E', '11:10', 1], ['C', '11:30', 0],
    ['A', '12:10', 1], ['B', '12:35', 1], ['C', '12:55', 0], ['A', '13:20', 1], ['F', '13:35', 1], ['B', '13:50', 1], ['D', '14:10', 0], ['A', '14:30', 1]];
  const num = { A: 101, B: 201, C: 301, D: 401, E: 501, F: 601 };
  const flights = dep.map(([a, t, sch]) => { const id = a + num[a]; num[a] += 2; return { id, airline: a, std: t, pax: '', gate: '', schengen: !!sch, acType: ac[a], over: {} }; });
  const arr: any[] = [['A', '05:15', 1], ['C', '05:25', 0], ['B', '05:35', 1], ['E', '05:40', 1], ['D', '05:50', 0], ['A', '06:20', 1], ['B', '06:35', 1], ['F', '07:00', 1],
    ['C', '07:45', 0], ['A', '08:00', 1], ['B', '08:40', 1], ['E', '09:05', 1], ['A', '09:30', 1], ['C', '10:20', 0], ['B', '10:50', 1], ['F', '11:30', 1],
    ['A', '11:55', 1], ['D', '12:20', 0], ['B', '12:45', 1], ['C', '13:10', 0], ['E', '13:30', 1], ['A', '13:45', 1]];
  const arrivals = arr.map(([a, t, sch], i) => ({ id: a + (900 + i * 2), airline: a, sta: t, pax: '', from: '', schengen: !!sch, acType: ac[a], door: a === 'E' || a === 'F' ? 'D6' : '', carousel: '', over: {} }));

  // ---------------- the airport's own kinds of unit
  const templates = [
    { id: 'WRAP', kind: 'service', name: 'Bag wrapping', color: '#7b5ea7', flow: 'dep', after: 'start', share: 0.06, who: 'bags', tPax: 75, cv: 0.3, positions: 2, indiv: false, w: 2.4, d: 1.6, h: 1.2 },
    { id: 'DOCS', kind: 'service', name: 'Document check, long haul', color: '#455a64', flow: 'dep', after: 'passport', share: 1, who: 'all', airlines: 'D', tPax: 20, cv: 0.4, positions: 2, w: 3.2, d: 1.2, h: 1.1 },
    { id: 'PHARM', kind: 'venue', name: 'Pharmacy', color: '#2e7d32', capacity: 12, dwellMin: 3, dwellMax: 8, spend: 18, need: 0.05, like: 'shop', w: 6, d: 5, h: 2.8 },
    { id: 'PLAY', kind: 'venue', name: 'Children’s play area', color: '#f9a825', capacity: 25, dwellMin: 10, dwellMax: 25, spend: 0, need: 0.04, like: 'shop', seated: false, w: 8, d: 6, h: 1.2 },
    { id: 'CHAIR', kind: 'seat', name: 'Lounge chairs', color: '#5d4037', seats: 3, w: 2.4, d: 0.8, h: 0.45 },
    { id: 'CAFE', kind: 'prop', name: 'Coffee counter', color: '#6d4c41', w: 4, d: 2, h: 1.1, walkable: false },
    { id: 'CHARGE', kind: 'prop', name: 'Charging pillar', color: '#37474f', w: 0.6, d: 0.6, h: 1.4, walkable: false }
  ];

  return {
    schema: 'checkin-sim-scenario/3',
    name: 'Test terminal, three floors',
    hall: { w: W, d: D, h: 16, facade: 'glass' },
    walls: [
      { id: 'W1', kind: 'glass', level: 'L0', thickness: 0.15, height: 2.4, points: [[195, 99], [197, 101], [205, 101.6], [213, 101], [215, 99]] }
    ],
    levels: [
      { id: 'L0', name: 'Ground floor', elev: 0, bounds: { x0: 0, z0: 0, x1: W, z1: D } },
      { id: 'L1', name: 'First floor, airside', elev: 6, bounds: { x0: 0, z0: 0, x1: 96, z1: D } },
      { id: 'L2', name: 'Mezzanine, lounge and food court', elev: 11, bounds: { x0: 40, z0: 14, x1: 90, z1: 58 } }
    ],
    connectors, venues, templates,
    entrances: [
      { id: 'E1', name: 'Main entrance', x: 205, z: D, rot: 0, width: 16 },
      { id: 'E2', name: 'Taxi and bus entrance', x: 165, z: D, rot: 0, width: 8 },
      { id: 'E3', name: 'From the railway station', x: 100, z: D, rot: 0, width: 8 }
    ],
    exits: [{ id: 'X1', name: 'To security', x: X, z: 20, rot: 90, width: 4, flow: 'dep' }, { id: 'X2', name: 'Arrivals exit', x: 58, z: D, rot: 0, width: 10, flow: 'arr' }],
    counters, kiosks, stations, queues, zones, objects, underlay,
    airlines, flights, arrivals,
    modules: { finance: { v: 1, currency: '€', rateCheckin: 31, rateSecurity: 36, staffPerLane: 4, rateBoarding: 30, staffPerGate: 2, ratePassport: 0, kioskDay: 18, sbdDay: 50, laneDay: 140, egateDay: 40, paxCharge: 16, securityCharge: 8, deskHourCharge: 12, shopConcession: 0.22, foodConcession: 0.16 } },
    params: Object.assign(clone(base.params), { seed: 11 })
  };
}
