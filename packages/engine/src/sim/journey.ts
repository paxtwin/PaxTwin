// Terminal flow engine — the route through the checks, waiting, venues, toilets, exit paths, missed flights.
import { KIND_NAMES, edgeScore } from '../catalogue';
import { formation, inRect, nearestZone } from '../geometry';
import { CELL } from '../grid';
import { Sim } from './core';
import { DEG, acceptsAirline, hashStr, mix32, tf } from '../util';

// which queue kinds can serve this stage for this party
Sim.prototype.stageKinds = function (p, kind) {
  if (kind === 'bp') return ['manual'];
  if (kind === 'passport') {
    if (!p.eu) return ['passport'];
    if (p.egate && !p.egateFailed && this.hasF[p.arr ? 'arr' : 'dep'].egate) return ['egate'];
    return ['passport-eu', 'passport'];
  }
  return [kind];
};
Sim.prototype.targetFits = function (r, qkind, p) {
  if (r.o && r.o.priority && !p.pri) return false; // a priority-only desk, lane, booth or gate
  if (r.pkind !== qkind && !(r.kind === 'counter' && r.mode === 'closed' && qkind === 'manual')) return false;
  if (r.kind === 'counter' && !this.serves(r, p.al)) return false;
  if (r.alloc && !r.alloc.some(a => a[2] === p.f)) return false; // a desk given to other flights
  if (qkind === 'board') return this.gateOf[p.f] === r.id;
  return true;
};
Sim.prototype.chooseQueue = function (p, kinds) {
  let best = null, bs = Infinity;
  for (const q of this.queues) {
    if (kinds.indexOf(q.kind) < 0) continue;
    if (q.flow !== (p.arr ? 'arr' : 'dep')) continue;
    if (!acceptsAirline(q.o.airlines, p.al)) continue;
    if (q.o.priority && !p.pri && !(q.kind === 'board' && q.targets.some(r => this.crowdFail[r.id]))) continue; // fast track: priority passengers only
    if (q.o.crowd && q.o.crowd !== 'any' && q.o.crowd !== this.crowdModeAt(p.f, q.targets[0].id)) continue; // this flight forms the other kind of line
    let open = 0, any = false;
    for (const r of q.targets) {
      if (!this.targetFits(r, q.kind, p)) continue;
      any = true;
      if (q.kind === 'board') open += r.servers.length;
      else if (r.openNow != null && r.openNow) open += this.upCount(r);
      else if (this.isOpen(r, this.t) || this.isOpen(r, this.t + 1200)) open += r.servers.filter(s => !s.down).length;
    }
    if (!any || !open) continue;
    if (!this.canReach(p, q)) continue;
    let pax = 0; for (const x of q.list) pax += x.size; for (const x of q.overflow) pax += x.size;
    const score = pax / open * 60 + Math.hypot(q.g.entry[0] - p.x, q.g.entry[1] - p.z) / 1.2 - (q.o.priority && p.pri ? 900 : 0); // priority passengers take the fast track when it is open
    if (score < bs) { bs = score; best = q; }
  }
  return best;
};

// can this party walk to the queue's entry from where it stands (same floor, or through the connectors)?
Sim.prototype.canReach = function (p, q) {
  const f = this.fld(q.field, p); if (!f) { this.unreachable(p, q); return false; }
  const g = this.G(p.lv); let k = g.idx(p.x, p.z);
  if (k >= 0 && g.blocked[k]) k = g.nearestFree(p.x, p.z); // standing at a desk or in a doorway
  if (k < 0 || f.dist[k] < Infinity) return true;
  this.unreachable(p, q); return false;
};
// remembered once per queue, shown with the problems found
// steps a passenger must not leave out: when no queue takes them, the run records it as a problem
const REQUIRED_STEPS = { manual: 1, bp: 1, apv: 1, security: 1, passport: 1, oneway: 1, customs: 1, board: 1 };
Sim.prototype.skippedStep = function (p, kind) {
  const u = this.prob.skip || (this.prob.skip = {}), key = kind + (p.arr ? ':arr' : ':dep');
  const e = u[key] || (u[key] = { key: 'skip:' + key, type: 'skip', id: key, name: KIND_NAMES[kind] || kind, kind, arr: !!p.arr, lv: p.lv, x: p.x, z: p.z, r: 12, t0: this.t, t1: this.t, peakT: this.t, value: 0, unit: 'passengers', who: {} });
  e.value += p.size; e.t1 = this.t;
  const w = (kind === 'passport' ? (p.eu ? 'EU ' : 'non-EU ') : '') + 'of airline ' + (p.al || '?'); e.who[w] = (e.who[w] || 0) + p.size;
};
Sim.prototype.unreachable = function (p, q) {
  const u = this.prob.unreach || (this.prob.unreach = {});
  const e = u[q.o.id] || (u[q.o.id] = { key: 'unreach:' + q.o.id, type: 'unreach', id: q.o.id, name: q.o.name || q.o.id, kind: q.kind, lv: q.lv, x: q.g.entry[0], z: q.g.entry[1], r: 12, t0: this.t, t1: this.t, peakT: this.t, value: 0, unit: 'passengers' });
  e.value += p.size; e.t1 = this.t;
};

