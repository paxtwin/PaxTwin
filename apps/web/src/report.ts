// Stand-alone HTML report of a simulated day: KPIs, findings, charts, tables, optional comparison with a baseline.
// Self-contained (inline CSS and SVG, images as data URLs) so it can be emailed, opened anywhere or printed to PDF.

const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => v == null || !isFinite(v) ? '–' : (+v).toFixed(d).replace(/\.0+$/, '');
const sum = a => a.reduce((s, v) => s + (+v || 0), 0);
const C = { dep: '#2563c9', arr: '#b5179e', ok: '#18794e', warn: '#b45309', bad: '#c62828', grid: '#e3e6ea', ink: '#1b2330', mute: '#5b6672', series: ['#2563c9', '#e8731a', '#1a9e77', '#b5179e', '#7c5cd6', '#8a939d'] };
const KIND = { manual: 'Manual check-in', bp: 'Boarding pass at counter', sbd: 'Self bag drop', kiosk: 'Bag tag kiosk', apv: 'APV gates', security: 'Security', egate: 'E-gates', 'passport-eu': 'Passport, EU booths', passport: 'Passport, all booths', board: 'Boarding', oneway: 'One-way gate', customs: 'Customs check', claim: 'Waiting at the belt' };
const kname = k => k.startsWith('arr-') ? 'Arrivals: ' + (KIND[k.slice(4)] || k.slice(4)) : KIND[k] || k;
const unitGroup = r => r.kind === 'counter' ? (r.mode === 'sbd' ? 'Self bag drop' : r.mode === 'closed' ? 'Closed counters' : 'Check-in counters') : r.kind === 'kiosk' ? 'Bag tag kiosks' : KIND[r.mode === 'gate' ? 'board' : r.mode] || r.mode;

// ---------------------------------------------------------------- the numbers that matter, in one place
function kpis(R, scn) {
  const dep = Object.keys(R.stages).filter(k => !k.startsWith('arr-') && k !== 'board');
  let worst = null; for (const k of dep) { const o = R.stages[k].p95 - R.stages[k].targetMin; if (!worst || o > worst.o) worst = { k, o, p95: R.stages[k].p95, t: R.stages[k].targetMin }; }
  const st = k => R.stages[k] ? R.stages[k].p95 : null, A = R.arrivals || {};
  return [
    { id: 'depFlights', l: 'Departing flights', v: R.flights.length, d: 0 },
    { id: 'arrFlights', l: 'Arriving flights', v: (A.flights || []).length, d: 0 },
    { id: 'depPax', l: 'Departing passengers', v: R.passengers, d: 0 },
    { id: 'arrPax', l: 'Arriving passengers', v: A.passengers || 0, d: 0 },
    { id: 'missed', l: 'Missed their flight', v: R.missedFlight, d: 0, better: 'lower', u: 'pax' },
    { id: 'journey', l: 'Kerb to aircraft, mean', v: R.journeyMin.mean, better: 'lower', u: 'min' },
    { id: 'worst', l: 'Worst departure check, 95% wait', v: worst ? worst.p95 : null, better: 'lower', u: 'min', s: worst ? `${kname(worst.k)} · target ${worst.t} min` : '' },
    { id: 'ci', l: 'Check-in, 95% wait', v: st('manual'), better: 'lower', u: 'min' },
    { id: 'sec', l: 'Security, 95% wait', v: st('security'), better: 'lower', u: 'min' },
    { id: 'spill', l: 'Spill-over outside lanes', v: sum(R.queues.filter(q => q.kind !== 'board').map(q => q.overflowPaxMinutes)), d: 0, better: 'lower', u: 'pax·min' },
    { id: 'staff', l: 'Staffed counter hours', v: R.staffedCounterHours, better: 'lower', u: 'h' },
    { id: 'bubble', l: 'Queue time inside personal bubble', v: R.comfort.queueShareBelowBubble, better: 'lower', u: '%' },
    { id: 'd2e', l: 'Arrivals: door to exit, mean', v: A.doorToExitMin ? A.doorToExitMin.mean : null, better: 'lower', u: 'min' },
    { id: 'belt', l: 'Arrivals: waiting at the belt, 95%', v: A.waitForBagsMin ? A.waitForBagsMin.p95 : null, better: 'lower', u: 'min' },
    { id: 'arrPass', l: 'Arrivals: passport, 95% wait', v: st('arr-passport'), better: 'lower', u: 'min' },
    { id: 'spend', l: 'Shop and food spend', v: sum((R.venues || []).map(v => v.spend)), d: 0, better: 'higher', u: '€' },
    { id: 'peak', l: 'Peak people in the building', v: R.peakInHall, d: 0, better: null }
  ];
}

