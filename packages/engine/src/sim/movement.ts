// Terminal flow engine — walking, stairs, escalators and lifts.
import { queueDist } from '../geometry';
import { CELL } from '../grid';
import { Sim } from './core';
import { hashStr, mix32 } from '../util';

Sim.prototype.stepWalk = function (p, dt) {
  const g = this.G(p.lv); let tx, tz, F, tLv, near = 2.5, radius = 0.7, onArrive;
  const goal = p.goal;
  if (p.escort) {
    if (goal === 'follow') {
      const h = p.host; if (h.state === 'gone' || (h.state !== 'walk' && h.state !== 'bye') || h.byeDone && h.state !== 'bye') { this.goLeave(p); return; }
      tx = h.x; tz = h.z; tLv = h.lv; F = h.q ? h.q.field : this.fieldExit; near = 6; radius = -1;
      if (Math.hypot(tx - p.x, tz - p.z) < 1.6 && tLv === p.lv) { p.vx *= 0.8; p.vz *= 0.8; return; }
    } else {
      tx = p.spot[0]; tz = p.spot[1]; tLv = goal === 'leave' ? this.entLv : p.lv;
      F = goal === 'wait' ? (p.wq ? p.wq.field : null) : this.fieldEnt; near = 7; radius = goal === 'leave' ? 1.5 : 0.6; onArrive = () => this.arriveEscort(p);
    }
  } else if (goal === 'spot') { tx = p.spot[0]; tz = p.spot[1]; tLv = p.spotLv || p.lv; F = p.nav; near = 10; radius = 0.6; onArrive = () => this.arriveSpot(p); }
  else if (goal === 'venue') { tx = p.venue.door[0]; tz = p.venue.door[1]; tLv = p.venue.lv; F = p.venue.field; radius = 0.9; onArrive = () => this.arriveVenue(p); }
  else if (goal === 'gspot') { tx = p.spot[0]; tz = p.spot[1]; tLv = p.spotLv; F = this.meetField; near = 10; radius = 0.6; onArrive = () => { p.state = 'await'; p.vx = p.vz = 0; p.awaitT = this.t; if (p.greeter) p.tReady = this.t; }; }
  else if (goal === 'meet') { const g2 = p.meet.g; if (!g2 || g2.state === 'gone') { p.goal = 'exit'; return; } if (p.meetFor !== g2) { p.meetFor = g2; p.spot = [g2.x, g2.z]; } tx = p.spot[0]; tz = p.spot[1]; tLv = g2.lv; F = this.meetField; near = 10; radius = 1.4; onArrive = () => this.greetNow(p); }
  else if (goal === 'claim') { tx = p.spot[0]; tz = p.spot[1]; tLv = p.spotLv; F = p.nav; near = 10; radius = 0.5; onArrive = () => this.arriveClaim(p); }
  else if (goal === 'exit' && p.arr) { F = this.fieldArrExit; tLv = this.arrExitLv; let bd = Infinity; for (const e of this.arrExitPts) { const d = Math.hypot(e[0] - p.x, e[1] - p.z); if (d < bd) { bd = d; tx = e[0]; tz = e[1]; } } if (tx == null) { tx = p.x; tz = p.z; } radius = 1.3; onArrive = () => this.arrExit(p); }
  else if (goal === 'exit') { F = this.fieldExit; tLv = this.exitLv; let bd = Infinity; for (const e of this.exitPts) { const d = Math.hypot(e[0] - p.x, e[1] - p.z); if (d < bd) { bd = d; tx = e[0]; tz = e[1]; } } if (tx == null) { tx = p.x; tz = p.z; } radius = 1.3; onArrive = () => { p.state = 'gone'; p.tExit = this.t; this.removed = true; this.done.push(p); }; }
  else { F = p.q.field; tx = p.q.g.entry[0]; tz = p.q.g.entry[1]; tLv = p.q.lv; onArrive = () => this.joinQueue(p); if (p.q.overflow.length) radius = this.overflowSlot(p.q, p.q.overflow.length)[4] + 1.2; }
  const same = tLv === p.lv;
  const d = Math.hypot(tx - p.x, tz - p.z);
  if (same && radius > 0 && d < radius) { p.path = null; p.xpath = null; onArrive(); return; }
  const field = this.fld(F, p);
  const k = g.idx(p.x, p.z);
  // another floor: take the stairs, escalator or lift the flow field leads to
  if (!same) {
    const ports = this.portalsOf(F, p);
    if (ports && k >= 0 && field) for (const po of ports) if (Math.hypot(po.entry[0] - p.x, po.entry[1] - p.z) < 1.1 && field.dist[k] <= po.seed + 4) { this.boardConnector(p, po); return; }
  }
  // landside → airside: the goodbye with well-wishers happens on the way
  if (!p.escort && p.escortP && !p.byeDone && (goal === 'queue' || goal === 'exit') && (!p.cur || !this.isLand(p.cur.kind)) && same && field && k >= 0 && field.dist[k] < Infinity) {
    if (this.checkBye(p, field.dist[k] * CELL)) return;
  }
  if (same && (p.escort ? goal === 'wait' : (goal === 'spot' || goal === 'venue' || goal === 'claim' || goal === 'gspot' || goal === 'meet'))) {
    // last stretch: plan a path around benches and other obstacles
    const tgt = goal === 'venue' ? p.venue.door : p.spot;
    if (p.pathFor !== tgt) { const fd = field && k >= 0 ? field.dist[k] : Infinity; if (d < 35 || fd < 6) { p.pathFor = tgt; p.path = g.astar(p.x, p.z, tx, tz, 30000); p.pi = 0; } }
    if (p.path && p.pathFor === tgt) {
      while (p.pi < p.path.length && Math.hypot(p.path[p.pi][0] - p.x, p.path[p.pi][1] - p.z) < 0.6) p.pi++;
      if (p.pi < p.path.length) { tx = p.path[p.pi][0]; tz = p.path[p.pi][1]; near = Infinity; }
    }
    if (d < 1.3 && p.seat) { const v = Math.min(d, p.speed * 0.5 * dt); p.x += (p.spot[0] - p.x) / d * v; p.z += (p.spot[1] - p.z) / d * v; return; }
  }
  // no progress for a while (wedged against an obstacle or a crowd): re-plan once, then settle where they are
  if (!p.chk || this.t - p.chk.t > 5) {
    const moved = p.chk ? Math.hypot(p.x - p.chk.x, p.z - p.chk.z) : 9;
    p.stuckN = moved < 0.4 ? (p.stuckN || 0) + 1 : 0; p.chk = { t: this.t, x: p.x, z: p.z };
    if (p.stuckN >= 3 && p.stuckN % 2 === 1) { p.sideUntil = this.t + 3; p.sideAng = (this.rnd() < 0.5 ? -1 : 1) * (0.9 + this.rnd() * 0.8); } // wriggle free
    // caught in a corner the flow field leads into (bench rows, pillars): plan a path round it and follow that for a while
    if (p.stuckN >= 3 && same && (goal === 'queue' || goal === 'exit') && !p.rescue && !(this.t < p.noRescue)) { const pa = g.astar(p.x, p.z, tx, tz, 40000); if (pa && pa.length) { p.rescue = pa; p.ri = 0; p.rescueUntil = this.t + 40; } else p.noRescue = this.t + 60; } // a failed search is not repeated for a minute
    if (p.stuckN >= 2 && same) {
      if (p.stuckN >= 3 && d < 6 && goal === 'claim') { p.stuckN = 0; p.path = null; this.arriveClaim(p); return; }
      if (p.stuckN >= 3 && d < 8 && (goal === 'gspot' || goal === 'meet')) { p.stuckN = 0; p.path = null; onArrive(); return; }
      if (p.stuckN === 2 && (goal === 'spot' || goal === 'venue' || goal === 'claim' || goal === 'meet' || goal === 'gspot' || (p.escort && goal === 'wait'))) { p.path = g.astar(p.x + (this.rnd() - 0.5), p.z + (this.rnd() - 0.5), p.goal === 'venue' ? p.venue.door[0] : p.spot[0], p.goal === 'venue' ? p.venue.door[1] : p.spot[1], 30000); p.pi = 0; }
      else if (p.stuckN >= 3 && d < 10) {
        p.stuckN = 0; p.path = null;
        if (goal === 'venue') { this.arriveVenue(p); return; }
        if (goal === 'spot' || (p.escort && goal === 'wait')) { p.escort ? this.freeSeat(p) : this.freeSeatP(p); p.spot = [p.x, p.z]; onArrive(); return; }
        if (goal === 'queue' && d < 6) { onArrive(); return; }
        // wedged against the queue's own spill-over crowd: join it where it is (the crowd can stretch round benches)
        if (goal === 'queue' && p.q.overflow.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 3)) { onArrive(); return; }
      }
    }
  }
  if (p.xpath) { // the unit's exit path first
    const xp = p.xpath;
    if (xp.lv !== p.lv || this.t > xp.until || p.stuckN >= 4) p.xpath = null;
    else { while (xp.i < xp.pts.length && Math.hypot(xp.pts[xp.i][0] - p.x, xp.pts[xp.i][1] - p.z) < 0.9) xp.i++; if (xp.i < (xp.end || xp.pts.length)) { tx = xp.pts[xp.i][0]; tz = xp.pts[xp.i][1]; near = Infinity; } else p.xpath = null; }
  }
  if (p.rescue) { // following a planned path out of a dead end
    if (!same || this.t > p.rescueUntil || (goal !== 'queue' && goal !== 'exit')) p.rescue = null;
    else { while (p.ri < p.rescue.length && Math.hypot(p.rescue[p.ri][0] - p.x, p.rescue[p.ri][1] - p.z) < 0.6) p.ri++; if (p.ri < p.rescue.length) { tx = p.rescue[p.ri][0]; tz = p.rescue[p.ri][1]; near = Infinity; } else p.rescue = null; }
  }
  const dT = Math.hypot(tx - p.x, tz - p.z);
  let dx, dz;
  if ((same && dT < near) || !field || k < 0 || !(field.dist[k] < Infinity) || field.dist[k] === 0 && same) { dx = (tx - p.x) / (dT || 1); dz = (tz - p.z) / (dT || 1); }
  else { dx = field.dir[2 * k]; dz = field.dir[2 * k + 1]; if (dx === 0 && dz === 0) { dx = (tx - p.x) / (dT || 1); dz = (tz - p.z) / (dT || 1); } }
  this.moveParty(p, dx, dz, dt, g);
};
Sim.prototype.moveParty = function (p, dx, dz, dt, g) {
  if (g.isBlocked(p.x, p.z)) { // standing up from a bench, or nudged into an obstacle: step out to the nearest free spot
    const k = g.nearestFree(p.x, p.z); if (k >= 0) { const nx = (k % g.cols + 0.5) * CELL, nz = (((k / g.cols) | 0) + 0.5) * CELL; if (Math.hypot(nx - p.x, nz - p.z) < 3) { p.x = nx; p.z = nz; } }
  }
  // separation from nearby parties on the same floor
  let sx = 0, sz = 0, kr = 0;
  const cs = this.hashCell, ci = (p.x / cs) | 0, cj = (p.z / cs) | 0, act = this.active, nx = this.hnext, off = (p.li || 0) * this.hcols * this.hrows;
  const rp = 0.45 + 0.15 * (p.size - 1) + (p.trolley ? 0.25 : 0);
  for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
    if (i < 0 || j < 0 || i >= this.hcols || j >= this.hrows) continue;
    for (let o = this.hhead[off + j * this.hcols + i]; o >= 0; o = nx[o]) {
      const q = act[o]; if (q === p) continue;
      const ex = p.x - q.x, ez = p.z - q.z, d = Math.hypot(ex, ez) || 0.01;
      const rq = 0.45 + 0.15 * (q.size - 1) + (q.trolley ? 0.25 : 0), R = rp + rq + 0.35;
      if (d < R) { const f = (R - d) / R; sx += ex / d * f; sz += ez / d * f; }
      // someone coming the other way within a few metres: both drift to their right, so opposing streams form lanes
      if (d < 4 && (q.vx * dx + q.vz * dz) < -0.3 && (ex * dx + ez * dz) < 0) { kr += (4 - d) / 4; }
    }
  }
  const sp = p.speed * (p.bodyF || 1); // held up when its people are held up
  if (kr > 0) { const k = Math.min(1, kr) * 0.35; sx += -dz * k; sz += dx * k; }
  // someone standing right in the way: step round them, mostly on the right
  const sl = Math.hypot(sx, sz);
  if (sl > 0.05 && (sx * dx + sz * dz) < -0.3 * sl) { const sg = (p.id % 5) ? 1 : -1; sx += -dz * sg * sl * 0.9; sz += dx * sg * sl * 0.9; }
  if (p.sideUntil > this.t) { const a = p.sideAng, c = Math.cos(a), s2 = Math.sin(a); const rx = dx * c - dz * s2, rz = dx * s2 + dz * c; dx = rx; dz = rz; }
  let vx = dx * sp + sx * 1.6, vz = dz * sp + sz * 1.6;
  const vl = Math.hypot(vx, vz); if (vl > sp * 1.1) { vx *= sp * 1.1 / vl; vz *= sp * 1.1 / vl; }
  p.vx += (vx - p.vx) * Math.min(1, dt * 5); p.vz += (vz - p.vz) * Math.min(1, dt * 5);
  const nxp = p.x + p.vx * dt, nzp = p.z + p.vz * dt;
  if (!g.isBlocked(nxp, nzp)) { p.x = nxp; p.z = nzp; }
  else if (!g.isBlocked(nxp, p.z)) { p.x = nxp; p.vz *= 0.5; }
  else if (!g.isBlocked(p.x, nzp)) { p.z = nzp; p.vx *= 0.5; }
  else if (g.isBlocked(p.x, p.z)) { p.x += dx * sp * dt; p.z += dz * sp * dt; } // stuck inside an obstacle: push along the field
  const hl = Math.hypot(p.vx, p.vz); if (hl > 0.15) { p.hx += (p.vx / hl - p.hx) * Math.min(1, dt * 6); p.hz += (p.vz / hl - p.hz) * Math.min(1, dt * 6); const n = Math.hypot(p.hx, p.hz) || 1; p.hx /= n; p.hz /= n; }
};