Sim.prototype.nextStage = function (p) {
  p.stage++;
  p.seated = false;
  if (p.stage >= p.route.length) {
    p.state = 'walk'; p.goal = 'exit'; p.q = null; p.cur = null;
    if (p.arr && !p.greeter && p.meet && !p.met) { // someone is here to meet them
      if (p.meet.g && p.meet.g.state === 'await') p.goal = 'meet';
      else { p.goal = 'gspot'; p.spot = this.meetSpot(); p.spotLv = this.arrExitLv; }
    }
    return;
  }
  const kind = p.route[p.stage];
  if (kind === 'wait') return this.goWait(p);
  if (kind === 'claim') return this.goClaim(p);
  const q = this.chooseQueue(p, this.stageKinds(p, kind));
  if (!q) {
    if (kind === 'kiosk' || kind === 'sbd') { // no bag drop available: use a staffed counter instead
      p.route.splice(p.stage, kind === 'kiosk' && p.route[p.stage + 1] === 'sbd' ? 2 : 1, 'manual'); p.fallback = true; p.stage--; return this.nextStage(p);
    }
    if (kind === 'passport' && p.egate && !p.egateFailed) { p.egateFailed = true; p.stage--; return this.nextStage(p); }
    if (kind === 'manual' || kind === 'bp') p.unserved = true;
    if (REQUIRED_STEPS[kind]) this.skippedStep(p, kind); // a required check nobody could do: say so in the problems
    return this.nextStage(p); // nothing serves this step: skip it
  }
  p.q = q; p.state = 'walk'; p.goal = 'queue';
  p.cur = { kind: kind === 'passport' ? q.kind : kind, q: q.id, tReq: this.t, arr: !!p.arr };
};

