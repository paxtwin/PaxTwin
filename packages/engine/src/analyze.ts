// Terminal flow engine — layout checks and queue capacities (no simulation).
import { KIND_NAMES, PKIND, flowOf, lvOf } from './catalogue';
import { connectorPts, connectorRect, counterRect, entrancePoint, formation, kioskRect, objectRect, queueGeometry, queueRect, rectCorners, stationRect, venueDoor, venueRect } from './geometry';
import { Grid } from './grid';
import { flightParams, makePartyShape, normalize } from './scenario';
import { acceptsAirline, inPoly, mulberry32, polyDist, segX, tf } from './util';

// ---------- analysis: geometry, capacity, spatial warnings ----------
export function avgPartyLen(scn, perRow) {
  // expected footprint using a deterministic sample of parties
  const rnd = mulberry32(99); let tot = 0, pax = 0; const N = 300, P = scn.params;
  for (let i = 0; i < N; i++) { const p = makePartyShape(rnd, P, 1.1, true); const f = formation(p, perRow); tot += f.len + P.gap; pax += p.size; }
  return { len: tot / N, paxPerParty: pax / N };
}
export function queueCapacity(scn, q, g) {
  const a = avgPartyLen(scn, g.perRow);
  const parties = Math.floor(g.len / a.len);
  return { parties, pax: Math.round(parties * a.paxPerParty), pathLen: g.len, perRow: g.perRow };
}
export function analyze(scnIn) {
  const scn = normalize(scnIn), P = scn.params, warnings = [];
  const geo = {}, caps = {};
  for (const q of scn.queues) { geo[q.id] = queueGeometry(q); caps[q.id] = queueCapacity(scn, q, geo[q.id]); }
  const objs = [];
  for (const q of scn.queues) objs.push({ id: q.id, name: 'Queue ' + (q.name || q.id), o: q, r: queueRect(q), kind: 'queue' });
  for (const c of scn.counters) objs.push({ id: c.id, name: 'Counter ' + (c.name || c.id), o: c, r: counterRect(c), kind: 'counter' });
  for (const k of scn.kiosks) objs.push({ id: k.id, name: 'Kiosk ' + (k.name || k.id), o: k, r: kioskRect(k), kind: 'kiosk' });
  for (const o of scn.objects || []) objs.push({ id: o.id, name: (o.name || 'Object') + ' ' + o.id, o, r: objectRect(o), kind: 'object' });
  for (const o of scn.stations || []) objs.push({ id: o.id, name: o.name || o.id, o, r: stationRect(o), kind: 'station' });
  for (const o of scn.venues || []) objs.push({ id: o.id, name: o.name || o.id, o, r: venueRect(o), kind: 'venue' });
  for (const o of scn.connectors || []) objs.push({ id: o.id, name: o.name || o.id, o, r: connectorRect(o), kind: 'connector' });
  const W = scn.hall.w, D = scn.hall.d;
  const polys = objs.map(ob => rectCorners(ob.o, ob.r));
  objs.forEach((ob, i) => { for (const c of polys[i]) if (c[0] < -0.05 || c[1] < -0.05 || c[0] > W + 0.05 || c[1] > D + 0.05) { warnings.push({ level: 'error', ids: [ob.id], msg: ob.name + ' is outside the hall' }); break; } });
  const LB = {}; for (const L of scn.levels || []) LB[L.id] = L.bounds;
  objs.forEach((ob, i) => {
    const lvs = ob.kind === 'connector' ? [ob.o.from, ob.o.to] : [lvOf(ob.o)];
    for (const lv of lvs) { const B = LB[lv]; if (!B) continue; if (polys[i].some(c => c[0] < B.x0 - 0.05 || c[1] < B.z0 - 0.05 || c[0] > B.x1 + 0.05 || c[1] > B.z1 + 0.05)) { const L = scn.levels.find(l => l.id === lv); warnings.push({ level: 'error', ids: [ob.id], msg: ob.name + ' sticks out of ' + (L.name || lv) }); break; } }
  });
  for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) {
    const a = objs[i], b = objs[j];
    if (a.kind !== 'queue' && b.kind !== 'queue') continue; // counter rows/kiosk banks sit side by side by design
    const la = a.kind === 'connector' ? [a.o.from, a.o.to] : [lvOf(a.o)], lb = b.kind === 'connector' ? [b.o.from, b.o.to] : [lvOf(b.o)];
    if (!la.some(x => lb.indexOf(x) >= 0)) continue; // different floors
    const d = polyDist(polys[i], polys[j]);
    if (d < 0.01) warnings.push({ level: 'error', ids: [a.id, b.id], msg: a.name + ' overlaps ' + b.name });
    else if (a.kind === 'queue' && b.kind === 'queue' && d < P.minAisle) warnings.push({ level: 'warn', ids: [a.id, b.id], msg: 'Aisle between ' + a.name + ' and ' + b.name + ' is ' + d.toFixed(1) + ' m (min ' + P.minAisle + ' m)' });
  }
  for (const w of scn.walls || []) for (const q of scn.queues) {
    if (lvOf(w) !== lvOf(q)) continue; const poly = rectCorners(q, queueRect(q));
    let hit = false; for (let k = 1; k < w.points.length && !hit; k++) for (let e = 0; e < 4 && !hit; e++) if (segX(w.points[k - 1], w.points[k], poly[e], poly[(e + 1) % 4]) || inPoly(w.points[k], poly)) hit = true;
    if (hit) warnings.push({ level: 'error', ids: [q.id, w.id], msg: 'A wall runs through queue ' + (q.name || q.id) });
  }
  for (const q of scn.queues) {
    if (q.w < 0.9 && P.trolleyShare > 0) warnings.push({ level: 'warn', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ': lanes ' + q.w + ' m wide are too narrow for trolleys (≥ 0.9 m)' });
    if (!q.targets || !q.targets.length) warnings.push({ level: 'error', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ' has no counters or kiosks assigned' });
    for (const t of q.targets || []) {
      const c = scn.counters.find(x => x.id === t), k = scn.kiosks.find(x => x.id === t), sn = (scn.stations || []).find(x => x.id === t);
      const pk = c ? (c.mode === 'closed' ? q.kind : c.mode) : k ? 'kiosk' : sn ? PKIND(sn.kind) : null;
      if (pk && pk !== q.kind) warnings.push({ level: 'warn', ids: [q.id, t], msg: 'Queue ' + (q.name || q.id) + ' (' + (KIND_NAMES[q.kind] || q.kind) + ') feeds ' + ((c || k || sn).name || t) + ', which is ' + (KIND_NAMES[pk] || pk) });
    }
  }
  // priority only: a step where every unit (or every queue) is for priority passengers leaves everyone else without it
  { const units = [...(scn.counters || []).map(c => ({ o: c, k: c.mode })), ...(scn.kiosks || []).map(k => ({ o: k, k: 'kiosk' })), ...(scn.stations || []).filter(o => o.kind !== 'gate' && o.kind !== 'arrdoor').map(o => ({ o, k: o.kind }))].filter(u => u.o.active !== false && u.k && u.k !== 'closed');
    const kinds = {}; for (const u of units) (kinds[u.k] || (kinds[u.k] = [])).push(u.o);
    for (const k in kinds) if (kinds[k].every(o => o.priority)) warnings.push({ level: 'warn', ids: kinds[k].map(o => o.id), msg: 'Every ' + (KIND_NAMES[k] || k) + ' unit is priority only: other passengers will skip this step' });
    for (const k in kinds) { const qs = scn.queues.filter(q => q.kind === k); if (qs.length && qs.every(q => q.priority)) warnings.push({ level: 'warn', ids: qs.map(q => q.id), msg: 'Every ' + (KIND_NAMES[k] || k) + ' queue is priority only: other passengers will skip this step' }); }
    for (const q of scn.queues) if (!q.priority && (q.targets || []).length) { const ts = q.targets.map(t => units.find(u => u.o.id === t) || (scn.stations || []).find(o => o.id === t)).filter(Boolean).map(u => u.o || u); if (ts.length && ts.every(o => o.priority)) warnings.push({ level: 'warn', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ' feeds only priority-only units: mark the queue priority only too, or other passengers can\'t use it' }); }
    for (const g of (scn.stations || []).filter(o => o.kind === 'gate' && !o.priority && o.use !== 'arr')) { const qs = scn.queues.filter(q => q.kind === 'board' && (q.targets || []).includes(g.id)); if (qs.length && qs.every(q => q.priority)) warnings.push({ level: 'warn', ids: [g.id], msg: 'Gate ' + (g.name || g.id) + ': its only boarding queue is priority only, so everyone else bunches up in front of the scanners; leave room there (if there is none, everyone uses the priority queue)' }); }
    for (const v of scn.venues || []) if (v.priority && v.kind === 'toilet' && !(scn.venues || []).some(x => x.kind === 'toilet' && !x.priority && x.area === v.area)) warnings.push({ level: 'warn', ids: [v.id], msg: 'The only toilets in this area are priority only' }); }
  for (const g of (scn.stations || []).filter(o => o.kind === 'gate' && o.use !== 'arr')) if (!scn.queues.some(q => q.kind === 'board' && (q.targets || []).includes(g.id))) warnings.push({ level: 'warn', ids: [g.id], msg: 'Gate ' + g.name + ' has no boarding queue: passengers will bunch up loosely in front of its scanners (one line, or one per side)' });
  for (const z of scn.zones || []) for (const g of (scn.stations || []).filter(o => o.kind === 'gate')) void 0;
  if ((scn.flights || []).some(f => !f.schengen) && !(scn.stations || []).some(o => o.kind === 'passport' || o.kind === 'passport-eu' || o.kind === 'egate')) warnings.push({ level: 'warn', ids: [], msg: 'Non-Schengen flights but no passport control in the layout' });
  // required steps: every passenger who must pass a check needs a queue that takes them (flow, airline, EU or not);
  // without one the simulation lets them go on without it, which makes the results look better than they are
  { const unitsOf = id => (scn.stations || []).find(o => o.id === id) || scn.counters.find(o => o.id === id) || scn.kiosks.find(o => o.id === id);
    const H: any = { dep: {}, arr: {} };
    for (const o of scn.stations || []) if (o.active !== false) H[flowOf(o)][o.kind] = true;
    const serving = (kind, flow) => scn.queues.filter(q => q.kind === kind && !q.priority && (q.targets || []).some(t => { const u = unitsOf(t); return u && u.active !== false && !u.priority && flowOf(u) === flow; }));
    const need = {}; // "kind|flow|who" → { airlines, flights }
    const add = (kind, flow, who, f) => { const k = kind + '|' + flow + '|' + who, e = need[k] || (need[k] = { kind, flow, who, al: new Set(), n: 0 }); e.al.add(f.airline); e.n++; };
    for (const f of scn.flights || []) {
      const fp = flightParams(scn, f), eu = fp.euShare != null ? +fp.euShare : 0.7;
      for (const k of ['apv', 'security']) if (H.dep[k]) add(k, 'dep', '', f);
      if (f.schengen === false && (H.dep.egate || H.dep.passport || H.dep['passport-eu'])) { if (eu < 1) add('passport', 'dep', 'non-EU', f); if (eu > 0) add('passport-eu', 'dep', 'EU', f); }
    }
    for (const f of scn.arrivals || []) {
      const fp = flightParams(scn, f), eu = fp.euShare != null ? +fp.euShare : 0.7;
      if (f.schengen === false) { if (H.arr.egate || H.arr.passport || H.arr['passport-eu']) { if (eu < 1) add('passport', 'arr', 'non-EU', f); if (eu > 0) add('passport-eu', 'arr', 'EU', f); } }
      else if (H.arr.oneway) add('oneway', 'arr', '', f);
    }
    for (const e of Object.values<any>(need)) {
      const kinds = e.kind === 'passport-eu' ? ['passport-eu', 'passport', 'egate'] : [e.kind]; // EU passengers may use any booth (or the e-gates)
      const qs = kinds.flatMap(k => serving(k, e.flow));
      const missing = [...e.al].filter(a => !qs.some(q => acceptsAirline(q.airlines, a)));
      if (!missing.length) continue;
      const step = e.kind === 'passport-eu' ? 'passport control' : (KIND_NAMES[e.kind] || e.kind), who = (e.flow === 'arr' ? 'arriving ' : 'departing ') + (e.who ? e.who + ' ' : '') + 'passengers';
      warnings.push({ level: 'error', ids: [], msg: `No queue takes ${who} of ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ' and others' : ''} to ${step}: they would skip it.` + (e.kind === 'passport' ? ' Non-EU passengers need booths for all passports, not only EU booths or e-gates.' : ' Check the queue\'s airlines and Who, and that it feeds open units.') });
    }
  }
  // reachability, level by level: from the entrance, or from where stairs, escalators and lifts arrive
  const grids = {};
  for (const L of scn.levels) grids[L.id] = new Grid(scn, { level: L.id });
  if (!scn.entrances.length) warnings.push({ level: 'error', ids: [], msg: 'No entrance defined' });
  for (const L of scn.levels) {
    const gp = new Grid(scn, { level: L.id, passStations: true }), src = [];
    for (const e of scn.entrances) if (lvOf(e) === L.id) src.push(entrancePoint(e, scn, 0.5));
    for (const c of scn.connectors) { if (c.active === false) continue; const pts = connectorPts(c); if (c.to === L.id) src.push(pts[1]); if (c.from === L.id && c.kind !== 'escalator') src.push(pts[0]); if (c.from === L.id && c.kind === 'escalator' && c.dir === 'down') src.push(pts[0]); }
    if (!src.length) { if (scn.queues.some(q => lvOf(q) === L.id)) warnings.push({ level: 'error', ids: [], msg: (L.name || L.id) + ' has no entrance and no stairs, escalator or lift arriving' }); continue; }
    const f = gp.field(src);
    for (const q of scn.queues) { if (lvOf(q) !== L.id) continue; const k = gp.idx(geo[q.id].entry[0], geo[q.id].entry[1]); if (k < 0 || gp.blocked[k] || !isFinite(f.dist[k])) warnings.push({ level: 'error', ids: [q.id], msg: 'Queue ' + (q.name || q.id) + ': entry cannot be reached' }); }
    for (const v of scn.venues) { if (lvOf(v) !== L.id || v.active === false) continue; const d = venueDoor(v), k = gp.nearestFree(d[0], d[1]); if (k < 0 || !isFinite(f.dist[k])) warnings.push({ level: 'error', ids: [v.id], msg: (v.name || v.id) + ': door cannot be reached' }); }
  }
  for (const c of scn.connectors) if (!scn.levels.some(l => l.id === c.from) || !scn.levels.some(l => l.id === c.to) || c.from === c.to) warnings.push({ level: 'error', ids: [c.id], msg: (c.name || c.id) + ' must link two different floors' });
  sealCheck(scn, grids, geo, warnings);
  return { geo, caps, warnings, grids, grid: grids[scn.levels[0].id] };
}

