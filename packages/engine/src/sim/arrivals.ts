// Terminal flow engine — arriving flights, deboarding, baggage belts, welcomers.
import { edgeScore, lvOf, mkParty } from '../catalogue';
import { formation, rectPerim } from '../geometry';
import { flightParams, flightPax, makePartyShape } from '../scenario';
import { Sim } from './core';
import { gauss, hashStr, hm, mix32, tf } from '../util';
const share01 = (k: string) => (mix32(hashStr(k)) >>> 0) / 4294967296;

Sim.prototype.buildArrivals = function () {
  const scn = this.scn, P = this.P, rnd = this.rnd, out = [];
  for (const f of scn.flights) {
    if (!this.airline[f.airline]) continue; const al = this.fp[f.id];
    const std = hm(f.std); let left = Math.round(flightPax(scn, f) * (P.demandScale || 1));
    while (left > 0) {
      const bagless = rnd() < (al.bagless || 0);
      const shape = makePartyShape(rnd, P, al.bagsPerPax || 1, !bagless);
      if (shape.size > left) { shape.size = left; shape.mem = shape.mem.slice(0, left); shape.bags = shape.mem.reduce((a, m) => a + m.bags, 0); if (!bagless && shape.bags === 0) { shape.mem[0].bags = 1; shape.bags = 1; } }
      left -= shape.size;
      let before = al.showMean + al.showSd * gauss(rnd);
      const needBP = bagless && rnd() < (al.bpShare || 0);
      before = Math.max(bagless && !needBP ? al.boardClose + 20 : al.ciClose + 3, Math.min(al.ciOpen + 10, before));
      let route;
      if (bagless) route = needBP ? ['bp'] : [];
      else if (al.sbd && rnd() < (al.sbdShare || 0)) route = rnd() < (al.etagShare || 0) ? ['sbd'] : ['kiosk', 'sbd'];
      else route = ['manual'];
      const etag = route.length === 1 && route[0] === 'sbd';
      const H = this.hasF.dep;
      if (H.apv) route.push('apv');
      if (H.security) route.push('security');
      if (f.schengen === false && (H.egate || H.passport || H['passport-eu'])) route.push('passport');
      if (this.gateOf[f.id]) route.push('wait', 'board');
      this.tplSteps(route, 'dep', f, shape, out.length);
      const eu = rnd() < (al.euShare != null ? al.euShare : 0.7);
      const T = this.ft[f.id];
      const g0 = !T || T.model === 'free' ? null : rnd() < (al.priorityShare || 0);
      const group = g0 == null ? 0 : (g0 ? 0 : 1 + Math.floor(rnd() * T.groups));
      // priority passengers (business class, frequent flyers, fast track): in group boarding they are the priority group, as before
      const pri = g0 != null ? g0 : share01('pri:' + f.id + ':' + out.length) < (al.priorityShare || 0);
      out.push({ t: std - before * 60 + (+P.upstreamMin || 0) * 60, f: f.id, al: f.airline, shape, route, etag, eu, egate: eu && rnd() < (P.egateShare || 0), group, pri, ignorer: rnd() < (al.ignoreShare || 0), react2: rnd(),
        lounge: rnd() < (al.loungeShare || 0), persona: null, prm: rnd() < (P.prmShare || 0), liftPref: rnd() < (P.liftShare || 0), vr: [rnd(), rnd(), rnd(), rnd()],
        speed: (1 - 0.15 * (shape.trolley ? 1 : 0) - 0.08 * (shape.size > 2 ? 1 : 0)) * P.walkSpeed * (0.85 + 0.3 * rnd()), react: rnd() });
      const a0 = out[out.length - 1]; a0.persona = this.pickPersona(a0);
      if (this.flightStats[f.id]) this.flightStats[f.id].pax += shape.size;
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
};

// the side of the border a door is on: its own setting, or for a gate the waiting area around it
Sim.prototype.doorArea = function (d) {
  if (d.kind !== 'gate') return d.area || 'any';
  const zs = this.scn.zones.filter(z => (z.level || this.scn.levels[0].id) === (d.level || this.scn.levels[0].id) && (z.kind === 'schengen' || z.kind === 'nonschengen'));
  let best = null, bd = Infinity; for (const z of zs) { const dd = Math.hypot(z.x - d.x, z.z - d.z); if (dd < bd) { bd = dd; best = z; } } return best ? best.kind : 'any';
};
// a departure boarding at this gate between t0 and t1 (from the gate plan), or null
Sim.prototype.gateBoarding = function (gid, t0, t1) {
  for (const u of (this.gateFlights && this.gateFlights[gid]) || []) { const T = this.ft[u[2]]; if (T && T.start < t1 && T.close > t0) return u[2]; } return null;
};
Sim.prototype.setupArrivals = function () {
  const scn = this.scn;
  // where arriving passengers get off: arrival doors, and gates set to arrivals or to both (a shared door such as an air bridge)
  this.doors = scn.stations.filter(o => o.active !== false && (o.kind === 'arrdoor' || (o.kind === 'gate' && (o.use === 'arr' || o.use === 'both'))));
  this.carousels = scn.stations.filter(o => o.kind === 'carousel' && o.active !== false).map(o => {
    const lv = lvOf(o), g = this.G(lv), slots = [];
    // standing spots round the belt: a first row 0.7 m from its edge and a second row behind
    for (const [ring, off] of [[0, 0.7], [1, 1.45]]) {
      const hw = o.w / 2 + off, hd = o.d / 2 + off, per = 4 * (hw + hd), n = Math.floor(per / 0.75);
      for (let i = 0; i < n; i++) { const pt = rectPerim(hw, hd, (i + 0.5) * per / n), w = tf(o, pt[0], pt[1]); if (!g.isBlocked(w[0], w[1])) slots.push({ x: w[0], z: w[1], ring, by: null }); }
    }
    return { o, lv, slots, field: this.mkF(lv, slots.filter(sl => sl.ring === 0).map(sl => [sl.x, sl.z])), flights: [], bags: 0, now: 0, peak: 0, waits: [], maxFlights: 0 };
  });
  this.carById = {}; this.carousels.forEach(c => { this.carById[c.o.id] = c; });
  this.arrStats = {}; this.carOf = {}; this.doorOf = {};
  this.greet = { total: 0, met: 0, waits: [], peak: 0 };
};
Sim.prototype.setupMeeting = function () { // after the exits are known
  this.meetZones = this.scn.zones.filter(z => z.kind === 'meet' && lvOf(z) === this.arrExitLv);
  const pts = []; for (const z of this.meetZones) for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) pts.push(tf(z, i * z.w / 5, j * z.d / 3));
  this.meetField = this.mkF(this.arrExitLv, pts.length ? pts : this.arrExitPts.map(e => [e[0], e[1] - 4]));
};
Sim.prototype.buildArrivingPax = function () {
  const scn = this.scn, P = this.P, rnd = this.rnd, out = [], H = this.hasF.arr;
  const doorUse = {}; this.doors.forEach(d => { doorUse[d.id] = []; });
  const carUse = {}; this.carousels.forEach(c => { carUse[c.o.id] = []; });
  const bagsByCar = {};
  for (const f of scn.arrivals.slice().sort((a, b) => hm(a.sta) - hm(b.sta))) {
    const fp = flightParams(scn, f), sta = hm(f.sta); if (!(sta >= 0)) continue;
    const sch = f.schengen !== false, open = sta + (+fp.arrDoorOpen || 0) * 60, al = this.airline[f.airline] || {};
    // where they get off: the flight's own door, else the least busy door on the right side of the border
    let door = this.doors.find(d => d.id === f.door || (f.door && d.name === f.door));
    if (!door && this.doors.length) {
      const want = sch ? 'schengen' : 'nonschengen', fits = this.doors.filter(d => { const a = this.doorArea(d); return a === want || a === 'any'; }), pool = fits.length ? fits : this.doors;
      const busy = d => doorUse[d.id].filter(u => Math.abs(u - open) < 1800).length + (this.gateBoarding(d.id, open, open + 1200) ? 100 : 0); // a shared gate busy with boarding is a last resort
      door = pool.slice().sort((a, b) => busy(a) - busy(b) || doorUse[a.id].length - doorUse[b.id].length)[0];
    }
    const st = this.arrStats[f.id] = { pax: 0, sta, open, door: door ? door.id : null, carousel: null, bags: 0, firstBag: null, lastBag: null, firstOut: null, lastOut: null, times: [], bagWaits: [], customs: 0 };
    if (!door) continue; // nowhere for them to get off
    doorUse[door.id].push(open); this.doorOf[f.id] = door.id;
    { const b = door.kind === 'gate' && this.gateBoarding(door.id, open, open + 1200); if (b) (this.prob.clash || (this.prob.clash = [])).push({ key: 'clash:' + door.id + ':' + f.id, type: 'clash', id: door.id, name: door.name || door.id, kind: 'gate', lv: lvOf(door), x: door.x, z: door.z, r: 10, t0: open, t1: open + 1200, peakT: open, value: 1, unit: 'flights', arr: f.id, dep: b }); }
    const total = Math.round(flightPax(scn, f) * (P.demandScale || 1)), rate = Math.max(1, +fp.deboardRate || 18) / 60;
    let left = total, cum = 0; const parties = [];
    while (left > 0) {
      const withBags = rnd() < (+fp.arrBagShare || 0);
      const shape = makePartyShape(rnd, P, +fp.arrBagsPerPax || 1.1, withBags);
      if (shape.size > left) { shape.size = left; shape.mem = shape.mem.slice(0, left); shape.bags = shape.mem.reduce((a, m) => a + m.bags, 0); if (withBags && !shape.bags) { shape.mem[0].bags = 1; shape.bags = 1; } }
      left -= shape.size;
      const t = open + (cum + shape.size / 2) / rate + rnd() * 3; cum += shape.size;
      const eu = rnd() < (al.euShare != null ? al.euShare : 0.7);
      const route = [];
      if (!sch) { if (H.egate || H.passport || H['passport-eu']) route.push('passport'); } else if (H.oneway) route.push('oneway');
      if (shape.bags > 0 && this.carousels.length) route.push('claim');
      if (H.customs && rnd() < (+fp.customsShare || 0)) route.push('customs');
      this.tplSteps(route, 'arr', f, shape, parties.length);
      parties.push({ t, arr: true, f: f.id, al: f.airline, shape, route, eu, egate: eu && rnd() < (P.egateShare || 0), door, pri: share01('pri:' + f.id + ':' + parties.length) < ((this.scn.airlines.find(a => a.code === f.airline) || {}).priorityShare || 0), vr: [rnd(), rnd(), rnd(), rnd()], react: rnd(),
        speed: (1 - 0.08 * (shape.size > 2 ? 1 : 0)) * P.walkSpeed * (0.85 + 0.3 * rnd()), bagReady: 0, car: null });
      st.pax += shape.size;
    }
    // remote stand: passengers come in by bus, a busload at a time
    if (door.mode === 'bus') {
      const cap = P.busCap || 60, ride = (P.busRide || 4) * 60; let load = 0, batch = [], lastArrive = -Infinity;
      const flush = () => { if (!batch.length) return; const dep = Math.max(batch[batch.length - 1].t, lastArrive - ride + (P.busGap || 2) * 60); const arrive = dep + ride; batch.forEach((b, i) => { b.t = arrive + i * 2 + rnd() * 2; }); lastArrive = arrive; batch = []; load = 0; };
      for (const b of parties) { if (load + b.shape.size > cap) flush(); batch.push(b); load += b.shape.size; }
      flush();
    }
    // checked bags: one carousel per flight; bags come off the aircraft at the unload rate, in random order
    const nb = parties.reduce((a, b) => a + b.shape.bags, 0); st.bags = nb;
    if (nb > 0 && this.carousels.length) {
      const fb = sta + (+fp.bagFirst || 0) * 60, unload = Math.max(1, +fp.unloadRate || 25), lb = fb + nb / unload * 60;
      let car = this.carById[f.carousel] || this.carousels.find(c => f.carousel && c.o.name === f.carousel);
      if (!car) {
        const over = c => carUse[c.o.id].filter(u => u[1] > fb && u[0] < lb + 900).length;
        const ok = this.carousels.filter(c => over(c) < Math.max(1, c.o.maxFlights || 2)), pool = ok.length ? ok : this.carousels;
        car = pool.slice().sort((a, b) => over(a) - over(b) || carUse[a.o.id].length - carUse[b.o.id].length)[0];
      }
      carUse[car.o.id].push([fb, lb + 900, f.id]); this.carOf[f.id] = car.o.id; st.carousel = car.o.id; car.flights.push(f.id);
      const tokens = []; parties.forEach(b => { b.car = car.o.id; for (let i = 0; i < b.shape.bags; i++) tokens.push(b); });
      for (let i = tokens.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const tmp = tokens[i]; tokens[i] = tokens[j]; tokens[j] = tmp; }
      const L = bagsByCar[car.o.id] || (bagsByCar[car.o.id] = []);
      tokens.forEach((b, i) => L.push({ u: fb + i * 60 / unload, b, st }));
    }
    for (const b of parties) out.push(b);
  }
  // each carousel takes bags from every flight on it, one after another at its own feed rate
  for (const id in bagsByCar) {
    const car = this.carById[id], gap = 60 / Math.max(1, car.o.feedRate || 22); let clock = -Infinity;
    for (const bag of bagsByCar[id].sort((a, b) => a.u - b.u)) {
      const t = Math.max(bag.u, clock); clock = t + gap; car.bags++;
      bag.b.bagReady = Math.max(bag.b.bagReady, t);
      if (bag.st.firstBag == null || t < bag.st.firstBag) bag.st.firstBag = t; if (bag.st.lastBag == null || t > bag.st.lastBag) bag.st.lastBag = t;
    }
    // the most flights on this belt at the same moment
    const ev = []; for (const f of car.flights) { const s2 = this.arrStats[f]; ev.push([s2.firstBag, 1], [s2.lastBag + 600, -1]); } ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let n = 0; for (const e of ev) { n += e[1]; car.maxFlights = Math.max(car.maxFlights, n); }
  }
  // welcomers: friends and family who come to meet a party, timed by when they expect them out (from the arrivals board)
  const greeters = [];
  if (this.arrExitPts.length) for (const b of out) {
    const f = scn.arrivals.find(x => x.id === b.f), fp = flightParams(scn, f);
    if (rnd() >= (+fp.meetShare || 0)) continue;
    const expect = b.t + 6 * 60 + (b.route.includes('passport') ? 8 * 60 : 0) + (b.bagReady ? Math.max(0, b.bagReady - b.t) + 2 * 60 : 0);
    let n = 1; while (n < (P.meetMax | 0) && rnd() < 0.35) n++;
    const m = { p: null, g: null }; b.meet = m;
    greeters.push({ t: expect - 60 * ((P.meetEarlyMin || 0) + ((P.meetEarlyMax || 0) - (P.meetEarlyMin || 0)) * rnd()), greeter: true, arr: true, meet: m, f: b.f, al: b.al, size: n, react: rnd(), speed: P.walkSpeed * (0.85 + 0.3 * rnd()), vr: [rnd(), rnd(), rnd(), rnd()] });
  }
  return out.concat(greeters);
};
Sim.prototype.spawnArr = function (a) {
  const d = a.door, lv = lvOf(d), rnd = this.rnd, sp = tf(d, (rnd() - 0.5) * 0.7 * d.w, d.d / 2 + 0.8), h0 = tf(d, 0, 1), h1 = tf(d, 0, 0);
  const mem = a.shape.mem.map(m => ({ bags: 0, bp: m.bp, cabin: m.bags ? rnd() < 0.4 : rnd() < 0.7, claim: m.bags }));
  const p = mkParty({ id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, arr: true, f: a.f, al: a.al, size: a.shape.size, mem, bags: 0, claimBags: a.shape.bags, trolley: false, route: a.route.slice(), stage: -1, speed: a.speed, react: a.react,
    eu: a.eu, egate: a.egate, group: 0, ignorer: false, react2: 0, x: sp[0], z: sp[1], vx: 0, vz: 0, hx: h0[0] - h1[0], hz: h0[1] - h1[1], state: 'walk', tArr: this.t, rec: [], failed: false, near: 9,
    lounge: false, prm: false, liftPref: false, liftOnly: false, vr: a.vr, lv, elev: this.elev[lv] || 0, bagReady: a.bagReady, car: a.car, pri: !!a.pri });
  p.li = this.lvIndex[p.lv] || 0; p.formF = formation(p, 2);
  if (a.meet) { p.meet = a.meet; a.meet.p = p; }
  this.assignSex(p); this.active.push(p); this.nextStage(p);
};
Sim.prototype.spawnGreeter = function (a) {
  const rnd = this.rnd, e = this.arrExitPts[Math.floor(rnd() * this.arrExitPts.length)], lv = this.arrExitLv;
  const mem = []; for (let i = 0; i < a.size; i++) mem.push({ bags: 0, bp: false, cabin: false });
  const p = mkParty({ id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, greeter: true, arr: true, meet: a.meet, f: a.f, al: a.al, size: a.size, mem, bags: 0, trolley: false, route: [], stage: 0, speed: a.speed, react: a.react, x: e[0] + (rnd() - 0.5) * 2, z: e[1], vx: 0, vz: 0, hx: 0, hz: -1,
    state: 'walk', tArr: this.t, rec: [], near: 9, lv, li: this.lvIndex[lv] || 0, elev: this.elev[lv] || 0, vr: a.vr, liftOnly: false });
  p.formF = formation(p, 2); a.meet.g = p; this.assignSex(p);
  p.spot = this.meetSpot(); p.spotLv = lv; p.goal = 'gspot';
  this.active.push(p); this.greet.total += p.size;
};
// somewhere to stand in the meeting area (a waiting area marked "Welcomers"), else just inside the arrivals exit
Sim.prototype.meetSpot = function () {
  const rnd = this.rnd, g = this.G(this.arrExitLv);
  for (let k = 0; k < 30; k++) {
    let pt;
    if (this.meetZones.length) { const z = this.meetZones[Math.floor(rnd() * this.meetZones.length)]; pt = tf(z, (rnd() - 0.5) * (z.w - 1), (rnd() - 0.5) * (z.d - 1)); }
    else { const e = this.arrExitPts[Math.floor(rnd() * this.arrExitPts.length)]; pt = [e[0] + (rnd() - 0.5) * 10, e[1] - 3 - rnd() * 6]; }
    if (!g.isBlocked(pt[0], pt[1]) && (k > 20 || edgeScore(g.edgeDist(pt[0], pt[1])) < 1 || rnd() < 0.25)) return pt;
  }
  return this.arrExitPts[0];
};
Sim.prototype.stepAwait = function (p) {
  const m = p.meet;
  if (p.greeter) { if (m.p && m.p.state === 'gone') { p.goal = 'exit'; p.state = 'walk'; } return; } // their party already left
  if (m.g && m.g.state === 'await') { p.goal = 'meet'; p.state = 'walk'; return; }
  if (this.t - p.awaitT > 20 * 60) { p.goal = 'exit'; p.state = 'walk'; } // nobody came: leave on their own
};
Sim.prototype.greetNow = function (p) {
  const g = p.meet.g, P = this.P, until = this.t + 60 * ((P.greetMin || 0) + ((P.greetMax || 0) - (P.greetMin || 0)) * this.rnd());
  for (const q of [p, g]) { q.state = 'greet'; q.until = until; q.vx = q.vz = 0; }
  const dx = g.x - p.x, dz = g.z - p.z, l = Math.hypot(dx, dz) || 1; p.hx = dx / l; p.hz = dz / l; g.hx = -p.hx; g.hz = -p.hz;
  p.met = true; this.greet.met += p.size; this.greet.waits.push((this.t - (g.tReady || this.t)) / 60);
};
Sim.prototype.goClaim = function (p) {
  const c = p.car && this.carById[p.car]; if (!c) return this.nextStage(p);
  let best = null, bd = Infinity;
  for (const sl of c.slots) { if (sl.by) continue; const d = Math.hypot(sl.x - p.x, sl.z - p.z) * 0.35 + sl.ring * 10 + this.rnd() * 9; if (d < bd) { bd = d; best = sl; } } // people spread round the belt, a little biased to the near side
  if (best) best.by = p; else best = c.slots[Math.floor(this.rnd() * c.slots.length)] || { x: c.o.x, z: c.o.z + c.o.d / 2 + 2 };
  p.slot = best; p.spot = [best.x, best.z]; p.spotLv = c.lv; p.nav = c.field; p.goal = 'claim'; p.state = 'walk'; p.q = null; p.claimC = c;
  p.cur = { kind: 'claim', tReq: this.t, arr: true, car: c.o.id };
};
Sim.prototype.arriveClaim = function (p) {
  const c = p.claimC; p.state = 'claim'; p.vx = p.vz = 0; p.path = null;
  c.now += p.size; if (c.now > c.peak) c.peak = c.now;
  const dx = c.o.x - p.x, dz = c.o.z - p.z, l = Math.hypot(dx, dz) || 1; p.hx = dx / l; p.hz = dz / l;
  p.cur.tJoin = this.t; p.cur.tDisp = Math.max(this.t, p.bagReady);
  p.until = p.cur.tDisp + (this.P.pickupSec || 15) * p.claimBags * (0.7 + 0.6 * this.rnd());
};
Sim.prototype.pickUpBags = function (p) {
  const c = p.claimC; c.now -= p.size; if (p.slot && p.slot.by === p) p.slot.by = null; p.slot = null;
  for (const m of p.mem) { m.bags = m.claim || 0; if (m.bags) m.cabin = false; }
  p.bags = p.claimBags; p.claimBags = 0; p.trolley = p.bags >= 3 && this.rnd() < 0.5; p.formF = formation(p, 2); p.formQ = null;
  const cur = p.cur; cur.tEnd = this.t; cur.dur = this.t - cur.tDisp; p.rec.push(cur); p.cur = null;
  const w = (cur.tDisp - cur.tJoin) / 60; c.waits.push(w); const st = this.arrStats[p.f]; if (st) st.bagWaits.push(w);
  this.stepOut(p); this.nextStage(p);
};
Sim.prototype.arrExit = function (p) {
  p.state = 'gone'; p.tExit = this.t; p.exited = true; this.removed = true; this.done.push(p);
  if (p.greeter) return;
  const st = this.arrStats[p.f]; if (st) { if (st.firstOut == null) st.firstOut = this.t; st.lastOut = this.t; for (let i = 0; i < p.size; i++) st.times.push((this.t - p.tArr) / 60); if (p.rec.some(r => r.kind === 'customs')) st.customs += p.size; }
};