// ---- airside waiting: a seat or a spot in the waiting area of the flight's gate, until the group is called
Sim.prototype.groupCall = function (p) {
  const T = this.ft[p.f]; if (!T) return this.t;
  if (T.model === 'free') return T.start;
  const step = Math.min(T.interval, Math.max(30, (T.close - T.start - 8 * 60) / Math.max(1, T.groups))); // the last group is called well before the gate closes
  return T.start + p.group * step;
};
Sim.prototype.goTime = function (p) {
  const T = this.ft[p.f]; if (!T) return this.t;
  if (p.ignorer) return T.start - (0.2 + 0.8 * p.react2) * (this.P.earlyMax || 15) * 60;
  return this.groupCall(p) + p.react2 * (this.P.callReactMax || 4) * 60;
};
Sim.prototype.goWait = function (p) {
  const gid = this.gateOf[p.f], g = gid && this.res[gid];
  p.cur = { kind: 'wait', tReq: this.t };
  if (!g) return this.nextStage(p);
  // plan the time airside: lounge for eligible passengers, else maybe toilets, a shop, food
  const T = this.ft[p.f], area = T && T.schengen ? 'schengen' : 'nonschengen', P = this.P;
  const spare = (this.goTime(p) - this.t) / 60;
  const pick = kind => { let best = null, bd = Infinity; for (const v of this.venues) { if (v.kind !== kind || (v.o.area !== area && v.o.area !== 'any') || (v.o.priority && !p.pri)) continue; const d = Math.hypot(v.door[0] - p.x, v.door[1] - p.z) + (v.lv === p.lv ? 0 : 40); if (d < bd) { bd = d; best = v; } } return best; };
  p.visits = [];
  const lounge = (p.lounge || (p.pri && this.venues.some(v => v.kind === 'lounge' && v.o.priority))) && pick('lounge'); // a priority-only lounge takes the priority passengers
  if (lounge && spare > 15) p.visits.push(lounge);
  else p.visits = this.checkNeeds(p, 0.25, 2); // first look round on reaching airside
  p.needT = this.t; p.gate = g; this.nextVisit(p);
};
Sim.prototype.nextVisit = function (p) {
  const v = p.visits && p.visits.shift();
  if (v) { p.venue = v; p.state = 'walk'; p.goal = 'venue'; p.q = null; return; }
  this.goWaitSpot(p);
};
Sim.prototype.arriveVenue = function (p) {
  const v = p.venue;
  if (!this.venueOpen(v, this.t)) return this.nextVisit(p); // closed by the time they got there
  if (v.kind === 'toilet' && this.wcNone(v, this.wcNeed(p))) { v.full++; return this.nextVisit(p); } // no ladies' (or gents') side here
  if (v.kind === 'toilet' ? (this.wcWaiting(v, this.wcNeed(p)) || !this.wcFits(v, this.wcEff(v, this.wcNeed(p)))) : v.inside + p.size > v.o.capacity) {
    if (v.kind === 'toilet') { p.state = 'vqueue'; p.vqT = this.t; p.wcQ = this.wcNeed(p); v.queue.push(p); return; } // queue outside the toilets (the ladies' and the gents' each fill on their own)
    v.full++; return this.nextVisit(p);
  }
  this.enterVenue(p, v);
};
Sim.prototype.enterVenue = function (p, v) {
  const per = this.PERS[p.persona] || this.PERS.leisure, spent = (v.o.spend || 0) * p.size * per.spend * (0.6 + 0.8 * this.rnd());
  let wcF = 1; if (v.kind === 'toilet') { const need = this.wcNeed(p), eff = this.wcEff(v, need); this.wcIn(v, eff); p.wcN = eff; p.wcQ = null; if (need[0]) wcF = +this.P.toiletFemaleFactor || 1; wcF *= Math.max(1, eff[0] ? need[0] / eff[0] : 1, eff[1] ? need[1] / eff[1] : 1); }
  v.inside += p.size; v.peak = Math.max(v.peak, v.inside); v.visits += p.size; v.spend += spent;
  const ps = this.personaStat(p); ps.visits[v.kind] = (ps.visits[v.kind] || 0) + p.size; ps.spend += spent;
  const o = v.o, ip = tf(o, (this.rnd() - 0.5) * Math.max(0.5, o.w - 2), (this.rnd() - 0.5) * Math.max(0.5, o.d - 2));
  p.x = ip[0]; p.z = ip[1]; p.state = 'inside'; p.seated = v.kind === 'food' || v.kind === 'lounge' || !!v.o.seated;
  const goT = this.goTime(p);
  if (v.kind === 'lounge') p.until = Math.max(this.t + 120, goT - 6 * 60);
  else p.until = Math.min(goT - 8 * 60, this.t + 60 * (o.dwellMin + (o.dwellMax - o.dwellMin) * this.rnd()) * (v.kind === 'toilet' ? wcF : per.dwell));
  if (p.until < this.t + 60) p.until = this.t + 60;
};
Sim.prototype.personaStat = function (p) { const k = p.persona || 'leisure', S2 = this.pstats || (this.pstats = {}); return S2[k] || (S2[k] = { pax: 0, visits: {}, spend: 0 }); };
Sim.prototype.leaveVenue = function (p) {
  const v = p.venue; v.inside -= p.size; p.venue = null; p.seated = false;
  if (v.kind === 'toilet' && p.wcN) { v.inF -= p.wcN[0]; v.inM -= p.wcN[1]; p.wcN = null; }
  p.x = v.door[0]; p.z = v.door[1];
  this.admitToilet(v);
  while (v.kind !== 'toilet' && v.queue.length && v.inside + v.queue[0].size <= v.o.capacity) { const q = v.queue.shift(); v.waits.push((this.t - q.vqT) / 60); this.enterVenue(q, v); }
  if (v.kind === 'lounge' || this.t >= this.goTime(p) - 90) { // straight on to the gate
    if (p.cur && p.cur.kind === 'wait') { p.cur.tArr = p.cur.tArr || this.t; p.cur.tEnd = this.t; p.rec.push(p.cur); p.cur = null; }
    p.visits = []; return this.nextStage(p);
  }
  this.nextVisit(p);
};
Sim.prototype.goWaitSpot = function (p) {
  const g = p.gate, T = this.ft[p.f];
  const gx = g.o.x, gz = g.o.z, glv = g.lv;
  const want = T && T.schengen ? 'schengen' : 'nonschengen';
  const nz = nearestZone(this.zones.filter(z => z.lv === glv).map(z => z.o), gx, gz, want); const zn = nz ? this.zones.find(z => z.o === nz) : null;
  p.zone = zn || null;
  const bq = this.queues.find(q => q.kind === 'board' && q.targets.indexOf(g) >= 0);
  p.nav = bq ? bq.field : this.fieldExit; p.navPt = bq ? bq.g.entry : [gx, gz]; p.spotLv = glv;
  let spot = null;
  if (zn && p.size <= 4 && this.rnd() < (this.P.seatShare || 0)) {
    // one seat each, side by side on one bench if they can; a group that doesn't mind splits up over seats close to each other
    const inZone = st => !st.by && st.lv === glv && inRect(zn.o, zn.r, st.x, st.z);
    const run = st => { const r = [st]; let c = st; while (r.length < p.size && c.next && !c.next.by) { c = c.next; r.push(c); } return r.length === p.size ? r : null; };
    const free = this.seats.filter(st => inZone(st) && run(st));
    let got = null;
    if (free.length) {
      // people leave a seat free between themselves and a stranger when they can (the buffer seat), so a seat next to someone scores worse
      const taken = this.seats.filter(st => st.by && st.lv === glv && inZone(Object.assign({}, st, { by: null })));
      const nb = r => { let k = 0; for (const t of taken) for (const e of [r[0], r[r.length - 1]]) if (Math.hypot(t.x - e.x, t.z - e.z) < 0.75) k++; return k; };
      const sc = free.map(st => { const r = run(st); return { st, v: Math.hypot(st.x - gx, st.z - gz) + 8 * nb(r) }; }).sort((a, b) => a.v - b.v);
      got = run(sc[Math.floor(this.rnd() * Math.min(sc.length, 6))].st);
    }
    else if (p.size > 1 && this.rnd() < (p.persona === 'family' ? 0.35 : 0.75)) {
      const any = this.seats.filter(inZone).sort((a, b) => Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
      if (any.length >= p.size) { const first = any[Math.floor(this.rnd() * Math.min(any.length, 6))]; const near = any.filter(st => st !== first && Math.hypot(st.x - first.x, st.z - first.z) < 6).sort((a, b) => Math.hypot(a.x - first.x, a.z - first.z) - Math.hypot(b.x - first.x, b.z - first.z)); if (near.length >= p.size - 1) got = [first].concat(near.slice(0, p.size - 1)); }
    }
    if (got) {
      got.forEach(st => { st.by = p; }); p.seat = got[0]; p.seats = got; if (got.length >= 2) p.seat2 = got[1];
      spot = [got[0].x, got[0].z]; if (got.length === 2 && got[0].next === got[1]) spot = [(got[0].x + got[1].x) / 2, (got[0].z + got[1].z) / 2];
    }
  }
  if (!spot) {
    let bestD = Infinity; const gr = this.G(glv);
    for (let k = 0; k < 14; k++) {
      let x, z;
      if (zn) { const l = [(this.rnd() - 0.5) * zn.o.w, (this.rnd() - 0.5) * zn.o.d]; const w = tf(zn.o, l[0], l[1]); x = w[0]; z = w[1]; }
      else { x = gx + (this.rnd() - 0.5) * 16; z = gz + (this.rnd() - 0.5) * 16; }
      if (gr.isBlocked(x, z) || !this.clearOfQueues(x, z, glv, 0.6)) continue;
      const d = Math.hypot(x - gx, z - gz) * (0.6 + this.rnd()) + 3 * edgeScore(gr.edgeDist(x, z)); // near a wall, pillar or bench rather than in the open
      if (d < bestD) { bestD = d; spot = [x, z]; }
    }
    if (!spot) spot = [p.navPt[0], p.navPt[1]];
  }
  p.spot = spot; p.state = 'walk'; p.goal = 'spot'; p.q = null;
};
Sim.prototype.freeSeatP = function (p) { const had = !!p.seat; if (p.seats) { for (const st of p.seats) if (st.by === p) st.by = null; p.seats = null; } if (p.seat) { p.seat.by = null; p.seat = null; } if (p.seat2) { p.seat2.by = null; p.seat2 = null; } p.seated = false; if (!p.trip) p.memPos = null; if (had) this.stepOut(p); };
Sim.prototype.stepOut = function (p) { // stand up from a bench onto free floor
  const g = this.G(p.lv); if (!g.isBlocked(p.x, p.z)) return;
  const k = g.nearestFree(p.x, p.z); if (k >= 0) { p.x = (k % g.cols + 0.5) * CELL; p.z = (((k / g.cols) | 0) + 0.5) * CELL; }
};
Sim.prototype.arriveSpot = function (p) {
  p.state = 'dwell'; p.vx = p.vz = 0;
  if (p.seat) { p.seated = true; p.x = p.spot[0]; p.z = p.spot[1]; const a = (p.seat.o.rot || 0) * DEG; p.hx = Math.sin(a); p.hz = Math.cos(a); }
  if (p.seats && p.seats.length > 1) { p.memPos = {}; p.seats.forEach((st, m) => { const a = (st.o.rot || 0) * DEG; p.memPos[m] = { x: st.x, z: st.z, hx: Math.sin(a), hz: Math.cos(a), seated: true }; }); } // each on their own seat
  p.until = this.goTime(p);
  if (p.cur && p.cur.kind === 'wait' && p.cur.tArr == null) p.cur.tArr = this.t;
};
Sim.prototype.stepDwell = function (p) {
  if (p.trip) { this.stepTrip(p); if (p.trip) return; } // someone went off on their own: the others wait for them
  if (this.t < p.until) {
    if (!p.lounge && p.persona && this.t - (p.needT || 0) >= 300) { // every five minutes of waiting: anything they now want to do?
      const h = (this.t - (p.needT || this.t)) / 3600; p.needT = this.t;
      const v = this.checkNeeds(p, h, 1);
      if (v.length) {
        // in a group, often just one of them goes (to the toilets, to fetch coffee, to look round the shop) and comes back
        let solo = { toilet: 0.8, food: 0.45, shop: 0.4 }[v[0].kind] || 0;
        if (v[0].kind === 'toilet' && p.persona === 'family' && p.wcWho >= 2) solo = 0; // a child: the whole family goes
        if (p.size > 1 && this.rnd() < solo) this.startTrip(p, v[0]);
        else { this.freeSeatP(p); p.visits = v; this.nextVisit(p); }
      }
    }
    return;
  }
  this.freeSeatP(p);
  if (p.cur && p.cur.kind === 'wait') { p.cur.tEnd = this.t; p.rec.push(p.cur); p.cur = null; }
  if (p.hold) { p.hold = false; p.stage--; } // rejected at the gate: go back into the boarding queue
  this.nextStage(p);
};
// ---- one member of a waiting group goes somewhere alone and comes back
Sim.prototype.startTrip = function (p, v) {
  const m = v.kind === 'toilet' && p.wcWho != null ? p.wcWho : p.size > 2 && v.kind === 'food' ? 0 : Math.floor(this.rnd() * Math.min(p.size, p.persona === 'family' ? 2 : p.size)); // children don't go alone
  const home = p.memPos && p.memPos[m] ? Object.assign({}, p.memPos[m]) : null;
  let x = p.x, z = p.z; if (home) { x = home.x; z = home.z; } else { const it = p.formF.items.find(i => i.t === 0 && i.m === m); if (it) { x = p.x - p.hx * (it.ds - 0.5) - p.hz * it.lat; z = p.z - p.hz * (it.ds - 0.5) + p.hx * it.lat; } }
  p.memPos = p.memPos || {};
  p.trip = { m, v, state: 'go', home: home || { x, z, hx: p.hx, hz: p.hz }, pos: { x, z, hx: p.hx, hz: p.hz, walking: true } };
  p.memPos[m] = p.trip.pos; // the others keep their seat for them (a bag or coat on it)
};
// a toilet trip that gives up while in line (or just let in): out of the line, places given back
Sim.prototype.tripLeaveLine = function (tr) {
  const v = tr.v; if (v.kind !== 'toilet') return;
  if (tr.inQ) { const i = v.queue.indexOf(tr.inQ); if (i >= 0) v.queue.splice(i, 1); tr.inQ = null; }
  if (tr.admitted && tr.wcN) { v.inF -= tr.wcN[0]; v.inM -= tr.wcN[1]; tr.wcN = null; tr.admitted = false; }
  this.admitToilet(v);
};
// a path search can come back empty: then walk straight there
const orRoute = (pa, fb) => (pa && pa.length ? pa : fb);
Sim.prototype.stepTrip = function (p) {
  const tr = p.trip, v = tr.v, pos = tr.pos, dt = this.P.dt, sp = ((p.mem && p.mem[tr.m] && p.mem[tr.m].spd) || p.speed) * 0.95, g = this.G(p.lv);
  const step = (tx, tz) => { const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz); if (d < 0.05) return true; pos.hx = dx / d; pos.hz = dz / d; const st = Math.min(d, sp * dt); pos.x += dx / d * st; pos.z += dz / d * st; return d < 0.6; };
  const hurry = this.t >= p.until - 60; // boarding call: back now
  if (tr.state === 'go') {
    const f = this.fld(v.field, p), k = g.idx(pos.x, pos.z), d = Math.hypot(v.door[0] - pos.x, v.door[1] - pos.z);
    if (hurry) { tr.state = 'back'; return; }
    if (d < 0.9) { tr.state = 'door'; return; }
    if (f && k >= 0 && f.dist[k] < Infinity && d > 2.5 && (f.dir[2 * k] || f.dir[2 * k + 1])) { pos.hx = f.dir[2 * k]; pos.hz = f.dir[2 * k + 1]; pos.x += pos.hx * sp * dt; pos.z += pos.hz * sp * dt; if (g.isBlocked(pos.x, pos.z)) { pos.x -= pos.hx * sp * dt; pos.z -= pos.hz * sp * dt; } }
    else step(v.door[0], v.door[1]);
  } else if (tr.state === 'door') {
    if (hurry) { this.tripLeaveLine(tr); tr.state = 'back'; return; }
    if (v.kind === 'toilet') {
      const need = this.wcNeed(p, tr.m);
      if (!tr.admitted) {
        if (this.wcNone(v, need)) { tr.state = 'back'; return; } // no side for them here
        if (tr.inQ) return; // waiting in line
        if (this.wcWaiting(v, need) || !this.wcFits(v, need)) { tr.inQ = { trip: tr, p, size: 1, wcQ: need, vqT: this.t }; v.queue.push(tr.inQ); return; }
        this.wcIn(v, need); tr.wcN = need;
      }
      tr.admitted = false;
    }
    else if (v.inside + 1 > v.o.capacity) return; // waits outside until there is room
    v.inside += 1; v.peak = Math.max(v.peak, v.inside); v.visits += 1; const per = this.PERS[p.persona] || this.PERS.leisure, spent = (v.o.spend || 0) * per.spend * (0.6 + 0.8 * this.rnd()); v.spend += spent;
    const ps = this.personaStat(p); ps.visits[v.kind] = (ps.visits[v.kind] || 0) + 1; ps.spend += spent; p.need = p.need || {}; p.need[v.kind] = (p.need[v.kind] || 0);
    const o = v.o, ip = tf(o, (this.rnd() - 0.5) * Math.max(0.5, o.w - 2), (this.rnd() - 0.5) * Math.max(0.5, o.d - 2)); pos.x = ip[0]; pos.z = ip[1]; pos.walking = false;
    tr.state = 'in'; tr.until = this.t + 60 * (v.kind === 'toilet' ? (o.dwellMin + (o.dwellMax - o.dwellMin) * this.rnd()) * (tr.wcN && tr.wcN[0] ? +this.P.toiletFemaleFactor || 1 : 1) : v.kind === 'food' ? 3 + 4 * this.rnd() : (o.dwellMin + (o.dwellMax - o.dwellMin) * this.rnd()) * per.dwell * 0.8);
  } else if (tr.state === 'in') {
    if (this.t < tr.until && !hurry) return;
    v.inside -= 1; if (tr.wcN) { v.inF -= tr.wcN[0]; v.inM -= tr.wcN[1]; tr.wcN = null; this.admitToilet(v); } pos.x = v.door[0]; pos.z = v.door[1]; pos.walking = true; tr.state = 'back';
  } else if (tr.state === 'back') {
    if (!tr.path) { tr.path = orRoute(g.astar(pos.x, pos.z, tr.home.x, tr.home.z, 30000), [[tr.home.x, tr.home.z]]); tr.pi = 0; }
    while (tr.pi < tr.path.length - 1 && Math.hypot(tr.path[tr.pi][0] - pos.x, tr.path[tr.pi][1] - pos.z) < 0.5) tr.pi++;
    const tgt = tr.path[Math.min(tr.pi, tr.path.length - 1)];
    if (step(tgt[0], tgt[1]) && tr.pi >= tr.path.length - 1) { // back with the others
      if (p.memPos) { if (tr.home && tr.home.seated) p.memPos[tr.m] = tr.home; else delete p.memPos[tr.m]; }
      p.trip = null; if (p.memPos && !Object.keys(p.memPos).length) p.memPos = null;
    }
  }
};
// after a unit: follow its exit path, from the point of the path nearest to where they are, to its end
Sim.prototype.startExitPath = function (p, unitId) {
  const list = unitId && this.exitPaths[unitId]; if (!list) return;
  const next = p.route[p.stage + 1] || 'exit';
  const w = list.find(x => x.lv === p.lv && (!x.next || x.next === next || (x.next === 'checks' && next !== 'exit'))); if (!w) return;
  let bi = 1, bd = Infinity;
  for (let k = 1; k < w.pts.length; k++) { const a = w.pts[k - 1], b = w.pts[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(a[0] + t * dx - p.x, a[1] + t * dz - p.z); if (d < bd) { bd = d; bi = k; } }
  // a preferred path, not a rail: some take their own shortcut, some follow it part of the way and then cut across.
  // Decided from a hash of who they are and which path, so it draws no random numbers and changes nothing else.
  const P = this.P, st = this.pathStat[w.id], u = k => mix32(hashStr('xp' + k + p.id + '.' + w.id)) / 4294967296;
  const follow = w.follow != null && w.follow !== '' ? +w.follow : (P.exitPathFollow != null ? +P.exitPathFollow : 1);
  const leave = w.leave != null && w.leave !== '' ? +w.leave : (P.exitPathLeave != null ? +P.exitPathLeave : 0);
  if (st) st.offered += p.size;
  if (u('f') >= follow) { if (st) st.shortcut += p.size; return; }
  let end = w.pts.length;
  if (u('l') < leave && w.pts.length - bi >= 2) { end = bi + 1 + Math.floor(u('e') * (w.pts.length - 1 - bi)); if (st) st.leftEarly += p.size; } // cut across after a random waypoint
  else if (st) st.followed += p.size;
  p.xpath = { pts: w.pts, i: bi, end, lv: w.lv, until: this.t + 600 };
  if (this.pathUse) this.pathUse[unitId] = (this.pathUse[unitId] || 0) + 1; else this.pathUse = { [unitId]: 1 };
};
// let in whoever waits outside the toilets and now fits on their side, in order of arrival per side
Sim.prototype.admitToilet = function (v) {
  if (v.kind !== 'toilet' || !v.queue.length) return;
  // in order of arrival on each side: a side that is full for the first one waiting for it stays closed to those behind;
  // a mixed party holds back only the side that is full for it (its women and men go in on their own sides)
  let bF = false, bM = false; const cap = this.wcCap(v);
  for (let i = 0; i < v.queue.length;) {
    const q = v.queue[i], need = q.wcQ || this.wcNeed(q), eff = this.wcEff(v, need);
    const okF = !eff[0] || (!bF && v.inF + eff[0] <= cap[0]), okM = !eff[1] || (!bM && v.inM + eff[1] <= cap[1]);
    if (okF && okM) {
      v.queue.splice(i, 1); const w = (this.t - q.vqT) / 60; v.waits.push(w); (need[0] ? v.waitsF : v.waitsM).push(w);
      if (q.trip) { this.wcIn(v, need); q.trip.wcN = need; q.trip.inQ = null; q.trip.admitted = true; } else this.enterVenue(q, v);
    } else { if (eff[0] && !okF) bF = true; if (eff[1] && !okM) bM = true; i++; }
  }
};
// each person is a woman or a man (from a hash of who they are, so it changes no other random draw)
Sim.prototype.assignSex = function (p) { if (!p.mem) return; const fs = this.P.femaleShare != null ? +this.P.femaleShare : 0.5; for (let m = 0; m < p.mem.length; m++) if (p.mem[m] && !p.mem[m].sex) p.mem[m].sex = (mix32(hashStr('sex' + p.id + '.' + m)) / 4294967296) < fs ? 'f' : 'm'; };
// toilets have a ladies' and a gents' side; who of the party goes in, by side
Sim.prototype.wcNeed = function (p, onlyM) { this.assignSex(p); let f = 0, m = 0; const n = p.size; for (let i = 0; i < n; i++) { if (onlyM != null && i !== onlyM) continue; ((p.mem && p.mem[i] && p.mem[i].sex) === 'f') ? f++ : m++; } return [f, m]; };
// a group larger than one side's places takes turns inside: it holds at most that side's places, and stays longer
Sim.prototype.wcCap = function (v) { const o = v.o; return [o.capF != null ? o.capF : Math.ceil(o.capacity / 2), o.capM != null ? o.capM : Math.floor(o.capacity / 2)]; };
Sim.prototype.wcEff = function (v, need) { const c = this.wcCap(v); return [Math.min(need[0], c[0]), Math.min(need[1], c[1])]; };
Sim.prototype.wcNone = function (v, need) { const c = this.wcCap(v); return (need[0] > 0 && c[0] <= 0) || (need[1] > 0 && c[1] <= 0); }; // no places at all on a side they need
// someone already waits at the door for that side: newcomers line up behind them
Sim.prototype.wcWaiting = function (v, need) { for (const q of v.queue) { const n = q.wcQ || this.wcNeed(q); if ((need[0] && n[0]) || (need[1] && n[1])) return true; } return false; };
Sim.prototype.wcFits = function (v, need) { const o = v.o; return v.inF + need[0] <= (o.capF != null ? o.capF : Math.ceil(o.capacity / 2)) && v.inM + need[1] <= (o.capM != null ? o.capM : Math.floor(o.capacity / 2)); };
Sim.prototype.wcIn = function (v, need) { v.inF += need[0]; v.inM += need[1]; v.peakF = Math.max(v.peakF, v.inF); v.peakM = Math.max(v.peakM, v.inM); };
Sim.prototype.removeFromQueue = function (p) {
  const q = p.q; if (!q) return;
  let i = q.list.indexOf(p); if (i >= 0) q.list.splice(i, 1);
  i = q.overflow.indexOf(p); if (i >= 0) { q.overflow.splice(i, 1); q.overflow.forEach((o, k) => { o.oslot = k; }); }
};
Sim.prototype.missFlight = function (p) {
  if (p.trip) { if (p.trip.state === 'door') this.tripLeaveLine(p.trip); if (p.trip.state === 'in') { p.trip.v.inside -= 1; if (p.trip.wcN) { p.trip.v.inF -= p.trip.wcN[0]; p.trip.v.inM -= p.trip.wcN[1]; this.admitToilet(p.trip.v); } } p.trip = null; }
  if (p.jobs) { for (const j of p.jobs) if (j.s.party === j) j.s.party = null; p.jobs = null; p.memPos = null; if (p.splitQ && p.splitQ.split) p.splitQ.split = p.splitQ.split.filter(x => x !== p); }
  this.removeFromQueue(p); this.freeSeatP(p);
  if (p.state === 'inside' && p.venue) { const v = p.venue; v.inside -= p.size; if (p.wcN) { v.inF -= p.wcN[0]; v.inM -= p.wcN[1]; p.wcN = null; this.admitToilet(v); } p.venue = null; }
  if (p.state === 'vqueue' && p.venue) { const i = p.venue.queue.indexOf(p); if (i >= 0) p.venue.queue.splice(i, 1); }
  if (p.state === 'conn' && p.conn) { const w = p.conn.c.wait[p.conn.dir]; const i = w.indexOf(p); if (i >= 0) w.splice(i, 1); this.leaveConnQ(p); }
  if (p.state === 'ride') return; // let them finish the ride; they are caught at the next check
  if (p.server) { p.server.party = null; p.server = null; }
  p.missedAt = p.state + ':' + (p.goal || '') + ':' + (p.cur ? p.cur.kind : (p.route[p.stage] || ''));
  if (!p.arr && !p.escort && !p.greeter) this.missedProblem(p); p.missInfo = { since: p.cur && p.cur.tReq != null ? Math.round(this.t - p.cur.tReq) : null, d: p.q ? Math.round(Math.hypot(p.q.g.entry[0] - p.x, p.q.g.entry[1] - p.z)) : null, lv: p.lv, x: Math.round(p.x), z: Math.round(p.z), grp: p.group, ign: p.ignorer, lounge: p.lounge, lift: p.liftOnly }; p.missed = true; p.state = 'gone'; p.tExit = this.t; this.removed = true; this.done.push(p);
  const fs = this.flightStats[p.f]; if (fs) fs.missed += p.size;
};

Sim.prototype.joinQueue = function (p) {
  const q = p.q; const P = this.P;
  if (!p.formQ || p.formQPer !== q.g.perRow) { p.formQ = formation(p, q.g.perRow); p.formQPer = q.g.perRow; }
  p.len = p.formQ.len;
  if (q.overflow.length === 0 && this.tailSpace(q) >= 0.3) { this.enterPath(q, p); }
  else { p.state = 'overflow'; p.oslot = q.overflow.length; q.overflow.push(p); }
  p.cur.tJoin = this.t;
};
Sim.prototype.tailSpace = function (q) { const last = q.list[q.list.length - 1]; return last ? last.s - last.len - this.P.gap : q.g.len; };
Sim.prototype.enterPath = function (q, p) {
  p.state = 'queue'; p.s = Math.min(p.len, this.tailSpace(q)); p.v = 0; p.moving = true; p.rt = -1; q.list.push(p);
  if (q.g.loose) p.qLat = ((mix32(hashStr('lat:' + p.id)) >>> 0) / 4294967296 - 0.5) * 1.1; // a loose line: people stand a little to either side
};
