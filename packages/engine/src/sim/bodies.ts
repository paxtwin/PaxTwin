// Terminal flow engine — every person as a body, sampling for charts and comfort.
import { pathAt } from '../geometry';
// in a loose line people stand a little to either side, straightening out towards the scanner
const qSway = p => { const g = p.q && p.q.g; return g && g.loose ? (p.qLat || 0) * Math.min(1, Math.max(0, g.len - p.s) / 2.5) : 0; };
import { CELL } from '../grid';
import { Sim } from './core';

Sim.prototype.sample = function () {
  this.lastSample = this.t;
  this.samples.t.push(this.t); let hall = 0, esc = 0, land = 0, chk = 0, air = 0, arr = 0, gw = 0;
  for (const z of this.zones) { z.now = 0; z.seatedNow = 0; }
  for (const p of this.active) {
    hall += p.size; if (p.escort) { esc += p.size; continue; }
    if (p.greeter) { gw += p.size; continue; }
    const a = this.area(p); if (a === 'arrivals') { arr += p.size; continue; } if (a === 'landside') land += p.size; else if (a === 'checks') chk += p.size; else air += p.size;
    if (a === 'venue') this.venueNow = (this.venueNow || 0) + p.size;
    if (p.state === 'dwell' && p.zone) { p.zone.now += p.size; if (p.seated) p.zone.seatedNow += p.size; }
  }
  for (const z of this.zones) { z.peak = Math.max(z.peak, z.now); z.peakSeated = Math.max(z.peakSeated, z.seatedNow); }
  this.samples.arrivals.push(arr); this.samples.welcomers.push(gw); this.greet.peak = Math.max(this.greet.peak, gw); this.samples.hall.push(hall); this.samples.esc.push(esc); this.samples.landside.push(land); this.samples.checks.push(chk); this.samples.airside.push(air);
  for (const q of this.queues) { this.samples.queues[q.id].pax.push(q.paxNow || 0); this.samples.queues[q.id].over.push(q.overNow || 0); }
  this.checkProblems();
};

// world positions of everything a party carries
Sim.prototype.partyItems = function (p, cb) {
  if (p.state === 'queue') {
    const g: any = p.q.g, f = p.formQ, sway = qSway(p);
    for (const it of f.items) { const a = pathAt(g, p.s - it.ds), lat = it.lat + sway; cb(it.t, a[0] - a[3] * lat, a[1] + a[2] * lat, a[2], a[3], it); }
    return;
  }
  const f = p.formF, hx = p.hx, hz = p.hz, mp = p.memPos;
  const off = (p.state === 'service' || p.state === 'toServer') ? 0.55 : (p.state === 'walk' ? 0.3 : 0.5);
  if (!mp) { for (const it of f.items) { const ds = it.ds - off; cb(it.t, p.x - hx * ds - hz * it.lat, p.z - hz * ds + hx * it.lat, hx, hz, it); } return; }
  // some members are somewhere of their own (at a booth, on a separate seat, at the toilets): their person and what they carry are drawn there
  const me = f.me || (f.me = (() => { const o = {}; for (const it of f.items) if (it.t === 0) o[it.m] = it; return o; })());
  for (const it of f.items) {
    const m = it.t === 0 ? it.m : it.o, q = m != null ? mp[m] : null;
    if (q && q.hidden) continue;
    if (q) { const b = me[m], ds = it.ds - b.ds, lat = it.lat - b.lat; cb(it.t, q.x - q.hx * ds - q.hz * lat, q.z - q.hz * ds + q.hx * lat, q.hx, q.hz, it); }
    else { const ds = it.ds - off; cb(it.t, p.x - hx * ds - hz * it.lat, p.z - hz * ds + hx * it.lat, hx, hz, it); }
  }
};

