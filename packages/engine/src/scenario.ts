// Terminal flow engine — the sample terminal, normalising scenarios, unit templates, flight parameters.
import { AIRLINE_DEFAULTS, CONNECTOR_TYPES, DISPATCH, FLIGHT_KEYS, INDIV, KIND_NAMES, OBJ_TYPES, QUEUE_KINDS, RELIAB, STATION_TYPES, TPL_AFTER, TPL_DEFAULTS, VENUE_TYPES, acInfo, tplKey } from './catalogue';
import { clone } from './util';
import { isCustomQ } from './geometry';

export function normTemplates(s) {
  const seen = new Set();
  // filled in place, so an editor holding a template keeps holding the one in the scenario
  s.templates = (Array.isArray(s.templates) ? s.templates : []).filter(t => t && t.id && TPL_DEFAULTS[t.kind] && !seen.has(t.id) && seen.add(t.id));
  for (const t of s.templates) { const d = Object.assign({ name: t.id, color: '#5b6b7d', model: '', fit: 'stretch' }, clone(TPL_DEFAULTS[t.kind])); for (const k in d) if (t[k] == null) t[k] = d[k]; }
  for (const T of s.templates) if (T.kind === 'service' && TPL_AFTER[T.flow] && !TPL_AFTER[T.flow].includes(T.after)) T.after = TPL_AFTER[T.flow][T.flow === 'dep' ? 2 : 1];
}
// make each template a kind like the built-in ones, so names, defaults, queues and drawings work for it everywhere
export function registerTemplates(s) {
  for (const T of s.templates || []) {
    const k = tplKey(T.id);
    if (T.kind === 'service') {
      STATION_TYPES[k] = { name: T.name, w: +T.w, d: +T.d, tPax: +T.tPax, tPax2: +T.tPax2 || 0, cv: +T.cv || 0, failRate: +T.failRate || 0, tFail: +T.tFail || 0, tAfter: +T.tAfter || 0, positions: Math.max(1, T.positions | 0), tpl: T.id };
      KIND_NAMES[k] = T.name; if (T.indiv) INDIV[k] = 1; else delete INDIV[k];
      if (!QUEUE_KINDS.includes(k)) QUEUE_KINDS.push(k);
    } else if (T.kind === 'venue') VENUE_TYPES[k] = { name: T.name, w: +T.w, d: +T.d, capacity: Math.max(1, T.capacity | 0), dwellMin: +T.dwellMin, dwellMax: +T.dwellMax, spend: +T.spend || 0, like: T.like, seated: !!T.seated, tpl: T.id };
    else OBJ_TYPES[k] = { name: T.name, w: +T.w, d: +T.d, h: +T.h, walkable: T.kind === 'prop' && !!T.walkable, seats: T.kind === 'seat' ? Math.max(1, T.seats | 0) : 0, tpl: T.id };
  }
}
export function validateUnderlay(u) {
  if (!u || typeof u !== 'object') throw new Error('not a JSON object');
  if (u.schema !== 'checkin-sim-underlay/1') throw new Error('schema must be "checkin-sim-underlay/1"');
  if (u.units !== 'm') throw new Error('units must be "m"');
  if (!Array.isArray(u.layers)) throw new Error('"layers" must be a list');
  let n = 0; const warn = [];
  const ok = p => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 5000 && Math.abs(p[1]) <= 5000 && p[0] >= -500 && p[1] >= -500;
  u.layers.forEach((L, i) => {
    if (!L || !L.name) throw new Error('layer ' + (i + 1) + ' has no name');
    if (['reference', 'wall', 'obstacle', 'glass', 'window'].indexOf(L.role) < 0) throw new Error('layer "' + L.name + '": role must be reference, wall, glass, window or obstacle');
    if (L.color && !/^#[0-9a-fA-F]{6}$/.test(L.color)) throw new Error('layer "' + L.name + '": color must be #rrggbb');
    if (L.thickness != null && !(L.thickness >= 0.05 && L.thickness <= 2)) throw new Error('layer "' + L.name + '": thickness must be 0.05–2 m');
    for (const g of L.polylines || []) { if (!Array.isArray(g) || g.length < 2) throw new Error('layer "' + L.name + '": a polyline has fewer than 2 points'); g.forEach(p => { if (!ok(p)) throw new Error('layer "' + L.name + '": bad point ' + JSON.stringify(p)); }); n += g.length; }
    for (const g of L.polygons || []) {
      if (!Array.isArray(g) || g.length < 3) throw new Error('layer "' + L.name + '": a polygon has fewer than 3 points'); g.forEach(p => { if (!ok(p)) throw new Error('layer "' + L.name + '": bad point ' + JSON.stringify(p)); }); n += g.length;
      if (L.role === 'obstacle') { let a = 0; for (let k = 0, j = g.length - 1; k < g.length; j = k++) a += (g[j][0] + g[k][0]) * (g[j][1] - g[k][1]); if (Math.abs(a / 2) > 2000) warn.push('Layer "' + L.name + '" has a solid shape of ' + Math.round(Math.abs(a / 2)) + ' m², probably an outline that should be a wall or reference'); }
    }
  });
  if (n > 300000) throw new Error(n + ' points; the limit is 300,000');
  if (u.image && (typeof u.image.data !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(u.image.data))) throw new Error('image.data must be a PNG, JPEG or WebP data URL');
  return { points: n, warnings: warn };
}
// ---------- queue geometry (serpentine) ----------
// effective settings of one flight: built-in defaults < airline < flight overrides < scenario-wide values where the airline left them blank
export function flightParams(scn, f) {
  const a = (scn.airlines || []).find(x => x.code === f.airline) || {}, P = scn.params || {};
  const r = Object.assign({}, AIRLINE_DEFAULTS, a);
  const o = f.over || {}; for (const k of FLIGHT_KEYS) if (o[k] !== undefined && o[k] !== null && o[k] !== '') r[k] = o[k];
  for (const k of ['showMean', 'showSd', 'ciOpen', 'ciClose', 'arrDoorOpen', 'deboardRate', 'bagFirst', 'unloadRate', 'arrBagShare', 'arrBagsPerPax', 'meetShare']) if (r[k] == null || r[k] === '') r[k] = P[k];
  if (r.customsShare == null || r.customsShare === '') r.customsShare = f.schengen === false ? P.customsNonSch : P.customsSch;
  return r;
}
// passengers on a flight: the pax figure when given, otherwise seats × load factor
export function flightSeats(f) { if (+f.seats > 0) return +f.seats; const a = acInfo(f.acType); return a ? a.seats : 0; }
export function flightPax(scn, f) { if (f.pax !== '' && f.pax != null && isFinite(+f.pax) && +f.pax >= 0) return Math.round(+f.pax); return Math.round(flightSeats(f) * (+flightParams(scn, f).loadFactor || 0)); }

// ---------- default scenario ----------
export function defaultScenario() {
  // Sample terminal, 200 × 75 m on one level. Check-in hall on the right (x 100–200), security in the middle,
  // Schengen airside top-left, passport control across the middle, non-Schengen airside bottom-left.
  const X = 100; // check-in hall offset
  const counters = [];
  const groups: any[] = [[1, 3, 'manual', ['D']], [4, 7, 'manual', ['C']], [8, 10, 'manual', ['A', 'B']], [11, 14, 'sbd', ['A', 'B']]];
  for (const g of groups) for (let i = g[0]; i <= g[1]; i++) {
    const sbd = g[2] === 'sbd';
    counters.push({ id: 'C' + i, name: String(i), x: +(X + 30 + (i - 0.5) * 2.8).toFixed(2), z: 1.5, rot: 0, mode: g[2], airlines: g[3].slice(), hours: 'auto', positions: 1, tPax: sbd ? 35 : 70, tBag: sbd ? 45 : 22, tBP: 30, cv: 0.4, failRate: sbd ? 0.07 : 0 });
  }
  const kiosks = [];
  for (let i = 0; i < 6; i++) kiosks.push({ id: 'K' + (i + 1), name: 'K' + (i + 1), x: X + 99.35, z: +(21 + i * 1.8).toFixed(2), rot: 90, active: true, tPax: 25, tBag: 22, cv: 0.35, failRate: 0.03 });
  const cx = i => X + 30 + (i - 0.5) * 2.8;
  const st = (kind, id, name, x, z, rot, extra?) => Object.assign({ id, kind, name, x, z, rot, active: true, hours: 'auto' }, clone(STATION_TYPES[kind]), extra || {}, { name });
  const stations = [];
  for (let i = 0; i < 4; i++) stations.push(st('apv', 'S' + (i + 1), 'APV ' + (i + 1), X, 5 + i * 2, 270));
  for (let i = 0; i < 6; i++) stations.push(st('security', 'S' + (5 + i), 'Lane ' + (i + 1), 80, +(4 + i * 3.6).toFixed(1), 270, { hours: 'demand' }));
  [8, 10, 12, 14].forEach((x, i) => stations.push(st('egate', 'S' + (11 + i), 'E-gate ' + (i + 1), x, 46, 180)));
  [20, 23.4].forEach((x, i) => stations.push(st('passport-eu', 'S' + (15 + i), 'EU booth ' + (i + 1), x, 46, 180)));
  [30, 33.4, 36.8].forEach((x, i) => stations.push(st('passport', 'S' + (17 + i), 'Booth ' + (i + 1), x, 46, 180)));
  [14, 28, 42, 58].forEach((x, i) => stations.push(st('gate', 'G' + (i + 1), 'A' + (i + 1), x, 5, 0)));
  [17, 35, 55].forEach((x, i) => stations.push(st('gate', 'G' + (i + 5), 'B' + (i + 1), x, 70, 180)));
  // arrivals: doors from the air bridges into closed corridors (Schengen north, non-Schengen south), down to the baggage hall
  [14, 28, 42, 58].forEach((x, i) => stations.push(st('arrdoor', 'D' + (i + 1), 'Arrival door A' + (i + 1), x, 0.3, 0, { area: 'schengen' })));
  [17, 35, 55].forEach((x, i) => stations.push(st('arrdoor', 'D' + (i + 5), 'Arrival door B' + (i + 1), x, 74.7, 180, { area: 'nonschengen' })));
  [23.7, 25.2, 26.7].forEach((z, i) => stations.push(st('oneway', 'S' + (30 + i), 'One-way gate ' + (i + 1), 10, z, 90)));
  [44, 46.5, 49].forEach((z, i) => stations.push(st('passport', 'S' + (33 + i), 'Arrivals booth ' + (i + 1), 10, z, 90, { flow: 'arr' })));
  stations.push(st('passport-eu', 'S36', 'Arrivals EU booth', 10, 51.5, 90, { flow: 'arr' }));
  [53.3, 54.4].forEach((z, i) => stations.push(st('egate', 'S' + (37 + i), 'Arrivals e-gate ' + (i + 1), 10, z, 90, { flow: 'arr' })));
  [20, 32, 44].forEach((x, i) => stations.push(st('carousel', 'B' + (i + 1), 'Belt ' + (i + 1), x, 28, 0)));
  [36, 40].forEach((x, i) => stations.push(st('customs', 'S' + (40 + i), 'Customs ' + (i + 1), x, 53, 180)));
  const q = (id, name, kind, x, z, rot, L, lanes, w, flip, targets) => ({ id, name, kind, x, z, rot, L, lanes, w, flip, airlines: ['*'], targets, capOverride: 0 });
  const queues = [
    q('Q1', 'Airline D', 'manual', +((cx(1) + cx(3)) / 2).toFixed(2), 10, 0, 7.2, 5, 1.2, false, ['C1', 'C2', 'C3']),
    q('Q2', 'Airline C', 'manual', +((cx(4) + cx(7)) / 2).toFixed(2), 10, 0, 10, 5, 1.2, false, ['C4', 'C5', 'C6', 'C7']),
    q('Q3', 'A + B check-in', 'manual', +((cx(8) + cx(10)) / 2).toFixed(2), 9.4, 0, 7.2, 4, 1.2, false, ['C8', 'C9', 'C10']),
    q('Q4', 'Bag drop A + B', 'sbd', +((cx(11) + cx(14)) / 2).toFixed(2), 9.4, 0, 10, 4, 1.2, true, ['C11', 'C12', 'C13', 'C14']),
    q('Q5', 'Bag tag kiosks', 'kiosk', X + 93, 25.5, 90, 9, 3, 1.2, false, kiosks.map(k => k.id)),
    q('Q6', 'APV', 'apv', X + 4.5, 8, 270, 8, 5, 1.2, false, ['S1', 'S2', 'S3', 'S4']),
    q('Q7', 'Security', 'security', 91.6, 15, 270, 22, 6, 1.2, true, ['S5', 'S6', 'S7', 'S8', 'S9', 'S10']),
    q('Q8', 'E-gates', 'egate', 11, 41.7, 180, 8, 3, 1.2, false, ['S11', 'S12', 'S13', 'S14']),
    q('Q9', 'Passport EU', 'passport-eu', 21.7, 41.7, 180, 6.4, 3, 1.2, false, ['S15', 'S16']),
    q('Q10', 'Passport all', 'passport', 33.4, 41.1, 180, 9, 4, 1.2, false, ['S17', 'S18', 'S19'])
  ];
  stations.filter(s => s.kind === 'gate').forEach((g, i) => {
    const top = g.rot === 0;
    queues.push(q('Q' + (11 + i), 'Gate ' + g.name, 'board', g.x, top ? 8.2 : 66.8, top ? 0 : 180, 7, 2, 1.2, false, [g.id]));
  });
  queues.push(q('Q20', 'One-way gates', 'oneway', 5, 25.2, 0, 6, 1, 1.4, false, ['S30', 'S31', 'S32']));
  queues.push(q('Q21', 'Arrivals passport', 'passport', 5, 43.4, 0, 7, 3, 1.2, false, ['S33', 'S34', 'S35'])); // joined from the west, so a spill-over crowd builds away from the booths
  queues.push(q('Q22', 'Arrivals passport EU', 'passport-eu', 5, 49.8, 0, 6, 1, 1.2, false, ['S36']));
  queues.push(q('Q23', 'Arrivals e-gates', 'egate', 5.4, 54, 0, 6, 1, 1.2, false, ['S37', 'S38']));
  queues.push(q('Q24', 'Customs', 'customs', 38, 46.5, 90, 4.5, 1, 1.2, false, ['S40', 'S41']));
  const L1 = { level: 'L1' }; const up = o => Object.assign(o, L1);
  stations.filter(o => ['egate', 'passport-eu', 'passport', 'gate', 'arrdoor'].includes(o.kind) && o.flow !== 'arr').forEach(up);
  queues.filter(o => ['egate', 'passport-eu', 'passport', 'board'].includes(o.kind) && !/^Arrivals/.test(o.name)).forEach(up);
  const zones = [
    { id: 'Z1', name: 'Schengen departures', kind: 'schengen', level: 'L1', x: 41.5, z: 18.5, rot: 0, w: 49, d: 19 },
    { id: 'Z2', name: 'Non-Schengen departures', kind: 'nonschengen', level: 'L1', x: 38, z: 59, rot: 0, w: 60, d: 14 },
    { id: 'Z3', name: 'Welcomers', kind: 'meet', level: 'L0', x: 24, z: 66.5, rot: 0, w: 22, d: 9 }
  ];
  const objects = [];
  let oi = 1; const ob = (type, name, x, z, rot?, w?, d?, level?) => objects.push({ id: 'O' + (oi++), type, name, x, z, rot: rot || 0, w: w || OBJ_TYPES[type].w, d: d || OBJ_TYPES[type].d, level: level || 'L0' });
  // landside, ground floor
  ob('bench', 'Bench', X + 30, 40); ob('bench', 'Bench', X + 34, 40); ob('bench', 'Bench', X + 66, 40); ob('bench', 'Bench', X + 70, 40);
  ob('planter', 'Planter', X + 32, 42.2); ob('planter', 'Planter', X + 68, 42.2); ob('desk', 'Info desk', X + 50, 52, 180);
  ob('fids', 'Departures FIDS', X + 50, 30, 180); ob('fids', 'Departures FIDS', X + 50, 30.4, 0);
  ob('totem', 'Wayfinding totem', X + 40, 66); ob('totem', 'Wayfinding totem', X + 60, 66);
  ob('ad', 'Ad lightbox', X + 15, 40, 90); ob('ad', 'Ad lightbox', X + 85, 45, 270);
  ob('carpet', 'Entrance mat', X + 50, 72.5, 0, 12, 4);
  ob('guide', 'Guide line to security', 122, 16, 0, 36, 0.2);
  ob('fidsHang', 'Security FIDS', 92, 27, 0, 3, 0.3);
  // airside, first floor: Schengen seating rows, back to back
  for (const z of [12, 12.7, 19, 19.7, 25, 25.7]) for (const x of [20, 23, 30, 33, 41, 44, 52, 55, 62]) ob('bench', 'Seats', x, z, z % 1 ? 180 : 0, 2.4, 0.6, 'L1');
  for (const z of [55, 55.7, 62, 62.7]) for (const x of [11, 14, 26, 29, 40, 43, 56]) ob('bench', 'Seats', x, z, z % 1 ? 180 : 0, 2.4, 0.6, 'L1');
  // baggage hall, ground floor under the airside
  for (const x of [26, 38]) for (const z of [14, 42]) ob('bench', 'Seats', x, z, 90, 2.4, 0.6);
  ob('fids', 'Baggage FIDS', 14, 20, 90, 2.2, 0.4); ob('fids', 'Baggage FIDS', 14, 36, 90, 2.2, 0.4);
  ob('ad', 'Ad lightbox', 52, 20, 270, 1.4, 0.3); ob('totem', 'Exit totem', 50, 64, 0, 0.5, 0.5);
  ob('guide', 'Guide line to exit', 43, 66, 90, 14, 0.2);
  // meeting hall beyond customs: welcomers wait here behind a rail, by the doors from the baggage hall
  ob('barrier', 'Meeting rail', 36, 66, 90, 12, 0.1); ob('fids', 'Arrivals FIDS', 24, 60, 0, 2.2, 0.4);
  for (const x of [16, 20, 28, 32]) ob('bench', 'Seats', x, 71, 0, 2.4, 0.6);
  ob('fidsHang', 'Gate FIDS', 35, 10.5, 0, 3, 0.3, 'L1'); ob('fids', 'Gate FIDS', 64, 9, 0, 2.2, 0.4, 'L1'); ob('fidsHang', 'Gate FIDS', 35, 50, 180, 3, 0.3, 'L1');
  ob('totem', 'Gates A / passport', 40, 39, 0, 0.5, 0.5, 'L1'); ob('totem', 'Gates B', 20, 49, 0, 0.5, 0.5, 'L1');
  ob('ad', 'Ad lightbox', 36.5, 29.5, 0, 1.4, 0.3, 'L1'); ob('ad', 'Ad lightbox', 66, 30, 270, 1.4, 0.3, 'L1');
  ob('guide', 'Guide line to passport control', 53, 38.6, 0, 26, 0.2, 'L1');
  ob('carpet', 'Lounge carpet', 8, 26.5, 0, 11, 17, 'L1');
  const venues = [
    { id: 'V1', kind: 'lounge', name: 'Business lounge', area: 'schengen', level: 'L1', x: 8, z: 26.5, rot: 270, w: 18, d: 12 },
    { id: 'V2', kind: 'shop', name: 'Duty free', area: 'schengen', level: 'L1', x: 30, z: 33, rot: 180, w: 10, d: 7, hours: '04:30-21:00' },
    { id: 'V3', kind: 'food', name: 'Café-bar', area: 'schengen', level: 'L1', x: 45, z: 33, rot: 180, w: 12, d: 8, hours: '04:00-22:00' },
    { id: 'V4', kind: 'toilet', name: 'Toilets A', area: 'schengen', level: 'L1', x: 57, z: 34, rot: 180, w: 8, d: 6, capacity: 16 },
    { id: 'V5', kind: 'food', name: 'Café B', area: 'nonschengen', level: 'L1', x: 66, z: 57, rot: 90, w: 8, d: 8, capacity: 30 },
    { id: 'V6', kind: 'toilet', name: 'Toilets B', area: 'nonschengen', level: 'L1', x: 66, z: 67, rot: 90, w: 6, d: 6, capacity: 8 }
  ].map(v => Object.assign(clone(VENUE_TYPES[v.kind]), v));
  const connectors = [
    { id: 'T1', kind: 'escalator', name: 'Escalator up', from: 'L0', to: 'L1', x: 71.2, z: 12, rot: 0, dir: 'up' },
    { id: 'T2', kind: 'escalator', name: 'Escalator down', from: 'L0', to: 'L1', x: 72.6, z: 12, rot: 0, dir: 'down' },
    { id: 'T3', kind: 'stairs', name: 'Stairs', from: 'L0', to: 'L1', x: 68.6, z: 12, rot: 0, len: 10 },
    { id: 'T4', kind: 'lift', name: 'Lift', from: 'L0', to: 'L1', x: 64, z: 24, rot: 0 },
    { id: 'T5', kind: 'escalator', name: 'Arrivals escalator A', from: 'L0', to: 'L1', x: 1.6, z: 9.6, rot: 0, dir: 'down' },
    { id: 'T6', kind: 'stairs', name: 'Arrivals stairs A', from: 'L0', to: 'L1', x: 4.6, z: 9.6, rot: 0, len: 10 },
    { id: 'T7', kind: 'escalator', name: 'Arrivals escalator B', from: 'L0', to: 'L1', x: 1.6, z: 65.4, rot: 180, dir: 'down' },
    { id: 'T8', kind: 'stairs', name: 'Arrivals stairs B', from: 'L0', to: 'L1', x: 4.6, z: 65.4, rot: 180, len: 10 }
  ].map(c => Object.assign(clone(CONNECTOR_TYPES[c.kind]), c));
  // building walls as an underlay: outer shell drawn by the hall; partitions here, with gaps where units sit in the line
  const gapsAlong = (axis, at, from, to, units) => {
    const iv = units.map(u => { const c = axis === 'z' ? u.z : u.x; return [c - u.w / 2, c + u.w / 2]; }).sort((a, b) => a[0] - b[0]);
    const segs = []; let cur = from;
    for (const v of iv) { if (v[0] - cur > 0.05) segs.push([cur, v[0]]); cur = Math.max(cur, v[1]); }
    if (to - cur > 0.05) segs.push([cur, to]);
    return segs.map(s => axis === 'z' ? [[at, +s[0].toFixed(2)], [at, +s[1].toFixed(2)]] : [[+s[0].toFixed(2), at], [+s[1].toFixed(2), at]]);
  };
  const apvs = stations.filter(s => s.kind === 'apv'), pc = stations.filter(s => s.z === 46 && s.level === 'L1'), arrLine = stations.filter(s => s.x === 10 && s.flow === 'arr' || s.kind === 'oneway');
  const grid = []; for (let x = 12; x < 200; x += 12) grid.push([[x, 0], [x, 75]]);
  const col = ([x, z]) => [[x - 0.3, z - 0.3], [x + 0.3, z - 0.3], [x + 0.3, z + 0.3], [x - 0.3, z + 0.3]];
  const underlay = { schema: 'checkin-sim-underlay/1', name: 'Sample terminal, two floors', source: 'built in', units: 'm', hall: { w: 200, d: 75, h: 12 },
    layers: [
      { name: 'Grid', role: 'reference', color: '#c3c9cf', polylines: grid, level: 'L0' },
      { name: 'Ground floor walls', role: 'wall', color: '#3b4754', thickness: 0.3, level: 'L0', polylines: [].concat(gapsAlong('z', X, 0, 75, apvs), [[[55, 30], [100, 30]], [[55, 0], [55, 75]]], gapsAlong('z', 10, 0, 75, arrLine), [[[0, 35], [10, 35]], [[10, 58], [40, 58]], [[46, 58], [55, 58]]]) },
      { name: 'Ground floor columns', role: 'obstacle', color: '#8d939b', level: 'L0', polygons: [[124, 30], [176, 30], [62, 4]].map(col) },
      { name: 'First floor grid', role: 'reference', color: '#c3c9cf', polylines: grid.filter(g => g[0][0] < 76), level: 'L1' },
      { name: 'First floor walls', role: 'wall', color: '#3b4754', thickness: 0.3, level: 'L1', polylines: [].concat(gapsAlong('x', 46, 0, 76, pc), [[[76, 0], [76, 75]]], [[[7, 3.2], [7, 16.5], [0, 16.5]], [[7, 71.8], [7, 58.5], [0, 58.5]]]) },
      { name: 'Arrival corridors', role: 'glass', color: '#5b8db8', thickness: 0.15, level: 'L1', polylines: [[[7, 3.2], [76, 3.2]], [[7, 71.8], [76, 71.8]]] },
      { name: 'First floor columns', role: 'obstacle', color: '#8d939b', level: 'L1', polygons: [[26.5, 22.4], [48, 22.4], [24, 50.5], [48, 50.5]].map(col) }
    ] };
  const fl: any[] = [['A', '05:50', 180, 1], ['C', '06:00', 189, 1], ['B', '06:10', 174, 1], ['D', '06:15', 150, 0], ['C', '06:30', 160, 1], ['A', '06:45', 186, 1], ['D', '07:00', 140, 0], ['B', '07:30', 168, 1], ['C', '08:10', 189, 0], ['A', '08:30', 150, 1],
    ['D', '09:00', 120, 0], ['C', '09:20', 170, 1], ['B', '09:45', 160, 1], ['A', '10:30', 186, 1], ['C', '11:00', 150, 0], ['D', '11:20', 130, 0], ['B', '11:45', 140, 1], ['A', '12:15', 180, 1], ['C', '12:40', 165, 1], ['D', '13:00', 120, 0]];
  const num = { A: 101, B: 201, C: 301, D: 401 };
  const flights = fl.map(([a, t, pax, sch]) => { const id = a + (num[a]); num[a] += 2; return { id, airline: a, std: t, pax, gate: '', schengen: !!sch, acType: { A: 'A320', B: 'B738', C: 'B738', D: 'A320' }[a], over: {} }; });
  const arrivals = (<any[]>[['A', '05:10', 150, 1], ['C', '05:20', 160, 1], ['B', '05:35', 140, 1], ['D', '05:40', 120, 0], ['B', '06:25', 165, 1], ['D', '06:35', 130, 0], ['A', '07:55', 170, 1], ['C', '08:40', 150, 0], ['B', '09:05', 150, 1], ['D', '10:35', 110, 0], ['A', '11:40', 160, 1], ['C', '12:05', 140, 1]]
    ).map(([a, t, pax, sch], i) => ({ id: a + (900 + i * 2), airline: a, sta: t, pax, from: '', schengen: !!sch, acType: { A: 'A320', B: 'B738', C: 'B738', D: 'A320' }[a], door: '', carousel: '', over: {} }));
  return {
    schema: 'checkin-sim-scenario/3',
    name: 'Sample terminal, two floors',
    hall: { w: 200, d: 75, h: 12, facade: 'glass' },
    walls: [{ id: 'W1', kind: 'glass', level: 'L0', thickness: 0.15, height: 2.4, points: [[145, 55.5], [147, 57.2], [150, 57.8], [153, 57.2], [155, 55.5]] }],
    levels: [{ id: 'L0', name: 'Ground floor', elev: 0, bounds: { x0: 0, z0: 0, x1: 200, z1: 75 } }, { id: 'L1', name: 'First floor, airside', elev: 6, bounds: { x0: 0, z0: 0, x1: 76, z1: 75 } }],
    connectors, venues,
    entrances: [{ id: 'E1', name: 'Entrance', x: X + 50, z: 75, rot: 0, width: 12 }],
    exits: [{ id: 'X1', name: 'To security', x: X, z: 16, rot: 90, width: 4, flow: 'dep' }, { id: 'X2', name: 'Arrivals exit', x: 46, z: 75, rot: 0, width: 8, flow: 'arr' }],
    counters, kiosks, stations, queues, zones, objects, underlay,
    airlines: [
      Object.assign({}, AIRLINE_DEFAULTS, { loungeShare: 0.08, code: 'A', name: 'Airline A', color: '#257de0', sbd: true, sbdShare: 0.65, etagShare: 0.35, bagless: 0.35, bagsPerPax: 1.15, euShare: 0.85, bpShare: 0.05, boardModel: 'groups', groups: 4, priorityShare: 0.12, callInterval: 4, strict: true, ignoreShare: 0.25 }),
      Object.assign({}, AIRLINE_DEFAULTS, { code: 'B', name: 'Airline B', color: '#f47230', sbd: true, sbdShare: 0.5, etagShare: 0.15, bagless: 0.3, bagsPerPax: 1.1, euShare: 0.8, bpShare: 0.08, boardModel: 'zones', groups: 3, priorityShare: 0.08, callInterval: 5, strict: false, ignoreShare: 0.3 }),
      Object.assign({}, AIRLINE_DEFAULTS, { code: 'C', name: 'Airline C', color: '#00b894', ciAlloc: 'flight', ciDesks: 2, bagless: 0.4, bagsPerPax: 1.05, euShare: 0.65, bpShare: 0.12, boardModel: 'free', groups: 1, priorityShare: 0, strict: false, ignoreShare: 0 }),
      Object.assign({}, AIRLINE_DEFAULTS, { code: 'D', name: 'Airline D', color: '#6a4ce2', bagless: 0.2, bagsPerPax: 1.3, euShare: 0.55, bpShare: 0.2, boardModel: 'groups', groups: 3, priorityShare: 0.1, callInterval: 5, strict: false, ignoreShare: 0.35 })
    ],
    flights, arrivals,
    params: {
      seed: 7, dt: 0.25, demandScale: 1, detail: 'people', femaleShare: 0.5, toiletFemaleFactor: 1.5, exitPathFollow: 0.75, exitPathLeave: 0.15, days: 1,
      breakdowns: true, helpPax: 120, staffDelay: 5, staffClose: 10, sbdGiveUp: 8,
      showMean: 120, showSd: 30, ciOpen: 150, ciClose: 40,
      groupDist: [0.52, 0.28, 0.09, 0.08, 0.03],
      trolleyShare: 0.15, backpackShare: 0.45,
      walkSpeed: 1.25, exitFlow: 1.5, exitSwitch: 0.4, queueSpeed: 0.75, reactMin: 0.4, reactMax: 1.4, gap: 0.45, startGap: 0.45,
      bubble: 0.9, densityLimit: 1.0, minAisle: 2.0,
      targets: { manual: 20, bp: 15, sbd: 10, kiosk: 5, apv: 5, security: 10, egate: 5, 'passport-eu': 10, passport: 15, board: 15, oneway: 3, customs: 10, claim: 15 },
      escortShare: 0.2, escortMax: 3, farewellMin: 1, farewellMax: 4,
      egateShare: 0.6, seatShare: 0.75, crowdOneLine: 0.4, crowdLineLen: 4.5, upstreamMin: 0, callReactMax: 4, earlyMax: 15,
      needToilet: 0.28, needShop: 0.45, needFood: 0.4, personaMix: { business: 0.15, leisure: 0.45, shopper: 0.15, budget: 0.15, anxious: 0.1 }, prmShare: 0.02, liftShare: 0.04, guideCost: 0.75,
      // arrivals
      arrDoorOpen: 3, deboardRate: 18, bagFirst: 12, unloadRate: 25, arrBagShare: 0.55, arrBagsPerPax: 1.15, pickupSec: 15,
      customsSch: 0.01, customsNonSch: 0.06, busCap: 60, busRide: 4, busGap: 2,
      meetShare: 0.35, meetMax: 3, meetEarlyMin: 5, meetEarlyMax: 30, greetMin: 0.5, greetMax: 1.5
    }
  };
}

export function normalize(scn) {
  const d = defaultScenario();
  const s = clone(scn);
  s.hall = Object.assign({}, d.hall, s.hall || {});
  s.params = Object.assign({}, d.params, s.params || {});
  s.params.targets = Object.assign({}, d.params.targets, (scn.params || {}).targets || {});
  s.params.personaMix = Object.assign({}, d.params.personaMix, (scn.params || {}).personaMix || {});
  for (const k of ['entrances', 'exits', 'counters', 'kiosks', 'queues', 'airlines', 'flights', 'objects', 'stations', 'zones', 'arrivals', 'levels', 'connectors', 'venues', 'walls', 'paths', 'dims']) if (!Array.isArray(s[k])) s[k] = [];
  s.paths = s.paths.filter(w => Array.isArray(w.points) && w.points.length >= 2).map(w => Object.assign({ units: [], next: '' }, w));
  s.dims = s.dims.filter(d => Array.isArray(d.points) && d.points.length === 2).map(d => Object.assign({ offset: 0.6, text: '' }, d));
  s.walls = s.walls.filter(w => Array.isArray(w.points) && w.points.length >= 2).map(w => Object.assign({ kind: 'wall', thickness: 0.25 }, w));
  if (!s.levels.length) s.levels = [{ id: 'L0', name: 'Ground floor', elev: 0 }];
  s.connectors = s.connectors.map(c => Object.assign({ active: true, from: s.levels[0].id, to: (s.levels[1] || s.levels[0]).id }, clone(CONNECTOR_TYPES[c.kind] || CONNECTOR_TYPES.stairs), c));
  normTemplates(s); registerTemplates(s);
  s.venues = s.venues.map(v => Object.assign({ active: true, area: 'schengen' }, clone(VENUE_TYPES[v.kind] || VENUE_TYPES.shop), v));
  if (s.underlay === undefined) s.underlay = null;
  s.airlines = s.airlines.map(a => Object.assign({}, AIRLINE_DEFAULTS, a));
  s.stations = s.stations.map(o => Object.assign({ active: true, hours: 'auto' }, clone(STATION_TYPES[o.kind] || STATION_TYPES.gate), o));
  s.flights.forEach(f => { if (f.schengen === undefined) f.schengen = true; if (f.gate === undefined) f.gate = ''; if (!f.over || typeof f.over !== 'object') f.over = {}; });
  s.queues.forEach(q => { if (q.gaps !== undefined) { q.gaps = Array.isArray(q.gaps) ? q.gaps.filter(g => g && isFinite(+g.s) && +g.s >= 0 && (g.side === 'L' || g.side === 'R')).map(g => ({ s: +(+g.s).toFixed(2), side: g.side, ...(isFinite(+g.w) && +g.w > 0.3 ? { w: +(+g.w).toFixed(2) } : {}) })) : []; if (!q.gaps.length || !isCustomQ(q)) delete q.gaps; } });
  s.queues.forEach(q => { if (q.open !== undefined && !(Array.isArray(q.open) && q.open.every(k => typeof k === 'string' && /^[LR]\d+$/.test(k)))) delete q.open; });
  s.queues.forEach(q => { if (q.path !== undefined && !(Array.isArray(q.path) && q.path.length >= 2 && q.path.every(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])))) delete q.path; });
  s.counters.forEach(c => { if (c.tBP == null) c.tBP = 30; if (c.mtbf == null) { c.mtbf = RELIAB.sbd[0]; c.mttr = RELIAB.sbd[1]; } if (c.hours == null) c.hours = 'auto'; });
  s.kiosks.forEach(k => { if (k.mtbf == null) { k.mtbf = RELIAB.kiosk[0]; k.mttr = RELIAB.kiosk[1]; } if (k.hours == null) k.hours = 'auto'; });
  s.stations.forEach(o => { if (o.mtbf == null) { const r = RELIAB[o.kind]; o.mtbf = r ? r[0] : 0; o.mttr = r ? r[1] : 0; } });
  s.venues.forEach(v => { if (v.hours == null) v.hours = 'auto'; if (v.kind === 'toilet' && v.capF == null) { v.capF = Math.ceil((+v.capacity || 10) / 2); v.capM = (+v.capacity || 10) - v.capF; } });
  s.arrivals.forEach(f => { if (f.schengen === undefined) f.schengen = true; if (f.door === undefined) f.door = ''; if (f.carousel === undefined) f.carousel = ''; if (!f.over || typeof f.over !== 'object') f.over = {}; });
  s.queues.forEach(q => { if (!DISPATCH[q.dispatch]) q.dispatch = 'free'; });
  return s;
}

// ---------- passengers ----------
export function makePartyShape(rnd, P, bagsPerPax, withBags) {
  const gd = P.groupDist; let r = rnd(), size = 1, acc = 0, tot = gd.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < gd.length; i++) { acc += gd[i] / tot; if (r <= acc) { size = i + 1; break; } size = i + 1; }
  const mem = []; let bags = 0;
  for (let i = 0; i < size; i++) {
    let nb = 0;
    if (withBags) { const kid = size >= 3 && i >= 2; nb = kid ? (rnd() < 0.4 ? 1 : 0) : (rnd() < Math.max(0, bagsPerPax - 1) ? 2 : 1); }
    bags += nb; mem.push({ bags: nb, bp: rnd() < P.backpackShare, cabin: !withBags && rnd() < 0.6 });
  }
  if (withBags && bags === 0) { mem[0].bags = 1; bags = 1; }
  const trolley = withBags && rnd() < P.trolleyShare * (size > 1 ? 1.6 : 0.8);
  return { size, mem, bags, trolley };
}
