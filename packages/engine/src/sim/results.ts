// Terminal flow engine — results and the KPIs professional tools report.
import { INDIV, KIND_NAMES, NO_QUEUE, PERSONAS, VENUE_TYPES } from '../catalogue';
import { inRect } from '../geometry';
import { flightSeats } from '../scenario';
import { Sim } from './core';
import { fmtT, hm, mean, pct } from '../util';

// ---------- results ----------
// ---- KPIs the professional tools report: IATA level of service, walking, throughput and facility requirement, per day
// IATA ADRM 10th edition bands (maximum waiting time, economy, minutes; space per person in the queue, m²)
export const LOS_BANDS = {
  kiosk: { name: 'Bag tag kiosks', wait: [1, 2], space: [1.3, 1.8] }, sbd: { name: 'Bag drop', wait: [1, 5], space: [1.3, 1.8] },
  manual: { name: 'Check-in desks', wait: [10, 20], space: [1.3, 1.8] }, security: { name: 'Security', wait: [5, 10], space: [1.0, 1.2] },
  passport: { name: 'Passport control (departures)', wait: [5, 10], space: [1.0, 1.2] }, 'arr-passport': { name: 'Passport control (arrivals)', wait: [5, 10], space: [1.0, 1.2] },
  'arr-claim': { name: 'Baggage reclaim', wait: [0, 15], space: [1.5, 1.7] }, 'arr-customs': { name: 'Customs', wait: [1, 5], space: [1.3, 1.8] }
};
export const grade = (v, lo, hi, higherIsBetter) => v == null || !isFinite(v) ? null : higherIsBetter ? (v > hi ? 'over-design' : v >= lo ? 'optimum' : 'sub-optimum') : (v < lo ? 'over-design' : v <= hi ? 'optimum' : 'sub-optimum');
export const worstOf = gs => { gs = gs.filter(Boolean); if (!gs.length) return null; if (gs.includes('sub-optimum')) return 'sub-optimum'; if (gs.every(g => g === 'over-design')) return 'over-design'; return 'optimum'; };
Sim.prototype.kpisPro = function (R) {
  const P = this.P, everyone = this.done.concat(this.active).filter(p => !p.escort && !p.greeter);
  // level of service per process: 95th-percentile wait (the maximum is shown beside it) and space per person in its queues at their fullest
  const los = [];
  for (const k in LOS_BANDS) {
    const st = R.stages[k] || (k === 'passport' ? R.stages['passport-eu'] || R.stages.egate : null); if (!st || !st.pax) continue;
    const B = LOS_BANDS[k], qk = k.replace(/^arr-/, '');
    let space = null;
    for (const q of this.queues) { if (q.kind !== qk && !(k === 'passport' && (q.kind === 'passport-eu' || q.kind === 'egate'))) continue; if ((q.flow === 'arr') !== k.startsWith('arr-') && k !== 'arr-claim') continue;
      const peak = Math.max(0, ...this.samples.queues[q.id].pax); if (peak < 3) continue; const area = q.g.len * (+q.o.w || 1.2) + (q.o.lanes > 1 ? 0 : 0); const sp = area / peak; space = space == null ? sp : Math.min(space, sp); }
    const gw = grade(st.p95, B.wait[0], B.wait[1], false), gs = grade(space, B.space[0], B.space[1], true);
    los.push({ kind: k, name: B.name, waitP95: st.p95, waitMax: st.maxWait, waitBand: B.wait, gradeWait: gw, spacePerPax: space == null ? null : +space.toFixed(2), spaceBand: B.space, gradeSpace: gs, grade: worstOf([gw, gs]) });
  }
  // gate holdrooms: space per person at the peak and the share who found a seat
  for (const z of R.zones || []) { const zo = this.zones.find(x => x.o.id === z.id); if (!zo || !z.peakPax) continue; const area = (+zo.o.w || 0) * (+zo.o.d || 0); if (!area) continue;
    const sp = area / z.peakPax, seated = z.peakPax ? z.peakSeated / z.peakPax : 0, g = grade(sp, seated > 0.5 ? 1.5 : 1.0, seated > 0.5 ? 1.7 : 1.2, true);
    los.push({ kind: 'holdroom', name: 'Waiting area ' + (z.name || z.id), spacePerPax: +sp.toFixed(2), spaceBand: seated > 0.5 ? [1.5, 1.7] : [1.0, 1.2], gradeSpace: g, seatedShare: +(seated * 100).toFixed(0), grade: g });
  }
  // walking: distance and time on foot from kerb to aircraft (departures) and door to kerb (arrivals)
  const walk = arr => { const ds = arr.map(p => p.walked || 0).filter(d => d > 1); return ds.length ? { meanM: Math.round(ds.reduce((a, b) => a + b, 0) / ds.length), p95M: Math.round(pct(ds, 95)), maxM: Math.round(Math.max(...ds)), meanMin: +(ds.reduce((a, b) => a + b, 0) / ds.length / (P.walkSpeed || 1.3) / 60).toFixed(1) } : null; };
  const walking = { departures: walk(everyone.filter(p => !p.arr && p.boarded)), arrivals: walk(everyone.filter(p => p.arr && p.exited)) };
  // throughput and facility requirement per process and hour: demand, served, positions open, positions needed (≤ 85 % busy)
  const by = {};
  for (const p of everyone) for (const r of p.rec || []) {
    const k = (p.arr ? 'arr-' : '') + r.kind; if (r.tJoin == null) continue; const h = Math.floor(r.tJoin / 3600);
    const b: any = by[k] || (by[k] = { kind: k, pkind: r.kind, hours: {}, svc: 0, svcPax: 0 }); const H: any = b.hours[h] || (b.hours[h] = { h, demand: 0, served: 0 });
    H.demand += p.size; if (r.tStart != null) { const hs = Math.floor(r.tStart / 3600); const Hs = b.hours[hs] || (b.hours[hs] = { h: hs, demand: 0, served: 0 }); Hs.served += p.size; }
    if (r.dur > 0) { b.svc += r.dur; b.svcPax += INDIV[r.kind] ? 1 : p.size; }
  }
  const facility = Object.values<any>(by).filter(b => b.svcPax > 5 && !['board', 'claim'].includes(b.pkind)).map(b => {
    // seconds per person: busy time of the units of that kind over the people they served
    let busy = 0, pax = 0; for (const id in this.res) { const r = this.res[id]; if (r.pkind === (b.pkind === 'bp' ? 'manual' : b.pkind) && (r.flow === 'arr') === b.kind.startsWith('arr-')) { busy += r.busy || 0; pax += r.pax || 0; } }
    const sPax = +(pax > 5 ? busy / pax : b.svc / b.svcPax).toFixed(1), ph = this.posH[b.pkind === 'bp' ? 'manual' : b.pkind] || {};
    const hours = Object.values<any>(b.hours).sort((x, y) => x.h - y.h).map(H => { const open = +(ph[H.h] || 0).toFixed(1), need = Math.max(H.demand ? 1 : 0, Math.ceil(H.demand * sPax / 3600 / 0.85)); return { hour: fmtT(H.h * 3600).slice(0, -3), demand: H.demand, served: H.served, open, need, capacity: Math.round(open * 3600 / sPax), short: need > open + 0.5 }; });
    const peak: any = hours.reduce((a, x) => x.demand > a.demand ? x : a, { demand: 0 });
    return { kind: b.kind, name: KIND_NAMES[b.pkind] || b.pkind, secPerPax: +sPax.toFixed(1), peakHour: peak.hour || null, peakDemand: peak.demand, hours };
  });
  // per day
  const byDay = [];
  for (let d = 1; d <= this.days; d++) {
    const dep = everyone.filter(p => !p.arr && (this.flightDay[p.f] || 1) === d), arr = everyone.filter(p => p.arr && (this.flightDay[p.f] || 1) === d);
    const sum = (a, f) => a.reduce((x, p) => x + (f(p) ? p.size : 0), 0);
    byDay.push({ day: d, departing: sum(dep, () => true), boarded: sum(dep, p => p.boarded), missed: sum(dep, p => p.missed), arriving: sum(arr, () => true), flights: Object.keys(this.flightDay).filter(f => this.flightDay[f] === d).length });
  }
  return { los, walking, facility, byDay, days: this.days };
};
// priority passengers against everyone else: waits per process and kerb to gate (departures)
Sim.prototype.priorityStats = function () {
  const by = {}, sys = { pri: [], other: [] }; let pri = 0, all = 0;
  for (const p of this.done.concat(this.active)) {
    if (p.arr || p.escort || p.greeter || !p.route || !p.route.length) continue;
    const w = p.pri ? 'pri' : 'other'; all += p.size; if (p.pri) pri += p.size;
    if (p.boarded && p.tExit) sys[w].push((p.tExit - p.tArr) / 60);
    for (const r of p.rec) { if (r.kind === 'wait' || r.tDisp == null || r.tJoin == null) continue; const b = by[r.kind] || (by[r.kind] = { pri: [], other: [] }); b[w].push((r.tDisp - r.tJoin) / 60); }
  }
  const sum = a => ({ n: a.length, mean: +mean(a).toFixed(2), p95: +pct(a, 95).toFixed(2) });
  const stages = {}; for (const k in by) stages[k] = { name: KIND_NAMES[k] || k, pri: sum(by[k].pri), other: sum(by[k].other) };
  const units = []; const add = (o, kind) => { if (o.priority) units.push({ id: o.id, name: o.name || o.id, kind }); };
  for (const c of this.scn.counters) add(c, c.mode); for (const k of this.scn.kiosks) add(k, 'kiosk'); for (const o of this.scn.stations) add(o, o.kind);
  for (const q of this.scn.queues) add(q, 'queue'); for (const v of this.scn.venues || []) add(v, v.kind);
  return { pax: pri, share: all ? +(pri / all).toFixed(3) : 0, units, stages, kerbToGate: { pri: sum(sys.pri), other: sum(sys.other) } };
};
Sim.prototype.results = function (opts) {
  opts = opts || {};
  const P = this.P, scn = this.scn;
  const everyone = this.done.concat(this.active).filter(p => !p.escort && !p.greeter), all = everyone.filter(p => !p.arr), arrAll = everyone.filter(p => p.arr);
  const stages = {}; const byAirline = {};
  for (const p of arrAll) for (const r of p.rec) { // arrivals' checks are reported apart from departures' (arr-passport, arr-claim, …)
    if (r.tDisp == null || r.tJoin == null) continue; const k = 'arr-' + r.kind, w = (r.tDisp - r.tJoin) / 60;
    const st = stages[k] || (stages[k] = { waits: [], pax: 0, parties: 0, svc: [] }); st.waits.push(w); st.pax += p.size; st.parties++; st.svc.push(r.dur || 0);
  }
  let late = 0, unserved = 0, failed = 0, pax = 0;
  for (const p of all) {
    pax += p.size;
    if (p.unserved) unserved += p.size;
    if (p.failed) failed += p.size;
    const f = this.flightById[p.f]; const cutoff = f ? hm(f.std) - (this.fp[f.id] ? this.fp[f.id].ciClose : P.ciClose) * 60 : Infinity;
    const recs = p.rec;
    let qwait = 0;
    for (const r of recs) {
      if (r.kind === 'wait' || r.tDisp == null || r.tJoin == null) continue;
      const w = (r.tDisp - r.tJoin) / 60;
      const st = stages[r.kind] || (stages[r.kind] = { waits: [], pax: 0, parties: 0, svc: [] });
      st.waits.push(w); st.pax += p.size; st.parties++; st.svc.push(r.dur);
      qwait += w;
    }
    const lastLand = recs.filter(r => this.isLand(r.kind)).pop();
    if (lastLand && lastLand.tEnd > cutoff) late += p.size;
    if (p.route.length && (p.state !== 'gone') && p.stage < p.route.length && this.t > cutoff) late += 0; // still in system counted below
    const a = byAirline[p.al] || (byAirline[p.al] = { pax: 0, sys: [], qwait: [] });
    a.pax += p.size; if (p.tExit) a.sys.push((p.tExit - p.tArr) / 60); if (p.route.length) a.qwait.push(qwait);
  }
  const stillIn = this.active.reduce((s, p) => s + (p.escort || p.arr ? 0 : p.size), 0);
  const stageOut = {};
  for (const k in stages) {
    const s = stages[k], tgt = P.targets[k] || (k.startsWith('arr-') ? P.targets[k.slice(4)] : null) || 15;
    stageOut[k] = { parties: s.parties, pax: s.pax, meanWait: +mean(s.waits).toFixed(2), p50: +pct(s.waits, 50).toFixed(2), p90: +pct(s.waits, 90).toFixed(2), p95: +pct(s.waits, 95).toFixed(2), maxWait: +Math.max(0, ...s.waits).toFixed(2), targetMin: tgt, withinTarget: +(s.waits.filter(w => w <= tgt).length / (s.waits.length || 1) * 100).toFixed(1), meanService: +(mean(s.svc) / 60).toFixed(2) };
  }
  const queues = this.queues.map(q => ({ id: q.id, name: q.o.name, kind: q.kind, lanes: q.o.lanes, laneLength: q.o.L, laneWidth: q.o.w, pathLength: +q.g.len.toFixed(1), capacityPax: q.o.capOverride || q.cap.pax, maxPax: q.maxPax, maxOverflowPax: q.maxOver, overflowPaxMinutes: +(q.overPaxSec / 60).toFixed(1), minutesOverflowing: +(q.fullSec / 60).toFixed(1) }));
  const resources = Object.keys(this.res).filter(id => !NO_QUEUE[this.res[id].skind]).map(id => { const r = this.res[id]; return { id, name: r.o.name, kind: r.kind, mode: r.mode, positions: r.servers.length, openHours: +(r.openT / 3600).toFixed(2), utilization: r.openT > 0 ? +(r.busy / r.openT * 100).toFixed(1) : 0, parties: r.served, pax: r.pax }; });
  const staffedHours = resources.filter(r => r.kind === 'counter' && r.mode === 'manual').reduce((s, r) => s + r.openHours, 0);
  const C = this.comf;
  const comfort = {
    bubbleM: P.bubble, densityLimit: P.densityLimit,
    queueShareBelowBubble: C.qSamples ? +(C.qViol / C.qSamples * 100).toFixed(1) : 0,
    hallShareBelowBubble: C.hSamples ? +(C.hViol / C.hSamples * 100).toFixed(1) : 0,
    maxDensity: +Math.max(0, ...this.dmax).toFixed(2),
    overDensityCellMinutes: +(this.over.reduce((a, b) => a + b, 0) / 60).toFixed(1)
  };
  const airlines = {};
  for (const k in byAirline) { const a = byAirline[k]; airlines[k] = { pax: a.pax, meanTimeInHall: +mean(a.sys).toFixed(1), p95TimeInHall: +pct(a.sys, 95).toFixed(1), meanQueueWait: +mean(a.qwait).toFixed(1), p95QueueWait: +pct(a.qwait, 95).toFixed(1) }; }
  const flights = scn.flights.map(f => {
    const fs = this.flightStats[f.id] || {}, T = this.ft[f.id] || {}, g = this.res[this.gateOf[f.id]];
    return { id: f.id, airline: f.airline, std: f.std, acType: f.acType || '', seats: flightSeats(f) || null, loadFactor: flightSeats(f) ? +((fs.pax || 0) / flightSeats(f)).toFixed(2) : null, overrides: Object.keys(f.over || {}).filter(k => f.over[k] !== '' && f.over[k] != null), gate: g ? g.o.name : '', schengen: f.schengen !== false, model: T.model, pax: fs.pax || 0, boarded: fs.boarded || 0, missed: fs.missed || 0, rejectedAtGate: fs.rejected || 0,
      firstScan: fs.first != null ? fmtT(fs.first).slice(0, 5) : '', lastScan: fs.last != null ? fmtT(fs.last).slice(0, 5) : '', boardingMin: fs.first != null ? +((fs.last - fs.first) / 60).toFixed(1) : 0, lastScanBeforeStdMin: fs.last != null ? +((T.std - fs.last) / 60).toFixed(1) : null };
  });
  const journey = all.filter(p => p.boarded).map(p => (p.tExit - p.tArr) / 60);
  const airsideWait = all.filter(p => p.boarded).map(p => { const w = p.rec.find(r => r.kind === 'wait'); return w && w.tEnd ? (w.tEnd - (w.tArr || w.tReq)) / 60 : 0; });
  const out: any = {
    simStart: fmtT(this.t0), simEnd: fmtT(this.t), passengers: pax, stillInHall: stillIn, lateAfterCutoff: late, unserved, rerouted: failed, skippedSteps: Object.values<any>(this.prob.skip || {}).reduce((o, e) => { o[e.id] = e.value; return o; }, {}),
    boarded: flights.reduce((a, f) => a + f.boarded, 0), missedFlight: flights.reduce((a, f) => a + f.missed, 0), rejectedAtGate: flights.reduce((a, f) => a + f.rejectedAtGate, 0),
    journeyMin: { mean: +mean(journey).toFixed(1), p95: +pct(journey, 95).toFixed(1) }, airsideDwellMin: { mean: +mean(airsideWait).toFixed(1) },
    peakByArea: { landside: Math.max(0, ...this.samples.landside), checks: Math.max(0, ...this.samples.checks), airside: Math.max(0, ...this.samples.airside), arrivals: Math.max(0, ...this.samples.arrivals) },
    venues: this.venues.map(v => ({ id: v.o.id, name: v.o.name, kind: v.kind, like: v.kind === 'shop' || v.kind === 'food' ? v.kind : (VENUE_TYPES[v.kind] || {}).like || 'none', level: v.lv, capacity: v.o.capacity, visitors: v.visits, peakInside: v.peak, turnedAway: v.full, spend: Math.round(v.spend), queueMeanMin: +mean(v.waits).toFixed(1), queueMaxMin: +Math.max(0, ...v.waits).toFixed(1),
      ...(v.kind === 'toilet' ? { ladies: { capacity: v.o.capF, peakInside: v.peakF, queueMeanMin: +mean(v.waitsF).toFixed(1), queueMaxMin: +Math.max(0, ...v.waitsF).toFixed(1) }, gents: { capacity: v.o.capM, peakInside: v.peakM, queueMeanMin: +mean(v.waitsM).toFixed(1), queueMaxMin: +Math.max(0, ...v.waitsM).toFixed(1) } } : {}) })),
    exitPaths: Object.values<any>(this.pathStat || {}).map(x => Object.assign({}, x, { followedPct: x.offered ? Math.round(100 * x.followed / x.offered) : 0 })),
    connectors: this.conns.map(c => ({ id: c.o.id, name: c.o.name, kind: c.o.kind, from: c.o.from, to: c.o.to, ridersUp: c.riders.up, ridersDown: c.riders.down, meanWaitS: +mean(c.waits).toFixed(1), maxWaitS: +Math.max(0, ...c.waits).toFixed(1) })),
    goodbyes: this.byes || 0,
    zones: this.zones.map(z => ({ id: z.o.id, name: z.o.name, kind: z.o.kind, level: z.lv, seats: this.seats.filter(st => st.lv === z.lv && inRect(z.o, z.r, st.x, st.z)).length, peakPax: z.peak, peakSeated: z.peakSeated })),
    flights,
    peakInHall: Math.max(0, ...this.samples.hall), wellWishers: { total: this.esc.total, peakInHall: Math.max(0, ...this.samples.esc) }, staffedCounterHours: +staffedHours.toFixed(1),
    stages: stageOut, airlines, queues, resources, comfort,
    arrivals: this.arrivalResults(arrAll),
    operations: this.opsResults(),
    personas: Object.keys(this.pstats || {}).map(k => { const v: any = this.pstats[k]; return { id: k, name: (PERSONAS[k] || {}).name || k, pax: v.pax, toilet: v.visits.toilet || 0, shop: v.visits.shop || 0, food: v.visits.food || 0, lounge: v.visits.lounge || 0, spend: Math.round(v.spend), spendPerPax: v.pax ? +(v.spend / v.pax).toFixed(2) : 0 }; })
  };
  if (opts.series) out.series = { t: this.samples.t, hall: this.samples.hall, landside: this.samples.landside, checks: this.samples.checks, airside: this.samples.airside, arrivals: this.samples.arrivals, welcomers: this.samples.welcomers, wellWishers: this.samples.esc, queues: this.samples.queues };
  if (opts.grids) out.grids = { cell: 2, cols: this.dcols, rows: this.drows, levels: this.levels.map(l => l.id), occupancy: Array.from(this.occ, (v: any) => Math.round(v)), overLimitSec: Array.from(this.over, (v: any) => Math.round(v)), maxDensity: Array.from(this.dmax, (v: any) => +v.toFixed(2)) };
  out.problems = this.problemList();
  out.priority = this.priorityStats();
  Object.assign(out, this.kpisPro(out));
  return out;
};