// ---- stairs, escalators, lifts
Sim.prototype.boardConnector = function (p, po) {
  p.state = 'conn'; p.conn = { c: po.c, dir: po.dir, po, t: this.t }; p.vx = p.vz = 0; po.c.wait[po.dir].push(p);
};
Sim.prototype.stepConnWait = function (p) {
  const cc = p.conn, c = cc.c, o = c.o, w = c.wait[cc.dir];
  if (o.kind === 'lift') {
    if (this.t < c.dep[cc.dir]) return;
    // the car leaves: fill it in arrival order
    let load = 0; const go = [];
    while (w.length && load + w[0].size <= o.capacity) { const q = w.shift(); load += q.size; go.push(q); }
    for (const q of go) this.startRide(q, o.cycle * 0.4);
    while (c.dep[cc.dir] <= this.t) c.dep[cc.dir] += o.cycle;
    return;
  }
  if (w[0] !== p || this.t < c.next[cc.dir]) return;
  w.shift(); c.next[cc.dir] = this.t + o.headway * p.size * (p.trolley ? 2 : 1);
  // stairs: the walker's own pace along the sloped length, about 60 % of it going up and 85 % going down (RiMEA tests 2 and 3);
  // escalators move at their own speed
  if (o.kind === 'stairs') { const rise = Math.abs((this.elev[o.to] || 0) - (this.elev[o.from] || 0)), slope = Math.hypot(o.len, rise), f = cc.dir === 'up' ? (+o.upF || 0.6) : (+o.downF || 0.85); this.startRide(p, slope / Math.max(0.2, (p.speed || 1.3) * f)); }
  else this.startRide(p, o.len / (o.speed || 0.5));
};
Sim.prototype.startRide = function (p, dur) {
  const cc = p.conn, c = cc.c, po = cc.po; c.riders[cc.dir] += p.size; c.waits.push(this.t - cc.t);
  p.state = 'ride'; p.ride = { t0: this.t, t1: this.t + dur, a: [p.x, p.z, this.elev[p.lv] || 0], b: [po.exit[0], po.exit[1], this.elev[po.toLv] || 0], toLv: po.toLv };
  if (c.o.kind === 'lift') { const ctr = [c.o.x, c.o.z]; p.ride.mid = ctr; }
};
Sim.prototype.stepRide = function (p) {
  const r = p.ride, f = Math.min(1, (this.t - r.t0) / (r.t1 - r.t0));
  if (r.mid) { // lift: step into the car, ride, step out
    const ph = f < 0.15 ? 0 : f > 0.85 ? 2 : 1;
    if (ph === 0) { p.x = r.a[0] + (r.mid[0] - r.a[0]) * f / 0.15; p.z = r.a[1] + (r.mid[1] - r.a[1]) * f / 0.15; p.elev = r.a[2]; }
    else if (ph === 1) { p.x = r.mid[0]; p.z = r.mid[1]; p.elev = r.a[2] + (r.b[2] - r.a[2]) * (f - 0.15) / 0.7; }
    else { p.x = r.mid[0] + (r.b[0] - r.mid[0]) * (f - 0.85) / 0.15; p.z = r.mid[1] + (r.b[1] - r.mid[1]) * (f - 0.85) / 0.15; p.elev = r.b[2]; }
  } else { p.x = r.a[0] + (r.b[0] - r.a[0]) * f; p.z = r.a[1] + (r.b[1] - r.a[1]) * f; p.elev = r.a[2] + (r.b[2] - r.a[2]) * f; const dx = r.b[0] - r.a[0], dz = r.b[1] - r.a[1], l = Math.hypot(dx, dz) || 1; p.hx = dx / l; p.hz = dz / l; }
  if (f >= 1) { p.lv = r.toLv; p.li = this.lvIndex[p.lv] || 0; p.elev = r.b[2]; p.state = 'walk'; p.ride = null; p.conn = null; p.path = null; p.pathFor = null; p.stuck = 0; }
};

