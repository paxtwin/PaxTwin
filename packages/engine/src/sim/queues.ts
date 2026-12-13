// Terminal flow engine — queues, calling the next party, service.
import { INDIV, edgeScore } from '../catalogue';
import { formation, pathAt } from '../geometry';
import { CELL } from '../grid';
import { Sim } from './core';
import { DEG, lognorm } from '../util';

Sim.prototype.stepQueue = function (q, dt) {
  const P = this.P, L = q.g.len, vmax = P.queueSpeed;
  let pax = 0;
  for (let i = 0; i < q.list.length; i++) {
    const p = q.list[i];
    const limit = i === 0 ? L : q.list[i - 1].s - q.list[i - 1].len - P.gap - (q.g.loose ? 0.3 : 0); // a loose line keeps a little more distance
    const space = limit - p.s;
    if (p.moving) {
      if (space <= 0.02) { p.moving = false; p.v = 0; p.s = Math.min(p.s, limit); }
      else { p.v = Math.min(vmax, p.v + 1.2 * dt); p.s += Math.min(p.v * dt, space); }
    } else {
      if (space > P.startGap) {
        if (p.rt < 0) p.rt = this.t + P.reactMin + (P.reactMax - P.reactMin) * (p.react * 0.6 + 0.4 * this.rnd());
        if (this.t >= p.rt) { p.moving = true; p.rt = -1; }
      } else p.rt = -1;
    }
    pax += p.size;
  }
  // overflow → path
  while (q.overflow.length && this.tailSpace(q) >= 0.3) {
    const p = q.overflow.shift(); this.enterPath(q, p);
    q.overflow.forEach((o, k) => { o.oslot = k; });
  }
  // spill-over counts only when the lanes are actually full (not a party briefly waiting at an empty entry)
  let occ = 0; for (const p of q.list) occ += p.len + P.gap;
  let opax = 0; if (occ >= 0.8 * L) for (const p of q.overflow) opax += p.size;
  q.paxNow = pax; q.overNow = opax; q.occNow = occ / L;
  if (pax > q.maxPax) q.maxPax = pax; if (opax > q.maxOver) q.maxOver = opax;
  q.overPaxSec += opax * dt; if (opax > 0) q.fullSec += dt;
};

