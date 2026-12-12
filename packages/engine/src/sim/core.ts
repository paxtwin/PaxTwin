// Terminal flow engine — the simulation: set-up, one time step, run control.
import { analyze, queueCapacity } from '../analyze';
import { OBJ_TYPES, PERSONAS, PKIND, RELIAB, flowOf, lvOf, parseHours, tplKey } from '../catalogue';
import { benchSeats, connectorPts, counterServicePoints, entrancePoint, exitPoint, kioskServicePoint, nearestZone, queueGeometry, stationPoints, venueDoor, zoneRect } from '../geometry';
import { CELL } from '../grid';
import { flightParams, normalize } from '../scenario';
import { acceptsAirline, clone, fmtHM, hashStr, hm, mix32, mulberry32, tf } from '../util';

// ---------- engine ----------
export function Sim(scnIn, opts) {
  opts = opts || {};
  const scn = this.scn = normalize(scnIn);
  const P = this.P = scn.params;
  // several days: the schedule repeats every day (a flight with days "2" or "1-3,5" flies only on those days);
  // day 1 keeps the flight ids, later days get "/D2", "/D3" …
  this.days = Math.max(1, Math.min(14, P.days | 0 || 1)); this.flightDay = {};
  if (this.days > 1 || scn.flights.some(f => f.days) || scn.arrivals.some(f => f.days)) {
    const onDay = (f, d) => { if (f.days == null || String(f.days).trim() === '') return true; return String(f.days).split(/[\s,;]+/).some(x => { const m = /^(\d+)(?:-(\d+))?$/.exec(x); return m && d >= +m[1] && d <= +(m[2] || m[1]); }); };
    const expand = (list, key) => { const out = []; for (let d = 1; d <= this.days; d++) for (const f of list) if (onDay(f, d)) { const g = clone(f); if (d > 1) g.id = f.id + '/D' + d; g.base = f.id; g.day = d; g[key] = fmtHM(hm(f[key]) + (d - 1) * 86400); out.push(g); this.flightDay[g.id] = d; } return out; };
    scn.flights = expand(scn.flights, 'std'); scn.arrivals = expand(scn.arrivals, 'sta');
  } else for (const f of scn.flights.concat(scn.arrivals)) this.flightDay[f.id] = 1 + Math.floor(Math.max(0, hm(f.std || f.sta)) / 86400);
  this.rnd = mulberry32((P.seed | 0) || 1);
  this.batch = !!opts.batch;
  this.posH = {}; this.prob = { open: {}, list: [] }; this.lastWalk = -1e9;
  // unit templates of this scenario: landside steps and the venues people may choose
  this.landTpl = {}; for (const T of scn.templates || []) if (T.kind === 'service' && T.flow === 'dep' && (T.after === 'start' || T.after === 'checkin')) this.landTpl[tplKey(T.id)] = 1;
  this.tplVenues = (scn.templates || []).filter(T => T.kind === 'venue' && scn.venues.some(v => v.kind === tplKey(T.id)));
  // every person has a body that walks, keeps their distance and holds up their group: part of the model, in every run
  // (detail 'groups' leaves it out for quick screening; the results then differ a little)
  // passenger types: built-in multipliers, overridden by the scenario's (e.g. from the experts' parameter sheet)
  this.PERS = {}; for (const k in PERSONAS) this.PERS[k] = Object.assign({}, PERSONAS[k], ((scn.params || {}).personas || {})[k] || {});
  this.bodiesOn = opts.bodies != null ? !!opts.bodies : (scn.params || {}).detail !== 'groups';
  const A = this.ana = analyze(scn);
  this.grid = A.grid; this.grids = A.grids;
  this.levels = scn.levels; this.lvIndex = {}; this.elev = {}; scn.levels.forEach((l, i) => { this.lvIndex[l.id] = i; this.elev[l.id] = +l.elev || 0; });
  this.airline = {}; scn.airlines.forEach((a, i) => { this.airline[a.code] = Object.assign({ idx: i }, a); });
  // time window
  const stds = scn.flights.map(f => hm(f.std));
  this.flightById = {}; scn.flights.forEach(f => { this.flightById[f.id] = f; });
  this.t0 = stds.length ? Math.min(...scn.flights.map(f => hm(f.std) - (+flightParams(scn, f).ciOpen || P.ciOpen) * 60)) - 15 * 60 : 6 * 3600;
  this.t1 = stds.length ? Math.max(...stds) + 5 * 60 : 12 * 3600;
  for (const f of scn.arrivals) { const fp = flightParams(scn, f), a = hm(f.sta); if (!(a >= 0)) continue; this.t0 = Math.min(this.t0, a + (+fp.arrDoorOpen || 0) * 60 - 5 * 60); this.t1 = Math.max(this.t1, a + ((+fp.bagFirst || 0) + 45) * 60); }
  this.t = this.t0;
  // resources
  this.res = {}; this.servers = [];
  for (const c of scn.counters) {
    const r: any = { id: c.id, kind: 'counter', o: c, mode: c.mode, airlines: c.airlines || ['*'], servers: [], busy: 0, openT: 0, served: 0, pax: 0 };
    r.sched = parseHours(c.hours);
    const pts = counterServicePoints(c);
    pts.forEach((p, i) => { const s = { res: r, i, x: p[0], z: p[1], party: null, busy: 0 }; r.servers.push(s); this.servers.push(s); });
    r.lv = lvOf(c); this.res[c.id] = r;
  }
  for (const c of scn.counters) this.res[c.id].pkind = c.mode;
  for (const k of scn.kiosks) {
    const r: any = { id: k.id, kind: 'kiosk', pkind: 'kiosk', o: k, mode: k.active === false ? 'closed' : 'kiosk', airlines: ['*'], servers: [], busy: 0, openT: 0, served: 0, pax: 0 };
    r.sched = parseHours(k.hours);
    const p = kioskServicePoint(k); const s = { res: r, i: 0, x: p[0], z: p[1], party: null, busy: 0 }; r.servers.push(s); this.servers.push(s);
    r.lv = lvOf(k); this.res[k.id] = r;
  }
  this.has = {}; this.hasF = { dep: {}, arr: {} };
  for (const o of scn.stations) {
    const r: any = { id: o.id, kind: 'station', skind: o.kind, pkind: PKIND(o.kind), o, mode: o.active === false ? 'closed' : o.kind, airlines: ['*'], servers: [], busy: 0, openT: 0, served: 0, pax: 0 };
    r.sched = parseHours(o.hours);
    stationPoints(o).forEach((pt, i) => { const sv = { res: r, i, x: pt.svc[0], z: pt.svc[1], tx: pt.thr[0], tz: pt.thr[1], party: null, busy: 0 }; r.servers.push(sv); this.servers.push(sv); });
    r.lv = lvOf(o); r.flow = flowOf(o); this.res[o.id] = r; if (o.active !== false) { this.has[o.kind] = true; this.hasF[r.flow][o.kind] = true; }
  }
  // flights: boarding timeline and gate assignment
  this.ft = {}; this.gateOf = {}; this.fp = {}; for (const f of scn.flights) this.fp[f.id] = flightParams(scn, f);
  const gates = scn.stations.filter(o => o.kind === 'gate' && o.active !== false && o.use !== 'arr'); // a gate set to arrivals only takes no boarding
  const zoneOf = (x, z, lv) => nearestZone(scn.zones.filter(zn => lvOf(zn) === lv), x, z);
  const gateUse = {}; gates.forEach(g => { gateUse[g.id] = []; });
  for (const f of scn.flights.slice().sort((a, b) => hm(a.std) - hm(b.std))) {
    const al = this.fp[f.id], std = hm(f.std);
    const T = { std, start: std - al.boardStart * 60, close: std - al.boardClose * 60, model: al.boardModel, groups: Math.max(1, al.groups | 0), interval: Math.max(0.5, +al.callInterval || 4) * 60, strict: !!al.strict, schengen: f.schengen !== false };
    this.ft[f.id] = T;
    let g = gates.find(x => x.id === f.gate || (f.gate && x.name === f.gate));
    if (!g && gates.length) {
      const want = T.schengen ? 'schengen' : 'nonschengen';
      const fits = gates.filter(x => { const zn = zoneOf(x.x, x.z, lvOf(x)); return !zn || zn.kind === want; });
      const pool = fits.length ? fits : gates;
      g = pool.slice().sort((a, b) => gateUse[a.id].filter(u => u[1] > T.start - 1800 && u[0] < T.close + 600).length - gateUse[b.id].filter(u => u[1] > T.start - 1800 && u[0] < T.close + 600).length || gateUse[a.id].length - gateUse[b.id].length)[0];
    }
    if (g) { this.gateOf[f.id] = g.id; gateUse[g.id].push([T.start - 1800, T.close + 600, f.id]); }
  }
  this.gateFlights = gateUse;
  // check-in desks given out per flight (airlines that check in by flight rather than at shared airline desks)
  this.ciOf = {}; this.allocShort = [];
  { const lastUse = {}, ciF = scn.flights.filter(f => this.fp[f.id].ciAlloc === 'flight').map(f => { const fp = this.fp[f.id], st = hm(f.std); return { f, w0: st - fp.ciOpen * 60, w1: st - fp.ciClose * 60, fp }; }).sort((a, b) => a.w0 - b.w0);
    const pool = scn.counters.filter(c => c.mode === 'manual' && !parseHours(c.hours));
    const busy = (c, w0, w1) => (this.res[c.id].alloc || []).some(a => a[0] < w1 + 900 && a[1] > w0 - 900);
    const byName = t => { t = String(t).trim(); return pool.find(c => c.id === t || String(c.name) === t || String(c.name) === t.replace(/^C/i, '')); };
    for (const x of ciF) {
      const fits = pool.filter(c => acceptsAirline(c.airlines, x.f.airline)); let got = [];
      if (x.fp.ciList) { for (const part of String(x.fp.ciList).split(/[,; ]+/)) { const m = part.match(/^(\D*)(\d+)\s*-\s*\D*(\d+)$/); if (m) { for (let i = +m[2]; i <= +m[3]; i++) { const c = byName(m[1] + i) || byName(String(i)); if (c) got.push(c); } } else { const c = byName(part); if (c) got.push(c); } } }
      else {
        const n = Math.max(1, x.fp.ciDesks | 0), free = fits.map(c => !busy(c, x.w0, x.w1)), prev = lastUse[x.f.airline];
        let bestI = -1, bestS = Infinity;
        for (let i = 0; i + n <= fits.length; i++) { let ok = true; for (let k = 0; k < n; k++) if (!free[i + k]) { ok = false; break; } if (!ok) continue; const sc = prev == null ? i : Math.abs(i - prev); if (sc < bestS) { bestS = sc; bestI = i; } }
        if (bestI >= 0) { got = fits.slice(bestI, bestI + n); lastUse[x.f.airline] = bestI; }
        else { got = fits.filter((c, i) => free[i]).slice(0, n); }
        if (got.length < n) this.allocShort.push({ f: x.f.id, flight: x.f.flight || x.f.id, want: n, got: got.length });
      }
      for (const c of got) (this.res[c.id].alloc || (this.res[c.id].alloc = [])).push([x.w0, x.w1, x.f.id]);
      this.ciOf[x.f.id] = got.map(c => c.id);
    }
  }
  // equipment breakdowns: each machine fails now and then and is repaired; its own random stream, so switching
  // breakdowns on or off does not change who the passengers are
  this.breaks = []; const P0 = this.P;
  for (const sv of this.servers) {
    const r = sv.res, o = r.o, rel = r.kind === 'counter' ? (r.mode === 'sbd') : r.kind === 'kiosk' ? true : !!RELIAB[o.kind];
    if (!rel || P0.breakdowns === false || !(+o.mtbf > 0)) continue;
    sv.rng = mulberry32((((P0.seed | 0) || 1) ^ hashStr(r.id + ':' + sv.i)) >>> 0);
    sv.mtbf = +o.mtbf * 3600; sv.mttr = Math.max(1, +o.mttr || 15) * 60; sv.nextFail = this.t0 - Math.log(1 - sv.rng()) * sv.mtbf;
  }
  this.zones = scn.zones.map(z => ({ o: z, lv: lvOf(z), r: zoneRect(z), peak: 0, peakSeated: 0, now: 0, seatedNow: 0 }));
  this.flightStats = {}; for (const f of scn.flights) this.flightStats[f.id] = { pax: 0, boarded: 0, missed: 0, rejected: 0, first: null, last: null };
  // auto opening windows per airline
  this.win = {};
  for (const f of scn.flights) { const s = hm(f.std), fp = this.fp[f.id]; const w = this.win[f.airline] || (this.win[f.airline] = []); w.push([s - fp.ciOpen * 60, s - fp.ciClose * 60]); }
  // a gate with no boarding queue: passengers bunch up loosely in front of its boarding-pass scanners, in one line
  // down the middle or one line per scanner side (decided per flight); no barriers, nothing blocks walking
  this.crowdLines(scn, A);
  // queues
  this.queues = scn.queues.map(q => {
    const g = A.geo[q.id];
    const cap = A.caps[q.id];
    const targets = (q.targets || []).map(t => this.res[t]).filter(Boolean);
    return { id: q.id, o: q, kind: q.kind, g, cap, list: [], overflow: [], maxPax: 0, maxOver: 0, overPaxSec: 0, fullSec: 0, series: [], targets, flow: targets.some(r => r.flow === 'arr') ? 'arr' : 'dep', dispatch: q.dispatch || 'free' };
  });
  this.qById = {}; this.queues.forEach(q => { this.qById[q.id] = q; q.alloc = q.targets.some(r => r.alloc); });
  // exit paths: the way people should take after a desk, kiosk or unit (behind the desks, round a queue, to the corridor)
  this.exitPaths = {}; for (const w of scn.paths || []) for (const u of w.units || []) (this.exitPaths[u] || (this.exitPaths[u] = [])).push({ id: w.id, pts: w.points.map(p => [+p[0], +p[1]]), lv: lvOf(w), next: w.next || '', follow: w.follow, leave: w.leave });
  this.pathStat = {}; for (const w of scn.paths || []) this.pathStat[w.id] = { id: w.id, name: w.name || w.id, offered: 0, followed: 0, shortcut: 0, leftEarly: 0 };
  // stairs, escalators, lifts
  this.conns = scn.connectors.filter(c => c.active !== false && this.grids[c.from] && this.grids[c.to] && c.from !== c.to).map(c => ({ o: c, pts: connectorPts(c), wait: { up: [], down: [] }, next: { up: 0, down: 0 }, dep: { up: this.t0, down: this.t0 + (c.cycle || 0) / 2 }, riders: { up: 0, down: 0 }, waits: [] }));
  // flow fields (computed on first use, per floor, and separately for people who must take a lift)
  const firstLv = scn.levels[0].id;
  this.exitLv = scn.exits.length ? lvOf(scn.exits[0]) : firstLv;
  const exD = scn.exits.filter(x => x.flow !== 'arr'), exA = scn.exits.filter(x => x.flow !== 'dep');
  const exitsD = exD.length ? exD : scn.exits, exitsA = exA.length ? exA : scn.exits;
  if (exitsD.length) this.exitLv = lvOf(exitsD[0]);
  this.exitPts = exitsD.filter(x => lvOf(x) === this.exitLv).map(x => exitPoint(x, scn));
  this.fieldExit = this.mkF(this.exitLv, this.exitPts);
  this.arrExitLv = exitsA.length ? lvOf(exitsA[0]) : this.exitLv;
  this.arrExitPts = exitsA.filter(x => lvOf(x) === this.arrExitLv).map(x => exitPoint(x, scn));
  this.fieldArrExit = this.arrExitPts.length ? this.mkF(this.arrExitLv, this.arrExitPts) : this.fieldExit;
  // each exit door lets through a limited flow (people per second per metre of door; RiMEA test 9). With more than one
  // door on the floor, each has its own flow field so people can choose a farther door when theirs is jammed (test 11)
  const doors = (list, lv, all) => { const ds = list.filter(x => lvOf(x) === lv).map(x => ({ o: x, pt: exitPoint(x, scn), w: Math.max(0.6, +x.width || 1.5), next: -Infinity, crowd: 0, F: null, passed: 0 })); if (ds.length > 1) for (const d of ds) d.F = this.mkF(lv, [d.pt]); else for (const d of ds) d.F = all; return ds; };
  this.exitDoors = doors(exitsD, this.exitLv, this.fieldExit);
  this.arrExitDoors = exitsA.length ? doors(exitsA, this.arrExitLv, this.fieldArrExit) : this.exitDoors;
  this.exitCrowdAt = -Infinity;
  this.entLv = scn.entrances.length ? lvOf(scn.entrances[0]) : firstLv;
  this.entPts = []; for (const e of scn.entrances) if (lvOf(e) === this.entLv) for (const f of [0.25, 0.5, 0.75]) this.entPts.push(entrancePoint(e, scn, f));
  this.fieldEnt = this.entPts.length ? this.mkF(this.entLv, this.entPts) : this.fieldExit;
  this.seats = []; for (const o of scn.objects || []) if (o.type === 'bench' || (OBJ_TYPES[o.type] && OBJ_TYPES[o.type].seats)) benchSeats(o).forEach((sp, i, arr) => { const st: any = { x: sp[0], z: sp[1], lv: lvOf(o), o, i, by: null }; if (i > 0) { st.prev = this.seats[this.seats.length - 1]; st.prev.next = st; } this.seats.push(st); });
  this.esc = { total: 0, peak: 0 };
  this.queues.forEach(q => { q.lv = lvOf(q.o); q.field = this.mkF(q.lv, [q.g.entry]); });
  // shops, restaurants, toilets, lounges
  this.venues = scn.venues.filter(v => v.active !== false).map(v => { const door = venueDoor(v); return { o: v, kind: v.kind, lv: lvOf(v), door, inF: 0, inM: 0, peakF: 0, peakM: 0, waitsF: [], waitsM: [], inside: 0, peak: 0, visits: 0, spend: 0, full: 0, queue: [], waits: [], field: this.mkF(lvOf(v), [door]), sched: parseHours(v.hours) }; });
  // demand
  this.setupArrivals(); this.setupMeeting();
  this.arrivals = this.buildArrivals().concat(this.buildArrivingPax()).sort((a, b) => a.t - b.t);
  this.ai = 0;
  this.active = []; this.done = []; this.nextId = 1;
  this.samples = { t: [], hall: [], esc: [], landside: [], checks: [], airside: [], arrivals: [], welcomers: [], queues: {} };
  this.queues.forEach(q => { this.samples.queues[q.id] = { pax: [], over: [] }; });
  this.lastSample = -1e9; this.lastComfort = -1e9;
  // comfort
  this.comf = { qSamples: 0, qViol: 0, hSamples: 0, hViol: 0, nearSum: 0 };
  this.dcell = 2; this.dcols = Math.ceil(scn.hall.w / 2); this.drows = Math.ceil(scn.hall.d / 2);
  this.occ = new Float32Array(this.dcols * this.drows); this.over = new Float32Array(this.dcols * this.drows); this.dmax = new Float32Array(this.dcols * this.drows);
  this.hashCell = 2; this.hcols = Math.ceil(scn.hall.w / 2) + 1; this.hrows = Math.ceil(scn.hall.d / 2) + 1;
  this.hhead = new Int32Array(this.hcols * this.hrows * scn.levels.length);
  this.dlv = this.dcols * this.drows;
  this.occ = new Float32Array(this.dlv * scn.levels.length); this.over = new Float32Array(this.dlv * scn.levels.length); this.dmax = new Float32Array(this.dlv * scn.levels.length);
  this.events = [];
}