// spill-over stands in a half-ring blob in front of the queue entry, on free floor only
Sim.prototype.overflowSlot = function (q, k) {
  if (!q.slots && q.g.loose) q.slots = this.crowdSlots(q);
  if (!q.slots) {
    const e = q.g.entry, o = q.g.entryOut, ol = Math.hypot(o[0], o[1]) || 1, ux = o[0] / ol, uz = o[1] / ol, g = this.G(q.lv), out = [];
    for (let r = 0.7; r < 22 && out.length < 400; r += 0.85) {
      const n = Math.max(1, Math.floor(Math.PI * r / 0.85));
      for (let i = 0; i <= n; i++) {
        const a = -Math.PI / 2 + Math.PI * i / n, c = Math.cos(a), sn = Math.sin(a);
        const x = e[0] + (ux * c - uz * sn) * r, z = e[1] + (uz * c + ux * sn) * r;
        if (g.isBlocked(x, z)) continue;
        let inQ = false; for (const q2 of this.queues) if (q2 !== q && !q2.g.loose && q2.lv === q.lv && queueDist(q2.o, x, z) < 0.4) { inQ = true; break; }
        if (!inQ) out.push([x, z, -ux, -uz, r]);
      }
    }
    if (!out.length) out.push([e[0], e[1], -ux, -uz, 0]);
    q.slots = out;
  }
  return q.slots[Math.min(k, q.slots.length - 1)];
};
// where people bunch up around a loose line at a gate: a loose lattice around the line's tail, nearest first;
// never right beside the scanners (nobody jumps in at the front), and with two lines each crowd keeps to its side
Sim.prototype.crowdSlots = function (q) {
  const g = this.G(q.lv), path = q.g.path, head = path[path.length - 1], tail = q.g.entry;
  const ul = Math.hypot(path[0][0] - head[0], path[0][1] - head[1]) || 1, ux = (path[0][0] - head[0]) / ul, uz = (path[0][1] - head[1]) / ul; // outward
  const gate = q.targets[0] && q.targets[0].o, lines = this.queues.filter(o => o.g.loose && o.targets[0] === q.targets[0]);
  let side = 0; if (q.o.crowd === 'two' && gate) { const c = gate; side = Math.sign((head[0] - c.x) * -uz + (head[1] - c.z) * ux); }
  const near = (x, z) => lines.some(o => { const pp = o.g.path; for (let i = 1; i < pp.length; i++) if (segD(x, z, pp[i - 1], pp[i]) < 0.45) return true; return false; });
  const out = [], sp = 0.75, R = 14;
  for (let j = -R / sp; j <= R / sp; j++) for (let i = -R / sp; i <= R / sp; i++) {
    const a = i * sp + (j & 1 ? sp / 2 : 0), b = j * sp * 0.87, h = (mix32(hashStr(q.o.id + ':' + i + ',' + j)) >>> 0) / 4294967296;
    const x = tail[0] + ux * b - uz * a + (h - 0.5) * 0.3, z = tail[1] + uz * b + ux * a + ((h * 7) % 1 - 0.5) * 0.3;
    const proj = (x - head[0]) * ux + (z - head[1]) * uz, lat = (x - head[0]) * -uz + (z - head[1]) * ux, r = Math.hypot(x - tail[0], z - tail[1]);
    if (r > R || proj < 1.6 || (side && lat * side < -0.3) || g.isBlocked(x, z) || near(x, z)) continue;
    out.push([x, z, -ux, -uz, r]);
  }
  out.sort((m, n) => m[4] - n[4]);
  return out.length ? out.slice(0, 400) : [[tail[0], tail[1], -ux, -uz, 0]];
};
const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };

Sim.prototype.stepOverflow = function (p, dt) {
  const s = this.overflowSlot(p.q, p.oslot); const dx = s[0] - p.x, dz = s[1] - p.z, d = Math.hypot(dx, dz);
  if (d > 0.05) { const v = Math.min(d, p.speed * 0.7 * dt); p.x += dx / d * v; p.z += dz / d * v; }
  p.hx += (s[2] - p.hx) * 0.1; p.hz += (s[3] - p.hz) * 0.1;
};

Sim.prototype.area = function (p) {
  if (p.escort) return 'escort';
  if (p.arr) return 'arrivals';
  const k = p.cur ? p.cur.kind : p.route[p.stage];
  if (p.stage < 0 || this.isLand(k) || k === undefined && p.stage <= 0) return 'landside';
  if (k === 'apv' || k === 'security' || k === 'egate' || k === 'passport' || k === 'passport-eu' || (k && k.startsWith('tpl:'))) return 'checks';
  if (p.state === 'inside') return 'venue';
  return 'airside';
};