// a free unit for the next party (or person), by the queue's rule
Sim.prototype.pickServer = function (q, p) {
  let best = null, bd = Infinity; const pol = q.dispatch, free = [];
  for (let ti = 0; ti < q.targets.length; ti++) {
    const r = q.targets[ti];
    if (!r.openNow) continue;
    if (!this.targetFits(r, q.kind, p) || r.mode === 'closed') continue;
    for (const s of r.servers) {
      if (s.party || s.off) continue; const d = Math.hypot(s.x - q.g.exit[0], s.z - q.g.exit[1]);
      const score = pol === 'nearest' ? d : pol === 'order' ? ti * 100 + s.i : pol === 'random' ? 0 : (s.freeAt == null ? -1e9 : s.freeAt) + d * 0.01;
      if (pol === 'random') free.push(s); else if (score < bd) { bd = score; best = s; }
    }
  }
  if (pol === 'random' && free.length) best = free[Math.floor(this.rnd() * free.length)];
  return best;
};
Sim.prototype.dispatch = function (q) {
  let guard = 0;
  // members of parties going through one by one get the next free units first
  if (q.split && q.split.length) { for (const p of q.split) this.dispatchMembers(q, p); q.split = q.split.filter(p => p.pending && p.pending.length); if (q.split.length) return; }
  while (q.list.length && guard++ < 8) {
    const p = q.list[0];
    if (p.s < q.g.len - 0.6) return; // not at the head position yet
    let best = null, bd = Infinity;
    const T = q.kind === 'board' ? this.ft[p.f] : null;
    if (T && this.t < T.start) return; // boarding not started: early birds wait at the head of the line
    // APV, security, passport, e-gates, one-way gates, boarding: everyone goes through on their own, then the group gathers again
    if (INDIV[q.kind] && p.size > 1 && !(T && T.strict && T.model !== 'free' && this.t < this.groupCall(p) - 30)) {
      if (!this.pickServer(q, p)) return;
      q.list.shift(); p.state = 'split'; p.pending = []; for (let m = 0; m < p.size; m++) p.pending.push(m); p.jobs = []; p.memPos = {}; p.splitQ = q; p.regroup = null;
      const ex = q.g.exit, h = pathAt(q.g, q.g.len); p.x = ex[0]; p.z = ex[1]; p.hx = h[2]; p.hz = h[3];
      p.cur.tDisp = this.t; (q.split || (q.split = [])).push(p);
      this.dispatchMembers(q, p);
      if (p.pending.length) return; else { q.split = q.split.filter(x => x !== p); continue; }
    }
    const pol = q.dispatch, free = [];
    for (let ti = 0; ti < q.targets.length; ti++) {
      const r = q.targets[ti];
      if (!r.openNow) continue;
      if (!this.targetFits(r, q.kind, p) || r.mode === 'closed') continue;
      for (const s of r.servers) {
        if (s.party || s.off) continue; const d = Math.hypot(s.x - q.g.exit[0], s.z - q.g.exit[1]);
        // longest free first: the unit that has stood idle longest calls the next party (ties: the nearer one)
        const score = pol === 'nearest' ? d : pol === 'order' ? ti * 100 + s.i : pol === 'random' ? 0 : (s.freeAt == null ? -1e9 : s.freeAt) + d * 0.01;
        if (pol === 'random') free.push(s); else if (score < bd) { bd = score; best = s; }
      }
    }
    if (pol === 'random' && free.length) best = free[Math.floor(this.rnd() * free.length)];
    let pi = 0;
    if (!best && q.alloc) { // desks given to flights: staff call the next passengers for a free desk's flight out of the line
      for (let i = 1; i < Math.min(q.list.length, 12) && !best; i++) { const s2 = this.pickServer(q, q.list[i]); if (s2) { best = s2; pi = i; } }
    }
    if (!best) return;
    const pp = q.list[pi]; q.list.splice(pi, 1);
    if (pp !== p) { const a = pathAt(q.g, pp.s); pp.x = a[0]; pp.z = a[1]; pp.hx = a[2]; pp.hz = a[3]; best.party = pp; pp.server = best; pp.state = 'toServer'; pp.cur.tDisp = this.t; pp.cur.res = best.res.id; continue; }
    best.party = p; p.server = best; p.state = 'toServer';
    const ex = q.g.exit; p.x = ex[0]; p.z = ex[1];
    const h = pathAt(q.g, q.g.len); p.hx = h[2]; p.hz = h[3];
    p.via = this.gapRoute(q, best);
    p.cur.tDisp = this.t; p.cur.res = best.res.id;
  }
};

