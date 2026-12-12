// Terminal flow engine — show-up, passenger types, well-wishers, template service steps.
import { LANDSIDE, edgeScore, mkParty, tplKey } from '../catalogue';
import { entrancePoint, formation, queueDist } from '../geometry';
import { Sim } from './core';
import { DEG, hashStr, mix32 } from '../util';

Sim.prototype.pickPersona = function (a) {
  const rnd = this.rnd;
  if (a.shape.size >= 3 && rnd() < 0.75) return 'family';
  if (a.lounge && rnd() < 0.7) return 'business';
  const mix = this.P.personaMix || {}; let tot = 0; for (const k in mix) tot += Math.max(0, +mix[k] || 0);
  let r = rnd() * (tot || 1); for (const k in mix) { r -= Math.max(0, +mix[k] || 0); if (r <= 0) return k; }
  return 'leisure';
};
// the longer passengers have before boarding, the likelier they go for a coffee, to the shops or to the toilets
// (a constant chance per hour of waiting, times the persona's appetite; toilets become more pressing the longer since they arrived)
Sim.prototype.checkNeeds = function (p, hours, max) {
  const P = this.P, per = this.PERS[p.persona] || this.PERS.leisure, T = this.ft[p.f], area = T && T.schengen ? 'schengen' : 'nonschengen', rnd = this.rnd;
  const spare = (this.goTime(p) - this.t) / 60 - 8; if (spare < 6) return [];
  p.need = p.need || {}; const out = [];
  const sinceIn = (this.t - p.tArr) / 3600;
  // toilets are a personal need: each member has their own clock; coffee and shopping are a group decision
  let tRate = 0, who = null;
  if (p.mem && p.size > 1) { for (let m = 0; m < p.size; m++) { const mm = p.mem[m] || {}; const r1 = (P.needToilet || 0) * 0.72 * per.toilet * (0.6 + (this.t - (mm.wc || p.tArr)) / 3600) * (mm.wc ? 0.3 : 1); if (rnd() < 1 - Math.exp(-r1 * hours)) { who = m; tRate = 1e9; break; } } }
  else tRate = (P.needToilet || 0) * per.toilet * (0.6 + sinceIn) * (p.need.toilet ? 0.3 : 1);
  const want = [['toilet', tRate], ...this.tplVenues.map(T => [tplKey(T.id), (+T.need || 0) * (T.like === 'food' ? per.food : T.like === 'shop' ? per.shop : 1) * (p.need[tplKey(T.id)] ? 0.25 : 1)]), ['food', (P.needFood || 0) * per.food * (p.need.food ? 0.15 : 1)], ['shop', (P.needShop || 0) * per.shop * (p.need.shop ? 0.25 : 1)]];
  for (let i = want.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = want[i]; want[i] = want[j]; want[j] = t; }
  let budget = spare;
  for (const [k, rate] of want) {
    if (out.length >= max) break;
    if (rnd() >= 1 - Math.exp(-rate * hours)) continue;
    let best = null, bd = Infinity; for (const v of this.venues) { if (v.kind !== k || (v.o.area !== area && v.o.area !== 'any') || (v.o.priority && !p.pri) || !this.venueOpen(v, this.t)) continue; const d = Math.hypot(v.door[0] - p.x, v.door[1] - p.z) + (v.lv === p.lv ? 0 : 40); if (d < bd) { bd = d; best = v; } }
    if (best && budget > best.o.dwellMin + 4) { out.push(best); if (k === 'toilet') p.wcWho = who; p.need[k] = (p.need[k] || 0) + 1; if (k === 'toilet' && who != null && p.mem[who]) p.mem[who].wc = this.t; budget -= (best.o.dwellMin + best.o.dwellMax) / 2 + 3; }
  }
  return out;
};

