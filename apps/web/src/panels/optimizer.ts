// Optimizer: tries staffing and layout variants and scores them.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { store } from '../state';
import { toast } from '../app';
import { KIND_NAME } from './results';
import { $, S, clone, esc } from '../util';

// ---------------------------------------------------------------- optimizer
export const opt = { knobs: null, weights: { staff: 10, wait: 30, spill: 0.5, comfort: 5, late: 20 }, results: [], running: false };
function defaultKnobs() {
  return store.scn.queues.map(q => ({ qid: q.id, openOn: q.kind === 'manual', openMin: 1, openMax: q.targets.length, lanesOn: false, custom: S.isCustomQ(q), lanes: [Math.max(1, q.lanes - 1), q.lanes, q.lanes + 1].join(', ') }));
}
export function renderOpt() {
  if (!opt.knobs || opt.knobs.length !== store.scn.queues.length || opt.knobs.some((k, i) => k.qid !== store.scn.queues[i].id)) opt.knobs = defaultKnobs();
  const W = opt.weights, el = $('p-opt');
  el.innerHTML = `<p class="note" style="margin-top:0">Runs the whole day for every combination you tick, on all processor cores, and ranks them. Same seed for every run, so differences come from the layout and staffing only.</p>
  <h3>What to vary</h3>
  ${store.scn.queues.map((q, i) => { const k = opt.knobs[i]; return `<div class="card" style="padding:10px">
    <b>${esc(q.name || q.id)}</b> <span class="note">· ${q.targets.length} ${q.kind === 'kiosk' ? 'kiosks' : 'counters'}</span>
    <label class="row" style="margin-top:6px;font-size:13px"><input type="checkbox" data-o="${i}.openOn" ${k.openOn ? 'checked' : ''}> Open units from <input type="number" data-o="${i}.openMin" value="${k.openMin}" style="width:52px;height:28px"> to <input type="number" data-o="${i}.openMax" value="${k.openMax}" style="width:52px;height:28px"></label>
    ${S.isCustomQ(q) ? '<p class="note" style="margin:6px 0 0">Drawn queue: lane count is set by its shape.</p>' : `<label class="row" style="margin-top:6px;font-size:13px"><input type="checkbox" data-o="${i}.lanesOn" ${k.lanesOn ? 'checked' : ''}> Lanes: <input data-o="${i}.lanes" value="${esc(k.lanes)}" style="width:110px;height:28px"></label>`}</div>`; }).join('')}
  <h3>Scoring (lower is better)</h3>
  <div class="grid2">
    <label class="fld">Cost per staffed counter-hour<input type="number" data-w="staff" value="${W.staff}"></label>
    <label class="fld">Penalty per min the 95% wait is over target<input type="number" data-w="wait" value="${W.wait}"></label>
    <label class="fld">Penalty per spill-over passenger-minute<input type="number" step="0.1" data-w="spill" value="${W.spill}"></label>
    <label class="fld">Penalty per % inside bubble<input type="number" data-w="comfort" value="${W.comfort}"></label>
    <label class="fld">Penalty per passenger late or missing the flight<input type="number" data-w="late" value="${W.late}"></label>
  </div>
  <div class="row" style="margin-top:10px"><button class="btn pri sm" id="optRun">Run optimization</button><span class="note" id="optCount"></span></div>
  <div class="prog" id="optProg" hidden><i></i></div>
  <div id="optRes"></div>`;
  $('optCount').textContent = variants().length + ' variants';
  $('optRun').onclick = runOpt;
  renderOptResults();
}
export function variants() {
  let combos = [{ desc: [], ops: [] }];
  opt.knobs.forEach((k, i) => {
    const q = store.scn.queues[i]; if (!q) return;
    if (k.openOn && q.targets.length) {
      const lo = Math.max(0, Math.min(k.openMin, k.openMax)), hi = Math.min(q.targets.length, Math.max(k.openMin, k.openMax)), nx = [];
      for (const c of combos) for (let v = lo; v <= hi; v++) nx.push({ desc: c.desc.concat(`${q.name || q.id}: ${v} open`), ops: c.ops.concat({ t: 'open', qid: q.id, v }) });
      combos = nx;
    }
    if (k.lanesOn && !S.isCustomQ(store.scn.queues.find(q => q.id === k.qid) || {})) {
      const vals = String(k.lanes).split(/[ ,;]+/).map(Number).filter(v => v >= 1 && v <= 30); const nx = [];
      for (const c of combos) for (const v of vals) nx.push({ desc: c.desc.concat(`${q.name || q.id}: ${v} lanes`), ops: c.ops.concat({ t: 'lanes', qid: q.id, v }) });
      if (vals.length) combos = nx;
    }
  });
  return combos.slice(0, 600);
}
export function applyOps(base, ops) {
  const s = clone(base); s.params.dt = Math.max(s.params.dt || 0.25, 0.5); // coarser step for sweeps
  for (const op of ops) {
    const q: any = s.queues.find(x => x.id === op.qid); if (!q) continue;
    if (op.t === 'open') {
      const g = S.queueGeometry(q); const units = q.targets.map(id => s.counters.find(c => c.id === id) || s.kiosks.find(k => k.id === id) || s.stations.find(k => k.id === id)).filter(Boolean);
      units.sort((a, b) => Math.hypot(a.x - g.exit[0], a.z - g.exit[1]) - Math.hypot(b.x - g.exit[0], b.z - g.exit[1]));
      units.forEach((u, i) => { if (u.mode === undefined) u.active = i < op.v; else if (i >= op.v) u.mode = 'closed'; else if (u.mode === 'closed') u.mode = q.kind; });
    } else if (op.t === 'lanes' && !S.isCustomQ(q)) {
      const dz = (op.v - q.lanes) * q.w / 2; const p = S.tf(q, 0, dz); q.lanes = op.v; q.x = +p[0].toFixed(2); q.z = +p[1].toFixed(2);
    }
  }
  return s;
}
export function score(R) {
  const W = opt.weights, P = store.scn.params; let over = 0;
  for (const k in R.stages) if (k !== 'board') over += Math.max(0, R.stages[k].p95 - (P.targets[k] || 15));
  const spill = R.queues.filter(q => q.kind !== 'board').reduce((s, q) => s + q.overflowPaxMinutes, 0);
  return W.staff * R.staffedCounterHours + W.wait * over + W.spill * spill + W.comfort * R.comfort.queueShareBelowBubble + W.late * (R.lateAfterCutoff + (R.missedFlight || 0));
}
function runOpt() {
  if (opt.running) return; const vs = variants(); if (!vs.length) return;
  opt.running = true; opt.results = []; const base = clone(store.scn); const pr = $('optProg'); pr.hidden = false; const bar = pr.firstElementChild; $('optRun').disabled = true;
  let next = 0, doneN = 0; const t0 = performance.now();
  const finish = () => { opt.running = false; pr.hidden = true; const b = $('optRun'); if (b) b.disabled = false; renderOptResults(); toast(`${vs.length} variants in ${Math.round((performance.now() - t0) / 1000)} s`); };
  const record = (i, res) => { opt.results.push({ i, desc: vs[i].desc, ops: vs[i].ops, res, score: score(res) }); doneN++; bar.style.width = (doneN / vs.length * 100) + '%'; if (doneN % 4 === 0) renderOptResults(); if (doneN === vs.length) finish(); };
  let workers = [];
  try { const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)); for (let i = 0; i < n; i++) workers.push(new Worker('worker.js')); } catch (e) { workers = []; }
  if (workers.length) {
    let failed = false;
    const feed = w => { if (next >= vs.length) { w.terminate(); return; } const i = next++; w.postMessage({ id: i, scenario: applyOps(base, vs[i].ops) }); };
    workers.forEach(w => { w.onmessage = e => { if (e.data.ok) record(e.data.id, e.data.results); else { doneN++; } feed(w); }; w.onerror = () => { if (!failed) { failed = true; workers.forEach(x => x.terminate()); next = 0; doneN = 0; opt.results = []; mainThread(); } }; feed(w); });
  } else mainThread();
  function mainThread() { const step = () => { if (next >= vs.length) return; const i = next++; const s = S.create(applyOps(base, vs[i].ops), { batch: true }); s.runToEnd(); record(i, s.results()); setTimeout(step, 0); }; step(); }
}
export function renderOptResults() {
  const el = $('optRes'); if (!el) return; if (!opt.results.length) { el.innerHTML = ''; return; }
  const P = store.scn.params; const rs = opt.results.slice().sort((a, b) => a.score - b.score).slice(0, 20);
  el.innerHTML = `<h3>Best variants (${opt.results.length} run)</h3><div class="scroll"><table><thead><tr><th>#</th><th>Changes</th><th class="n">Staff h</th><th class="n">Worst 95% wait</th><th class="n">Spill-over passenger-minutes</th><th class="n">Bubble %</th><th class="n">Late</th><th class="n">Score</th><th></th></tr></thead><tbody>
  ${rs.map((r, n) => { const R = r.res; let worst = 0, wk = ''; for (const k in R.stages) { const o = R.stages[k].p95 - (P.targets[k] || 15); if (k && (wk === '' || o > worst)) { worst = o; wk = k; } } const w = R.stages[wk];
    return `<tr><td class="n">${n + 1}</td><td style="min-width:150px;font-size:12px">${r.desc.map(esc).join('<br>') || 'Current layout'}</td><td class="n">${R.staffedCounterHours}</td><td class="n" style="${worst > 0 ? 'color:var(--bad)' : ''}">${w ? w.p95.toFixed(1) + ' min' : '–'}<br><span class="note">${esc(KIND_NAME[wk] || '')}</span></td><td class="n">${Math.round(R.queues.filter(q => q.kind !== 'board').reduce((s, q) => s + q.overflowPaxMinutes, 0))}</td><td class="n">${R.comfort.queueShareBelowBubble}</td><td class="n">${R.lateAfterCutoff}</td><td class="n"><b>${Math.round(r.score)}</b></td><td><button class="btn sm" data-apply="${r.i}">Apply</button></td></tr>`; }).join('')}
  </tbody></table></div>`;
}