// ---- one person at a time through a unit (individual checks); the group waits for each other beyond it
Sim.prototype.dispatchMembers = function (q, p) {
  const h = pathAt(q.g, q.g.len);
  while (p.pending.length) {
    const s = this.pickServer(q, p); if (!s) break;
    const m = p.pending.shift(), k = p.jobs.length;
    const job = { p, m, s, state: 'toServer', x: q.g.exit[0] - h[2] * 0.5 * k, z: q.g.exit[1] - h[3] * 0.5 * k, hx: h[2], hz: h[3] };
    s.party = job; p.jobs.push(job); p.memPos[m] = job;
    if (!p.cur.res) p.cur.res = s.res.id;
  }
  // those still waiting stand at the head of the line, one behind the other
  p.pending.forEach((m, i) => { p.memPos[m] = { x: q.g.exit[0] - h[2] * (0.55 * i), z: q.g.exit[1] - h[3] * (0.55 * i), hx: h[2], hz: h[3] }; });
};
Sim.prototype.stepSplit = function (p, dt) {
  const v = Math.min(this.P.walkSpeed, p.speed) * 0.9, rnd = this.rnd;
  const moveTo = (j, tx, tz, sp) => { const dx = tx - j.x, dz = tz - j.z, d = Math.hypot(dx, dz); if (d > 0.02) { j.hx = dx / d; j.hz = dz / d; } if (d <= sp * dt + 0.05) { j.x = tx; j.z = tz; return true; } j.x += dx / d * sp * dt; j.z += dz / d * sp * dt; return false; };
  let done = 0;
  for (const j of p.jobs) {
    const s = j.s, r = s.res, o = r.o;
    if (j.state === 'toServer') {
      if (moveTo(j, s.x, s.z, v)) {
        j.state = 'service'; const a = (o.rot || 0) * DEG; j.hx = Math.sin(a); j.hz = -Math.cos(a);
        let base = (o.kind === 'passport' && !p.eu && o.tPax2 ? o.tPax2 : o.tPax) || 0;
        let dur = lognorm(rnd, Math.max(2, base), o.cv || 0);
        if ((o.failRate || 0) > 0 && rnd() < o.failRate) { dur += o.kind === 'egate' ? (o.tFail || 25) : (o.tFail || 0); p.failed = p.failed || o.kind === 'security'; }
        if (j.help || s.down) { dur += this.P.helpPax; j.help = false; }
        j.until = this.t + dur; if (p.cur.tStart == null) p.cur.tStart = this.t;
      }
    } else if (j.state === 'service') {
      if (this.t >= j.until) { s.party = null; s.freeAt = this.t; r.pax += 1; if (j === p.jobs[0]) r.served++; j.state = 'through'; }
    } else if (j.state === 'through') {
      if (moveTo(j, s.tx, s.tz, v * 0.9)) {
        if (o.kind === 'gate') { j.state = 'gone'; p.memPos[j.m] = { x: s.tx, z: s.tz, hx: j.hx, hz: j.hz, hidden: true }; continue; } // on board
        if (!p.regroup) { const ax = s.tx - s.x, az = s.tz - s.z, l = Math.hypot(ax, az) || 1; p.regroup = this.edgeNear(r.lv, s.tx + ax / l * 2.2, s.tz + az / l * 2.2, 3); }
        j.state = (o.tAfter || 0) > 0 ? 'repack' : 'regroup'; j.until = this.t + (o.tAfter || 0) * (0.5 + rnd()) * (p.bags || p.mem[j.m].bp ? 1 : 0.6) / Math.max(1, p.size * 0.6);
      }
    } else if (j.state === 'repack') { if (this.t >= j.until) j.state = 'regroup'; }
    else if (j.state === 'regroup') { const k = p.jobs.indexOf(j), a = k * 2.1; if (moveTo(j, p.regroup[0] + Math.cos(a) * 0.55, p.regroup[1] + Math.sin(a) * 0.55, v * 0.8)) j.state = 'waiting'; }
    if (j.state === 'waiting' || j.state === 'gone') done++;
  }
  if (p.pending.length || done < p.size) return;
  // everyone is through: the party moves on together
  const cur = p.cur; cur.tEnd = this.t; cur.dur = this.t - (cur.tStart || this.t); p.rec.push(cur); p.cur = null; p.jobs = null; p.memPos = null; p.splitQ = null;
  if (cur.kind === 'board') {
    p.state = 'gone'; p.boarded = true; p.tExit = this.t; this.removed = true; this.done.push(p);
    const fs = this.flightStats[p.f]; if (fs) { fs.boarded += p.size; if (fs.first == null) fs.first = this.t; fs.last = this.t; }
    return;
  }
  p.x = p.regroup[0]; p.z = p.regroup[1]; p.state = 'walk'; this.startExitPath(p, cur.res); this.nextStage(p);
};
// a free standing point near (x, z), preferring to be close to a wall, column or barrier rather than in the open
Sim.prototype.edgeNear = function (lv, x, z, r) {
  const g = this.G(lv); let best = null, bs = Infinity;
  for (let k = 0; k < 16; k++) {
    const a = k * 2.399, rr = r * Math.sqrt((k + 0.5) / 16), px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
    if (g.isBlocked(px, pz)) continue;
    const sc = Math.hypot(px - x, pz - z) * 0.5 + edgeScore(g.edgeDist(px, pz));
    if (sc < bs) { bs = sc; best = [px, pz]; }
  }
  return best || (g.isBlocked(x, z) ? (() => { const k = g.nearestFree(x, z); return k >= 0 ? [(k % g.cols + 0.5) * CELL, (((k / g.cols) | 0) + 0.5) * CELL] : [x, z]; })() : [x, z]);
};