// who used which desk and gate when, lanes opened on demand, breakdowns
Sim.prototype.opsResults = function () {
  const nm = id => { const r = this.res[id]; return r ? (r.o.name || id) : id; }, hh = t => fmtT(t).slice(0, 5), end = this.t;
  const desks = []; for (const id in this.res) { const r = this.res[id]; if (r.alloc) desks.push({ id, name: nm(id), slots: r.alloc.map(a => ({ flight: a[2], from: hh(a[0]), to: hh(a[1]), t0: a[0], t1: a[1] })) }); }
  const gates = Object.keys(this.gateFlights || {}).map(id => ({ id, name: nm(id), slots: (this.gateFlights[id] || []).map(u => ({ flight: u[2], from: hh(u[0] + 1800), to: hh(u[1] - 600), t0: u[0] + 1800, t1: u[1] - 600 })) }));
  const staffing = this.queues.filter(q => q.staff).map(q => {
    const log = q.staff.log, dem = q.targets.filter(r => r.sched && r.sched.demand); let laneH = 0;
    for (let i = 0; i < log.length; i++) laneH += log[i][1] * (((i + 1 < log.length ? log[i + 1][0] : end) - log[i][0]) / 3600);
    return { id: q.id, kind: q.kind, units: dem.length, maxOpen: Math.max(0, ...log.map(l => l[1])), changes: log.length - 1, laneHours: +laneH.toFixed(1), steps: log.map(l => ({ t: l[0], at: hh(l[0]), open: l[1] })) };
  });
  const byUnit = {}; let downMin = 0, inOpen = 0;
  for (const b of this.breaks) { const t1 = Math.min(b.t1, end), m = Math.max(0, (t1 - b.t0) / 60); downMin += m; if (b.open) inOpen++; const u: any = byUnit[b.id] || (byUnit[b.id] = { id: b.id, name: b.name, kind: b.kind, count: 0, downMin: 0 }); u.count++; u.downMin += m; }
  return {
    deskAllocation: desks, deskShortfall: this.allocShort.slice(), gateAllocation: gates, staffing,
    breakdowns: { count: this.breaks.length, whileOpen: inOpen, downMin: Math.round(downMin), passengersHelped: this.breaks.reduce((a, b) => a + b.helped, 0), sentToDesk: this.rerouted || 0,
      events: this.breaks.map(b => ({ unit: b.name, kind: b.kind, position: b.pos + 1, from: hh(b.t0), to: hh(Math.min(b.t1, end)), min: Math.round((Math.min(b.t1, end) - b.t0) / 60), open: b.open, t0: b.t0, t1: b.t1 })),
      byUnit: Object.values<any>(byUnit).map(u => Object.assign(u, { downMin: Math.round(u.downMin) })).sort((a, b) => b.downMin - a.downMin) }
  };
};
Sim.prototype.arrivalResults = function (arrAll) {
  const name = id => (this.res[id] && this.res[id].o.name) || id || '', hhmm = t => t == null ? '' : fmtT(t).slice(0, 5), m1 = v => +v.toFixed(1);
  const times = [], waits = []; let pax = 0, out = 0, customs = 0;
  for (const p of arrAll) { pax += p.size; if (p.exited) { out += p.size; for (let i = 0; i < p.size; i++) times.push((p.tExit - p.tArr) / 60); } const c = p.rec.find(r => r.kind === 'claim'); if (c) waits.push((c.tDisp - c.tJoin) / 60); if (p.rec.some(r => r.kind === 'customs')) customs += p.size; }
  return {
    passengers: pax, exited: out, stillInside: pax - out, customsChecked: customs,
    welcomers: { total: this.greet.total, metPassengers: this.greet.met, peakWaiting: this.greet.peak, meanWaitMin: m1(mean(this.greet.waits)), p95WaitMin: m1(pct(this.greet.waits, 95)) },
    doorToExitMin: { mean: m1(mean(times)), p95: m1(pct(times, 95)) }, waitForBagsMin: { mean: m1(mean(waits)), p95: m1(pct(waits, 95)) },
    flights: this.scn.arrivals.map(f => { const st = this.arrStats[f.id] || {}; return { id: f.id, airline: f.airline, sta: f.sta, schengen: f.schengen !== false, acType: f.acType || '', pax: st.pax || 0, door: name(st.door), carousel: name(st.carousel), bags: st.bags || 0,
      doorsOpen: hhmm(st.open), firstBag: hhmm(st.firstBag), lastBag: hhmm(st.lastBag), firstOut: hhmm(st.firstOut), lastOut: hhmm(st.lastOut), meanDoorToExitMin: m1(mean(st.times || [])), p95DoorToExitMin: m1(pct(st.times || [], 95)),
      meanWaitForBagsMin: m1(mean(st.bagWaits || [])), lastOutAfterStaMin: st.lastOut != null ? m1((st.lastOut - st.sta) / 60) : null, customsChecked: st.customs || 0 }; }),
    carousels: this.carousels.map(c => ({ id: c.o.id, name: c.o.name, flights: c.flights.length, bags: c.bags, mostFlightsAtOnce: c.maxFlights, peakPeople: c.peak, meanWaitForBagsMin: m1(mean(c.waits)), p95WaitForBagsMin: m1(pct(c.waits, 95)) }))
  };
};