// ---------------------------------------------------------------- what to look at: rules over the results
function findings(R) {
  const out = [], P = (level, title, text) => out.push({ level, title, text });
  for (const k in R.stages) { const s = R.stages[k]; if (k === 'board') continue; if (s.p95 > s.targetMin) P(s.p95 > s.targetMin * 1.5 ? 'bad' : 'warn', `${kname(k)}: 95% wait ${fmt(s.p95)} min, target ${s.targetMin} min`, `${s.withinTarget}% of ${s.pax} passengers within target. Look at the busiest units below: more of them open at the peak, faster processing, or a shared queue.`); }
  const groups = {}; for (const r of R.resources) { if (!(r.openHours > 0.25)) continue; const g = unitGroup(r); (groups[g] || (groups[g] = [])).push(r); }
  for (const g in groups) {
    const hot = groups[g].filter(r => r.utilization >= 85), cold = groups[g].filter(r => r.utilization < 25 && r.openHours >= 1);
    if (hot.length) P('warn', `${g}: ${hot.length} of ${groups[g].length} busy over 85% of their open time`, `${hot.slice(0, 6).map(r => `${r.name} ${fmt(r.utilization, 0)}%`).join(', ')}. Little slack: any disruption grows the queue quickly.`);
    if (cold.length) P('info', `${g}: ${cold.length} of ${groups[g].length} busy under 25% of their open time`, `${cold.slice(0, 6).map(r => `${r.name} ${fmt(r.utilization, 0)}%`).join(', ')}. Candidates to close at quiet times or to reassign.`);
  }
  for (const q of R.queues) if (q.kind !== 'board' && q.overflowPaxMinutes > 30) P(q.overflowPaxMinutes > 300 ? 'bad' : 'warn', `Queue ${q.name || q.id} spills outside its lanes`, `${q.minutesOverflowing} minutes with people outside the belts, up to ${q.maxOverflowPax} at once (fits ${q.capacityPax}). Longer lanes, or more units feeding from it.`);
  if (R.missedFlight > 0) P(R.missedFlight / Math.max(1, R.passengers) > 0.01 ? 'bad' : 'warn', `${R.missedFlight} passengers missed their flight`, 'Check the boarding table: late call reaction, queues before security, or long walks to the gate.');
  const A = R.arrivals; if (A && A.carousels) for (const c of A.carousels) if (c.p95WaitForBagsMin > 15) P('warn', `${c.name}: passengers wait up to ${c.p95WaitForBagsMin} min for bags (95%)`, `${c.flights} flights, ${c.bags} bags, up to ${c.mostFlightsAtOnce} flights at once. Faster unloading or another belt.`);
  for (const v of R.venues || []) { if (v.kind === 'toilet' && v.queueMaxMin > 5) P('warn', `${v.name}: queue up to ${v.queueMaxMin} min`, `Peak ${v.peakInside} of ${v.capacity} places in use.`); if (v.turnedAway > 0 && v.kind !== 'toilet') P('info', `${v.name} turned away ${v.turnedAway} people when full`, 'Lost visits: more space or a second outlet.'); }
  for (const z of R.zones || []) if (z.seats && z.peakPax > z.seats) P('info', `${z.name}: ${z.peakPax} people waiting at the peak, ${z.seats} seats`, 'Some wait standing at peak times.');
  const O = R.operations; if (O) {
    if (O.deskShortfall.length) P('bad', `Not enough check-in desks for ${O.deskShortfall.length} flight${O.deskShortfall.length > 1 ? 's' : ''}`, O.deskShortfall.map(x => `${x.flight}: ${x.got} of ${x.want}`).join(', ') + '. Add desks to the pool or fewer desks per flight.');
    const B = O.breakdowns; if (B.whileOpen) P(B.downMin > 120 ? 'warn' : 'info', `${B.whileOpen} equipment breakdowns while in use, ${B.downMin} machine-minutes down`, (B.byUnit.slice(0, 4).map(u => `${u.name} ${u.count}× ${u.downMin} min`).join(', ')) + `. ${B.passengersHelped} passengers finished by staff${B.sentToDesk ? `, ${B.sentToDesk} sent to a staffed desk` : ''}.`);
    for (const st of O.staffing) if (st.maxOpen >= st.units && st.units > 1) P('warn', `On-demand lanes (${st.id}) all open at the peak`, `All ${st.units} lanes were needed at some point; there is no spare lane to open.`);
  }
  if (!out.length) P('ok', 'Every check is within its target', 'No unit is overloaded and no queue spills outside its lanes.');
  const rank = { bad: 0, warn: 1, info: 2, ok: 3 }; return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

// ---------------------------------------------------------------- small SVG charts (one axis, thin marks, direct labels where few)
function axisY(W, H, pl, pt, pb, mx, unit) {
  let s = '', step = niceStep(mx / 4);
  for (let v = 0; v <= mx + 1e-9; v += step) { const y = pt + (H - pt - pb) * (1 - v / mx); s += `<line x1="${pl}" x2="${W - 8}" y1="${y}" y2="${y}" stroke="${C.grid}"/><text x="${pl - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="${C.mute}">${fmt(v, step < 1 ? 1 : 0)}</text>`; }
  if (unit) s += `<text x="${pl}" y="${pt - 8}" font-size="11" fill="${C.mute}">${esc(unit)}</text>`;
  return s;
}
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(x, 1e-9)))), m = x / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
const hhmm = sec => { const m = Math.round(sec / 60), h = Math.floor(m / 60) % 24; return String(h).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
function lineChart(t, series, unit) {
  const W = 920, H = 260, pl = 44, pt = 24, pb = 26; if (!t || t.length < 2) return '';
  const mx = Math.max(1, ...series.flatMap(s => s.data)) * 1.08, x = i => pl + (W - pl - 10) * i / (t.length - 1), y = v => pt + (H - pt - pb) * (1 - v / mx);
  let s = axisY(W, H, pl, pt, pb, mx, unit);
  for (let h = Math.ceil(t[0] / 3600) * 3600; h <= t[t.length - 1]; h += 3600) { const i = (h - t[0]) / (t[t.length - 1] - t[0]) * (t.length - 1); s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="${C.mute}">${hhmm(h)}</text>`; }
  for (const se of series) s += `<polyline fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" points="${se.data.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')}"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))} over the day">${s}</svg>` + legend(series);
}
function legend(series) { return `<div class="leg">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`; }
function groupedBars(cats, series, unit) {
  const W = 920, H = 240, pl = 44, pt = 24, pb = 26, n = cats.length, gw = (W - pl - 10) / Math.max(1, n), bw = Math.max(2, (gw - 6) / series.length - 2);
  const mx = Math.max(1, ...series.flatMap(s => s.data)) * 1.1; let s = axisY(W, H, pl, pt, pb, mx, unit);
  cats.forEach((c, i) => { series.forEach((se, j) => { const v = se.data[i] || 0, h = (H - pt - pb) * v / mx, x = pl + i * gw + 3 + j * (bw + 2); if (v > 0) s += `<rect x="${x.toFixed(1)}" y="${(H - pb - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${se.color}"><title>${esc(c)} · ${esc(se.name)}: ${v}</title></rect>`; }); if (n <= 24) s += `<text x="${pl + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${C.mute}">${esc(c)}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(' and '))} by hour">${s}</svg>` + legend(series);
}
function hBars(rows, unit, opts: any = {}) { // rows: {label, value, base?, target?, color}
  if (!rows.length) return ''; const W = 920, rh = 22, pl = 230, H = rows.length * rh + 30, mx = Math.max(1, ...rows.map(r => Math.max(r.value || 0, r.base || 0, r.target || 0))) * 1.12, x = v => pl + (W - pl - 70) * v / mx;
  let s = `<text x="${pl}" y="12" font-size="11" fill="${C.mute}">${esc(unit)}</text>`;
  rows.forEach((r, i) => {
    const y = 20 + i * rh; s += `<text x="${pl - 8}" y="${y + 13}" text-anchor="end" font-size="12" fill="${C.ink}">${esc(r.label)}</text>`;
    if (r.base != null) s += `<rect x="${pl}" y="${y + 2}" width="${Math.max(0, x(r.base) - pl).toFixed(1)}" height="${rh - 8}" rx="2" fill="#c9ced4"><title>Baseline ${fmt(r.base)}</title></rect>`;
    s += `<rect x="${pl}" y="${y + (r.base != null ? 6 : 3)}" width="${Math.max(0, x(r.value || 0) - pl).toFixed(1)}" height="${r.base != null ? rh - 12 : rh - 8}" rx="2" fill="${r.color || C.dep}"/>`;
    if (r.target != null) s += `<line x1="${x(r.target)}" x2="${x(r.target)}" y1="${y}" y2="${y + rh - 2}" stroke="${C.ink}" stroke-width="2"/>`;
    s += `<text x="${x(Math.max(r.value || 0, r.base || 0)) + 6}" y="${y + 13}" font-size="11" fill="${C.ink}">${fmt(r.value)}${opts.suffix || ''}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(unit)}">${s}</svg>`;
}
const utilColor = u => u >= 85 ? C.bad : u >= 60 ? C.warn : u < 25 ? '#8aa4c8' : C.dep;

// ---------------------------------------------------------------- tables
function table(head, rows, num) { return `<div class="tw"><table><thead><tr>${head.map((h, i) => `<th${num && num[i] ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${num && num[i] ? ' class="n"' : ''}>${c && c.html != null ? c.html : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; }

// ---------------------------------------------------------------- operations: desks and gates over the day, lanes opened on demand, breakdowns
function gantt(rows, t0, t1, colorOf, title, W = 920) {
  const rh = 17, pl = W < 600 ? 92 : 110, pt = 20, H = pt + rows.length * rh + 24, x = t => pl + (W - pl - 10) * (t - t0) / Math.max(1, t1 - t0);
  let s = '';
  const hs = W < 600 ? 7200 : 3600;
  for (let h = Math.ceil(t0 / 3600) * 3600; h <= t1; h += 3600) s += `<line x1="${x(h)}" x2="${x(h)}" y1="${pt - 4}" y2="${H - 22}" stroke="${C.grid}"/>` + (h % hs === 0 || hs === 3600 ? `<text x="${x(h)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${C.mute}">${hhmm(h)}</text>` : '');
  rows.forEach((r, i) => {
    const y = pt + i * rh; s += `<text x="${pl - 8}" y="${y + rh / 2 + 4}" text-anchor="end" font-size="11" fill="${C.ink}">${esc(r.label)}</text>`;
    for (const b of r.bars) {
      const xa = x(Math.max(t0, b.t0)), xb = x(Math.min(t1, b.t1)), w = Math.max(2, xb - xa);
      s += `<rect x="${xa.toFixed(1)}" y="${y + 2}" width="${w.toFixed(1)}" height="${rh - 4}" rx="3" fill="${b.color || colorOf(b)}"><title>${esc(r.label)}: ${esc(b.tip || b.label || '')}</title></rect>`;
      if (w > 34 && b.label) s += `<text x="${(xa + 4).toFixed(1)}" y="${y + rh / 2 + 4}" font-size="10" font-weight="600" fill="#fff">${esc(b.label)}</text>`;
    }
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title || 'Timeline')}">${s}</svg>`;
}
function stepChart(series, t0, t1, unit, W = 920) {
  const H = W < 600 ? 160 : 200, pl = 44, pt = 24, pb = 26; const mx = Math.max(1, ...series.flatMap(s => s.steps.map(p => p.open))) + 0.5;
  const x = t => pl + (W - pl - 10) * (t - t0) / Math.max(1, t1 - t0), y = v => pt + (H - pt - pb) * (1 - v / mx);
  let s = axisY(W, H, pl, pt, pb, mx, unit);
  for (let h = Math.ceil(t0 / 3600) * 3600; h <= t1; h += W < 600 ? 7200 : 3600) s += `<text x="${x(h)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="${C.mute}">${hhmm(h)}</text>`;
  for (const se of series) { let d = '', prev = null; for (const p of se.steps) { const xx = x(p.t).toFixed(1); d += prev == null ? `M${xx},${y(p.open).toFixed(1)}` : `H${xx}V${y(p.open).toFixed(1)}`; prev = p.open; } if (prev != null) d += `H${x(t1).toFixed(1)}`; s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="2"/>`; }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Lanes open over the day">${s}</svg>` + (series.length > 1 ? legend(series) : '');
}
export function opsSection(R, scn, opts: any = {}) {
  const O = R.operations; if (!O) return '';
  const al = {}; (scn.airlines || []).forEach(a => { al[a.code] = a.color; }); const fl = {}; (scn.flights || []).forEach(f => { fl[f.id] = f; });
  const colF = b => al[(fl[b.flight] || {}).airline] || C.dep;
  const all = O.deskAllocation.flatMap(d => d.slots).concat(O.gateAllocation.flatMap(g => g.slots)).concat(O.breakdowns.events.map(e => ({ t0: e.t0, t1: e.t1 }))).concat(O.staffing.flatMap(s => s.steps.map(p => ({ t0: p.t, t1: p.t }))));
  if (!all.length) return '';
  const t0 = opts.t0 != null ? opts.t0 : Math.min(...all.map(b => b.t0)) - 900, t1 = opts.t1 != null ? opts.t1 : Math.max(...all.map(b => b.t1)) + 900;
  const H = opts.h || 'h2';
  let out = '';
  const rows = O.deskAllocation.map(d => ({ label: 'Desk ' + d.name, bars: d.slots.map(b => ({ t0: b.t0, t1: b.t1, flight: b.flight, label: b.flight, tip: `${b.flight} ${b.from}–${b.to}` })) }))
    .concat(O.gateAllocation.filter(g => g.slots.length).map(g => ({ label: g.name, bars: g.slots.map(b => ({ t0: b.t0, t1: b.t1, flight: b.flight, label: b.flight, tip: `${b.flight} boarding ${b.from}–${b.to}` })) })));
  if (rows.length) out += `<${H}>Desks and gates by flight</${H}><p class="note">Check-in desks given to each flight (airlines set to “given to each flight”) and gates, coloured by airline. Hover a bar for times.</p><div class="card">${gantt(rows, t0, t1, colF, 'Desk and gate allocation', opts.W)}</div>`;
  if (O.deskShortfall.length) out += `<p class="note" style="color:${C.bad}">Not enough free desks for: ${O.deskShortfall.map(x => `${esc(x.flight)} (${x.got} of ${x.want})`).join(', ')}.</p>`;
  if (O.staffing.length) {
    const nm = { security: 'Security', apv: 'APV', passport: 'Passport', 'passport-eu': 'Passport EU', egate: 'E-gates', oneway: 'One-way gates' };
    const ser = O.staffing.map((st, i) => ({ name: (nm[st.kind] || st.kind) + ' (' + st.id + ')', color: C.series[i % C.series.length], steps: st.steps }));
    out += `<${H}>Lanes opened on demand</${H}><p class="note">How many lanes a supervisor had open through the day, opening one when the expected wait passed 70% of the target and closing one after a quiet spell.</p><div class="card">${stepChart(ser, t0, t1, 'lanes open', opts.W)}</div>
    ${table(['Queue', 'Lanes', 'Most open', 'Changes', 'Lane hours'], O.staffing.map(st => [(nm[st.kind] || st.kind) + ' · ' + st.id, st.units, st.maxOpen, st.changes, fmt(st.laneHours)]), [0, 1, 1, 1, 1])}`;
  }
  const B = O.breakdowns;
  out += `<${H}>Equipment breakdowns</${H}>`;
  if (!B.count) out += `<p class="note">No breakdowns in this run${scn.params && scn.params.breakdowns === false ? ' (switched off in Operations)' : ''}.</p>`;
  else {
    const units = B.byUnit; const ev = B.events;
    const brows = units.map(u => ({ label: u.name, bars: ev.filter(e => e.unit === u.name).map(e => ({ t0: e.t0, t1: e.t1, color: e.open ? C.bad : '#c9ced6', label: e.min + "'", tip: `${e.from}–${e.to}, ${e.min} min${e.open ? '' : ' (while closed)'}` })) }));
    out += `<p class="note">${B.count} breakdowns, ${B.whileOpen} while in use, ${B.downMin} machine-minutes out of order. ${B.passengersHelped} passengers were caught mid-transaction and finished by staff${B.sentToDesk ? `; ${B.sentToDesk} were sent from a dead bag drop bank to a staffed desk` : ''}. Red: broke while open; grey: while closed.</p><div class="card">${gantt(brows, t0, t1, () => C.bad, 'Breakdowns', opts.W)}</div>
    ${table(['Unit', 'Kind', 'Breakdowns', 'Minutes down'], units.map(u => [u.name, u.kind, u.count, u.downMin]), [0, 0, 1, 1])}`;
  }
  return out;
}

export function buildReport({ scn, R, base, images, version, generated, extra }) {
  const K = kpis(R, scn), KB = base ? kpis(base.R, base.scn) : null, F = findings(R);
  const tile = (k, i) => {
    const b = KB ? KB[i] : null; let delta = '';
    if (b && b.v != null && k.v != null) { const dv = k.v - b.v, good = k.better === 'lower' ? dv < 0 : k.better === 'higher' ? dv > 0 : null; delta = Math.abs(dv) < 1e-9 ? '<span class="d">same as baseline</span>' : `<span class="d ${good === null ? '' : good ? 'g' : 'b'}">${dv > 0 ? '▲ +' : '▼ −'}${fmt(Math.abs(dv), k.d)} (baseline ${fmt(b.v, k.d)})</span>`; }
    return `<div class="k"><div class="kl">${esc(k.l)}</div><div class="kv">${fmt(k.v, k.d)}<small>${esc(k.u && k.u !== 'pax' ? ' ' + k.u : '')}</small></div>${k.s ? `<div class="ks">${esc(k.s)}</div>` : ''}${delta}</div>`;
  };
  // flights per hour
  const hrs = []; const h0 = Math.floor(Math.min(...R.flights.map(f => +f.std.slice(0, 2)), ...((R.arrivals || {}).flights || []).map(f => +f.sta.slice(0, 2)), 24)), h1 = Math.max(...R.flights.map(f => +f.std.slice(0, 2)), ...((R.arrivals || {}).flights || []).map(f => +f.sta.slice(0, 2)), 0);
  for (let h = h0; h <= h1; h++) hrs.push(h);
  const perH = (arr, key) => hrs.map(h => arr.filter(f => +String(f[key]).slice(0, 2) === h).length);
  const paxH = (arr, key) => hrs.map(h => sum(arr.filter(f => +String(f[key]).slice(0, 2) === h).map(f => f.pax)));
  const AF = (R.arrivals || {}).flights || [];
  const S = R.series || {};
  const depStages = Object.keys(R.stages).filter(k => !k.startsWith('arr-') && k !== 'board'), arrStages = Object.keys(R.stages).filter(k => k.startsWith('arr-'));
  const waitRows = depStages.concat(arrStages).map(k => ({ label: kname(k), value: R.stages[k].p95, target: R.stages[k].targetMin, base: base && base.R.stages[k] ? base.R.stages[k].p95 : undefined, color: R.stages[k].p95 > R.stages[k].targetMin ? C.bad : C.ok }));
  const units = R.resources.filter(r => r.openHours > 0).slice().sort((a, b) => unitGroup(a).localeCompare(unitGroup(b)) || String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
  const topQ = R.queues.filter(q => q.kind !== 'board').slice().sort((a, b) => b.maxPax - a.maxPax).slice(0, 6);
  const lv = scn.levels || [];
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(scn.name)} · simulation report</title>
<style>
:root{--ink:${C.ink};--mute:${C.mute};--line:#e3e6ea;--bg:#fff;--soft:#f5f6f8}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--soft)}
main{max-width:1000px;margin:0 auto;padding:28px 22px 60px}header{margin-bottom:18px}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:34px 0 10px;padding-top:6px;border-top:1px solid var(--line)}h3{font-size:14px;margin:18px 0 6px}
.sub{color:var(--mute)}.card{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:10px 0}
.ks2{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:10px}.k{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 12px}.kl{font-size:12px;color:var(--mute)}.kv{font-size:24px;font-weight:700;font-variant-numeric:tabular-nums}.kv small{font-size:13px;font-weight:500;color:var(--mute)}.ks{font-size:12px;color:var(--mute)}
.d{display:block;font-size:12px;color:var(--mute)}.d.g{color:${C.ok}}.d.b{color:${C.bad}}
.f{border-left:4px solid #8a939d;background:var(--bg);border-radius:8px;padding:8px 12px;margin:8px 0}.f.bad{border-color:${C.bad}}.f.warn{border-color:${C.warn}}.f.ok{border-color:${C.ok}}.f b{display:block}.f .t{color:var(--mute);font-size:13px}
.tag{display:inline-block;font-size:11px;font-weight:700;border-radius:6px;padding:1px 6px;margin-right:6px;color:#fff;background:#8a939d}.tag.bad{background:${C.bad}}.tag.warn{background:${C.warn}}.tag.ok{background:${C.ok}}
svg{width:100%;height:auto;display:block}.leg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--mute);margin-top:4px}.leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.tw{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:12.5px;background:var(--bg)}th,td{padding:5px 8px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}th{font-weight:600;color:var(--mute);background:var(--soft)}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.img{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:8px;margin:10px 0}.img img{width:100%;border-radius:8px;display:block}.note{font-size:12px;color:var(--mute)}
@media print{body{background:#fff}main{padding:0}h2{break-after:avoid}.card,.k,.f,.img,svg,table{break-inside:avoid}}
</style></head><body><main>
<header><h1>${esc(scn.name)}</h1><div class="sub">Simulated day ${esc(R.simStart.slice(0, 5))}–${esc(R.simEnd.slice(0, 5))} · ${R.flights.length} departures, ${AF.length} arrivals · generated ${esc(generated)} · Terminal flow simulator ${esc(version)}${base ? ` · compared with <b>${esc(base.scn.name)}</b>${base.label ? ' (' + esc(base.label) + ')' : ''}` : ''}</div></header>

<h2>Key figures</h2>
<div class="ks2">${K.map(tile).join('')}</div>
${base ? '<p class="note">▲▼ show the change against the baseline; green is better, red is worse.</p>' : ''}

<h2>What to look at</h2>
${F.map(f => `<div class="f ${f.level}"><b><span class="tag ${f.level}">${{ bad: 'Act', warn: 'Watch', info: 'Note', ok: 'Fine' }[f.level]}</span>${esc(f.title)}</b><div class="t">${esc(f.text)}</div></div>`).join('')}

${(extra || []).filter(x => x.top).map(sc => `<h2>${esc(sc.title)}</h2>${sc.html}`).join('')}
<h2>Traffic</h2>
<div class="card"><h3>Flights per hour</h3>${groupedBars(hrs.map(h => String(h).padStart(2, '0')), [{ name: 'Departures', color: C.dep, data: perH(R.flights, 'std') }, { name: 'Arrivals', color: C.arr, data: perH(AF, 'sta') }], 'flights')}</div>
<div class="card"><h3>Passengers per hour (by departure / arrival time)</h3>${groupedBars(hrs.map(h => String(h).padStart(2, '0')), [{ name: 'Departing', color: C.dep, data: paxH(R.flights, 'std') }, { name: 'Arriving', color: C.arr, data: paxH(AF, 'sta') }], 'passengers')}</div>
${S.t ? `<div class="card"><h3>People in the building over the day</h3>${lineChart(S.t, [{ name: 'Landside (check-in hall)', color: C.series[0], data: S.landside }, { name: 'At APV, security, passport', color: C.series[1], data: S.checks }, { name: 'Airside, waiting to board', color: C.series[2], data: S.airside }, { name: 'Arriving passengers', color: C.series[3], data: S.arrivals || [] }, { name: 'Well-wishers and welcomers', color: C.series[5], data: (S.wellWishers || []).map((v, i) => v + ((S.welcomers || [])[i] || 0)) }], 'people')}</div>` : ''}

<h2>Waiting times</h2>
<div class="card"><h3>95% of passengers wait no longer than…</h3>${hBars(waitRows, 'minutes · black line = target' + (base ? ' · grey = baseline' : ''), { suffix: ' min' })}</div>
${table(['Process', 'Passengers', 'Mean', 'Median', '95%', 'Max', 'Target', 'Within target'].concat(base ? ['Baseline 95%'] : []), depStages.concat(arrStages).map(k => { const s = R.stages[k]; return [kname(k), s.pax, fmt(s.meanWait), fmt(s.p50), { html: `<b style="color:${s.p95 > s.targetMin ? C.bad : 'inherit'}">${fmt(s.p95)}</b>` }, fmt(s.maxWait), s.targetMin, s.withinTarget + '%'].concat(base ? [base.R.stages[k] ? fmt(base.R.stages[k].p95) : '–'] : []); }), [0, 1, 1, 1, 1, 1, 1, 1, 1])}
${S.queues && topQ.length ? `<div class="card"><h3>People in the busiest queues</h3>${lineChart(S.t, topQ.map((q, i) => ({ name: q.name || q.id, color: C.series[i % C.series.length], data: (S.queues[q.id] || { pax: [] }).pax.map((v, j) => v + ((S.queues[q.id] || { over: [] }).over[j] || 0)) })), 'people in lanes and spilling over')}</div>` : ''}

<h2>Utilisation of units</h2>
<p class="note">Share of open time a unit was busy with a passenger. Over 85% leaves no slack; under 25% suggests it could close at quiet times.</p>
<div class="card">${hBars(units.map(r => ({ label: `${unitGroup(r)} · ${r.name}`, value: r.utilization, color: utilColor(r.utilization) })), '% of open time busy', { suffix: '%' })}<div class="leg"><span><i style="background:${C.bad}"></i>85% or more</span><span><i style="background:${C.warn}"></i>60–85%</span><span><i style="background:${C.dep}"></i>25–60%</span><span><i style="background:#8aa4c8"></i>under 25%</span></div></div>
${table(['Unit', 'Kind', 'Positions', 'Open (h)', 'Busy', 'Parties', 'Passengers'], units.map(r => [r.name, unitGroup(r), r.positions, fmt(r.openHours), fmt(r.utilization, 0) + '%', r.parties, r.pax]), [0, 0, 1, 1, 1, 1, 1])}

${opsSection(R, scn)}

<h2>Queues</h2>
${table(['Queue', 'Feeds', 'Size', 'Fits (pax)', 'Peak (pax)', 'Peak spill-over', 'Spill-over pax·min', 'Minutes spilling'].concat(base ? ['Baseline peak'] : []), R.queues.map(q => { const o = (scn.queues || []).find(x => x.id === q.id) || {}, b = base ? base.R.queues.find(x => x.id === q.id) : null; return [q.name || q.id, KIND[q.kind] || q.kind, o.path ? `drawn, ${fmt(q.pathLength)} m` : `${q.lanes} × ${q.laneLength} m`, q.capacityPax, { html: `<b style="color:${q.maxPax >= q.capacityPax ? C.bad : 'inherit'}">${q.maxPax}</b>` }, q.maxOverflowPax, fmt(q.overflowPaxMinutes, 0), q.minutesOverflowing].concat(base ? [b ? b.maxPax : '–'] : []); }), [0, 0, 0, 1, 1, 1, 1, 1, 1])}

<h2>Departures</h2>
${table(['Flight', 'Dep.', 'Aircraft', 'Gate', 'Schengen', 'Boarding', 'Pax', 'Boarded', 'Missed', 'Boarding took (min)', 'Done before dep. (min)'], R.flights.map(f => [f.id, f.std, f.acType, f.gate, f.schengen ? 'yes' : 'no', f.model, f.pax, f.boarded, f.missed, fmt(f.boardingMin), fmt(f.lastScanBeforeStdMin)]), [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1])}

${AF.length ? `<h2>Arrivals</h2>
${table(['Flight', 'Arr.', 'Schengen', 'Door', 'Belt', 'Pax', 'Bags', 'First–last bag', 'First–last out', 'Door to exit (min)', 'At the belt (min)'], AF.map(f => [f.id, f.sta, f.schengen ? 'yes' : 'no', f.door, f.carousel, f.pax, f.bags, `${f.firstBag}–${f.lastBag}`, `${f.firstOut}–${f.lastOut}`, fmt(f.meanDoorToExitMin), fmt(f.meanWaitForBagsMin)]), [0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1])}
<h3>Baggage belts</h3>
${table(['Belt', 'Flights', 'Bags', 'Most flights at once', 'Peak people', 'Mean wait', '95% wait'], R.arrivals.carousels.map(c => [c.name, c.flights, c.bags, c.mostFlightsAtOnce, c.peakPeople, fmt(c.meanWaitForBagsMin), fmt(c.p95WaitForBagsMin)]), [0, 1, 1, 1, 1, 1, 1])}
${R.arrivals.welcomers ? `<p class="note">${R.arrivals.welcomers.total} welcomers came to meet ${R.arrivals.welcomers.metPassengers} passengers; up to ${R.arrivals.welcomers.peakWaiting} waited at once, for ${fmt(R.arrivals.welcomers.meanWaitMin)} min on average.</p>` : ''}` : ''}

${(R.venues || []).length ? `<h2>Shops, food, toilets and lounges</h2>
${table(['Venue', 'Kind', 'Visitors', 'Peak inside', 'Capacity', 'Turned away', 'Toilet queue max (min)', 'Spend €'], R.venues.map(v => [v.name, v.kind, v.visitors, v.peakInside, v.capacity, v.turnedAway, fmt(v.queueMaxMin), Math.round(v.spend).toLocaleString('en')]), [0, 0, 1, 1, 1, 1, 1, 1])}
${(R.personas || []).length ? `<h3>Passengers by kind</h3>${table(['Kind', 'Passengers', 'Shop visits', 'Food', 'Toilets', 'Lounge', 'Spend per passenger €'], R.personas.slice().sort((a, b) => b.pax - a.pax).map(x => [x.name, x.pax, x.shop, x.food, x.toilet, x.lounge, fmt(x.spendPerPax, 2)]), [0, 1, 1, 1, 1, 1, 1])}` : ''}` : ''}

${(R.exitPaths || []).some(x => x.offered) ? `<h2>Exit paths</h2><p class="note">Preferred routes after desks and kiosks: how many kept to them, left them part-way, or took their own way.</p><table><thead><tr><th>Path</th><th class="n">Followed</th><th class="n">Left part-way</th><th class="n">Own way</th><th class="n">Kept to it</th></tr></thead><tbody>${R.exitPaths.filter(x => x.offered).map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.followed}</td><td class="n">${x.leftEarly}</td><td class="n">${x.shortcut}</td><td class="n">${x.followedPct}%</td></tr>`).join('')}</tbody></table>` : ''}
${(R.zones || []).length || (R.connectors || []).length ? `<h2>Waiting areas and vertical links</h2>
${(R.zones || []).length ? table(['Area', 'Seats', 'Peak people', 'Peak seated'], R.zones.map(z => [z.name, z.seats, z.peakPax, z.peakSeated]), [0, 1, 1, 1]) : ''}
${(R.connectors || []).length ? table(['Link', 'Kind', 'Up', 'Down', 'Mean wait (s)', 'Max wait (s)'], R.connectors.map(c => [c.name, c.kind, c.ridersUp, c.ridersDown, fmt(c.meanWaitS), fmt(c.maxWaitS)]), [0, 0, 1, 1, 1, 1]) : ''}` : ''}

${(images || []).length ? `<h2>Layout and footfall</h2><p class="note">Plan of each floor; the warm overlay shows where people spent most time over the day.</p>${images.map(im => `<div class="img"><h3>${esc(im.title)}</h3><img src="${im.src}" alt="${esc(im.title)}"></div>`).join('')}` : ''}

${(extra || []).filter(x => !x.top).map(sc => `<h2>${esc(sc.title)}</h2>${sc.html}`).join('')}
<h2>Assumptions</h2>
<div class="card note">Seed ${esc(scn.params.seed)} · time step ${esc(scn.params.dt)} s · demand ${Math.round((scn.params.demandScale || 1) * 100)}% · passengers arrive on average ${esc(scn.params.showMean)} min before departure (± ${esc(scn.params.showSd)}) · check-in ${esc(scn.params.ciOpen)}–${esc(scn.params.ciClose)} min before departure · walking ${esc(scn.params.walkSpeed)} m/s · personal bubble ${esc(scn.params.bubble)} m · first bag ${esc(scn.params.bagFirst)} min after arrival, unloading ${esc(scn.params.unloadRate)} bags/min · ${Math.round((scn.params.meetShare || 0) * 100)}% of arriving parties met.
Layout: ${(scn.counters || []).length} counters, ${(scn.kiosks || []).length} kiosks, ${(scn.queues || []).length} queues, ${(scn.stations || []).length} other units, ${lv.length} floor${lv.length > 1 ? 's' : ''}. All figures are from one simulated day with these settings; run several seeds or compare layouts with the same seed before drawing firm conclusions.</div>
</main></body></html>`;
  return html;
}