// A drawn queue with openings in its belts (q.gaps): the party at the head walks back along the lane to the opening
// nearest its unit and steps out there, if that is nearer than the end of the queue. Returns the corners to walk
// through, or null to go straight from the end as usual.
Sim.prototype.gapRoute = function (q, s) {
  // a queue with openings: the head stands at the first one; walk on along the lane to the opening (or the far end)
  // nearest the unit, then out to it
  const g = q.g, G = g.gaps; if (!G || !G.length) return null;
  const end = g.end, P = g.path, cum = g.cum, head = g.len;
  let to = g.fullLen, out = null, bd = Math.hypot(s.x - end[0], s.z - end[1]); // the opening in front of the unit, not one that saves a step on the lane
  for (const o of G) { const d = Math.hypot(s.x - o.x, s.z - o.z); if (d < bd) { bd = d; to = Math.max(head, o.s); out = o; } }
  const pts = [];
  for (let i = 1; i < P.length; i++) if (cum[i] > head + 0.05 && cum[i] < to - 0.05) pts.push([P[i][0], P[i][1]]); // corners on the way
  if (out) pts.push([out.c[0], out.c[1]], [out.x, out.z]); else pts.push([end[0], end[1]]);
  return pts;
};
Sim.prototype.stepToServer = function (p, dt) {
  if (p.via) { // first along the lane to the opening, then out to the unit
    const t = p.via[0], vx = t[0] - p.x, vz = t[1] - p.z, vd = Math.hypot(vx, vz), sp = Math.min(this.P.walkSpeed, p.speed) * 0.9;
    if (vd <= sp * dt + 0.05) { p.x = t[0]; p.z = t[1]; p.via.shift(); if (!p.via.length) p.via = null; }
    else { p.x += vx / vd * sp * dt; p.z += vz / vd * sp * dt; p.hx = vx / vd; p.hz = vz / vd; }
    return;
  }
  const s = p.server, dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz), v = Math.min(this.P.walkSpeed, p.speed) * 0.9;
  if (d < 0.08 + v * dt) {
    p.x = s.x; p.z = s.z; p.state = 'service';
    const r = s.res, o = r.o; const a = (o.rot || 0) * DEG; p.hx = Math.sin(a); p.hz = -Math.cos(a);
    let base;
    if (r.kind === 'station') base = ((o.kind === 'passport' && !p.eu && o.tPax2 ? o.tPax2 : o.tPax) || 0) * p.size;
    else if (p.cur.kind === 'bp') base = (o.tBP || 30) * p.size;
    else base = (o.tPax || 0) * p.size + (o.tBag || 0) * p.bags;
    let dur = lognorm(this.rnd, Math.max(3, base), o.cv || 0);
    if (p.cur.kind === 'sbd' && p.etag) dur *= 0.92;
    p.cur.fail = (o.failRate || 0) > 0 && this.rnd() < o.failRate;
    if (p.cur.fail && r.kind === 'station' && o.kind !== 'egate') { dur += o.tFail || 0; p.cur.fail = false; p.cur.extra = true; }
    // boarding: a strict airline turns away passengers whose group has not been called yet
    if (r.kind === 'station' && o.kind === 'gate') { const T = this.ft[p.f]; if (T && T.strict && T.model !== 'free' && this.t < this.groupCall(p) - 30) { p.cur.reject = true; dur = Math.min(dur, 6 + 6 * this.rnd()); } }
    if (p.help || s.down) { dur += this.P.helpPax; p.cur.help = true; p.help = false; }
    p.svcEnd = this.t + dur; p.cur.tStart = this.t; p.cur.dur = dur;
    return;
  }
  p.x += dx / d * v * dt; p.z += dz / d * v * dt; p.hx = dx / d; p.hz = dz / d;
};