Sim.prototype.spawn = function (a) {
  if (a.greeter) return this.spawnGreeter(a);
  if (a.arr) return this.spawnArr(a);
  const scn = this.scn, rnd = this.rnd;
  const e = scn.entrances[(rnd() * scn.entrances.length) | 0];
  const sp = e ? entrancePoint(e, scn, 0.15 + 0.7 * rnd()) : [scn.hall.w / 2, scn.hall.d - 1];
  const p = mkParty({
    id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, f: a.f, al: a.al, size: a.shape.size, mem: a.shape.mem, bags: a.shape.bags, trolley: a.shape.trolley,
    route: a.route.slice(), etag: a.etag, stage: -1, speed: a.speed, react: a.react, eu: a.eu, egate: a.egate, group: a.group, ignorer: a.ignorer, react2: a.react2,
    x: sp[0], z: sp[1] - 0.6, vx: 0, vz: -0.5, hx: 0, hz: -1, state: 'walk', tArr: this.t, rec: [], failed: false, near: 9,
    lounge: a.lounge, persona: a.persona, prm: a.prm, liftPref: a.liftPref, vr: a.vr, lv: this.entLv, elev: this.elev[this.entLv] || 0, pri: !!a.pri
  });
  p.liftOnly = !!(p.trolley || p.prm || p.liftPref); p.li = this.lvIndex[p.lv] || 0; this.assignSex(p);
  // each person walks at their own pace when alone; together the group goes at the pace of its slowest
  if (p.mem) for (let m = 0; m < p.size; m++) if (p.mem[m]) p.mem[m].spd = p.speed * (m === p.size - 1 ? 1 : 1 + 0.18 * ((hashStr(p.id + '.' + m) % 1000) / 1000));
  p.formF = formation(p, 2);
  this.active.push(p);
  if (p.persona) this.personaStat(p).pax += p.size;
  this.nextStage(p);
  const P = this.P;
  if (P.escortShare > 0 && this.rnd() < P.escortShare) {
    let n = 1; while (n < (P.escortMax | 0) && this.rnd() < 0.35) n++;
    const mem = []; for (let i = 0; i < n; i++) mem.push({ bags: 0, bp: false });
    const e = mkParty({ id: this.nextId++, body: null, bk: null, bodyF: 1, crowd: 0, escort: true, host: p, al: p.al, f: p.f, size: n, mem, bags: 0, trolley: false, route: [], stage: 0, speed: p.speed * (0.95 + 0.1 * this.rnd()), react: this.rnd(),
      x: p.x + (this.rnd() - 0.5) * 1.5, z: p.z + 0.8, vx: 0, vz: -0.5, hx: 0, hz: -1, state: 'walk', goal: 'wait', tArr: this.t, rec: [], near: 9, lv: p.lv, li: p.li, elev: p.elev });
    p.escortP = e;
    e.formF = formation(e, 2); this.assignSex(e);
    this.pickWaitSpot(e);
    this.active.push(e); this.esc.total += n;
  }
};

// ---- well-wishers (people accompanying a party, who stay in the hall and leave after the goodbye)
// is a point clear of every queue's lanes and of the area in front of its entry where spill-over stands?
Sim.prototype.clearOfQueues = function (x, z, lv, margin) {
  for (const q of this.queues) {
    if (q.lv !== lv) continue;
    if (queueDist(q.o, x, z) < margin) return false;
    const e = q.g.entry, o = q.g.entryOut, ol = Math.hypot(o[0], o[1]) || 1, dx = x - e[0], dz = z - e[1], d = Math.hypot(dx, dz);
    if (d < 7 && (dx * o[0] + dz * o[1]) / ol > d * 0.5) return false;
  }
  return true;
};
Sim.prototype.pickWaitSpot = function (e) {
  const h = e.host, rnd = this.rnd;
  if (!this.hostLandside(h)) { e.goal = 'follow'; e.state = 'walk'; this.freeSeat(e); return; }
  const q = h.q; e.wq = q; this.freeSeat(e);
  const ex = q.g.entry;
  // a free bench seat near the queue first, otherwise a clear spot beside it (never in the lanes or the spill-over area)
  let best = null, bd = 16;
  for (const st of this.seats) { if (st.by || st.lv !== e.lv) continue; const d = Math.hypot(st.x - ex[0], st.z - ex[1]); if (d < bd) { bd = d; best = st; } }
  if (best && e.size <= 2) { best.by = e; e.seat = best; e.spot = [best.x, best.z]; e.goal = 'wait'; e.state = 'walk'; return; }
  const g = this.G(e.lv);
  for (let k = 0; k < 40; k++) {
    const a = rnd() * Math.PI * 2, r = 3 + rnd() * 6;
    const x = ex[0] + Math.cos(a) * r, z = ex[1] + Math.sin(a) * r;
    if (g.isBlocked(x, z) || !this.clearOfQueues(x, z, e.lv, 1.2)) continue;
    let clash = false; for (const p of this.active) if (p.escort && p !== e && p.spot && Math.hypot(p.spot[0] - x, p.spot[1] - z) < 1.3) { clash = true; break; }
    if (clash) continue;
    if (k < 30 && edgeScore(g.edgeDist(x, z)) > 1.5 && rnd() < 0.8) continue; // they'd rather stand by a wall, pillar or bench than in the open
    e.spot = [x, z]; e.goal = 'wait'; e.state = 'walk'; return;
  }
  e.goal = 'follow'; e.state = 'walk';
};
Sim.prototype.hostLandside = function (h) { return h.state !== 'gone' && h.q && h.cur && this.isLand(h.cur.kind) && !(h.state === 'walk' && h.goal === 'exit'); };
Sim.prototype.freeSeat = function (e) { const had = !!e.seat; if (e.seat) { e.seat.by = null; e.seat = null; } e.seated = false; if (had) this.stepOut(e); };
Sim.prototype.goLeave = function (e) {
  this.freeSeat(e); const pts = this.entPts; const p = pts.length ? pts[(this.rnd() * pts.length) | 0] : [this.scn.hall.w / 2, this.scn.hall.d - 0.6];
  e.spot = p; e.goal = 'leave'; e.state = 'walk'; e.byeUntil = null;
};
Sim.prototype.stepLinger = function (e, dt) {
  const h = e.host;
  if (e.byeUntil != null) { if (this.t >= e.byeUntil) this.goLeave(e); }
  else if (h.state === 'gone') this.goLeave(e);
  else if (!this.hostLandside(h)) { this.freeSeat(e); e.goal = 'follow'; e.state = 'walk'; }
  else if (h.q && h.q !== e.wq && h.state === 'walk') this.pickWaitSpot(e);
  const dx = h.x - e.x, dz = h.z - e.z, l = Math.hypot(dx, dz);
  if (l > 0.5 && !e.seated) { e.hx += (dx / l - e.hx) * 0.05; e.hz += (dz / l - e.hz) * 0.05; const n = Math.hypot(e.hx, e.hz) || 1; e.hx /= n; e.hz /= n; }
};
Sim.prototype.arriveEscort = function (e) {
  if (e.goal === 'leave') { e.state = 'gone'; e.tExit = this.t; this.removed = true; return; }
  e.state = 'linger'; e.vx = e.vz = 0;
  if (e.seat) { e.seated = true; e.x = e.seat.x; e.z = e.seat.z; const a = (e.seat.o.rot || 0) * DEG; e.hx = Math.sin(a); e.hz = Math.cos(a); }
};
// the passenger stops for the goodbye somewhere between the entrance and the first check after landside
Sim.prototype.checkBye = function (p, fieldDistM) {
  const e = p.escortP; if (!e || e.state === 'gone' || p.byeDone) return false;
  if (p.byeAt == null) {
    const room = Math.max(0, fieldDistM - 4); let minD = 4;
    if (p.q && p.q.overflow.length) minD = 8; // the line spills: say goodbye before reaching the crowd
    p.byeAt = minD + (this.rnd() * this.rnd()) * room; // tends towards the checkpoint
    if (p.byeAt > fieldDistM) p.byeAt = fieldDistM;
  }
  if (fieldDistM > p.byeAt) return false;
  if (Math.hypot(e.x - p.x, e.z - p.z) > 4 && e.lv === p.lv && (p.byeWait || 0) < 60) { p.byeWait = (p.byeWait || 0) + this.P.dt; return false; } // let them catch up
  p.byeDone = true; p.state = 'bye'; p.vx = p.vz = 0;
  p.until = this.t + 60 * (this.P.farewellMin + (this.P.farewellMax - this.P.farewellMin) * this.rnd());
  this.freeSeat(e); e.state = 'linger'; e.byeUntil = p.until; e.vx = e.vz = 0;
  if (!p.byeSpots) this.byes = (this.byes || 0) + 1;
  return true;
};

