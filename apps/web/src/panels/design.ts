// Design workspace: palette (Add), outline, building panel, inspector cards, aligning, palette drag and canvas tools.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { store } from '../state';
import { POLY, QTEMPLATES, buildLinks, buildSelection, cancelDraw, canvas, centreOn, coll, commit, deleteSel, duplicateSel, findObj, fitPlan, fmtLen, fx2, isSelected, projectOnPath, lvOfO, newId, objRect, ovalPts, plan, ptsCentre, pushUndo, rotateObj, saveLocal, selList, setMode, setSel, showTab, startDraw, toast, undoStack } from '../app';
import { buildUnderlay, fitHallToUnderlay, importUnderlay, pickFile } from '../files';
import { renderOps } from './operations';
import { liveKinds } from './templates';
import { $, S, clone, esc, r1 } from '../util';

// ---- openings in a drawn queue's belt
function gapStretch(o, at) { let run = 0; for (let k = 1; k < o.path.length; k++) { run += Math.hypot(o.path[k][0] - o.path[k - 1][0], o.path[k][1] - o.path[k - 1][1]); if (at < run) return k; } return o.path.length - 1; }
function unitPoints(o) { // service points of the units this queue feeds
  const sc = store.scn, pts = [];
  if (o.kind === 'kiosk') { for (const k of sc.kiosks) if (!o.targets.length || o.targets.includes(k.id)) pts.push(S.kioskServicePoint(k)); }
  else if (o.kind === 'manual' || o.kind === 'sbd') { for (const c of sc.counters) if (o.targets.length ? o.targets.includes(c.id) : c.mode === o.kind) pts.push(...S.counterServicePoints(c)); }
  else for (const x of sc.stations) if (o.targets.length ? o.targets.includes(x.id) : (x.kind === 'gate' ? 'board' : x.kind) === o.kind) pts.push(...S.stationPoints(x).map(p => p.svc));
  return pts;
}
// an opening on the facing belt wherever a desk the queue feeds stands beside a stretch (within 2.5 m of the belt)
export function autoGaps(o) {
  const half = Math.max(0.6, o.w) / 2; let len = 0; for (let k = 1; k < o.path.length; k++) len += Math.hypot(o.path[k][0] - o.path[k - 1][0], o.path[k][1] - o.path[k - 1][1]);
  const gaps = (o.gaps || []).slice(); let added = 0;
  for (const p of unitPoints(o)) {
    const l = S.toLocal(o, p[0], p[1]), r = projectOnPath(o, l[0], l[1]);
    if (r.bd < half || r.bd > half + 2.5 || r.bs < 0.5 || r.bs > len - 1) continue;
    if (gaps.some(g => g.side === r.bside && Math.abs(g.s - r.bs) < 0.8)) continue;
    gaps.push({ s: +r.bs.toFixed(2), side: r.bside }); added++;
  }
  gaps.sort((a, b) => a.s - b.s); if (gaps.length) o.gaps = gaps; else delete o.gaps;
  return added;
}

