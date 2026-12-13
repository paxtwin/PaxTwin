// Results panel: results tables and charts, KPIs, priority passengers, repeated runs.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import * as DRW from '../drawing';
import { opsSection } from '../report';
import { store } from '../state';
import { AREA_COL, hud, showHtml, toast, updateHeat, updatePlayBtn } from '../app';
import { copySummary, exportReport, htmlReport, keepBaseline, pickFile, saveFile, showBaseNote, slug } from '../files';
import { keepRun } from './library';
import { GRADE_COL, problemsSummaryHtml, showProblems } from './problems';
import { kpiValues } from '../report';
import { arrivalsHtml, runFullDay } from './schedule';
import { liveKinds } from './templates';
import { $, PAL, S, esc } from '../util';

// ---------------------------------------------------------------- results tab
export const KIND_NAME = S.KIND_NAMES;
let qGroup = 'landside';
const QGROUPS = { landside: ['manual', 'sbd', 'kiosk'], checks: ['apv', 'security', 'egate', 'passport-eu', 'passport'], gates: ['board'] };
// ---------------------------------------------------------------- the KPIs professional tools report
// priority passengers against everyone else
export function priorityHtml(R) {
  const P = R.priority; if (!P || !P.pax) return '';
  const vs = d => d >= 0.05 ? d.toFixed(1) + ' less' : d <= -0.05 ? (-d).toFixed(1) + ' more' : 'same';
  const rows = Object.entries<any>(P.stages).filter(([, v]) => v.pri.n && v.other.n).map(([k, v]) => {
    const d = v.other.mean - v.pri.mean;
    return `<tr><td>${esc(v.name)}</td><td class="n">${v.pri.mean.toFixed(1)}</td><td class="n">${v.pri.p95.toFixed(1)}</td><td class="n">${v.other.mean.toFixed(1)}</td><td class="n">${v.other.p95.toFixed(1)}</td><td class="n">${vs(d)}</td></tr>`;
  }).join('');
  const k = P.kerbToGate;
  return `<h3>Priority passengers</h3><p class="note">${P.pax} priority passengers (${Math.round(P.share * 100)} % of departing passengers, from each airline's priority share). ${P.units.length ? 'For them only: ' + P.units.map(u => '★ ' + esc(u.name)).join(', ') + '.' : 'Nothing is marked priority only, so they queue with everyone else (apart from boarding first).'}</p>
  <div class="scroll"><table><thead><tr><th>Waiting (min)</th><th class="n">Priority mean</th><th class="n">Priority 95%</th><th class="n">Others mean</th><th class="n">Others 95%</th><th class="n">Priority vs others</th></tr></thead><tbody>${rows}
  ${k.pri.n && k.other.n ? `<tr><td><b>Kerb to aircraft</b></td><td class="n">${k.pri.mean.toFixed(1)}</td><td class="n">${k.pri.p95.toFixed(1)}</td><td class="n">${k.other.mean.toFixed(1)}</td><td class="n">${k.other.p95.toFixed(1)}</td><td class="n">${vs(k.other.mean - k.pri.mean)}</td></tr>` : ''}</tbody></table></div>
  <p class="note">Kerb to aircraft includes the time people choose to spend airside, so it differs even without priority units. A priority-only unit also takes capacity from everyone else: compare the others' waits with a run without it.</p>`;
}
export function proKpisHtml(R) {
  let h = '';
  if ((R.los || []).length) {
    const g = x => x ? `<span style="color:${GRADE_COL[x]};font-weight:700">${x}</span>` : '–';
    h += `<h3>IATA level of service</h3><div class="scroll"><table><thead><tr><th>Facility</th><th class="n">95% wait</th><th class="n">Optimum</th><th>Wait</th><th class="n">m²/person</th><th class="n">Optimum</th><th>Space</th><th>Overall</th></tr></thead><tbody>${R.los.map(l => `<tr><td>${esc(l.name)}${l.seatedShare != null ? ` <span class="note">${l.seatedShare}% seated</span>` : ''}</td><td class="n">${l.waitP95 != null ? l.waitP95.toFixed(1) : '–'}</td><td class="n">${l.waitBand ? l.waitBand.join('–') : ''}</td><td>${g(l.gradeWait)}</td><td class="n">${l.spacePerPax != null ? l.spacePerPax.toFixed(2) : '–'}</td><td class="n">${l.spaceBand ? l.spaceBand.join('–') : ''}</td><td>${g(l.gradeSpace)}</td><td>${g(l.grade)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Bands from the IATA Airport Development Reference Manual (10th edition): <b>optimum</b> = sized right; <b>sub-optimum</b> = waits too long or too little space; <b>over-design</b> = more than needed. Waits graded on the 95th percentile (the maximum is in the table above); space = queue area per person when the queue was at its fullest.</p>`;
  }
  if (R.walking && (R.walking.departures || R.walking.arrivals)) {
    const w = R.walking, row = (l, x) => x ? `<tr><td>${l}</td><td class="n">${x.meanM}</td><td class="n">${x.p95M}</td><td class="n">${x.maxM}</td><td class="n">${x.meanMin}</td></tr>` : '';
    h += `<h3>Walking</h3><div class="scroll"><table><thead><tr><th></th><th class="n">Mean m</th><th class="n">95% m</th><th class="n">Max m</th><th class="n">Mean min on foot</th></tr></thead><tbody>${row('Departures: entrance to aircraft', w.departures)}${row('Arrivals: aircraft to exit', w.arrivals)}</tbody></table></div>`;
  }
  if ((R.facility || []).length) {
    h += `<h3>Throughput and facility requirement</h3><div class="scroll"><table><thead><tr><th>Process</th><th class="n">s/person</th><th class="n">Peak hour</th><th class="n">Demand</th><th>Hours short of positions (open → needed)</th></tr></thead><tbody>${R.facility.map(f => { const sh = f.hours.filter(x => x.short); return `<tr><td>${esc((f.kind.startsWith('arr-') ? 'Arrivals: ' : '') + f.name)}</td><td class="n">${f.secPerPax}</td><td class="n">${f.peakHour || ''}</td><td class="n">${f.peakDemand}</td><td style="${sh.length ? 'color:var(--bad)' : ''}">${sh.length ? sh.map(x => `${x.hour.replace(/:00$/, 'h')} ${x.open} → ${x.need}`).join(' · ') : 'enough every hour'}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="note">Positions needed so that units are at most 85% busy with the demand of that hour (people joining the queue), at the measured time per person. Open = staffed position-hours in that hour.</p>`;
  }
  if ((R.byDay || []).length > 1) h += `<h3>By day</h3><div class="scroll"><table><thead><tr><th>Day</th><th class="n">Movements</th><th class="n">Departing</th><th class="n">Boarded</th><th class="n">Missed</th><th class="n">Arriving</th></tr></thead><tbody>${R.byDay.map(d => `<tr><td>Day ${d.day}</td><td class="n">${d.flights}</td><td class="n">${d.departing}</td><td class="n">${d.boarded}</td><td class="n" style="${d.missed ? 'color:var(--bad)' : ''}">${d.missed}</td><td class="n">${d.arriving}</td></tr>`).join('')}</tbody></table></div>`;
  return h;
}
// every results table as CSV, zipped (for Excel, Power BI …)
export function exportTablesCsv(R) {
  const csv = (head, rows) => [head.join(','), ...rows.map(r => r.map(v => v == null ? '' : typeof v === 'number' ? String(v) : '"' + String(v).replace(/"/g, '""') + '"').join(','))].join('\r\n');
  const files = [];
  files.push({ name: 'waits-by-process.csv', data: csv(['process', 'pax', 'mean_min', 'p95_min', 'max_min', 'target_min'], Object.keys(R.stages).map(k => [k, R.stages[k].pax, R.stages[k].meanWait, R.stages[k].p95, R.stages[k].maxWait, R.stages[k].targetMin])) });
  files.push({ name: 'level-of-service.csv', data: csv(['facility', 'wait_p95_min', 'wait_max_min', 'grade_wait', 'space_m2_per_pax', 'grade_space', 'grade'], (R.los || []).map(l => [l.name, l.waitP95, l.waitMax, l.gradeWait, l.spacePerPax, l.gradeSpace, l.grade])) });
  files.push({ name: 'facility-requirement.csv', data: csv(['process', 'hour', 'demand', 'served', 'positions_open', 'positions_needed', 'capacity_per_h', 'short'], (R.facility || []).flatMap(f => f.hours.map(h => [f.kind, h.hour, h.demand, h.served, h.open, h.need, h.capacity, h.short ? 1 : 0]))) });
  files.push({ name: 'problems.csv', data: csv(['type', 'where', 'start', 'end', 'worst_at', 'value', 'unit', 'target', 'text'], (R.problems || []).map(p => [p.type, p.name, S.fmtT(p.t0), S.fmtT(p.t1), S.fmtT(p.peakT), p.value, p.unit, p.target, p.text])) });
  files.push({ name: 'flights.csv', data: csv(['flight', 'airline', 'std', 'pax', 'boarded', 'missed'], R.flights.map(f => [f.id, f.airline, f.std, f.pax, f.boarded, f.missed])) });
  files.push({ name: 'units.csv', data: csv(['unit', 'kind', 'mode', 'positions', 'open_h', 'utilisation_pct', 'parties', 'pax'], R.resources.map(r => [r.id, r.kind, r.mode, r.positions, r.openHours, r.utilization, r.parties, r.pax])) });
  files.push({ name: 'venues.csv', data: csv(['venue', 'kind', 'visitors', 'peak_inside', 'capacity', 'turned_away', 'queue_max_min', 'spend'], (R.venues || []).map(v => [v.name, v.kind, v.visitors, v.peakInside, v.capacity, v.turnedAway, v.queueMaxMin, v.spend])) });
  if ((R.byDay || []).length) files.push({ name: 'by-day.csv', data: csv(['day', 'movements', 'departing', 'boarded', 'missed', 'arriving'], R.byDay.map(d => [d.day, d.flights, d.departing, d.boarded, d.missed, d.arriving])) });
  if (R.walking) files.push({ name: 'walking.csv', data: csv(['flow', 'mean_m', 'p95_m', 'max_m', 'mean_min'], [['departures', ...(R.walking.departures ? [R.walking.departures.meanM, R.walking.departures.p95M, R.walking.departures.maxM, R.walking.departures.meanMin] : [])], ['arrivals', ...(R.walking.arrivals ? [R.walking.arrivals.meanM, R.walking.arrivals.p95M, R.walking.arrivals.maxM, R.walking.arrivals.meanMin] : [])]]) });
  if (R.modules && R.modules.finance) files.push({ name: 'cost-and-income.csv', data: csv(['group', 'item', 'basis', 'amount'], R.modules.finance.lines.map(l => [l.group, l.item, l.basis, Math.round(l.amount)])) });
  store.lastCsvZip = files;
  saveFile('results-' + slug(store.scn.name) + '.zip', DRW.zipFiles(files), 'application/zip');
}
// ---------------------------------------------------------------- repeated runs: how sure is each figure?
const T95 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05];
function ciOf(xs) { const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n; if (n < 2) return { mean: m, lo: m, hi: m, n }; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)), h = T95[Math.min(n - 2, T95.length - 1)] * sd / Math.sqrt(n); return { mean: m, lo: m - h, hi: m + h, sd, n, min: Math.min(...xs), max: Math.max(...xs) }; }
export function repeatRunsDialog() {
  showHtml('Repeat runs', `<p class="note" style="margin-top:0">Runs the same layout and schedule several times with different random passengers (seeds), in the background, and shows each figure as a mean with its 95% confidence range. Ten runs are usually enough to see whether a difference between two layouts is real.</p>
    <div class="grid2"><label class="fld">Runs<input id="repN" type="number" value="10" min="2" max="30"></label><label class="fld">Detail<select id="repD"><option value="groups">Groups only (about 3× faster)</option><option value="people">Every person</option></select></label></div>
    <div class="row"><button class="btn pri sm" id="repGo">Start</button></div><div class="prog" id="repProg" hidden><i></i></div><div id="repOut">${store.lastReps ? repsTable(store.lastReps) : ''}</div>`);
  $('repGo').onclick = async () => {
    const n = Math.max(2, Math.min(30, +$('repN').value || 10)), det = $('repD').value, base = (store.scn.params.seed | 0) || 1;
    $('repGo').disabled = true; $('repProg').hidden = false; const bar = $('repProg').firstElementChild; let done = 0;
    const one = seed => runFullDay({}, Object.assign(JSON.parse(JSON.stringify(store.scn)), { params: Object.assign({}, store.scn.params, { seed, detail: det }) })).then(r => { done++; bar.style.width = (100 * done / n) + '%'; return r; });
    try {
      const pool = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)), out = [], seeds = Array.from({ length: n }, (_, i) => base + i * 101);
      for (let i = 0; i < seeds.length; i += pool) out.push(...await Promise.all(seeds.slice(i, i + pool).map(one)));
      store.lastReps = Object.assign(repsSummary(out), { seeds, detail: det, scnKey: JSON.stringify(store.scn), tiles: out.map(r => kpiValues(r, store.scn)) }); $('repOut').innerHTML = repsTable(store.lastReps);
    } catch (e) { toast('Repeat runs failed: ' + e.message, 6000); }
    $('repGo').disabled = false; $('repProg').hidden = true;
  };
}
function repsSummary(list) {
  const rows = [['Missed their flight', r => r.missedFlight, ''], ['Kerb to aircraft, mean', r => r.journeyMin.mean, 'min'], ['Kerb to aircraft, 95%', r => r.journeyMin.p95, 'min'], ['Peak in the hall', r => r.peakInHall, 'people']];
  const kinds = [...new Set<any>(list.flatMap(r => Object.keys(r.stages)))].filter(k => list.every(r => r.stages[k]) && !k.startsWith('arr-') && k !== 'board');
  for (const k of kinds) rows.push([`${KIND_NAME[k] || k}: 95% wait`, r => r.stages[k].p95, 'min']);
  const losKinds = [...new Set<any>(list.flatMap(r => (r.los || []).map(l => l.name)))];
  return { n: list.length, rows: rows.map(([l, f, u]) => Object.assign({ label: l, unit: u }, ciOf(list.map(f)))), los: losKinds.map(name => { const gs = list.map(r => ((r.los || []).find(l => l.name === name) || {}).grade).filter(Boolean); const c = {}; gs.forEach(g => { c[g] = (c[g] || 0) + 1; }); return { name, counts: c, n: gs.length }; }) };
}
export function repsTable(S2) {
  const f = v => v == null ? '–' : Math.abs(v) >= 100 ? Math.round(v) : (+v).toFixed(1);
  return `<h3>${S2.n} runs</h3><div class="scroll"><table><thead><tr><th>Figure</th><th class="n">Mean</th><th class="n">95% range of the mean</th><th class="n">Lowest–highest run</th></tr></thead><tbody>${S2.rows.map(r => `<tr><td>${esc(r.label)}</td><td class="n">${f(r.mean)} ${esc(r.unit)}</td><td class="n">${f(r.lo)}–${f(r.hi)}</td><td class="n">${f(r.min)}–${f(r.max)}</td></tr>`).join('')}</tbody></table></div>
  <h3>Level of service across runs</h3><div class="scroll"><table><thead><tr><th>Facility</th><th>Grades</th></tr></thead><tbody>${S2.los.map(l => `<tr><td>${esc(l.name)}</td><td>${Object.entries<any>(l.counts).map(([g, c]) => `<span style="color:${GRADE_COL[g]};font-weight:700">${g}</span> ${c}/${l.n}`).join(' · ')}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">The 95% range says where the true mean over many such days most likely lies; a narrow range means the figure is stable. Two layouts differ for real when their ranges don't overlap.</p>`;
}
export function renderResults(force?) {
  const el = $('p-results'); if (el.hidden) return;
  if (!$('resBody')) {
    el.innerHTML = `<div class="row"><button class="btn sm" id="runDay">${(store.scn.params.days | 0) > 1 ? `Run all ${store.scn.params.days | 0} days now` : 'Run the whole day now'}</button><button class="btn sm" id="repRuns" title="The same layout on several simulated days with different random passengers: shows how sure each figure is">Repeat runs…</button><button class="btn sm" id="csvTabs">Tables (CSV)</button><button class="btn sm" id="htmlRep">HTML report</button><button class="btn sm" id="keepBase">Keep as baseline</button><button class="btn sm" id="cmpFile">Compare with a saved scenario…</button><button class="btn sm" id="expRep">Export run data (JSON)</button><button class="btn sm" id="copySum">Copy summary for Claude</button></div><p class="note" id="baseNote"></p>
    <div class="prog" id="runProg" hidden><i></i></div><p class="note" id="resNote"></p><div id="resBody"></div>`;
    $('runDay').onclick = runDayFast; $('expRep').onclick = exportReport; $('copySum').onclick = copySummary;
    $('repRuns').onclick = () => repeatRunsDialog(); $('csvTabs').onclick = () => { if (!store.sim) return toast('Run first'); exportTablesCsv(store.sim.results()); };
    $('htmlRep').onclick = () => htmlReport(store.baseline); $('keepBase').onclick = keepBaseline; $('cmpFile').onclick = () => pickFile('.json,application/json', (txt, name) => { const j = JSON.parse(txt); if (!j || !Array.isArray(j.counters)) throw new Error('not a scenario file'); delete j.appVersion; htmlReport({ scn: S.normalize(j), label: name }); }, 'text');
    showBaseNote();
  }
  if (!store.sim) return;
  const R = store.sim.results(); const P = store.scn.params;
  $('resNote').textContent = store.sim.finished() ? `Full day ${R.simStart}–${R.simEnd}.` : `Results so far, up to ${S.fmtT(store.sim.t).replace(/:\d\d$/, "")}. Play on, or run the whole day (about a minute with every person).`;
  const st = R.stages, kp = (l, v, s, cls?) => `<div class="kpi ${cls || ''}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const spill = R.queues.filter(q => q.kind !== 'board').reduce((s, q) => s + q.overflowPaxMinutes, 0);
  let worst = null; for (const k in st) { const o = st[k].p95 - st[k].targetMin; if (!worst || o > worst.o) worst = { k, o }; }
  const z = R.zones;
  let html = `<div class="kpis" style="margin-top:8px">
    ${kp('Passengers', R.passengers, `${R.boarded} boarded · ${R.stillInHall} still inside`)}
    ${kp('Missed their flight', R.missedFlight, `${R.rejectedAtGate} sent back at the gate for boarding early`, R.missedFlight > 0 ? 'bad' : 'good')}
    ${kp('Kerb to aircraft', R.journeyMin.mean + ' min', `95% within ${R.journeyMin.p95} min · ${R.airsideDwellMin.mean} min waiting airside`)}
    ${worst ? kp('Worst 95% wait', st[worst.k].p95.toFixed(1) + ' min', `${KIND_NAME[worst.k] || worst.k} · target ${st[worst.k].targetMin} min`, worst.o > 0 ? 'bad' : 'good') : ''}
    ${kp('Queue spill-over', Math.round(spill) + ' passenger-minutes', 'outside full lanes, gates excluded', spill > 30 ? 'bad' : '')}
    ${z.length ? kp('Airside seats', z.map(x => x.peakPax + '/' + x.seats).join(' · '), 'peak people waiting / seats, per area', z.some(x => x.peakPax > x.seats) ? 'bad' : '') : ''}
    ${kp('Inside personal bubble', R.comfort.queueShareBelowBubble + '%', `of queue time, bubble ${P.bubble} m`, R.comfort.queueShareBelowBubble > 10 ? 'bad' : '')}
    ${R.operations ? kp('Breakdowns', R.operations.breakdowns.whileOpen + ' in use', `${R.operations.breakdowns.downMin} machine-min down · ${R.operations.breakdowns.passengersHelped} helped by staff${R.operations.breakdowns.sentToDesk ? ' · ' + R.operations.breakdowns.sentToDesk + ' sent to a desk' : ''}`, R.operations.breakdowns.whileOpen ? 'bad' : '') : ''}
    ${R.operations && R.operations.staffing.length ? kp('Lanes on demand', R.operations.staffing.map(x => x.laneHours + ' h').join(' · '), R.operations.staffing.map(x => `${x.id}: up to ${x.maxOpen} of ${x.units} open`).join(' · ')) : ''}
    ${kp('Well-wishers', R.wellWishers.total, `${R.goodbyes || 0} goodbyes before security · peak ${R.wellWishers.peakInHall} at once`)}
    ${(R.venues || []).length ? kp('Shop and food spend', '€' + R.venues.reduce((a, v) => a + v.spend, 0).toLocaleString(), R.venues.filter(v => v.kind === 'toilet').map(v => `${v.name}: queue up to ${v.queueMaxMin} min`).join(' · ') || 'per day') : ''}
  </div>
  ${problemsSummaryHtml(R)}
  <h3>People by area</h3>
  <div class="fig" id="aFig" style="height:170px"><svg></svg><div class="tip"></div></div><div class="legend" id="aLeg"></div>
  <h3>Waiting per queue <select id="qGrp" style="height:28px;border:1px solid var(--line);border-radius:6px;margin-left:6px;font-size:12.5px"><option value="landside">Check-in</option><option value="checks">APV, security, passport</option><option value="gates">Boarding gates</option></select></h3>
  <div class="fig" id="qFig"><svg></svg><div class="tip"></div></div><div class="legend" id="qLeg"></div>
  <h3>Waits by process (minutes)</h3>
  <div class="scroll"><table><thead><tr><th>Process</th><th class="n">Passengers</th><th class="n">Mean</th><th class="n">95%</th><th class="n">Max</th><th class="n">Target</th><th class="n">Within</th></tr></thead><tbody>
  ${liveKinds().concat('bp').filter(k => st[k]).map(k => `<tr><td>${esc(KIND_NAME[k] || S.KIND_NAMES[k] || k)}</td><td class="n">${st[k].pax}</td><td class="n">${st[k].meanWait.toFixed(1)}</td><td class="n" style="${st[k].p95 > st[k].targetMin ? 'color:var(--bad);font-weight:700' : ''}">${st[k].p95.toFixed(1)}</td><td class="n">${st[k].maxWait.toFixed(1)}</td><td class="n">${st[k].targetMin}</td><td class="n">${st[k].withinTarget}%</td></tr>`).join('') || '<tr><td colspan="7" class="note">No one served yet.</td></tr>'}
  </tbody></table></div><p class="note">From joining a queue to walking up to a free unit. At gates this includes early queuers waiting for boarding to start.</p>
  ${proKpisHtml(R)}
  ${priorityHtml(R)}
  <h3>Boarding by flight</h3>
  <div class="scroll"><table><thead><tr><th>Flight</th><th>Dep.</th><th>Gate</th><th>Model</th><th class="n">Passengers</th><th class="n">Boarded</th><th class="n">Missed</th><th class="n">Sent back</th><th class="n">Boarding</th><th class="n">Done before dep.</th></tr></thead><tbody>
  ${R.flights.map(f => `<tr><td>${esc(f.id)}${f.schengen ? '' : ' <span class="note">non-Sch.</span>'}</td><td>${esc(f.std)}</td><td>${esc(f.gate)}</td><td>${esc(f.model === 'free' ? 'free' : f.model === 'zones' ? 'back-front' : 'groups')}</td><td class="n">${f.pax}</td><td class="n">${f.boarded}</td><td class="n" style="${f.missed ? 'color:var(--bad);font-weight:700' : ''}">${f.missed}</td><td class="n">${f.rejectedAtGate}</td><td class="n">${f.firstScan ? f.firstScan + '–' + f.lastScan : '–'}</td><td class="n">${f.lastScanBeforeStdMin != null ? f.lastScanBeforeStdMin + ' min' : '–'}</td></tr>`).join('')}
  </tbody></table></div>
  ${arrivalsHtml(R, kp)}
  ${(R.personas || []).length ? `<h3>Passengers by kind</h3><div class="scroll"><table><thead><tr><th>Kind</th><th class="n">Passengers</th><th class="n">Shop visits</th><th class="n">Food</th><th class="n">Toilets</th><th class="n">Lounge</th><th class="n">Spend per passenger €</th></tr></thead><tbody>${R.personas.slice().sort((a, b) => b.pax - a.pax).map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.pax}</td><td class="n">${x.shop}</td><td class="n">${x.food}</td><td class="n">${x.toilet}</td><td class="n">${x.lounge}</td><td class="n">${x.spendPerPax.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${(R.venues || []).length ? `<h3>Shops, food, toilets, lounges</h3><div class="scroll"><table><thead><tr><th>Venue</th><th class="n">Visitors</th><th class="n">Peak inside</th><th class="n">Capacity</th><th class="n">Turned away</th><th class="n">Queue max</th><th class="n">Spend €</th></tr></thead><tbody>${R.venues.map(v => `<tr><td>${esc(v.name)}</td><td class="n">${v.visitors}</td><td class="n" style="${v.peakInside >= v.capacity ? 'color:var(--bad);font-weight:700' : ''}">${v.peakInside}</td><td class="n">${v.capacity}</td><td class="n">${v.turnedAway}</td><td class="n">${v.kind === 'toilet' ? (v.ladies ? `L ${v.ladies.queueMaxMin} / G ${v.gents.queueMaxMin} min` : v.queueMaxMin + ' min') : '–'}</td><td class="n">${v.spend ? v.spend.toLocaleString() : '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${(R.exitPaths || []).some(x => x.offered) ? `<h3>Exit paths</h3><div class="scroll"><table><thead><tr><th>Path</th><th class="n">Followed</th><th class="n">Left part-way</th><th class="n">Own way</th><th class="n">Kept to it</th></tr></thead><tbody>${R.exitPaths.filter(x => x.offered).map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.followed}</td><td class="n">${x.leftEarly}</td><td class="n">${x.shortcut}</td><td class="n">${x.followedPct}%</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${(R.connectors || []).length ? `<h3>Stairs, escalators, lifts</h3><div class="scroll"><table><thead><tr><th>Link</th><th class="n">Up</th><th class="n">Down</th><th class="n">Mean wait</th><th class="n">Max wait</th></tr></thead><tbody>${R.connectors.map(c => `<tr><td>${esc(c.name)}</td><td class="n">${c.ridersUp}</td><td class="n">${c.ridersDown}</td><td class="n">${c.meanWaitS} s</td><td class="n">${c.maxWaitS} s</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${z.length ? `<h3>Waiting areas</h3><div class="scroll"><table><thead><tr><th>Area</th><th class="n">Seats</th><th class="n">Peak waiting</th><th class="n">Peak seated</th></tr></thead><tbody>${z.map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.seats}</td><td class="n" style="${x.peakPax > x.seats ? 'color:var(--bad);font-weight:700' : ''}">${x.peakPax}</td><td class="n">${x.peakSeated}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <h3>Queues</h3>
  <div class="scroll"><table><thead><tr><th>Queue</th><th class="n">Fits</th><th class="n">Peak</th><th class="n">Peak spill</th><th class="n">Spill min</th></tr></thead><tbody>
  ${R.queues.map(q => `<tr><td>${esc(q.name || q.id)}</td><td class="n">${q.capacityPax}</td><td class="n" style="${q.maxPax >= q.capacityPax ? 'color:var(--bad);font-weight:700' : ''}">${q.maxPax}</td><td class="n">${q.maxOverflowPax}</td><td class="n">${q.minutesOverflowing}</td></tr>`).join('')}
  </tbody></table></div>
  <h3>By airline</h3>
  <div class="scroll"><table><thead><tr><th>Airline</th><th class="n">Passengers</th><th class="n">Mean queuing</th><th class="n">95% queuing</th><th class="n">Mean kerb to aircraft</th></tr></thead><tbody>
  ${Object.keys(R.airlines).map(k => `<tr><td>${esc((store.sim.airline[k] || {}).name || k)}</td><td class="n">${R.airlines[k].pax}</td><td class="n">${R.airlines[k].meanQueueWait}</td><td class="n">${R.airlines[k].p95QueueWait}</td><td class="n">${R.airlines[k].meanTimeInHall}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="opsres">${opsSection(R, store.scn, { h: 'h3', W: 440, t0: store.sim.t0, t1: store.sim.t1 })}</div>
  <h3>How busy each unit is (% of open time)</h3>
  ${R.resources.map(r => `<div style="display:grid;grid-template-columns:86px minmax(0,1fr) 92px;gap:8px;align-items:center;font-size:12.5px;margin:4px 0"><span>${esc(r.kind === 'counter' ? 'Counter ' + r.name : r.name)}</span><div class="bar"><i style="width:${Math.min(100, r.utilization)}%;background:${r.mode === 'closed' ? 'var(--line)' : r.utilization > 85 ? 'var(--bad)' : 'var(--ink)'}"></i></div><span style="text-align:right;font-variant-numeric:tabular-nums">${r.mode === 'closed' ? 'closed' : r.utilization + '% · ' + r.openHours + ' h'}</span></div>`).join('')}`;
  if (store.kernel) html += store.kernel.resultsSections(R, store.scn).map(sc => `<h3>${esc(sc.title)}</h3><div class="modsec" data-mod="${esc(sc.module)}">${sc.html}</div>`).join('');
  $('resBody').innerHTML = html;
  $('qGrp').value = qGroup; $('qGrp').onchange = e => { qGroup = e.target.value; drawQueueChart(); };
  drawAreaChart(); drawQueueChart();
}
function lineChart(fig, T, series, capFn?) {
  if (!fig) return; const svg = fig.querySelector('svg'), tip = fig.querySelector('.tip');
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (W < 50 || H < 50) return; const pl = 34, pr = 8, pb = 18, pt = 8;
    const mx = Math.max(10, ...series.map(s => Math.max(0, ...s.data))), t0 = store.sim.t0, t1 = Math.max(store.sim.t1, store.sim.t);
    const X = t => pl + (W - pl - pr) * (t - t0) / (t1 - t0), Y = v => pt + (H - pt - pb) * (1 - v / mx);
    let s = ''; const mag = Math.pow(10, Math.floor(Math.log10(mx / 4))), step = Math.max(1, Math.ceil(mx / 4 / mag) * mag);
    for (let v = 0; v <= mx; v += step) s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="${pl - 4}" y="${Y(v) + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity=".6">${v}</text>`;
    for (let t = Math.ceil(t0 / 3600) * 3600; t <= t1; t += 3600 * (W < 420 ? 2 : 1)) s += `<text x="${X(t)}" y="${H - 4}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".6">${S.fmtT(t).replace(/:\d\d$/, "")}</text>`;
    series.forEach(d => { if (!d.data.length) return; let p = ''; d.data.forEach((v, j) => { p += (j ? 'L' : 'M') + X(T[j]).toFixed(1) + ',' + Y(v).toFixed(1); }); s += `<path d="${p}" fill="none" stroke="${d.color}" stroke-width="2" stroke-linejoin="round"/>`; });
    s += `<line class="xh" y1="${pt}" y2="${H - pb}" stroke="currentColor" opacity="0" />`;
    svg.innerHTML = s;
    svg.onmousemove = e => {
      if (!T.length) return; const r = svg.getBoundingClientRect(), x = e.clientX - r.left; const t = t0 + (x - pl) / (W - pl - pr) * (t1 - t0);
      let j = 0, bd = Infinity; T.forEach((tt, k) => { const d = Math.abs(tt - t); if (d < bd) { bd = d; j = k; } });
      const l = svg.querySelector('.xh'); l.setAttribute('x1', X(T[j])); l.setAttribute('x2', X(T[j])); l.setAttribute('opacity', '.4');
      tip.style.display = 'block'; tip.innerHTML = `<b>${S.fmtT(T[j]).replace(/:\d\d$/, "")}</b><br>` + series.map((d, i) => `<span style="display:inline-block;width:8px;height:8px;background:${d.color};border-radius:2px"></span> ${esc(d.name)}: ${d.data[j] || 0}${capFn ? ' / ' + capFn(i) : ''}`).join('<br>');
      tip.style.left = Math.min(r.width - 200, x + 10) + 'px'; tip.style.top = '6px';
    };
    svg.onmouseleave = () => { tip.style.display = 'none'; const l = svg.querySelector('.xh'); l && l.setAttribute('opacity', '0'); };
  };
  draw(); if (fig._ro) fig._ro.disconnect(); fig._ro = new ResizeObserver(draw); fig._ro.observe(svg);
}
function drawAreaChart() {
  const S2 = store.sim.samples, ser = [{ name: 'Landside', color: PAL[0], data: S2.landside }, { name: 'APV, security, passport', color: PAL[1], data: S2.checks }, { name: 'Airside', color: PAL[2], data: S2.airside }, { name: 'Arriving', color: AREA_COL.arrivals, data: S2.arrivals || [] }, { name: 'Well-wishers', color: '#8a939d', data: S2.esc }];
  lineChart($('aFig'), S2.t, ser); $('aLeg').innerHTML = ser.map(d => `<span><i style="background:${d.color}"></i>${esc(d.name)}</span>`).join('');
}
function drawQueueChart() {
  const kinds = QGROUPS[qGroup]; const qs = store.scn.queues.filter(q => kinds.includes(q.kind)).slice(0, 8);
  const ser = qs.map((q, i) => { const s2 = store.sim.samples.queues[q.id]; return { name: q.name || q.id, color: PAL[i], data: s2 ? s2.pax.map((v, j) => v + s2.over[j]) : [] }; });
  const caps = qs.map(q => q.capOverride || (store.ana.caps[q.id] || {}).pax || 0);
  lineChart($('qFig'), store.sim.samples.t, ser, i => caps[i]);
  $('qLeg').innerHTML = ser.map(d => `<span><i style="background:${d.color}"></i>${esc(d.name)}</span>`).join('') + (store.scn.queues.filter(q => kinds.includes(q.kind)).length > 8 ? '<span>first 8 queues shown</span>' : '');
}
// keeps going when the window is in the background (animation frames and timers are paused or slowed there)
export const tickCh = new MessageChannel();
function nextTick(f) { store.tickFn = f; tickCh.port2.postMessage(0); }
export function runDayFast() {
  if (!store.sim) return; store.playing = false; updatePlayBtn();
  const pr = $('runProg'); pr.hidden = false; const bar = pr.firstElementChild;
  const tick = () => {
    const tEnd = store.sim.t1 + 3 * 3600; store.sim.runUntil(Math.min(tEnd, store.sim.t + 3600), 150);
    bar.style.width = Math.min(100, (store.sim.t - store.sim.t0) / (store.sim.t1 - store.sim.t0) * 100) + '%'; hud();
    if (!store.sim.finished() && store.sim.t < tEnd) nextTick(tick); else { pr.hidden = true; updateHeat(); renderResults(true); toast((store.scn.params.days | 0) > 1 ? 'All days simulated' : 'Whole day simulated'); if (store.sim.finished()) { const R = store.sim.results(); if (store.kernel) store.kernel.enrichResults(R, store.scn); keepRun(R); showProblems(R); } }
  };
  tick();
}
