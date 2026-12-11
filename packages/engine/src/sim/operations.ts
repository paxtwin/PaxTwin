// Terminal flow engine — opening hours, staffing on demand, desk allocation, breakdowns.
import { Sim } from './core';
import { acceptsAirline, inDaySpan, lognorm } from '../util';

Sim.prototype.isOpen = function (r, t) {
  if (r.mode === 'closed') return false;
  const S = r.sched;
  if (S && !S.bad) {
    if (S.closed) return false;
    if (S.demand) return !!r.dOn;
    for (const w of S.spans) if (inDaySpan(t, w[0], w[1]) && w[2] !== 0) return true;
    return false;
  }
  if (r.alloc) { for (const a of r.alloc) if (t >= a[0] - 5 * 60 && t <= a[1] + 10 * 60) return true; return false; }
  if (r.kind === 'kiosk') return true;
  if (r.kind === 'station') {
    if (r.skind !== 'gate') return true;
    for (const u of this.gateFlights[r.id] || []) if (t >= u[0] && t <= u[1]) return true;
    return false;
  }
  for (const code in this.win) {
    if (!acceptsAirline(r.airlines, code)) continue;
    for (const w of this.win[code]) if (t >= w[0] - 5 * 60 && t <= w[1] + 10 * 60) return true;
  }
  return false;
};
Sim.prototype.serves = function (r, code) { return acceptsAirline(r.airlines, code); };
// a shop, café, toilet or lounge takes people in during its hours (last entry 10 minutes before closing)
Sim.prototype.venueOpen = function (v, t) {
  const S = v.sched; if (!S || S.bad) return true; if (S.closed) return false; if (S.demand) return true;
  for (const w of S.spans) if (inDaySpan(t, w[0], w[1] - 600) && w[2] !== 0) return true; return false;
};
// how many positions or lanes of a unit are staffed now (a schedule like 05:00-09:00@3 can open fewer than it has)
Sim.prototype.nOpen = function (r, t) {
  const S = r.sched; if (S && S.spans) for (const w of S.spans) if (inDaySpan(t, w[0], w[1]) && w[2] != null) return Math.min(r.servers.length, w[2]);
  return r.servers.length;
};
Sim.prototype.upCount = function (r) { let n = 0; for (const s of r.servers) if (!s.off) n++; return n; };
// every 5 s: what is open, staffed, broken
Sim.prototype.tickUnits = function (t, span) {
  const P = this.P;
  for (const id in this.res) {
    const r = this.res[id]; r.openNow = this.isOpen(r, t); const n = r.openNow ? this.nOpen(r, t) : 0;
    for (const sv of r.servers) {
      if (sv.nextFail != null) {
        if (!sv.down && t >= sv.nextFail) { // breaks down
          sv.down = true; sv.upAt = t + lognorm(sv.rng, sv.mttr, 0.5); const ev = { id: r.id, name: r.o.name || r.id, pos: sv.i, kind: r.kind === 'station' ? r.o.kind : r.mode === 'sbd' ? 'sbd' : r.kind, t0: t, t1: sv.upAt, open: r.openNow, helped: 0 }; this.breaks.push(ev); sv.ev = ev;
          const j = sv.party; if (j) { ev.helped++; if (j.state === 'service') { if (j.svcEnd != null) j.svcEnd += P.helpPax; if (j.until != null) j.until += P.helpPax; } else j.help = true; } // staff finish this passenger by hand
        } else if (sv.down && t >= sv.upAt) { sv.down = false; sv.ev = null; sv.nextFail = t - Math.log(1 - sv.rng()) * sv.mtbf; }
      }
      sv.off = !r.openNow || sv.i >= n || !!sv.down;
      if (!sv.off) { r.openT += span; if (span) { const ph = this.posH[r.pkind] || (this.posH[r.pkind] = {}), h = Math.floor(t / 3600); ph[h] = (ph[h] || 0) + span / 3600; } }
    }
    if (r.alloc && r.openNow) { let cf = null; for (const a of r.alloc) if (t >= a[0] - 300 && t <= a[1] + 600) cf = a[2]; r.curF = cf; } else r.curF = null;
  }
};
// units opened on demand: a supervisor opens another lane when the queue grows past the target wait (it takes
// staffDelay minutes for staff to arrive) and closes one after staffClose quiet minutes; at least one stays open
Sim.prototype.tickStaff = function (t) {
  const P = this.P;
  for (const q of this.queues) {
    const dem = q.targets.filter(r => r.sched && r.sched.demand && r.mode !== 'closed'); if (!dem.length) continue;
    if (!q.staff) { q.staff = { log: [], pend: null, low: null }; dem[0].dOn = true; q.staff.log.push([t, 1]); }
    const on = dem.filter(r => r.dOn), svc = on.reduce((a, r) => a + r.servers.filter(s => !s.down).length, 0);
    let pax = 0; for (const x of q.list) pax += x.size; for (const x of q.overflow) pax += x.size;
    const tp = (dem[0].o.tPax || 30), wait = pax * tp / Math.max(1, svc) / 60, tgt = (P.targets && (P.targets[q.kind] || P.targets[q.kind.replace('-eu', '')])) || 10;
    const st = q.staff, n0 = on.length;
    if (st.pend && t >= st.pend.at) { st.pend.r.dOn = true; st.pend = null; }
    else if (!st.pend && wait > tgt * 0.7 && on.length < dem.length) { const r = dem.find(x => !x.dOn); st.pend = { r, at: t + P.staffDelay * 60 }; st.low = null; }
    if (!st.pend && wait < tgt * 0.25 && on.length > 1) { if (st.low == null) st.low = t; else if (t - st.low >= P.staffClose * 60) { on[on.length - 1].dOn = false; st.low = t; } }
    else if (wait >= tgt * 0.25) st.low = null;
    const n1 = dem.filter(r => r.dOn).length; if (n1 !== n0) st.log.push([t, n1]);
  }
};
// a bag drop bank with nothing working: after a while staff send the people waiting to a staffed counter
Sim.prototype.tickReroute = function (t) {
  for (const q of this.queues) {
    if (q.kind !== 'sbd' || !(q.list.length || q.overflow.length)) continue;
    if (q.targets.some(r => r.openNow && r.servers.some(s => !s.off))) { q.deadSince = null; continue; }
    if (q.deadSince == null) { q.deadSince = t; continue; }
    if (t - q.deadSince < this.P.sbdGiveUp * 60) continue;
    for (const p of q.list.concat(q.overflow)) { this.removeFromQueue(p); p.route[p.stage] = 'manual'; p.fallback = true; p.rerouted = true; this.rerouted = (this.rerouted || 0) + p.size; p.stage--; this.nextStage(p); }
    q.deadSince = t;
  }
};