// ---- design workspace: palette (Add), outline, building
const CAT_COL = { mine: '#0f766e', checkin: '#257de0', queues: '#5b6672', checks: '#f47230', gates: '#6a4ce2', arrivals: '#b5179e', building: '#101418', venues: '#f2a600', props: '#00b894' };
function paletteDef() {
  const st = (k, extra?) => { const t: any = S.STATION_TYPES[k]; return Object.assign({ add: 'station', tpl: k, name: t.name, size: `${t.w} × ${t.d} m` }, extra || {}); };
  const depSt = Object.keys(S.STATION_TYPES).filter(k => S.flowOf({ kind: k }) !== 'arr' && k !== 'gate' && !k.startsWith('tpl:'));
  const KIND_ADD = { service: 'station', venue: 'venue', seat: 'object', prop: 'object' };
  const mine = (store.scn.templates || []).map(T => ({ add: KIND_ADD[T.kind], tpl: 'tpl:' + T.id, flow: T.kind === 'service' && T.flow === 'arr' ? 'arr' : undefined, name: T.name, size: `${T.w} × ${T.d} m${T.model ? ' · 3D' : ''}` }))
    .concat([{ act: 'templates', name: (store.scn.templates || []).length ? 'New or edit custom assets…' : 'Make a custom asset…', size: 'service, venue, seating, prop' }]);
  return [
    { id: 'mine', name: 'Custom assets', items: mine },
    { id: 'checkin', name: 'Check-in', items: [{ add: 'counter', name: 'Check-in counter', size: '2.4 × 1 m' }, { add: 'sbd', name: 'Self bag drop', size: '2.4 × 1 m' }, { add: 'kiosk', name: 'Bag tag kiosk', size: '0.6 × 0.6 m' }] },
    { id: 'queues', name: 'Queues', items: (<any[]>Object.entries<any>(QTEMPLATES).map(([k, t]) => ({ add: 'queue', tpl: k, name: t.name.replace(/ \d.*$/, ''), size: t.name.replace(/^[^\d]*/, '') }))).concat([{ tool: 'queue', name: 'Draw a queue', size: 'click its corners' }, { tool: 'path', name: 'Draw an exit path', size: 'the way out of desks or units' }]) },
    { id: 'checks', name: 'Departure checks', items: depSt.map(k => st(k)) },
    { id: 'gates', name: 'Gates and waiting', items: [st('gate'), { add: 'zone', tpl: 'schengen', name: 'Waiting area, Schengen', size: '20 × 12 m' }, { add: 'zone', tpl: 'nonschengen', name: 'Waiting area, non-Schengen', size: '20 × 12 m' }, { add: 'object', tpl: 'bench', name: 'Bench', size: '2 × 0.6 m' }] },
    { id: 'arrivals', name: 'Arrivals', items: ['arrdoor', 'carousel', 'customs', 'oneway'].map(k => st(k)).concat([st('passport', { flow: 'arr', name: 'Passport booth, arrivals' }), st('egate', { flow: 'arr', name: 'E-gate, arrivals' }), { add: 'zone', tpl: 'meet', name: 'Welcomers area', size: '20 × 12 m' }, { add: 'exit', tpl: 'arr', name: 'Exit for arrivals', size: '4 m wide' }]) },
    { id: 'building', name: 'Building', items: [{ tool: 'wall', name: 'Draw wall', size: 'solid' }, { tool: 'wall', shape: 'arc', name: 'Curved wall', size: 'start, end, bend' }, { tool: 'wall', shape: 'oval', name: 'Round or oval wall', size: 'centre, size' }, { tool: 'glass', name: 'Draw glass wall', size: 'floor to ceiling' }, { tool: 'window', name: 'Draw window wall', size: 'sill and head' }, { add: 'entrance', name: 'Entrance', size: '6 m wide' }, { add: 'exit', name: 'Exit to gates', size: '4 m wide' }, { add: 'connector', tpl: 'escalator:up', name: 'Escalator up', size: 'between floors' }, { add: 'connector', tpl: 'escalator:down', name: 'Escalator down', size: 'between floors' }, { add: 'connector', tpl: 'stairs', name: 'Stairs', size: 'between floors' }, { add: 'connector', tpl: 'lift', name: 'Lift', size: 'between floors' }] },
    { id: 'venues', name: 'Shops and services', items: Object.entries<any>(S.VENUE_TYPES).filter(([k]) => !k.startsWith('tpl:')).map(([k, t]) => ({ add: 'venue', tpl: k, name: t.name, size: `${t.w} × ${t.d} m` })) },
    { id: 'props', name: 'Props', items: Object.entries<any>(S.OBJ_TYPES).filter(([k]) => k !== 'bench' && !k.startsWith('tpl:')).map(([k, t]) => ({ add: 'object', tpl: k, name: t.name, size: t.round ? `⌀ ${t.w} m` : `${t.w} × ${t.d} m` })) }
  ];
}
let PALETTE_DEF = null;
export function renderPalette() {
  PALETTE_DEF = paletteDef(); let n = 0;
  $('p-add').innerHTML = `<div class="pal">${PALETTE_DEF.map(c => `<h4><i style="background:${CAT_COL[c.id]}"></i>${esc(c.name)}</h4><div class="tiles">${c.items.map(it => { it.i = n++; return `<button class="tile ${it.tool ? 'tool' : ''}" data-pal="${it.i}" title="${it.tool ? 'Click to start drawing' : 'Drag onto the plan, or click to add it in the middle of the view'}">${esc(it.name)}<small>${esc(it.size || '')}</small></button>`; }).join('')}</div>`).join('')}
  <p class="note" style="margin-top:14px">Drag a tile onto the plan to place it there, or click it to drop it in the middle of the view. Then drag to move, <b>R</b> rotates, arrows nudge, <b>Shift</b>+click or drag a box to select several.</p></div>`;
}
export const palItem = i => { for (const c of PALETTE_DEF) for (const it of c.items) if (it.i === i) return it; return null; };
export const TYPE_NAMES = { counter: 'Check-in and bag drop', kiosk: 'Bag tag kiosks', queue: 'Queues', station: 'Units (checks, gates, arrivals)', zone: 'Waiting areas', venue: 'Shops and services', connector: 'Stairs, escalators, lifts', object: 'Props', wall: 'Walls', path: 'Exit paths', dim: 'Dimensions', entrance: 'Entrances', exit: 'Exits' };
export function renderOutline() {
  const el = $('p-outline'); if (!el || el.hidden) return;
  const onLv = (t, o) => t === 'connector' ? (o.from === store.activeLv || o.to === store.activeLv) : lvOfO(o) === store.activeLv;
  const open = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.t));
  const html = Object.keys(TYPE_NAMES).map(t => {
    const list = coll(t).filter(o => onLv(t, o)); if (!list.length) return '';
    const desc = o => t === 'station' ? S.STATION_TYPES[o.kind].name : t === 'venue' ? S.VENUE_TYPES[o.kind].name : t === 'object' ? (S.OBJ_TYPES[o.type] || {}).name || '' : t === 'counter' ? (o.mode === 'sbd' ? 'self bag drop' : o.mode) : t === 'wall' ? o.kind : t === 'path' ? (o.units || []).length + ' units' : t === 'dim' ? (o.text || fmtLen(Math.hypot(o.points[1][0] - o.points[0][0], o.points[1][1] - o.points[0][1]))) : t === 'queue' ? (S.KIND_NAMES[o.kind] || o.kind) : t === 'zone' ? o.kind : '';
    const isOpen = open.has(t) || selList().some(s => s.type === t);
    return `<details data-t="${t}" ${isOpen ? 'open' : ''}><summary>${esc(TYPE_NAMES[t])}<span class="note" style="margin:0">${list.length}</span></summary><ul>${list.map(o => `<li data-ot="${t}" data-oid="${esc(o.id)}" class="${isSelected({ type: t, id: o.id }) ? 'on' : ''}">${esc(o.name || o.id)}<span>${esc(desc(o))}</span></li>`).join('')}</ul></details>`;
  }).join('');
  el.innerHTML = `<div class="outline">${html || '<p class="note">Nothing on this floor yet. Add things from the Add tab.</p>'}</div><p class="note">Click a name to select it and bring it into view. Shift+click adds to the selection.</p>`;
}
function renderBuilding() {
  const P = $('p-building');
  P.innerHTML = `
  <h3>Floors</h3>
  ${store.scn.levels.map((L, i) => `<div class="card" style="padding:9px 10px;margin-bottom:6px"><div style="display:grid;grid-template-columns:minmax(0,1fr) 70px 26px;gap:6px;align-items:end">
    <label class="fld">Name<input class="ti" data-lv="${i}.name" value="${esc(L.name || L.id)}"></label><label class="fld">Height (m)<input type="number" step="0.5" data-lv="${i}.elev" value="${L.elev}"></label>${i ? `<button class="del" data-dellv="${i}" title="Remove floor">×</button>` : '<span></span>'}</div>
    <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:6px">${['x0', 'z0', 'x1', 'z1'].map(k => `<label class="fld">${k === 'x0' ? 'From x' : k === 'z0' ? 'From z' : k === 'x1' ? 'To x' : 'To z'}<input type="number" step="0.5" data-lvb="${i}.${k}" value="${L.bounds ? L.bounds[k] : (k[0] === 'x' ? (k === 'x0' ? 0 : store.scn.hall.w) : (k === 'z0' ? 0 : store.scn.hall.d))}"></label>`).join('')}</div></div>`).join('')}
  <div class="row"><button class="btn sm" id="addLv">Add floor</button></div>
  <p class="note">Each floor has its own walkable area. Pick the floor you edit at the top. Stairs, escalators and lifts link floors; people with trolleys or reduced mobility use lifts.</p>
  <h3>Hall</h3>
  <div class="grid2">
    <label class="fld">Width (m)<input type="number" step="0.5" data-k="hall.w" data-t="num" value="${store.scn.hall.w}"></label>
    <label class="fld">Depth (m)<input type="number" step="0.5" data-k="hall.d" data-t="num" value="${store.scn.hall.d}"></label>
    <label class="fld">Ceiling height (m)<input type="number" step="0.5" data-k="hall.h" data-t="num" value="${store.scn.hall.h}"></label>
    <label class="fld">Outer walls<select data-k="hall.facade" data-t="str"><option value="solid" ${(store.scn.hall.facade || 'solid') === 'solid' ? 'selected' : ''}>Solid</option><option value="glass" ${store.scn.hall.facade === 'glass' ? 'selected' : ''}>Glass façade</option><option value="window" ${store.scn.hall.facade === 'window' ? 'selected' : ''}>Windows</option></select></label>
    <label class="fld">Draw outer walls<select data-k="hall.outerWalls" data-t="bool"><option value="true" ${store.scn.hall.outerWalls !== false ? 'selected' : ''}>Yes</option><option value="false" ${store.scn.hall.outerWalls === false ? 'selected' : ''}>No, I draw my own</option></select></label>
    <label class="fld">Narrowest aisle allowed (m)<input type="number" step="0.1" data-k="params.minAisle" data-t="num" value="${store.scn.params.minAisle}"></label>
    <label class="fld" title="Where north is, as an angle clockwise from the top of the plan. 0 means north is straight up. Shown on the plan and on drawings.">North (degrees clockwise from the top of the plan)<input id="hallNorth" type="number" step="1" min="0" max="359" data-k="hall.north" data-t="num" value="${+(store.scn.hall.north || 0)}"></label>
  </div>
  <h3>Floor plan underlay</h3>
  <div class="row"><button class="btn sm" id="bUnd">Import underlay (.json)…</button><button class="btn sm" id="bFitHall">Fit hall to underlay</button>${store.scn.underlay ? '<button class="btn sm" id="bClrU">Remove</button>' : ''}</div>
  ${store.scn.underlay ? `<p class="note"><b>${esc(store.scn.underlay.name || 'Underlay')}</b>${store.scn.underlay.source ? ' · ' + esc(store.scn.underlay.source) : ''}. Walls and obstacles block passengers. Untick a layer to hide it; it still blocks.</p>
  <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">${store.scn.underlay.layers.map((L, i) => `<label class="row" style="font-size:12.5px;gap:8px"><input type="checkbox" data-ul="${i}" ${L.visible === false ? '' : 'checked'}><i style="width:10px;height:10px;border-radius:2px;background:${esc(/^#[0-9a-fA-F]{6}$/.test(L.color || '') ? L.color : '#9aa6b2')}"></i><span style="flex:1">${esc(L.name)}</span><span class="note" style="margin:0">${esc(L.role)}</span></label>`).join('')}</div>`
  : '<p class="note">Format checkin-sim-underlay/1 (JSON, metres); see the format spec. Convert a DXF with dxf_to_underlay.py, or attach it in a Claude chat and ask for an underlay.</p>'}`;
}
export function renderLayout() {
  if (!PALETTE_DEF) renderPalette();
  renderBuilding(); renderOutline(); renderSelCard(); renderWarnings();
  if (store.mode === 'sim' && !$('p-ops').hidden) renderOps();
}
function renderWarnings() {
  const el = $('warnList'); if (!el) return;
  if (!store.ana.warnings.length) { el.innerHTML = '<p class="note">No clashes. Every queue is reachable and aisles meet the ' + store.scn.params.minAisle + ' m minimum.</p>'; return; }
  el.innerHTML = store.ana.warnings.map((w, i) => `<div class="warn" data-w="${i}"><b class="${w.level === 'error' ? 'e' : 'w'}">${w.level === 'error' ? 'Fix' : 'Check'}</b><span>${esc(w.msg)}</span></div>`).join('');
}
function chipsAirlines(list, key) {
  const all = !list || !list.length || list.includes('*');
  return `<div class="chips" data-chips="${key}"><span class="chip ${all ? 'on' : ''}" data-v="*">All airlines</span>${store.scn.airlines.map(a => `<span class="chip ${!all && list.includes(a.code) ? 'on' : ''}" data-v="${esc(a.code)}"><i style="width:8px;height:8px;border-radius:2px;background:${esc(a.color)}"></i>${esc(a.code)}</span>`).join('')}</div>`;
}
function fld(label, prop, val, t, extra?) { return `<label class="fld">${label}<input ${t === 'str' ? '' : 'type="number"'} data-p="${prop}" data-t="${t}" value="${esc(val)}" ${extra || ''}></label>`; }
// which fields are operations (set in Simulate) and which are the building (set in Design)
const OPS_P = new Set(['priority', 'mode', 'positions', 'hours', 'tPax', 'tPax2', 'tBag', 'cv', 'failRate', 'tFail', 'tAfter', 'active', 'feedRate', 'maxFlights', 'dwellMin', 'dwellMax', 'spend', 'capacity', 'cycle', 'speed', 'headway', 'dispatch', 'area', 'flow', 'capOverride']);
let renderingCard = false;
export function renderSelCard() {
  const el = $('selCard'); if (!el || renderingCard) return;
  // a field being edited loses focus when the card is redrawn; its blur/change must not redraw the card a second time mid-way
  renderingCard = true; try { if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); renderSelCardNow(el); } finally { renderingCard = false; }
}
function renderSelCardNow(el) {
  const lock = store.mode === 'sim' ? '<div class="lock">The layout is locked while you simulate. Here you set how this unit runs. <a href="#" data-m-go="1">Switch to Design</a> to move or reshape it.</div>' : '';
  if (store.multi.length > 1) {
    const counts = {}; for (const s of store.multi) counts[s.type] = (counts[s.type] || 0) + 1;
    el.innerHTML = `<div class="card multi"><h3 style="margin-top:0">${store.multi.length} selected</h3><p class="note" style="margin:0 0 6px">${Object.entries<any>(counts).map(([t, n]) => n + ' ' + esc((TYPE_NAMES[t] || t).toLowerCase())).join(', ')}</p>
      ${store.mode === 'design' ? `<div class="note" style="font-weight:700;margin-top:8px">Align</div><div class="row"><button class="btn sm" data-al="left">Left</button><button class="btn sm" data-al="cx">Centre</button><button class="btn sm" data-al="right">Right</button><button class="btn sm" data-al="top">Top</button><button class="btn sm" data-al="cz">Middle</button><button class="btn sm" data-al="bottom">Bottom</button></div>
      <div class="note" style="font-weight:700;margin-top:8px">Distribute evenly</div><div class="row"><button class="btn sm" data-al="dx">Across</button><button class="btn sm" data-al="dz">Down</button><button class="btn sm" data-al="gap">Equal gaps across</button></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-act="dup">Duplicate</button><button class="btn sm" data-act="del">Delete</button></div><p class="note">Drag any of them to move them together. Arrows nudge them all.</p>` : lock}</div>`;
    return;
  }
  if (!store.sel) { el.innerHTML = `<div class="card"><p class="note" style="margin:0">${store.mode === 'design' ? 'Select something on the plan to edit it, or drag a new item from the Add tab. Shift+click or drag a box to select several.' : 'Click a counter, kiosk, unit, queue or shop on the plan to see and change how it runs. The Operations tab on the left lists them all.'}</p></div>`; return; }
  const o = findObj(store.sel.type, store.sel.id); if (!o) { el.innerHTML = ''; return; }
  const lvOpts = cur => store.scn.levels.map(l => `<option value="${esc(l.id)}" ${l.id === cur ? 'selected' : ''}>${esc(l.name || l.id)}</option>`).join('');
  const pos = `<div class="grid2" style="margin-top:8px">${fld('x (m)', 'x', o.x, 'num', 'step="0.1"')}${fld('z (m)', 'z', o.z, 'num', 'step="0.1"')}${fld('Rotation (°)', 'rot', o.rot || 0, 'num', 'step="15"')}${store.sel.type !== 'connector' && store.scn.levels.length > 1 ? `<label class="fld">Floor<select data-p="level" data-t="str">${lvOpts(lvOfO(o))}</select></label>` : ''}</div>`;
  const acts = `<div class="row" style="margin-top:10px"><button class="btn sm" data-act="rot">Rotate 90°</button><button class="btn sm" data-act="dup">Duplicate</button><button class="btn sm" data-act="del">Delete</button></div>`;
  let body = '';
  if (store.sel.type === 'counter') {
    body = `<h3 style="margin-top:0">Counter ${esc(o.name)}</h3>
    <div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Mode<select data-p="mode" data-t="str"><option value="manual">Manual (agent)</option><option value="sbd">Self bag drop</option><option value="closed">Closed</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      ${fld('Positions (parallel)', 'positions', o.positions, 'int', 'min="1" max="4"')}
      ${fld('Open hours (auto or 06:00-12:00)', 'hours', o.hours, 'str')}
      ${fld('Time per passenger (s)', 'tPax', o.tPax, 'num')}${fld('Time per bag (s)', 'tBag', o.tBag, 'num')}
      ${fld('Variability (%)', 'cv', Math.round(o.cv * 100), 'pct')}${fld('Rejected → manual (%)', 'failRate', r1(o.failRate * 100), 'pct')}</div>
    <h3>Airlines served</h3>${chipsAirlines(o.airlines, 'airlines')}`;
  } else if (store.sel.type === 'kiosk') {
    body = `<h3 style="margin-top:0">Bag tag kiosk ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">In use</option><option value="false">Switched off</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      ${fld('Time per passenger (s)', 'tPax', o.tPax, 'num')}${fld('Time per tag (s)', 'tBag', o.tBag, 'num')}
      ${fld('Variability (%)', 'cv', Math.round(o.cv * 100), 'pct')}${fld('Fails → manual (%)', 'failRate', r1(o.failRate * 100), 'pct')}</div>`;
  } else if (store.sel.type === 'queue') {
    const cap = store.ana.caps[o.id] || { pax: 0, pathLen: 0, perRow: 1 };
    const rq = store.sim && store.sim.qById[o.id];
    const units = o.kind === 'kiosk' ? store.scn.kiosks : (o.kind === 'manual' || o.kind === 'sbd') ? store.scn.counters.filter(c => c.mode === o.kind || o.targets.includes(c.id)) : store.scn.stations.filter(x => (x.kind === 'gate' ? 'board' : x.kind) === o.kind || o.targets.includes(x.id));
    body = `<h3 style="margin-top:0">Queue ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Feeds<select data-p="kind" data-t="str">${liveKinds().map(k => `<option value="${k}">${esc(S.KIND_NAMES[k])}</option>`).join('')}</select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only (fast track)</option></select></label>
      ${S.isCustomQ(o) ? '' : fld('Lanes', 'lanes', o.lanes, 'int', 'min="1" max="20"') + fld('Lane length (m)', 'L', o.L, 'num', 'step="0.5"')}
      ${fld('Lane width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Capacity override (passengers, 0 = auto)', 'capOverride', o.capOverride || 0, 'int')}
      ${S.isCustomQ(o) ? '' : '<label class="fld">Entry side<select data-p="flip" data-t="bool"><option value="false">Left (normal)</option><option value="true">Right (mirrored)</option></select></label>'}</div>
    ${S.isCustomQ(o) ? `<p class="note">Drawn queue with ${o.path.length} points. Drag a point to move it (it snaps to 0°, 45° and 90°, parallel lines and one lane apart; Alt moves it freely), double-click a lane to add a point, double-click a point to remove it. The large point is where people join.</p>
      <details class="qopen"${(o.open || []).length ? ' open' : ''}><summary>Belts along each stretch</summary><p class="note" style="margin:4px 0">Untick a side that runs along kiosks, desks or a wall, so no belt is drawn there. Stretches are counted from where people join; left and right as people walk.</p>
      <table class="mini"><thead><tr><th>Stretch</th><th class="n">Length</th><th>Left</th><th>Right</th></tr></thead><tbody>${o.path.slice(1).map((p, i) => `<tr><td>${i + 1}</td><td class="n">${(Math.hypot(p[0] - o.path[i][0], p[1] - o.path[i][1])).toFixed(1)} m</td>${['L', 'R'].map(k => `<td><input type="checkbox" data-qopen="${k}${i + 1}" ${(o.open || []).includes(k + (i + 1)) ? '' : 'checked'} aria-label="${k === 'L' ? 'Left' : 'Right'} belt of stretch ${i + 1}"></td>`).join('')}</tr>`).join('')}</tbody></table></details>
      <details class="qgaps"${(o.gaps || []).length ? ' open' : ''}><summary>Openings in the belt (${(o.gaps || []).length})</summary><p class="note" style="margin:4px 0">An opening lets the person at the front step out to the desk beyond it when that desk is free, instead of walking to the end of the queue. Double-click a belt on the plan to open or close it there.</p>
      ${(o.gaps || []).length ? `<table class="mini"><thead><tr><th>Stretch</th><th class="n">From start</th><th>Side</th><th></th></tr></thead><tbody>${o.gaps.map((g, i) => `<tr><td>${gapStretch(o, g.s)}</td><td class="n">${g.s.toFixed(1)} m</td><td>${g.side === 'L' ? 'Left' : 'Right'}</td><td><button class="btn sm" data-gapdel="${i}" aria-label="Close opening ${i + 1}">Close</button></td></tr>`).join('')}</tbody></table>` : ''}
      <div class="row" style="margin-top:6px"><button class="btn sm" data-act="gapsAuto">Openings at the desks it feeds</button>${(o.gaps || []).length ? '<button class="btn sm" data-act="gapsClear">Close all</button>' : ''}</div></details>` : ''}
    <div class="card" style="margin:10px 0 0;padding:9px 11px;font-size:12.5px">
      <b>${o.capOverride || cap.pax} passengers</b> fit ${o.capOverride ? '(set by hand)' : '(from geometry)'} · walk path ${r1(cap.pathLen)} m · ${cap.perRow === 2 ? 'pairs side by side' : 'single file'} · footprint ${(() => { const r = S.queueRect(o); return r1(r.x1 - r.x0) + ' × ' + r1(r.z1 - r.z0); })()} m${rq ? ` · now <b>${rq.paxNow || 0}</b> in lanes, ${rq.overNow || 0} spilling` : ''}
      <br>${(() => { const g = S.queueGeometry(o), bl = g.belts.reduce((t, b) => t + Math.hypot(b[2] - b[0], b[3] - b[1]), 0); return `Equipment: <b>${g.posts.length}</b> posts, <b>${g.belts.length}</b> belts, ${r1(bl)} m of belt in all (posts at most 2.4 m apart)`; })()}
      ${o.w < 1.2 ? '<br><span style="color:var(--warn,#b45309)">Lanes under 1.2 m are tight for wheelchairs, trolleys and luggage.</span>' : ''}
    </div>
    <h3>${o.kind === 'kiosk' ? 'Kiosks' : o.kind === 'manual' || o.kind === 'sbd' ? 'Counters' : 'Units'} it feeds</h3>
    <div class="chips" data-chips="targets">${units.map(u => `<span class="chip ${o.targets.includes(u.id) ? 'on' : ''}" data-v="${esc(u.id)}">${esc(u.name || u.id)}</span>`).join('') || '<span class="note">None of that type in the hall yet.</span>'}</div>
    <label class="fld" style="margin-top:6px">Next party goes to<select data-p="dispatch" data-t="str">${Object.entries<any>(S.DISPATCH).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
    <p class="note">One target = individual queue. Several = shared queue. In the plan you can also drag from the yellow node at the queue's exit onto a unit to link or unlink it.</p>
    <h3>Airlines allowed</h3>${chipsAirlines(o.airlines, 'airlines')}`;
  } else if (store.sel.type === 'station' && (o.kind === 'arrdoor' || o.kind === 'carousel')) {
    const k = o.kind, flights = store.sim ? store.scn.arrivals.filter(f => (k === 'arrdoor' ? store.sim.doorOf : store.sim.carOf)[f.id] === o.id).map(f => f.id + ' ' + f.sta) : [];
    body = `<h3 style="margin-top:0">${esc(S.STATION_TYPES[k].name)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">In use</option><option value="false">Not in use</option></select></label>
      ${k === 'arrdoor' ? `<label class="fld">Flights from<select data-p="area" data-t="str"><option value="schengen">Schengen</option><option value="nonschengen">Non-Schengen</option><option value="any">Either</option></select></label>
      <label class="fld">Stand<select data-p="mode" data-t="str"><option value="bridge">Air bridge / walk-in</option><option value="bus">Remote, by bus</option></select></label>` :
      fld('Bags onto the belt per minute', 'feedRate', o.feedRate, 'num') + fld('Most flights at once', 'maxFlights', o.maxFlights, 'int', 'min="1" max="4"')}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Length (m)', 'd', o.d, 'num', 'step="0.5"')}</div>
      <p class="note">${k === 'arrdoor' ? 'Arriving passengers step out here (on the arrow side). Flights are given the least busy door on the right side of the border unless their own door is set.' : 'Passengers wait round the belt for their bags. Each flight uses one belt; a belt can take several flights, sharing its feed.'} Today: ${flights.length ? flights.map(esc).join(', ') : 'none'}.</p>`;
  } else if (store.sel.type === 'station') {
    const k = o.kind, feeders = store.scn.queues.filter(q => q.targets.includes(o.id)).map(q => q.name || q.id);
    const fl = store.sim ? store.scn.flights.filter(f => store.sim.gateOf[f.id] === o.id).map(f => f.id + ' ' + f.std) : [];
    body = `<h3 style="margin-top:0">${esc(S.STATION_TYPES[k] ? S.STATION_TYPES[k].name : k)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">Open</option><option value="false">Closed</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      ${k === 'gate' ? `<label class="fld">Used for<select data-p="use" data-t="str"><option value="undefined">Departures (boarding)</option><option value="arr">Arrivals (getting off)</option><option value="both">Both (one shared door)</option></select></label>` : ''}
      ${['passport', 'passport-eu', 'egate', 'apv', 'security'].includes(k) ? `<label class="fld">Serves<select data-p="flow" data-t="str"><option value="undefined">Departing passengers</option><option value="arr">Arriving passengers</option></select></label>` : ''}
      ${fld(k === 'gate' ? 'Scanners' : k === 'customs' ? 'Officers' : k === 'oneway' ? 'Lanes' : 'Positions (parallel)', 'positions', o.positions, 'int', 'min="1" max="4"')}${fld('Open hours (auto or 06:00-12:00)', 'hours', o.hours || 'auto', 'str')}
      ${fld(k === 'passport' ? 'Time per EU passenger (s)' : 'Time per passenger (s)', 'tPax', o.tPax, 'num')}${k === 'passport' ? fld('Time per non-EU passenger (s)', 'tPax2', o.tPax2, 'num') : ''}
      ${fld('Variability (%)', 'cv', Math.round(o.cv * 100), 'pct')}${fld(k === 'egate' ? 'Rejected → booth (%)' : k === 'security' ? 'Extra check (%)' : 'Problem rate (%)', 'failRate', r1(o.failRate * 100), 'pct')}
      ${k !== 'egate' && k !== 'gate' ? fld('Extra time on a problem (s)', 'tFail', o.tFail, 'num') : ''}${k === 'security' || k === 'apv' ? fld('Repack time after (s)', 'tAfter', o.tAfter, 'num') : ''}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.1"')}</div>
      <p class="note">People are served on the arrow side and walk through. Fed by: ${feeders.length ? feeders.map(esc).join(', ') : '<b>no queue yet</b>'}.${k === 'gate' ? ' Flights today: ' + (fl.length ? fl.map(esc).join(', ') : 'none') + '.' : ''}${k === 'gate' && o.use === 'both' ? ' Arriving passengers also get off through this door (on the arrow side); an arrival is only sent here when no departure is boarding, and a clash shows under Problems found.' : k === 'gate' && o.use === 'arr' ? ' Arrivals only: arriving passengers get off here (on the arrow side); no boarding.' : ''}</p>`;
  } else if (store.sel.type === 'zone') {
    body = `<h3 style="margin-top:0">${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">For<select data-p="kind" data-t="str"><option value="schengen">Schengen departures</option><option value="nonschengen">Non-Schengen departures</option><option value="meet">Welcomers (arrivals hall)</option></select></label>
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.5"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.5"')}</div>
      <p class="note">${o.kind === 'meet' ? 'People meeting arriving passengers wait here until their party comes out.' : 'Passengers wait here, seated on benches inside it when they can, until their boarding group is called at the nearest gate.'} Drag it by its dashed edge.</p>`;
  } else if (store.sel.type === 'wall') {
    let len = 0; for (let k = 1; k < o.points.length; k++) len += Math.hypot(o.points[k][0] - o.points[k - 1][0], o.points[k][1] - o.points[k - 1][1]);
    body = `<h3 style="margin-top:0">${o.kind === 'wall' ? 'Wall' : o.kind === 'glass' ? 'Glass wall' : 'Window wall'} ${esc(o.id)}</h3><div class="grid2">
      <label class="fld">Kind<select data-p="kind" data-t="str"><option value="wall">Solid wall</option><option value="glass">Glass, floor to ceiling</option><option value="window">Windows (sill and head)</option></select></label>
      ${fld('Thickness (m)', 'thickness', o.thickness, 'num', 'step="0.05"')}${fld('Height (m, 0 = to ceiling)', 'height', o.height || 0, 'num', 'step="0.1"')}
      ${store.scn.levels.length > 1 ? `<label class="fld">Floor<select data-p="level" data-t="str">${lvOpts(lvOfO(o))}</select></label>` : ''}</div>
      ${o.curve && o.curve.type === 'oval' ? `<div class="grid2">${fld('Radius across (m)', 'crx', o.curve.rx, 'num', 'step="0.1"')}${fld('Radius down (m)', 'crz', o.curve.rz, 'num', 'step="0.1"')}</div><p class="note">Round or oval wall, ${r1(len)} m round. Drag it to move it, R turns it. People can't pass through it, so leave a gap (or draw an arc) where they should get in.</p><div class="row"><button class="btn sm" data-wact="straighten">Edit as corners</button></div>`
        : o.curve && o.curve.type === 'arc' ? `<p class="note">Curved wall, radius ${r1(o.curve.r)} m, ${r1(len)} m long. Drag it to move it, R turns it. People can't pass through it.</p><div class="row"><button class="btn sm" data-wact="straighten">Edit as corners</button></div>`
        : `<p class="note">${o.points.length} corners, ${r1(len)} m long. Drag a corner to move it, or anywhere else on the wall to move the whole wall. People can't pass through it.</p>`}`;
  } else if (store.sel.type === 'path') {
    let len = 0; for (let k = 1; k < o.points.length; k++) len += Math.hypot(o.points[k][0] - o.points[k - 1][0], o.points[k][1] - o.points[k - 1][1]);
    const units = [].concat(store.scn.counters, store.scn.kiosks, store.scn.stations.filter(u => u.kind !== 'gate' && u.kind !== 'arrdoor' && u.kind !== 'carousel')).filter(u => lvOfO(u) === lvOfO(o));
    body = `<h3 style="margin-top:0">Exit path: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Used by people going to<select data-p="next" data-t="str"><option value="">Anywhere</option><option value="checks">Any further check</option><option value="kiosk">Bag tag kiosk</option><option value="sbd">Bag drop</option><option value="manual">Check-in desk</option><option value="apv">APV</option><option value="security">Security</option><option value="passport">Passport control</option><option value="wait">Gates and waiting</option><option value="claim">Baggage reclaim</option><option value="customs">Customs</option><option value="exit">The exit</option></select></label></div>
      <div class="grid2">${fld(`Follow it (%) <span class="note">blank = ${Math.round((store.scn.params.exitPathFollow ?? 1) * 100)}</span>`, 'follow', o.follow == null ? '' : Math.round(o.follow * 100), 'pctb', 'placeholder="default"')}${fld(`Leave it part-way (% of those) <span class="note">blank = ${Math.round((store.scn.params.exitPathLeave ?? 0) * 100)}</span>`, 'leave', o.leave == null ? '' : Math.round(o.leave * 100), 'pctb', 'placeholder="default"')}</div>
      ${store.sim && store.sim.pathStat && store.sim.pathStat[o.id] && store.sim.pathStat[o.id].offered ? (st => `<p class="note">So far: ${st.followed} followed it, ${st.leftEarly} left it part-way, ${st.shortcut} took their own way (of ${st.offered}).</p>`)(store.sim.pathStat[o.id]) : ''}
      <h3>Units that send people along it</h3>
      <div class="chips" data-chips="units">${units.map(u => `<span class="chip ${(o.units || []).includes(u.id) ? 'on' : ''}" data-v="${esc(u.id)}">${esc(u.name || u.id)}</span>`).join('') || '<span class="note">No desks or units on this floor.</span>'}</div>
      <p class="note">${o.points.length} points, ${r1(len)} m. A preferred route, not a rail: after being served at one of these units, those who follow it walk to its nearest point and along it; some of them cut across after a random point; the rest take their own shortest way. Who does what is fixed per passenger, so changing the path does not change who the passengers are. Drag a point to move it.</p>`;
  } else if (store.sel.type === 'dim') {
    const len = Math.hypot(o.points[1][0] - o.points[0][0], o.points[1][1] - o.points[0][1]);
    body = `<h3 style="margin-top:0">Dimension ${esc(o.id)}</h3><div class="grid2">${fld('Text (blank = measured length)', 'text', o.text || '', 'str')}${fld('Offset from the line (m)', 'offset', o.offset, 'num', 'step="0.1"')}</div>
      <p class="note">${fmtLen(len)} between its two points. It is shown on the plan and printed on technical drawings. Drag an end to move it; ends snap to corners, posts and wall points.</p>`;
  } else if (store.sel.type === 'venue') {
    body = `<h3 style="margin-top:0">${esc(S.VENUE_TYPES[o.kind].name)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">Open</option><option value="false">Closed</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      <label class="fld">Serves<select data-p="area" data-t="str"><option value="schengen">Schengen side</option><option value="nonschengen">Non-Schengen side</option><option value="any">Everyone airside</option></select></label>
      ${o.kind === 'toilet' ? fld("Ladies' places (cubicles)", 'capF', o.capF, 'int') + fld("Gents' places (cubicles + urinals)", 'capM', o.capM, 'int') : fld('Capacity (people)', 'capacity', o.capacity, 'int')}
      ${o.kind !== 'lounge' ? fld('Stay from (min)', 'dwellMin', o.dwellMin, 'num') + fld('Stay up to (min)', 'dwellMax', o.dwellMax, 'num') : ''}${o.kind === 'shop' || o.kind === 'food' ? fld('Spend per person (€)', 'spend', o.spend, 'num') : ''}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.5"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.5"')}</div>
      <p class="note">${o.kind === 'toilet' ? `Women go to the ladies' side and men to the gents'; each side fills and queues on its own. Women stay ${store.scn.params.toiletFemaleFactor}× as long (Global parameters).` : o.kind === 'lounge' ? 'Eligible passengers (lounge % per airline) wait here until their call, instead of the waiting area.' : 'When full, people skip it.'} The door is on the arrow side.</p>`;
  } else if (store.sel.type === 'connector') {
    const lvSel = k => `<select data-p="${k}" data-t="str">${lvOpts(o[k])}</select>`;
    body = `<h3 style="margin-top:0">${esc(S.CONNECTOR_TYPES[o.kind].name)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">In service</option><option value="false">Out of service</option></select></label>
      <label class="fld">Lower floor${lvSel('from')}</label><label class="fld">Upper floor${lvSel('to')}</label>
      ${o.kind === 'escalator' ? `<label class="fld">Direction<select data-p="dir" data-t="str"><option value="up">Up</option><option value="down">Down</option></select></label>` : ''}
      ${o.kind === 'lift' ? fld('Capacity (people)', 'capacity', o.capacity, 'int') + fld('Round trip (s)', 'cycle', o.cycle, 'num') : fld('Speed along it (m/s)', 'speed', o.speed, 'num', 'step="0.05"') + fld('Gap between people (s)', 'headway', o.headway, 'num', 'step="0.1"')}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Length (m)', 'len', o.len, 'num', 'step="0.5"')}</div>
      <p class="note">The lower end is on the arrow side, the upper end on the opposite side${o.kind === 'lift' ? ' (a lift opens on the arrow side on both floors)' : ''}. People with trolleys or reduced mobility, and some others, take lifts.</p>`;
  } else if (store.sel.type === 'object') {
    body = `<h3 style="margin-top:0">${esc(o.name || 'Object')}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Type<select data-p="type" data-t="str">${Object.entries<any>(S.OBJ_TYPES).map(([k, t]) => `<option value="${k}">${esc(t.name)}</option>`).join('')}</select></label>
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.1"')}</div>
      <p class="note">Blocks passengers.${o.type === 'bench' ? ` Seats ${S.benchSeats(o).length} well-wishers while they wait.` : ''}</p>`;
  } else {
    body = `<h3 style="margin-top:0">${store.sel.type === 'entrance' ? 'Entrance' : 'Exit'}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}${fld('Width (m)', 'width', o.width, 'num', 'step="0.5"')}
      ${store.sel.type === 'exit' ? `<label class="fld">Used by<select data-p="flow" data-t="str"><option value="undefined">Everyone</option><option value="arr">Arriving passengers</option><option value="dep">Departures (no gates in the layout)</option></select></label>` : ''}</div>
      ${store.sel.type === 'exit' ? '<p class="note">Arriving passengers leave the building through the exits marked for them.</p>' : ''}`;
  }
  el.innerHTML = `<div class="card">${lock}${body}${POLY[store.sel.type] ? '' : `<div class="geo">${pos}</div>`}<div class="geo">${acts}</div>${store.sel.type === 'queue' ? (S.isCustomQ(o) ? '<div class="row" style="margin-top:6px"><button class="btn sm" data-act="reverse">Reverse direction</button><button class="btn sm" data-act="unshape">Back to standard serpentine</button></div>' : '<div class="row" style="margin-top:6px"><button class="btn sm" data-act="shape">Edit shape freely</button><button class="btn sm" data-act="flip">Mirror entry</button><button class="btn sm" data-act="split">Split into individual queues</button></div>') : ''}</div>`;
  el.querySelectorAll('select[data-p]').forEach(s => { const p = s.dataset.p; if (o[p] == null && p !== 'active' && p !== 'level' && ![...s.options].some(op => op.value === 'undefined')) return; s.value = p === 'active' ? String(o.active !== false) : p === 'level' ? lvOfO(o) : String(o[p]); });
  // tag each field as operations or building, so each workspace shows its own
  el.querySelectorAll('[data-p]').forEach(f => { const w = f.closest('.fld') || f; if (f.dataset.p === 'name') return; w.classList.add(OPS_P.has(f.dataset.p) ? 'ops' : 'geo'); });
  el.querySelectorAll('[data-chips]').forEach(c => { const k = c.dataset.chips === 'airlines' ? 'ops' : 'geo'; c.classList.add(k); const h = c.previousElementSibling; if (h && h.tagName === 'H3') h.classList.add(k); });
  el.querySelectorAll('.card > .row').forEach(r => { if (r.querySelector('[data-act]')) r.classList.add('geo'); });
  const card = el.querySelector('.card');
  if (store.mode === 'sim' && card && ['counter', 'kiosk', 'station', 'venue'].includes(store.sel.type)) card.insertAdjacentHTML('afterbegin', '<div id="unitLive" class="live"></div>');
  if (store.mode === 'sim' && card && !card.querySelector('.ops')) card.insertAdjacentHTML('beforeend', '<p class="note">Nothing to set for operations here. It is part of the building.</p>');
}
export function convert(v, t) {
  if (t === 'intb') return v === '' ? '' : (parseInt(v, 10) || 0); if (t === 'numb') return v === '' ? null : (parseFloat(v) || 0); if (t === 'pctb') return v === '' ? null : (parseFloat(v) || 0) / 100;
  if (t === 'num') return parseFloat(v) || 0; if (t === 'int') return parseInt(v, 10) || 0; if (t === 'pct') return (parseFloat(v) || 0) / 100; if (t === 'bool') return v === true || v === 'true'; return String(v); }
export function onLayoutChange(ev) {
  const t = ev.target;
  if (t.dataset.qopen && store.sel && store.sel.type === 'queue') { const q = findObj('queue', store.sel.id); if (!q) return; pushUndo(); const set = new Set(q.open || []); if (t.checked) set.delete(t.dataset.qopen); else set.add(t.dataset.qopen); if (set.size) q.open = [...set]; else delete q.open; commit('layout', { noUndo: true }); return; }
  if (t.dataset.lv) { const [i, k] = t.dataset.lv.split('.'); pushUndo(); store.scn.levels[+i][k] = k === 'elev' ? (+t.value || 0) : t.value; commit('layout', { noUndo: true }); return; }
  if (t.dataset.lvb) { const [i, k] = t.dataset.lvb.split('.'); pushUndo(); const L = store.scn.levels[+i]; L.bounds = L.bounds || { x0: 0, z0: 0, x1: store.scn.hall.w, z1: store.scn.hall.d }; L.bounds[k] = +t.value || 0; commit('layout', { noUndo: true }); return; }
  if (t.dataset.ul != null && store.scn.underlay) { const L = store.scn.underlay.layers[+t.dataset.ul]; if (L) { if (t.checked) delete L.visible; else L.visible = false; saveLocal(); buildUnderlay(); } return; }
  if (t.dataset.k) { pushUndo(); setPath(store.scn, t.dataset.k, convert(t.value, t.dataset.t)); commit('layout', { noUndo: true }); if (t.dataset.k.startsWith('hall')) fitPlan(); return; }
  if (t.dataset.p && store.sel && store.sel.type === 'wall' && (t.dataset.p === 'crx' || t.dataset.p === 'crz')) {
    const o = findObj('wall', store.sel.id); if (!o || !o.curve) return; pushUndo(); const c = ptsCentre(o.points), v = Math.max(0.5, Math.min(200, +t.value || 0.5));
    o.curve[t.dataset.p === 'crx' ? 'rx' : 'rz'] = fx2(v); o.points = ovalPts(c[0], c[1], o.curve.rx, o.curve.rz, o.curve.rot || 0); commit('layout', { noUndo: true }); return;
  }
  if (t.dataset.p && store.sel) {
    const o = findObj(store.sel.type, store.sel.id); if (!o) return; pushUndo();
    let v: any = convert(t.value, t.dataset.t);
    if ((store.sel.type === 'object' || store.sel.type === 'station' || store.sel.type === 'venue' || store.sel.type === 'connector') && (t.dataset.p === 'w' || t.dataset.p === 'd' || t.dataset.p === 'len')) v = Math.max(0.1, Math.min(200, v));
    if (store.sel.type === 'wall' && t.dataset.p === 'thickness') v = Math.max(0.05, Math.min(2, v));
    if (t.dataset.p === 'level') { o.level = v; store.activeLv = v; }
    if (store.sel.type === 'zone' && (t.dataset.p === 'w' || t.dataset.p === 'd')) v = Math.max(2, Math.min(500, v));
    if (store.sel.type === 'queue') { if (t.dataset.p === 'lanes') v = Math.max(1, v); if (t.dataset.p === 'w') v = Math.max(0.6, v); if (t.dataset.p === 'L') v = Math.max(1, v); } if (t.dataset.p === 'positions') v = Math.max(1, Math.min(4, v));
    if (v === 'undefined') delete o[t.dataset.p]; else o[t.dataset.p] = v;
    if (store.sel.type === 'venue' && o.kind === 'toilet' && (t.dataset.p === 'capF' || t.dataset.p === 'capM')) { o.capF = Math.max(0, o.capF | 0); o.capM = Math.max(0, o.capM | 0); o.capacity = Math.max(1, o.capF + o.capM); }
    if (store.sel.type === 'queue' && t.dataset.p === 'kind') o.targets = [];
    commit('layout', { noUndo: true }); if (store.mode === 'sim') renderOps();
  }
}
export function onLayoutClick(ev) {
  const li = ev.target.closest('li[data-ot]'); if (li) { const s = { type: li.dataset.ot, id: li.dataset.oid }; setSel(s, ev.shiftKey); if (!ev.shiftKey) centreOn(s); return; }
  if (ev.target.closest('[data-m-go]')) { setMode('design'); return; }
  if (ev.target.closest('[data-al]')) { alignSel(ev.target.closest('[data-al]').dataset.al); return; }
  const t = ev.target.closest('button,.chip,.warn'); if (!t) return;
  if (t.dataset.pal != null) return;
  if (t.classList.contains('warn')) { const w = store.ana.warnings[+t.dataset.w]; if (w && w.ids[0]) { const id = w.ids[0]; const type = ['queue', 'kiosk', 'counter', 'entrance', 'object', 'station', 'zone', 'venue', 'connector', 'exit'].find(t => findObj(t, id)) || 'exit'; if (findObj(type, id)) setSel({ type, id }); } return; }
  if (t.classList.contains('chip') && store.sel) {
    const o = findObj(store.sel.type, store.sel.id), key = t.parentElement.dataset.chips, v = t.dataset.v; pushUndo();
    if (key === 'airlines') { let l = (o.airlines || ['*']).filter(x => x !== '*'); if (v === '*') l = ['*']; else { l = l.includes(v) ? l.filter(x => x !== v) : l.concat(v); if (!l.length) l = ['*']; } o.airlines = l; }
    else if (key === 'targets') { o.targets = o.targets.includes(v) ? o.targets.filter(x => x !== v) : o.targets.concat(v); }
    else if (key === 'units') { const l = o.units || []; o.units = l.includes(v) ? l.filter(x => x !== v) : l.concat(v); }
    commit('layout', { noUndo: true }); return;
  }
  if (t.dataset.gapdel && store.sel && store.sel.type === 'queue') { const q = findObj('queue', store.sel.id); if (!q || !q.gaps) return; pushUndo(); q.gaps.splice(+t.dataset.gapdel, 1); if (!q.gaps.length) delete q.gaps; commit('layout', { noUndo: true }); return; }
  const act = t.dataset.act;
  if (act && store.sel) {
    const o = findObj(store.sel.type, store.sel.id);
    if (act === 'rot') { pushUndo(); rotateObj(o, 90); commit('layout', { noUndo: true }); }
    if (act === 'dup') duplicateSel(); if (act === 'del') deleteSel();
    if (act === 'flip') { pushUndo(); o.flip = !o.flip; commit('layout', { noUndo: true }); }
    if (act === 'split') splitQueue(o);
    if (act === 'shape') { pushUndo(); o.path = S.queueToPath(o); commit('layout', { noUndo: true }); toast('Drag the points to reshape the queue · double-click a lane to add a point'); }
    if (act === 'unshape') { pushUndo(); const r = S.queueRect(o), c = S.tf(o, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); delete o.path; o.x = +c[0].toFixed(2); o.z = +c[1].toFixed(2); o.L = Math.max(2, +(r.x1 - r.x0).toFixed(1)); o.lanes = Math.max(1, Math.round((r.z1 - r.z0) / o.w)); commit('layout', { noUndo: true }); }
    if (act === 'gapsAuto') { pushUndo(); const n = autoGaps(o); commit('layout', { noUndo: true }); toast(n ? `${n} opening${n > 1 ? 's' : ''} added in front of the desks` : 'No desk the queue feeds stands beside its belt (within 2.5 m)'); }
    if (act === 'gapsClear') { pushUndo(); delete o.gaps; commit('layout', { noUndo: true }); }
    if (act === 'reverse') { pushUndo(); o.path.reverse(); commit('layout', { noUndo: true }); }
    return;
  }
  if (t.id === 'bUnd') pickFile('.json,application/json', importUnderlay, 'text');
  if (t.id === 'addLv') { pushUndo(); const top = store.scn.levels[store.scn.levels.length - 1]; let n = store.scn.levels.length; while (store.scn.levels.some(l => l.id === 'L' + n)) n++; store.scn.levels.push({ id: 'L' + n, name: 'Floor ' + n, elev: (+top.elev || 0) + 6 }); store.activeLv = 'L' + n; commit('layout', { noUndo: true }); toast('Floor added · it is now the floor you edit'); }
  if (t.dataset.dellv != null) {
    const L = store.scn.levels[+t.dataset.dellv]; const used = ['counters', 'kiosks', 'stations', 'queues', 'zones', 'objects', 'venues', 'entrances', 'exits'].some(k => store.scn[k].some(o => lvOfO(o) === L.id)) || store.scn.connectors.some(c => c.from === L.id || c.to === L.id);
    if (used) return toast('Move or delete everything on ' + (L.name || L.id) + ' first');
    pushUndo(); store.scn.levels.splice(+t.dataset.dellv, 1); commit('layout', { noUndo: true });
  }
  if (t.id === 'bClrU') { pushUndo(); store.scn.underlay = null; commit('layout', { noUndo: true }); toast('Underlay removed · Ctrl+Z to undo'); }
  if (t.id === 'bFitHall') fitHallToUnderlay();
}
export function setPath(obj, path, v) { const k = path.split('.'); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[isNaN(k[i]) ? k[i] : +k[i]]; o[isNaN(k[k.length - 1]) ? k[k.length - 1] : +k[k.length - 1]] = v; }
function viewCenter() { if (store.view === 'plan') return [plan.cx, plan.cz]; return [store.scn.hall.w / 2, store.scn.hall.d / 2]; }
export function addObject(kind, opt) {
  opt = opt || {}; pushUndo(); const c = opt.at ? [+opt.at[0].toFixed(1), +opt.at[1].toFixed(1)] : viewCenter(); let o, type;
  const P = store.scn.params;
  if (kind === 'counter' || kind === 'sbd') {
    type = 'counter'; const sbd = kind === 'sbd';
    o = { id: newId('C', store.scn.counters), name: String(store.scn.counters.length + 1), x: c[0], z: Math.min(c[1], 1.5), rot: 0, mode: sbd ? 'sbd' : 'manual', airlines: ['*'], hours: 'auto', positions: 1, tPax: sbd ? 35 : 70, tBag: sbd ? 45 : 22, cv: 0.4, failRate: sbd ? 0.07 : 0 };
    const last = store.scn.counters[store.scn.counters.length - 1]; if (last && !opt.at) { const p = S.tf(last, 2.8, 0); o.x = +p[0].toFixed(2); o.z = +p[1].toFixed(2); o.rot = last.rot; } else if (opt.at) o.z = c[1];
    store.scn.counters.push(o);
  } else if (kind === 'kiosk') {
    type = 'kiosk'; o = { id: newId('K', store.scn.kiosks), name: 'K' + (store.scn.kiosks.length + 1), x: c[0], z: c[1], rot: 90, active: true, tPax: 25, tBag: 22, cv: 0.35, failRate: 0.03 };
    const last = store.scn.kiosks[store.scn.kiosks.length - 1]; if (last && !opt.at) { const p = S.tf(last, -1.8, 0); o.x = +p[0].toFixed(2); o.z = +p[1].toFixed(2); o.rot = last.rot; }
    store.scn.kiosks.push(o);
  } else if (kind === 'queue') {
    type = 'queue'; const tp = QTEMPLATES[opt.tpl] || QTEMPLATES.s4;
    o = { id: newId('Q', store.scn.queues), name: 'Queue ' + (store.scn.queues.length + 1), kind: 'manual', x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, L: tp.L, lanes: tp.lanes, w: tp.w, flip: false, airlines: ['*'], targets: [], capOverride: 0 };
    store.scn.queues.push(o);
  } else if (kind === 'station') {
    type = 'station'; const k = opt.tpl || 'apv', t = S.STATION_TYPES[k];
    const n = store.scn.stations.filter(x => x.kind === k).length + 1;
    o = Object.assign({ id: newId('S', store.scn.stations), kind: k, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, active: true, hours: 'auto' }, clone(t), { name: k === 'gate' ? 'Gate ' + n : t.name + ' ' + n }); if (opt.flow) o.flow = opt.flow; store.scn.stations.push(o);
  } else if (kind === 'zone') {
    type = 'zone'; o = { id: newId('Z', store.scn.zones), name: (opt.tpl === 'meet' ? 'Welcomers area ' : 'Waiting area ') + (store.scn.zones.length + 1), kind: opt.tpl || 'schengen', x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, w: 20, d: 12 }; store.scn.zones.push(o);
  } else if (kind === 'object') {
    type = 'object'; const k = opt.tpl || 'planter', t = S.OBJ_TYPES[k];
    o = { id: newId('O', store.scn.objects), type: k, name: t.name, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, w: t.w, d: t.d }; store.scn.objects.push(o);
  } else if (kind === 'entrance') { type = 'entrance'; o = { id: newId('E', store.scn.entrances), name: 'Entrance ' + (store.scn.entrances.length + 1), x: c[0], z: opt.at ? c[1] : store.scn.hall.d, rot: 0, width: 6 }; store.scn.entrances.push(o); }
  else if (kind === 'venue') {
    type = 'venue'; const k = opt.tpl || 'shop', t = S.VENUE_TYPES[k];
    o = Object.assign(clone(t), { id: newId('V', store.scn.venues), kind: k, name: t.name, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, area: 'schengen', active: true }); store.scn.venues.push(o);
  } else if (kind === 'connector') {
    const [k, dir] = (opt.tpl || 'escalator:up').split(':'), t = S.CONNECTOR_TYPES[k];
    const i = store.scn.levels.findIndex(l => l.id === store.activeLv); if (store.scn.levels.length < 2) { undoStack.pop(); return toast('Add a second floor first (Building → Floors)'); }
    const from = i < store.scn.levels.length - 1 ? store.activeLv : store.scn.levels[i - 1].id, to = i < store.scn.levels.length - 1 ? store.scn.levels[i + 1].id : store.activeLv;
    type = 'connector'; o = Object.assign(clone(t), { id: newId('T', store.scn.connectors), kind: k, name: t.name + (k === 'escalator' ? (dir === 'up' ? ' up' : ' down') : ''), from, to, dir: dir || t.dir, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, active: true }); store.scn.connectors.push(o);
  }
  else { type = 'exit'; o = { id: newId('X', store.scn.exits), name: opt.tpl === 'arr' ? 'Arrivals exit ' + (store.scn.exits.length + 1) : 'To gates ' + (store.scn.exits.length + 1), x: opt.at ? c[0] : 0, z: c[1], rot: 90, width: 4 }; if (opt.tpl === 'arr') o.flow = 'arr'; store.scn.exits.push(o); }
  if (type !== 'connector') o.level = store.activeLv;
  store.sel = { type, id: o.id }; store.multi = [store.sel]; commit('layout', { noUndo: true }); showTab('insp');
  if (type === 'queue') toast('Queue added · drag from its yellow exit node onto the counters it feeds, or pick them in the Inspector');
  return o;
}
function splitQueue(q) {
  if (S.isCustomQ(q)) return toast('Draw separate queues instead'); const n = q.targets.length; if (n < 2) return toast('A queue needs at least two counters to split');
  pushUndo(); const i0 = store.scn.queues.indexOf(q); store.scn.queues.splice(i0, 1);
  const Li = Math.max(2, q.L / n - 0.6), made = [];
  // order targets left-to-right in the queue's frame
  const tg = q.targets.slice().sort((a, b) => { const A = findObj('counter', a) || findObj('kiosk', a), B = findObj('counter', b) || findObj('kiosk', b); return (A ? S.toLocal(q, A.x, A.z)[0] : 0) - (B ? S.toLocal(q, B.x, B.z)[0] : 0); });
  tg.forEach((t, i) => { const p = S.tf(q, -q.L / 2 + (i + 0.5) * q.L / n, 0); const nq = Object.assign(clone(q), { id: newId('Q', store.scn.queues), name: (q.name || 'Queue') + ' ' + (i + 1), x: +p[0].toFixed(2), z: +p[1].toFixed(2), L: +Li.toFixed(1), targets: [t] }); store.scn.queues.push(nq); made.push(nq); });
  store.sel = { type: 'queue', id: made[0].id }; commit('layout', { noUndo: true }); toast(`Split into ${n} individual queues · Ctrl+Z to undo`);
}
// ---- aligning and distributing several items
export function boxOf(s) {
  const o = findObj(s.type, s.id); if (!o) return null;
  const pts = POLY[s.type] ? o.points : S.rectCorners(o, objRect(s.type, o));
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  return { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
}
export function moveBy(s, dx, dz) {
  const o = findObj(s.type, s.id); if (!o) return;
  if (POLY[s.type]) o.points = o.points.map(p => [+(p[0] + dx).toFixed(2), +(p[1] + dz).toFixed(2)]);
  else { o.x = +(o.x + dx).toFixed(2); o.z = +(o.z + dz).toFixed(2); }
}
export function alignSel(how) {
  const L = selList().map(s => ({ s, b: boxOf(s) })).filter(x => x.b); if (L.length < 2) return toast('Select two or more things first');
  pushUndo();
  const min = k => Math.min(...L.map(x => x.b[k])), max = k => Math.max(...L.map(x => x.b[k]));
  if (how === 'left') { const v = min('x0'); L.forEach(x => moveBy(x.s, v - x.b.x0, 0)); }
  else if (how === 'right') { const v = max('x1'); L.forEach(x => moveBy(x.s, v - x.b.x1, 0)); }
  else if (how === 'cx') { const v = (min('x0') + max('x1')) / 2; L.forEach(x => moveBy(x.s, v - x.b.cx, 0)); }
  else if (how === 'top') { const v = min('z0'); L.forEach(x => moveBy(x.s, 0, v - x.b.z0)); }
  else if (how === 'bottom') { const v = max('z1'); L.forEach(x => moveBy(x.s, 0, v - x.b.z1)); }
  else if (how === 'cz') { const v = (min('z0') + max('z1')) / 2; L.forEach(x => moveBy(x.s, 0, v - x.b.cz)); }
  else if (how === 'dx' || how === 'dz') {
    const k = how === 'dx' ? 'cx' : 'cz'; L.sort((a, b) => a.b[k] - b.b[k]); const a = L[0].b[k], b = L[L.length - 1].b[k], st = (b - a) / (L.length - 1);
    L.forEach((x, i) => moveBy(x.s, k === 'cx' ? a + i * st - x.b.cx : 0, k === 'cz' ? a + i * st - x.b.cz : 0));
  } else if (how === 'gap') {
    L.sort((a, b) => a.b.x0 - b.b.x0); const tot = L.reduce((t, x) => t + x.b.x1 - x.b.x0, 0), span = L[L.length - 1].b.x1 - L[0].b.x0, gap = (span - tot) / (L.length - 1);
    let at = L[0].b.x0; L.forEach(x => { moveBy(x.s, at - x.b.x0, 0); at += x.b.x1 - x.b.x0 + gap; });
  }
  commit('layout', { noUndo: true });
}
export function selectAllOnFloor() {
  const out = []; for (const t of Object.keys(TYPE_NAMES)) for (const o of coll(t)) if (t === 'connector' ? (o.from === store.activeLv || o.to === store.activeLv) : lvOfO(o) === store.activeLv) out.push({ type: t, id: o.id });
  store.multi = out; store.sel = out[out.length - 1] || null; buildSelection(); buildLinks(); renderSelCard(); renderOutline(); toast(out.length + ' selected');
}
// ---- canvas tools
export function setToolUI(t) { document.querySelectorAll<HTMLElement>('.tools button[data-tool]').forEach(b => { const k = b.dataset.tool; if (k === 'snap') b.setAttribute('aria-pressed', String(!!store.snap)); else if (k === 'grid') b.setAttribute('aria-pressed', String(store.showGrid)); else if (k === 'labels') b.setAttribute('aria-pressed', String(store.showLabels)); else if (k !== 'fit') b.setAttribute('aria-pressed', String(k === t)); }); canvas.style.cursor = t === 'pan' ? 'grab' : t === 'measure' || t === 'dimension' || t === 'wall' || t === 'queue' || t === 'path' ? 'crosshair' : ''; }
export function setTool(t) {
  if (t === 'wall' || t === 'queue' || t === 'path') { if (store.mode !== 'design') return; startDraw(t); return; }
  if (store.drawMode) cancelDraw();
  store.tool = t; if (t !== 'measure') store.measure = null; setToolUI(t);
}