// template service steps: who goes (share from a hash, so no random numbers are drawn), and where in the route
Sim.prototype.tplSteps = function (route, flow, f, shape, n) {
  for (const T of this.scn.templates || []) {
    if (T.kind !== 'service' || T.flow !== flow) continue;
    const k = tplKey(T.id); if (!this.hasF[flow][k]) continue;
    if (T.who === 'schengen' && f.schengen === false || T.who === 'nonschengen' && f.schengen !== false || T.who === 'bags' && !(shape.bags > 0) || T.who === 'nobags' && shape.bags > 0) continue;
    if (T.airlines && String(T.airlines).trim() && !String(T.airlines).split(/[\s,;]+/).includes(f.airline)) continue;
    if (mix32(hashStr('tpl' + T.id + '|' + f.id + '|' + n)) / 4294967296 >= +T.share) continue;
    let i;
    const after = (...ks) => { for (const x of ks) { const j = route.lastIndexOf(x); if (j >= 0) return j + 1; } return -1; };
    if (flow === 'dep') {
      if (T.after === 'start') i = 0;
      else if (T.after === 'checkin') { i = route.findIndex(x => !this.isLand(x)); if (i < 0) i = route.length; }
      else if (T.after === 'security') { i = after('security', 'apv'); if (i < 0) { i = route.findIndex(x => !this.isLand(x)); if (i < 0) i = route.length; } }
      else { i = T.after === 'passport' ? after('passport') : -1; if (i < 0) { i = route.indexOf('wait'); if (i < 0) i = route.length; } }
    } else {
      if (T.after === 'start') i = 0;
      else if (T.after === 'passport') { i = after('passport', 'oneway'); if (i < 0) i = 0; }
      else if (T.after === 'claim') { i = after('claim', 'passport', 'oneway'); if (i < 0) i = 0; }
      else i = route.length;
    }
    route.splice(i, 0, k);
  }
};
// landside steps: check-in and bag drop, and template steps placed before or at check-in
Sim.prototype.isLand = function (k) { return !!(LANDSIDE[k] || (this.landTpl && this.landTpl[k])); };