// The security seal: walking from the entrances, without passing through any unit (security, passport, gates and the
// rest all block the way), nobody may reach the airside; and from the Schengen side nobody may reach the non-Schengen
// side without passport control. Stairs and lifts work both ways, escalators only in their direction.
function sealCheck(scn, grids, geo, warnings) {
  const lv0 = scn.levels[0].id, lvo = o => o.level || lv0;
  const flood = srcByLv => {
    const src = {}, reach = {}; for (const k in srcByLv) src[k] = srcByLv[k].slice();
    for (let it = 0, changed = true; changed && it < 2 * scn.levels.length + 2; it++) {
      changed = false;
      for (const L of scn.levels) if (src[L.id] && src[L.id].length) reach[L.id] = grids[L.id].field(src[L.id]);
      for (const c of scn.connectors) {
        if (c.active === false || !grids[c.from] || !grids[c.to]) continue; const [a, b] = connectorPts(c);
        const up = c.kind !== 'escalator' || c.dir !== 'down', down = c.kind !== 'escalator' || c.dir === 'down';
        if (up && at(reach, c.from, a) && !(src[c.to] || []).some(p => p === b)) { (src[c.to] || (src[c.to] = [])).push(b); changed = true; }
        if (down && at(reach, c.to, b) && !(src[c.from] || []).some(p => p === a)) { (src[c.from] || (src[c.from] = [])).push(a); changed = true; }
      }
    }
    return reach;
  };
  const at = (reach, lv, p) => { const f = reach[lv], g = grids[lv]; if (!f || !g) return false; let k = g.idx(p[0], p[1]); if (k >= 0 && g.blocked[k]) k = g.nearestFree(p[0], p[1]); return k >= 0 && isFinite(f.dist[k]); };
  const zonePts = z => { const pts = []; for (const i of [-0.35, 0, 0.35]) for (const j of [-0.35, 0, 0.35]) pts.push(tf(z, i * z.w, j * z.d)); return pts; };
  const airZones = (scn.zones || []).filter(z => z.kind === 'schengen' || z.kind === 'nonschengen');
  // from the entrances
  const ent = {}; for (const e of scn.entrances || []) (ent[lvo(e)] || (ent[lvo(e)] = [])).push(entrancePoint(e, scn, 0.5));
  if (Object.keys(ent).length) {
    const R = flood(ent), leaks = [];
    for (const z of airZones) if (zonePts(z).some(p => at(R, lvo(z), p))) leaks.push(z);
    for (const g of (scn.stations || []).filter(o => o.kind === 'gate' && o.active !== false && o.use !== 'arr')) if (at(R, lvo(g), tf(g, 0, g.d / 2 + 0.8))) leaks.push(g);
    for (const q of (scn.queues || []).filter(q => q.kind === 'board')) if (geo[q.id] && at(R, lvo(q), geo[q.id].entry)) leaks.push(q);
    if (leaks.length) warnings.push({ level: 'error', ids: leaks.map(o => o.id), msg: 'Security gap: ' + leaks.slice(0, 3).map(o => o.name || o.id).join(', ') + (leaks.length > 3 ? ' and ' + (leaks.length - 3) + ' more' : '') + ' can be reached from the entrance without passing security. Close the gap with a wall, glass or a unit' });
  }
  // from the Schengen side
  const sch = {}; for (const z of airZones.filter(z => z.kind === 'schengen')) for (const p of zonePts(z)) { const g = grids[lvo(z)]; if (!g) continue; const k = g.idx(p[0], p[1]); if (k >= 0 && !g.blocked[k]) (sch[lvo(z)] || (sch[lvo(z)] = [])).push(p); }
  if (Object.keys(sch).length) {
    const R = flood(sch), leaks = airZones.filter(z => z.kind === 'nonschengen' && zonePts(z).some(p => at(R, lvo(z), p)));
    if (leaks.length) warnings.push({ level: 'error', ids: leaks.map(o => o.id), msg: 'Border gap: ' + leaks.map(o => o.name || o.id).join(', ') + ' (non-Schengen) can be reached from the Schengen area without passport control' });
  }
}