Sim.prototype.crowdLines = function (scn, A) {
  this.crowdAt = {}; this.crowdFail = {};
  const P = this.P, maxL = Math.max(2, +P.crowdLineLen || 4.5);
  for (const o of scn.stations) {
    if (o.kind !== 'gate' || o.active === false || o.priority || o.use === 'arr' || scn.queues.some(q => q.kind === 'board' && !q.priority && (q.targets || []).includes(o.id))) continue;
    const g = this.G(lvOf(o)), n = Math.max(1, o.positions | 0), y0 = o.d / 2 + 1.0; // a step in front of where people stand to scan
    // a line from (lx, y0) outward, fanning out by ang; cut short before a wall, seat or unit
    const line = (id, name, lx, ang, mode) => {
      let L = 0; for (let d = 0.5; d <= maxL; d += 0.5) { const w = tf(o, lx + Math.sin(ang) * d, y0 + Math.cos(ang) * d); if (g.isBlocked(w[0], w[1])) break; L = d; }
      if (L < 2) return;
      const q = { id, name, kind: 'board', level: o.level, x: o.x, z: o.z, rot: o.rot || 0, w: 0.9, path: [[lx + Math.sin(ang) * L, y0 + Math.cos(ang) * L], [lx, y0]], targets: [o.id], airlines: ['*'], loose: true, crowd: mode, auto: true };
      const geo: any = queueGeometry(q); geo.belts = []; geo.posts = []; geo.loose = true;
      A.geo[id] = geo; A.caps[id] = queueCapacity(scn, q, geo); scn.queues.push(q); (this.crowdAt[o.id] || (this.crowdAt[o.id] = {}))[mode] = true;
    };
    const nm = 'Gate ' + (o.name || o.id) + ' crowd';
    line(o.id + '~c', nm, 0, 0, n > 1 ? 'one' : 'any');
    if (n > 1) for (let i = 0; i < n; i++) { const lx = (i - (n - 1) / 2) * (o.w / n); line(o.id + '~c' + (i + 1), nm + ' ' + (i + 1), lx, Math.sign(lx) * 0.2, 'two'); }
    if (!this.crowdAt[o.id]) this.crowdFail[o.id] = true; // no room in front of the scanners: everyone may use the gate's (priority) queue
  }
};
// one line or one per scanner side, per flight (by hash, so it never changes who the passengers are)
Sim.prototype.crowdMode = function (f) {
  const c = this.crowdOf || (this.crowdOf = {});
  if (c[f] == null) c[f] = ((mix32(hashStr('crowd:' + f)) >>> 0) / 4294967296) < (this.P.crowdOneLine ?? 0.4) ? 'one' : 'two';
  return c[f];
};
// the line type this flight forms at this gate, if that type fits there
Sim.prototype.crowdModeAt = function (f, gid) {
  const m = this.crowdMode(f), av = this.crowdAt[gid]; if (!av || av[m] || av.any) return m; return av.one ? 'one' : 'two';
};
Sim.prototype.G = function (lv) { return this.grids[lv] || this.grid; };
Sim.prototype.connTime = function (c) { const o = c.o; return o.kind === 'lift' ? o.cycle * 0.5 + 15 : o.len / (o.speed || 0.5) + o.headway * 2; };
// a target's flow field on every floor: the target floor directly, other floors through the connectors that lead towards it
Sim.prototype.mkF = function (lv, pts) { return { lv, pts, cache: {} }; };
Sim.prototype.buildF = function (F, v) {
  const out = { f: {}, portals: {} }, L = this.levels.map(l => l.id);
  out.f[F.lv] = this.G(F.lv).field(F.pts);
  if (L.length > 1) {
    const done = new Set([F.lv]);
    for (let it = 0; it < L.length; it++) for (const A of L) {
      if (done.has(A)) continue;
      const seeds = [], portals = [];
      for (const c of this.conns) {
        if (v === 'lift' && c.o.kind !== 'lift') continue;
        for (const dir of ['up', 'down']) {
          const fromLv = dir === 'up' ? c.o.from : c.o.to, toLv = dir === 'up' ? c.o.to : c.o.from;
          if (fromLv !== A || !done.has(toLv)) continue;
          if (c.o.kind === 'escalator' && c.o.dir !== dir) continue;
          const entry = dir === 'up' ? c.pts[0] : c.pts[1], exit = dir === 'up' ? c.pts[1] : c.pts[0];
          const gB = this.G(toLv), kb = gB.nearestFree(exit[0], exit[1]), fB = out.f[toLv]; if (kb < 0 || !(fB.dist[kb] < Infinity)) continue;
          const seed = fB.dist[kb] + this.connTime(c) * this.P.walkSpeed / CELL;
          seeds.push([entry[0], entry[1], seed]); portals.push({ c, dir, entry, exit, toLv, seed });
        }
      }
      if (seeds.length) { out.f[A] = this.G(A).field(seeds); out.portals[A] = portals; done.add(A); }
    }
  }
  F.cache[v] = out; if (L.length === 1) F.cache.std = F.cache.lift = out;
  return out;
};
Sim.prototype.fld = function (F, p) { if (!F) return null; const v = p.liftOnly ? 'lift' : 'std'; const c = F.cache[v] || this.buildF(F, v); return c.f[p.lv] || null; };
Sim.prototype.portalsOf = function (F, p) { if (!F || this.levels.length < 2) return null; const v = p.liftOnly ? 'lift' : 'std'; const c = F.cache[v] || this.buildF(F, v); return c.portals[p.lv] || null; };