// ---------- bodies: each person as an individual on top of the party model
// The party model decides where a group is heading and where each member should be; the body layer moves each person
// there while keeping a personal distance from strangers (about 0.75 m), a closer one inside their own group (0.45 m)
// and in queues (0.5 m), sliding along walls rather than through them. Walking groups go side by side when there is
// room, a three walk in a shallow V with the middle one a little behind, and fall into single file when it is crowded.
export const PIN = { service: 1, ride: 1, claim: 1, conn: 1, vqueue: 1, toServer: 1, through: 1, greet: 1, bye: 1 };
export const BODY_R = { stranger: 0.75, group: 0.45, queue: 0.5 };
Sim.prototype.stepBodies = function (dt) {
  const list = this.bList || (this.bList = []); list.length = 0;
  const LN = this.bLvN || (this.bLvN = {});
  // 1. where each person should be (a party that has not moved since the last step keeps its targets)
  for (const p of this.active) {
    if (p.state === 'gone') continue;
    let bs = p.body; if (!bs) bs = p.body = [];
    if (p.state === 'ride') { bs.length = 0; p.bKey = null; continue; }
    const mp = p.memPos, lv = p.lv;
    const key = p.state === 'queue' ? p.s : p.x * 7.31 + p.z * 3.17 + p.hx * 1.3 + p.hz;
    const bk = p.bk || (p.bk = { key: NaN, state: '', seat: false, size: -1, mp: null, mpN: 0, lv: null, ln: 0 });
    if (bk.lv !== lv) { bk.lv = lv; bk.ln = LN[lv] != null ? LN[lv] : (LN[lv] = Object.keys(LN).length); } // floor index, looked up on a change of floor only
    const ln = bk.ln;
    // seats taken one by one stay put; members on the move never do. The count only matters while the party stays
    // dwelling (a change of state already makes it move), so it is only counted then.
    const mpN = mp && p.state === 'dwell' ? Object.keys(mp).length : 0;
    const still = (!mp || (p.state === 'dwell' && bk.mp === mp && bk.mpN === mpN)) && !p.trip && bk.key === key && bk.state === p.state && bk.seat === !!p.seated && bk.size === bs.length;
    bk.key = key; bk.state = p.state; bk.seat = !!p.seated; bk.size = bs.length; bk.mp = mp; bk.mpN = mpN;
    if (!still) {
      const walkF = p.state === 'walk' && !mp && !p.trolley && p.size >= 2 && p.size <= 4 && !p.escort;
      const pinP = !!PIN[p.state] || !!p.seated, qP = p.state === 'queue' || p.state === 'overflow';
      const f = p.state === 'queue' ? p.formQ : p.formF;
      const people = f.people || (f.people = f.items.filter(it => it.t === 0));
      const off = (p.state === 'service' || p.state === 'toServer') ? 0.55 : (p.state === 'walk' ? 0.3 : 0.5);
      const me = mp ? (f.me || (f.me = (() => { const o = {}; for (const it of f.items) if (it.t === 0) o[it.m] = it; return o; })())) : null;
      for (const it of people) {
        const m = it.m || 0, q = mp && mp[m];
        let x, z, hx, hz;
        if (q && q.hidden) { bs[m] = null; continue; }
        if (p.state === 'queue') { const a = pathAt(p.q.g, p.s - it.ds), lat = it.lat + qSway(p); x = a[0] - a[3] * lat; z = a[1] + a[2] * lat; hx = a[2]; hz = a[3]; }
        else if (q) { x = q.x; z = q.z; hx = q.hx; hz = q.hz; }
        else { const ds = it.ds - off; hx = p.hx; hz = p.hz; x = p.x - hx * ds - hz * it.lat; z = p.z - hz * ds + hx * it.lat; }
        let b = bs[m];
        if (!b) b = bs[m] = { x, z, hx, hz, vx: 0, vz: 0, lv, ln, ox: 0, oz: 0, p, m, sleep: 0 };
        b.tx = x; b.tz = z; b.thx = hx; b.thz = hz; b.dx0 = x; b.dz0 = z;
        b.pin = pinP || !!(q && (q.seated || q.state === 'service' || q.state === 'toServer' || q.state === 'gone')) || (p.trip && p.trip.m === m && p.trip.state === 'in');
        b.q = qP || (q && !q.state && !q.seated && p.state === 'split');
        if (b.lv !== lv) { b.lv = lv; b.ln = ln; b.x = x; b.z = z; }
        b.sleep = 0;
      }
      if (walkF) {
        const hx = p.hx, hz = p.hz, n = p.size, crowd = p.crowd || 0;
        for (let m = 0; m < n; m++) {
          const b = bs[m]; if (!b) continue; let ds, lat;
          if (crowd >= 5) { ds = m * 0.8; lat = 0; }
          else if (n <= 3 || crowd >= 3) { const k = Math.min(n, 3); const c = m % k; lat = (c - (k - 1) / 2) * 0.62; ds = (k === 3 && c === 1 ? 0.22 : 0) + Math.floor(m / k) * 0.75; }
          else { lat = ((m % 2) - 0.5) * 0.62; ds = Math.floor(m / 2) * 0.75; }
          b.tx = p.x - hx * (ds - 0.05) - hz * lat; b.tz = p.z - hz * (ds - 0.05) + hx * lat;
        }
      }
    }
    for (const b of bs) if (b) list.push(b);
  }
  // 2. flat hash of 1 m cells per floor
  const W = this.bW || (this.bW = Math.ceil(Math.max(...Object.values<any>(this.grids).map(g => g.cols * CELL), 1)) + 2), H = this.bH || (this.bH = Math.ceil(Math.max(...Object.values<any>(this.grids).map(g => g.rows * CELL), 1)) + 2);
  const nL = Math.max(1, Object.keys(LN).length), size = W * H * nL;
  if (!this.bHead || this.bHead.length < size) this.bHead = new Int32Array(size);
  if (!this.bNext || this.bNext.length < list.length) this.bNext = new Int32Array(Math.max(1024, list.length * 2));
  const head = this.bHead, next = this.bNext; head.fill(-1, 0, size);
  const cell = (b) => { let i = Math.floor(b.x), j = Math.floor(b.z); if (i < 0) i = 0; else if (i >= W) i = W - 1; if (j < 0) j = 0; else if (j >= H) j = H - 1; return (b.ln * H + j) * W + i; };
  for (let k = 0; k < list.length; k++) { const c = cell(list[k]); next[k] = head[c]; head[c] = k; }
  // 3. move: towards the target, away from people too close, along walls
  const tau = 0.45, maxN = 7, R2 = 0.75 * 0.75; this.bTick = (this.bTick || 0) + 1;
  for (let k = 0; k < list.length; k++) {
    const b = list[k], p = b.p;
    const ex = b.tx - b.x, ez = b.tz - b.z, ed = Math.hypot(ex, ez);
    if (b.pin || ed > 2.0) { b.x = b.tx; b.z = b.tz; b.hx = b.thx; b.hz = b.thz; b.vx = b.vz = 0; b.ox = b.x - b.dx0; b.oz = b.z - b.dz0; continue; }
    if (b.q && b.p.state === 'queue') { // in a queue lane: the queue keeps the spacing; just follow the line smoothly
      const a = Math.min(1, dt / 0.3); b.x += ex * a; b.z += ez * a; b.vx = ex * a / dt; b.vz = ez * a / dt; b.hx = b.thx; b.hz = b.thz; b.ox = b.x - b.dx0; b.oz = b.z - b.dz0; continue;
    }
    if (b.sleep > 3) { // standing still where they want to be: only someone on the move nearby wakes them (checked every 4th step)
      if (((k + this.bTick) & 3) !== 0) continue;
      let near = false; const i0 = Math.floor(b.x), j0 = Math.floor(b.z);
      for (let j = j0 - 1; j <= j0 + 1 && !near; j++) for (let i = i0 - 1; i <= i0 + 1 && !near; i++) { if (i < 0 || j < 0 || i >= W || j >= H) continue; for (let o = head[(b.ln * H + j) * W + i]; o >= 0; o = next[o]) { const q = list[o]; if (q === b || q.sleep > 3 || q.pin || q.p === b.p) continue; const dx = b.x - q.x, dz = b.z - q.z; if (dx * dx + dz * dz < R2) { near = true; break; } } }
      if (!near) continue; b.sleep = 0;
    }
    let vx = ex / tau, vz = ez / tau, crowd = 0; const wantCrowd = b.m === 0 && p.state === 'walk';
    const i0 = Math.floor(b.x), j0 = Math.floor(b.z);
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      for (let o = head[(b.ln * H + j) * W + i]; o >= 0; o = next[o]) {
        const q = list[o]; if (q === b) continue;
        const dx = b.x - q.x, dz = b.z - q.z, d2 = dx * dx + dz * dz; if (d2 > (wantCrowd ? 6.25 : 0.5625)) continue;
        const d = Math.sqrt(d2), op = q.p, same = op === p || p.host === op || op.host === p || (p.meet && p.meet === op.meet);
        if (!same) crowd++;
        const R = same ? BODY_R.group : (b.q && q.q) ? BODY_R.queue : BODY_R.stranger;
        if (d < R && d > 1e-4) { const f = 1.6 * (R - d) / R * (q.pin ? 1.4 : 1); vx += dx / d * f; vz += dz / d * f; }
        else if (d <= 1e-4) vx += (p.id % 2 ? 0.3 : -0.3);
      }
    }
    if (b.m === 0) p.crowd = Math.min(maxN, crowd);
    const vmax = ((p.mem && p.mem[b.m] && p.mem[b.m].spd) || p.speed || 1.3) * 1.5 + 0.3, vl = Math.hypot(vx, vz); if (vl > vmax) { vx *= vmax / vl; vz *= vmax / vl; }
    let nx = b.x + vx * dt, nz = b.z + vz * dt; const g = this.G(b.lv);
    if (!b.q && !g.isBlocked(b.tx, b.tz) && g.isBlocked(nx, nz)) { if (!g.isBlocked(nx, b.z)) nz = b.z; else if (!g.isBlocked(b.x, nz)) nx = b.x; else { nx = b.x; nz = b.z; } }
    b.vx = (nx - b.x) / dt; b.vz = (nz - b.z) / dt; b.x = nx; b.z = nz;
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0.25 && !b.q) { const w = Math.min(1, sp / 0.8) * 0.6; let hx = b.thx * (1 - w) + b.vx / sp * w, hz = b.thz * (1 - w) + b.vz / sp * w; const l = Math.hypot(hx, hz) || 1; b.hx = hx / l; b.hz = hz / l; }
    else { b.hx = b.thx; b.hz = b.thz; }
    b.sleep = sp < 0.25 && p.state !== 'walk' ? b.sleep + 1 : 0; // settled (small jostling doesn't count)
    b.ox = b.x - b.dx0; b.oz = b.z - b.dz0;
  }
  // a group only walks on as fast as its members can: if someone is held up by other people, the group slows
  for (const p of this.active) {
    const bs = p.body; if (!bs || p.state !== 'walk') { p.bodyF = 1; continue; }
    let lag = 0; for (const b of bs) if (b && !b.pin) { const l = (b.tx - b.x) * p.hx + (b.tz - b.z) * p.hz; if (l > lag) lag = l; }
    const ex = lag - p.speed * 0.45; // a body trails its target by speed × 0.45 s when nothing is in the way
    p.bodyF = Math.max(0.4, Math.min(1, 1 - (ex - 0.3) / 1.2));
  }
};
// what to draw for a party: like partyItems, but each person at their body and their luggage moved with them
Sim.prototype.drawItems = function (p, cb) {
  const bs = p.body;
  if (!this.bodiesOn || !bs || !bs.length) return this.partyItems(p, cb);
  this.partyItems(p, (t, x, z, hx, hz, it) => {
    if (t === 0) { const b = bs[it.m || 0]; if (b) return cb(0, b.x, b.z, b.hx, b.hz, it); return cb(t, x, z, hx, hz, it); }
    const b = it.o != null ? bs[it.o] : null;
    if (b) cb(t, x + b.ox, z + b.oz, hx, hz, it); else cb(t, x, z, hx, hz, it);
  });
};
Sim.prototype.comfortSample = function (interval) {
  // nearest stranger distance for each person; density per 2 m cell
  const pts = [], owner = [], inq = [];
  for (const p of this.active) {
    if (p.state === 'gone') continue; p.near = 9;
    if (p.state === 'ride') continue;
    this.drawItems(p, (t, x, z) => { if (t === 0) { pts.push(x, z); owner.push(p); inq.push(p.state === 'queue' || p.state === 'overflow'); } });
  }
  const n = owner.length; if (!n) return;
  const cs = 1, hc = Math.ceil(this.scn.hall.w / cs) + 1, hr = Math.ceil(this.scn.hall.d / cs) + 1;
  // grid arrays kept between samples (same contents as fresh ones)
  const nl = this.levels.length, hsz = hc * hr * nl, CS = this.cs || (this.cs = { head: new Int32Array(0), nxt: new Int32Array(0), lo: new Int32Array(0) });
  if (CS.head.length < hsz) CS.head = new Int32Array(hsz);
  if (CS.nxt.length < n) { CS.nxt = new Int32Array(n * 2); CS.lo = new Int32Array(n * 2); }
  const head = CS.head, nxt = CS.nxt, lo = CS.lo; head.fill(-1, 0, hsz);
  for (let i = 0; i < n; i++) { lo[i] = (this.lvIndex[owner[i].lv] || 0); const ci = Math.max(0, Math.min(hc - 1, pts[2 * i] | 0)), cj = Math.max(0, Math.min(hr - 1, pts[2 * i + 1] | 0)); const k = lo[i] * hc * hr + cj * hc + ci; nxt[i] = head[k]; head[k] = i; }
  const bub = this.P.bubble, C = this.comf;
  const dens = new Uint16Array(this.dlv * this.levels.length);
  for (let i = 0; i < n; i++) {
    const x = pts[2 * i], z = pts[2 * i + 1], ci = x | 0, cj = z | 0; let best = 9;
    for (let j = cj - 1; j <= cj + 1; j++) for (let ii = ci - 1; ii <= ci + 1; ii++) {
      if (ii < 0 || j < 0 || ii >= hc || j >= hr) continue;
      for (let o = head[lo[i] * hc * hr + j * hc + ii]; o >= 0; o = nxt[o]) {
        if (owner[o] === owner[i]) continue;
        // the exact distance only for someone who may be nearer (a squared check with a safe margin skips the rest)
        const ddx = pts[2 * o] - x, ddz = pts[2 * o + 1] - z; if (ddx * ddx + ddz * ddz > best * best * (1 + 1e-9)) continue;
        const d = Math.hypot(ddx, ddz); if (d < best) best = d;
      }
    }
    const p = owner[i]; if (best < p.near) p.near = best;
    if (inq[i]) { C.qSamples++; if (best < bub) C.qViol++; } else { C.hSamples++; if (best < bub) C.hViol++; }
    const di = Math.max(0, Math.min(this.dcols - 1, (x / 2) | 0)), dj = Math.max(0, Math.min(this.drows - 1, (z / 2) | 0));
    dens[lo[i] * this.dlv + dj * this.dcols + di]++;
  }
  for (let k = 0; k < dens.length; k++) {
    if (!dens[k]) continue; const d = dens[k] / 4;
    this.occ[k] += dens[k] * interval; if (d > this.dmax[k]) this.dmax[k] = d; if (d > this.P.densityLimit) this.over[k] += interval;
  }
};
