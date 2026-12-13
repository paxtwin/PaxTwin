// Terminal flow engine — problems found during a run, with a snapshot of each.
import { KIND_NAMES, lvOf } from '../catalogue';
import { Sim } from './core';
import { fmtT } from '../util';

// ---- problems found during the run: where and when something went wrong, with a picture of that moment
// (kept as episodes: a problem starts, peaks and ends; the picture is taken at its worst minute)
Sim.prototype.checkProblems = function () {
  const t = this.t, P = this.P, now = {};
  const hit = (key, info, value, sev) => {
    now[key] = 1; let e = this.prob.open[key];
    if (!e) e = this.prob.open[key] = Object.assign({ key, t0: t, t1: t, peak: -Infinity, n: 0 }, info);
    e.t1 = t; e.n++;
    if (sev > e.peak) { e.peak = sev; e.value = value; e.peakT = t; if (!e.snapT || t - e.snapT >= 60) { e.snap = this.snapshot(e.lv, e.x, e.z, e.r || 14); e.snapT = t; } }
  };
  // queues: someone has waited longer than the target
  for (const q of this.queues) {
    if (q.kind === 'board' || !q.list) continue;
    let first = Infinity; for (const p of q.list.concat(q.overflow || [])) if (p.cur && p.cur.tJoin != null) first = Math.min(first, p.cur.tJoin);
    const wait = first < Infinity ? (t - first) / 60 : 0, tgt = (P.targets || {})[q.kind] != null ? +P.targets[q.kind] : 15;
    const at = q.g.entry, ex = q.g.exit;
    if (wait > tgt) hit('wait:' + q.id, { type: 'wait', id: q.id, name: q.o.name || q.id, kind: q.kind, lv: q.lv, x: (at[0] + ex[0]) / 2, z: (at[1] + ex[1]) / 2, r: Math.max(10, q.g.len / 3), target: tgt, unit: 'min' }, +wait.toFixed(1), wait - tgt);
    if ((q.overNow || 0) >= 3) hit('spill:' + q.id, { type: 'spill', id: q.id, name: q.o.name || q.id, kind: q.kind, lv: q.lv, x: at[0], z: at[1], r: 12, unit: 'people' }, q.overNow, q.overNow);
  }
  // toilets: a long wait outside
  for (const v of this.venues) if (v.kind === 'toilet' && v.queue.length) {
    let first = Infinity; for (const q of v.queue) first = Math.min(first, q.vqT); const w = (t - first) / 60;
    if (w > 8) hit('wc:' + v.o.id, { type: 'toilet', id: v.o.id, name: v.o.name || v.o.id, lv: v.lv, x: v.door[0], z: v.door[1], r: 10, target: 8, unit: 'min' }, +w.toFixed(1), w - 8);
  }
  // crowding in open space (not in a queue): more than 2 people per m² over 4 m². Only with every person simulated:
  // in "groups only" people have no bodies and standing groups may overlap, which would look like crowding
  const cells = {}; if (this.bodiesOn) for (const p of this.active) {
    if (p.state === 'gone' || p.state === 'queue' || p.state === 'overflow' || p.state === 'inside' || p.state === 'vqueue' || p.state === 'ride' || p.state === 'service') continue;
    this.drawItems(p, (ty, x, z) => { if (ty !== 0) return; const k = p.lv + ':' + Math.floor(x / 2) + ':' + Math.floor(z / 2); cells[k] = (cells[k] || 0) + 1; }); // each person where they stand
  }
  let worst = null; for (const k in cells) if (cells[k] / 4 > 2 && (!worst || cells[k] > worst[1])) worst = [k, cells[k]];
  if (worst) { const [lv, i, j] = worst[0].split(':'); const key = 'crowd:' + lv + ':' + Math.floor(+i / 5) + ':' + Math.floor(+j / 5); hit(key, { type: 'crowd', id: key, name: 'Crowding', lv, x: +i * 2 + 1, z: +j * 2 + 1, r: 12, target: 2, unit: 'people/m²' }, +(worst[1] / 4).toFixed(1), worst[1] / 4 - 2); }
  // close episodes that are over (a wait must last 3 minutes to count)
  for (const k in this.prob.open) if (!now[k]) { const e = this.prob.open[k]; delete this.prob.open[k]; if (e.n >= 3 || e.type === 'crowd' && e.n >= 2) this.prob.list.push(e); }
};
Sim.prototype.missedProblem = function (p) {
  const key = 'missed:' + p.f; let e: any = this.prob.missed && this.prob.missed[key];
  if (!this.prob.missed) this.prob.missed = {};
  if (!e) e = this.prob.missed[key] = { key, type: 'missed', id: p.f, name: p.f, lv: p.lv, x: p.x, z: p.z, r: 16, t0: this.t, t1: this.t, peakT: this.t, value: 0, unit: 'passengers', where: {} };
  e.value += p.size; e.t1 = this.t; const w = p.missedAt || '?'; e.where[w] = (e.where[w] || 0) + p.size;
  if (!e.snap) e.snap = this.snapshot(p.lv, p.x, p.z, 16);
};
// everyone on that floor near the spot, as dots (people in queues marked), for the picture
Sim.prototype.snapshot = function (lv, x, z, r) {
  const R = Math.max(10, r) * 1.6, box = [x - R, z - R * 0.7, x + R, z + R * 0.7], pts = [];
  for (const p of this.active) {
    if (p.lv !== lv || p.state === 'gone' || p.state === 'inside') continue;
    if (p.x < box[0] - 3 || p.x > box[2] + 3 || p.z < box[1] - 3 || p.z > box[3] + 3) continue;
    const qd = p.state === 'queue' || p.state === 'overflow' ? 1 : p.escort || p.greeter ? 2 : 0;
    this.drawItems(p, (ty, px, pz) => { if (ty === 0 && pts.length < 2400) pts.push(+px.toFixed(1), +pz.toFixed(1), qd); });
  }
  return { t: this.t, lv, box: box.map(v => +v.toFixed(1)), pts };
};
// the nearest named thing, to say where something happened in words
Sim.prototype.nearName = function (lv, x, z) {
  let best = null, bd = 18; const lvName = (this.scn.levels.find(l => l.id === lv) || {}).name || lv;
  const consider = (o, name) => { if (lvOf(o) !== lv) return; const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; best = name; } };
  for (const o of this.scn.stations) consider(o, (o.kind === 'carousel' ? 'at ' : 'near ') + (o.name || o.id));
  for (const o of this.scn.venues) consider(o, 'outside ' + (o.name || o.id));
  for (const o of this.scn.counters) consider(o, 'near check-in desk ' + (o.name || o.id));
  for (const o of this.scn.zones || []) consider(o, 'in ' + (o.name || o.id));
  return (best || `at ${Math.round(x)}, ${Math.round(z)} m`) + ' (' + lvName + ')';
};
Sim.prototype.problemList = function () {
  const out = this.prob.list.concat(Object.values<any>(this.prob.open).filter(e => e.n >= 2), Object.values<any>(this.prob.missed || {}), Object.values<any>(this.prob.unreach || {}), Object.values<any>(this.prob.skip || {}), this.prob.clash || []);
  const sev = e => e.type === 'skip' ? 3000 + e.value : e.type === 'clash' ? 1500 : e.type === 'missed' ? 1000 + e.value * 10 : e.type === 'unreach' ? 2000 + e.value : e.type === 'wait' ? (e.value - e.target) * 3 + (e.t1 - e.t0) / 600 : e.type === 'spill' ? e.value + (e.t1 - e.t0) / 300 : e.type === 'toilet' ? e.value - 8 : (e.value - 2) * 20;
  // the same queue or spot may have several episodes: keep its worst one, and say how often
  const best = {}; for (const e of out) { const k = e.type + ':' + e.id; const c = best[k]; if (!c) best[k] = Object.assign({ times: 1 }, e); else { c.times++; if (sev(e) > sev(c)) best[k] = Object.assign(e, { times: c.times }); } }
  return Object.values<any>(best).sort((a, b) => sev(b) - sev(a)).slice(0, 30).map(e => {
    const k = KIND_NAMES[e.kind] || e.kind, when = fmtT(e.t0).slice(0, -3) + '–' + fmtT(e.t1).slice(0, -3) + (e.times > 1 ? ` (${e.times} times)` : '');
    const text = e.type === 'wait' ? `${k} queue ${e.name}: waits up to ${Math.round(e.value)} min against a target of ${e.target} min, ${when}, worst at ${fmtT(e.peakT).slice(0, -3)}.`
      : e.type === 'spill' ? `${k} queue ${e.name} full: up to ${e.value} people waiting outside the lanes, ${when}.`
      : e.type === 'toilet' ? `${e.name}: people wait outside up to ${Math.round(e.value)} min, ${when}.`
      : e.type === 'clash' ? `${e.name}: passengers of ${e.arr} get off here while ${e.dep} is boarding through the same door, ${when}.`
      : e.type === 'skip' ? `${k}: ${e.value} ${e.arr ? 'arriving' : 'departing'} passenger${e.value > 1 ? 's' : ''} found no queue that would take them and went on without this step (${Object.entries<any>(e.who).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, n]) => n + ' ' + w).join(', ')}), ${when}. Results for this step are missing them.`
      : e.type === 'unreach' ? `${k} queue ${e.name}: passengers cannot walk to its entry, so ${e.value} of them skipped it or went elsewhere, ${when}.`
      : e.type === 'crowd' ? `Crowding ${this.nearName(e.lv, e.x, e.z)}: ${e.value} people per m² (more than 2 is crowded), ${when}.`
      : `Flight ${e.name}: ${e.value} passenger${e.value > 1 ? 's' : ''} missed it (${Object.entries<any>(e.where).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w, n]) => n + ' ' + w.split(':').filter(Boolean).join(' / ')).join('; ')}).`;
    const fix = e.type === 'skip' ? `Add a ${k} queue these passengers may use: check its airlines and Who (priority only), that it feeds units that are open at that time, and for passport control that non-EU passengers have booths for all passports. Check the layout first.` : e.type === 'clash' ? 'Give the arriving flight another door or gate, move the departure to another gate, or make this a departures-only gate (its card: Used for).' : e.type === 'unreach' ? 'Move the queue and its unit to the side of the terminal those passengers are on (landside before security, airside after), or clear a path to its entry. Check the layout first.' : e.type === 'wait' || e.type === 'spill' ? 'Open more positions at that time (Operations → hours), add a unit, or lengthen the queue.' : e.type === 'toilet' ? 'More places on that side, or another toilet block nearby.' : e.type === 'crowd' ? 'Widen the passage, move obstacles, or spread the flow (signage, exit paths).' : 'See where they were when the gate closed: usually a queue that was too long or a late show-up.';
    return { type: e.type, id: e.id, name: e.name, kind: e.kind, lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), r: e.r, t0: e.t0, t1: e.t1, peakT: e.peakT, value: e.value, target: e.target, unit: e.unit, times: e.times, text, fix, snap: e.snap };
  });
};