Sim.prototype.step = function (dt) {
  const t = this.t, P = this.P;
  while (this.ai < this.arrivals.length && this.arrivals[this.ai].t <= t) { this.spawn(this.arrivals[this.ai]); this.ai++; }
  // opening state refreshed every 5 s (also used for open-time accounting)
  if (!(t < this.nextOpenAt)) { const span = this.nextOpenAt ? 5 : 0; this.nextOpenAt = t + 5; if (!(t < this.nextStaffAt)) { this.nextStaffAt = t + 30; this.tickStaff(t); this.tickReroute(t); } this.tickUnits(t, span); }
  const missCheck = !(t < this.nextMissAt); if (missCheck) this.nextMissAt = t + 5;
  this.buildHash();
  // queues: snake dynamics
  for (const q of this.queues) this.stepQueue(q, dt);
  // dispatch heads to free servers
  for (const q of this.queues) this.dispatch(q);
  // parties
  const act = this.active;
  for (let i = 0; i < act.length; i++) {
    const p = act[i];
    switch (p.state) {
      case 'walk': this.stepWalk(p, dt); break;
      case 'linger': this.stepLinger(p, dt); break;
      case 'overflow': this.stepOverflow(p, dt); break;
      case 'toServer': this.stepToServer(p, dt); break;
      case 'service': if (t >= p.svcEnd) this.endService(p); break;
      case 'through': this.stepThrough(p, dt); break;
      case 'recompose': if (t >= p.until) this.nextStage(p); break;
      case 'dwell': this.stepDwell(p); break;
      case 'bye': if (t >= p.until) { p.state = 'walk'; } break;
      case 'inside': if (t >= p.until) this.leaveVenue(p); break;
      case 'vqueue': if (t >= this.goTime(p) - 8 * 60) { const v = p.venue, i = v.queue.indexOf(p); if (i >= 0) v.queue.splice(i, 1); p.wcQ = null; v.full++; this.admitToilet(v); p.x = v.door[0]; p.z = v.door[1]; this.nextVisit(p); } break;
      case 'conn': this.stepConnWait(p, dt); break;
      case 'ride': this.stepRide(p); break;
      case 'claim': if (t >= p.until) this.pickUpBags(p); break;
      case 'split': this.stepSplit(p, dt); break;
      case 'await': this.stepAwait(p); break;
      case 'greet': if (t >= p.until) { p.state = 'walk'; p.goal = 'exit'; } break;
    }
    // flight closed while still on the way: missed (those already being scanned or walking through the gate still go)
    if (missCheck && !p.escort && !p.arr && p.state !== 'gone' && !p.board && p.state !== 'service' && p.state !== 'toServer' && p.state !== 'split' && !((p.state === 'queue' || p.state === 'overflow') && p.cur && p.cur.kind === 'board')) { const T = this.ft[p.f]; if (T && this.gateOf[p.f] && t > T.close + 120) this.missFlight(p); }
  }
  if (this.removed) { this.active = this.active.filter(p => p.state !== 'gone'); this.removed = false; }
  if (this.bodiesOn) this.stepBodies(dt);
  for (const s of this.servers) if (s.party) s.res.busy += dt;
  // samples
  if (t - this.lastSample >= 60) this.sample();
  if (t - this.lastWalk >= 2) { this.lastWalk = t; for (const p of this.active) { if (p.escort || p.greeter || p.state === 'ride' || p.state === 'inside') { p.lx = null; continue; } if (p.lx != null && p.wlv === p.lv) { const d = Math.hypot(p.x - p.lx, p.z - p.lz); if (d < 8) p.walked = (p.walked || 0) + d; } p.lx = p.x; p.lz = p.z; p.wlv = p.lv; } }
  const cInt = 5; // the same in every run, so a live day and a whole-day run give the same figures
  if (t - this.lastComfort >= cInt) { this.comfortSample(cInt); this.lastComfort = t; }
  this.t += dt;
};

Sim.prototype.runUntil = function (tEnd, budgetMs) {
  const dt = this.P.dt || 0.25, start = Date.now();
  while (this.t < tEnd) { this.step(dt); if (budgetMs && Date.now() - start > budgetMs) return false; }
  return true;
};
Sim.prototype.finished = function () { return this.t >= this.t1 && this.active.length === 0 || this.t >= this.t1 + 3 * 3600; };
Sim.prototype.runToEnd = function () { const dt = this.P.dt || 0.25; while (!this.finished()) this.step(dt); };