Sim.prototype.endService = function (p) {
  const s = p.server, r = s.res; s.party = null; s.freeAt = this.t; p.server = null;
  p.cur.tEnd = this.t; p.rec.push(p.cur);
  const cur = p.cur; p.cur = null;
  if (cur.reject) { // back to the waiting area near the gate until the group is called
    const fs = this.flightStats[p.f]; if (fs) fs.rejected += p.size;
    p.x -= p.hx * 0.6; p.z -= p.hz * 0.6; p.hx = -p.hx; p.hz = -p.hz;
    const e = this.queues.find(q => q.id === cur.q); const base = e ? e.g.entry : [p.x, p.z], o = e ? e.g.entryOut : [0, 1];
    const ol = Math.hypot(o[0], o[1]) || 1; let spot = [base[0] + o[0] / ol * (3 + 3 * this.rnd()) + (this.rnd() - 0.5) * 4, base[1] + o[1] / ol * (3 + 3 * this.rnd()) + (this.rnd() - 0.5) * 4];
    if (this.G(p.lv).isBlocked(spot[0], spot[1])) spot = [base[0] + o[0] / ol * 2, base[1] + o[1] / ol * 2];
    p.hold = true; p.ignorer = false; p.spot = spot; p.spotLv = p.lv; p.nav = e ? e.field : this.fieldExit; p.navPt = base; p.state = 'walk'; p.goal = 'spot';
    return;
  }
  r.served++; r.pax += p.size;
  if ((cur.kind === 'manual' || cur.kind === 'sbd') && !cur.fail && p.bags) { // hold bags are gone now; cabin bags stay
    for (const m of p.mem) { if (m.bags) m.cabin = this.rnd() < 0.55; m.bags = 0; }
    p.bags = 0; p.trolley = false; p.liftOnly = !!(p.prm || p.liftPref); p.formF = formation(p, 2); p.formQ = null;
  }
  if (cur.fail) {
    p.failed = true;
    if (cur.kind === 'egate') { p.egateFailed = true; p.route.splice(p.stage + 1, 0, 'passport'); }
    else p.route.splice(p.stage + 1, 0, 'manual'); // bag drop or bag tag failure: to a staffed counter
  }
  if (r.kind === 'station' && cur.kind === 'egate' && cur.fail) { p.x -= p.hx * 0.8; p.z -= p.hz * 0.8; p.hx = -p.hx; p.hz = -p.hz; return this.nextStage(p); } // rejected: back to a booth on the same side
  if (r.kind === 'station') { p.state = 'through'; p.thr = [s.tx, s.tz]; p.tAfter = r.o.tAfter || 0; p.board = r.o.kind === 'gate'; return; }
  // leave the counter a step back into the hall, then along its exit path if it has one
  p.x -= p.hx * 0.6; p.z -= p.hz * 0.6; p.hx = -p.hx; p.hz = -p.hz;
  this.startExitPath(p, r.id);
  this.nextStage(p);
};
Sim.prototype.stepThrough = function (p, dt) {
  const dx = p.thr[0] - p.x, dz = p.thr[1] - p.z, d = Math.hypot(dx, dz), v = Math.min(this.P.walkSpeed, p.speed) * 0.8;
  if (d > 0.05) { p.hx = dx / d; p.hz = dz / d; }
  if (d < v * dt + 0.05) {
    p.x = p.thr[0]; p.z = p.thr[1];
    if (p.board) { // through the gate door onto the aircraft
      p.state = 'gone'; p.boarded = true; p.tExit = this.t; this.removed = true; this.done.push(p);
      const fs = this.flightStats[p.f]; if (fs) { fs.boarded += p.size; if (fs.first == null) fs.first = this.t; fs.last = this.t; }
      return;
    }
    if (p.cur == null && p.rec.length) this.startExitPath(p, p.rec[p.rec.length - 1].res);
    if (p.tAfter > 0) { p.state = 'recompose'; p.until = this.t + p.tAfter * (0.5 + this.rnd()) * (p.bags || p.mem.some(m => m.bp) ? 1 : 0.6); return; }
    this.nextStage(p); return;
  }
  p.x += dx / d * v * dt; p.z += dz / d * v * dt;
};

Sim.prototype.buildHash = function () {
  const h = this.hhead; h.fill(-1); const act = this.active, hc = this.hcols, cs = this.hashCell;
  if (!this.hnext || this.hnext.length < act.length) this.hnext = new Int32Array(Math.max(1024, act.length * 2));
  const nx = this.hnext;
  for (let i = 0; i < act.length; i++) {
    const p = act[i]; nx[i] = -1; p.hi = i;
    if (p.state === 'queue' || p.state === 'gone' || p.seated || p.state === 'inside' || p.state === 'ride') continue;
    const ci = Math.max(0, Math.min(hc - 1, (p.x / cs) | 0)), cj = Math.max(0, Math.min(this.hrows - 1, (p.z / cs) | 0)), k = (p.li || 0) * hc * this.hrows + cj * hc + ci;
    nx[i] = h[k]; h[k] = i;
  }
};
