// Operations table (Simulate): every unit's opening, staffing and timings in one place.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { store } from '../state';
import { isSelected } from '../app';
import { $, S, esc } from '../util';

// ---- operations table (Simulate): every unit's opening, staffing and timings in one place
function opsIn(o, type, p, t, v, cls?, extra?) { return `<input ${t === 'str' ? '' : 'type="number"'} class="${cls || ''}" data-o="${type}|${esc(o.id)}|${p}|${t}" value="${esc(v)}" ${extra || ''}>`; }
function opsChk(o, type, p) { return `<input type="checkbox" data-o="${type}|${esc(o.id)}|${p}|bool" ${o[p] !== false ? 'checked' : ''}>`; }
const HOURS_TIP = 'auto = follows the flights · demand = opened and closed by queue length · closed · or times like 04:30-09:00@3, 09:00-13:00@1 (@ = how many positions or lanes are staffed)';
function hoursIn(o, type) { const v = o.hours == null ? 'auto' : o.hours, P = S.parseHours(v); return `<input class="h${P && P.bad ? ' bad' : ''}" data-o="${type}|${esc(o.id)}|hours|str" value="${esc(v)}" title="${esc(HOURS_TIP)}" list="hoursList">`; }
function relIn(o, type, on) { return on ? [opsIn(o, type, 'mtbf', 'num', o.mtbf || 0, '', 'min="0" step="1" title="Mean hours of running between breakdowns (0 = never breaks)"'), opsIn(o, type, 'mttr', 'num', o.mttr || 0, '', 'min="0" step="1" title="Mean minutes to repair"')] : ['—', '—']; }
export function renderOps() {
  const el = $('p-ops'); if (!el) return;
  const row = (type, o, cells) => `<tr data-ot="${type}" data-oid="${esc(o.id)}"><td><a href="#" data-loc="1">${esc(o.name || o.id)}</a></td>${cells.map(c => `<td${c.n ? ' class="n"' : ''}>${c.h != null ? c.h : c}</td>`).join('')}</tr>`;
  const grp = (title, key, head, rows, bulk?) => rows.length ? `<div class="grp"><h3>${esc(title)} <span class="note" style="font-weight:500">${rows.length}</span></h3>${bulk ? `<span class="row"><button class="btn sm" data-bulk="${key}|on">Open all</button><button class="btn sm" data-bulk="${key}|off">Close all</button></span>` : ''}</div><div class="scroll"><table><thead><tr><th>Name</th>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '';
  const pct = v => Math.round((v || 0) * 100), P = store.scn.params;
  let html = `<p class="note" style="margin-top:0">How each unit runs today. <b>Hours</b>: auto follows the flights; <b>demand</b> lets a supervisor open and close lanes as the queue grows and shrinks; or times like <b>05:00-09:00@3, 09:00-13:00@1</b> (@ = staffed positions or lanes). Times in seconds. <b>MTBF</b>: hours between breakdowns (0 = never), <b>Fix</b>: minutes to repair. Click a name to find it on the plan.</p>
  <datalist id="hoursList"><option value="auto"><option value="demand"><option value="closed"><option value="04:30-12:00"><option value="04:30-09:00@3, 09:00-13:00@1"></datalist>
  <div class="card" style="padding:9px 10px"><b>Rules for the day</b>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Equipment breakdowns<select data-pk="breakdowns" data-t="bool"><option value="true" ${P.breakdowns !== false ? 'selected' : ''}>Happen</option><option value="false" ${P.breakdowns === false ? 'selected' : ''}>Never</option></select></label>
      <label class="fld">Staff finish a passenger caught by a breakdown (s)<input type="number" data-pk="helpPax" data-t="num" value="${P.helpPax}"></label>
      <label class="fld">Bag drop all down: send to a desk after (min)<input type="number" data-pk="sbdGiveUp" data-t="num" value="${P.sbdGiveUp}"></label>
      <label class="fld">On demand: staff arrive after (min)<input type="number" data-pk="staffDelay" data-t="num" value="${P.staffDelay}"></label>
      <label class="fld">On demand: close a lane after quiet (min)<input type="number" data-pk="staffClose" data-t="num" value="${P.staffClose}"></label>
    </div><p class="note" style="margin-bottom:0">On demand opens another lane when the expected wait passes 70% of the target in Passengers → Service targets, and closes one when it stays under a quarter of it. Desks given to each flight are set per airline (Schedule → Airlines) or per flight (⚙).</p></div>`;
  html += grp('Check-in desks and self bag drops', 'counter', ['Mode', 'Pos.', 'Hours', 's per passenger', 's/bag', 'Fail %', 'MTBF h', 'Fix min'], store.scn.counters.map(o => row('counter', o, [`<select data-o="counter|${esc(o.id)}|mode|str"><option value="manual" ${o.mode === 'manual' ? 'selected' : ''}>Agent</option><option value="sbd" ${o.mode === 'sbd' ? 'selected' : ''}>SBD</option><option value="closed" ${o.mode === 'closed' ? 'selected' : ''}>Closed</option></select>`, opsIn(o, 'counter', 'positions', 'int', o.positions, '', 'min="1" max="4"'), hoursIn(o, 'counter'), opsIn(o, 'counter', 'tPax', 'num', o.tPax), opsIn(o, 'counter', 'tBag', 'num', o.tBag), opsIn(o, 'counter', 'failRate', 'pct', pct(o.failRate))].concat(relIn(o, 'counter', o.mode === 'sbd')))));
  html += grp('Bag tag kiosks', 'kiosk', ['On', 'Hours', 's per passenger', 's/tag', 'Fail %', 'MTBF h', 'Fix min'], store.scn.kiosks.map(o => row('kiosk', o, [opsChk(o, 'kiosk', 'active'), hoursIn(o, 'kiosk'), opsIn(o, 'kiosk', 'tPax', 'num', o.tPax), opsIn(o, 'kiosk', 'tBag', 'num', o.tBag), opsIn(o, 'kiosk', 'failRate', 'pct', pct(o.failRate))].concat(relIn(o, 'kiosk', true)))), true);
  const kinds = [...new Set<any>(store.scn.stations.map(o => o.kind + (o.flow === 'arr' ? ':arr' : '')))];
  for (const k of kinds) {
    const [kind, fl] = k.split(':'), list = store.scn.stations.filter(o => o.kind === kind && ((o.flow === 'arr') === (fl === 'arr'))), T = S.STATION_TYPES[kind];
    const hasT = kind !== 'arrdoor' && kind !== 'carousel', isGate = kind === 'gate', rel = !!S.RELIAB[kind];
    const head = hasT ? ['On', isGate ? 'Scanners' : 'Pos.', 'Hours', 's per passenger', 'Problem %'].concat(rel ? ['MTBF h', 'Fix min'] : []) : ['On', kind === 'carousel' ? 'Bags/min' : 'Stand'];
    html += grp(T.name + (fl === 'arr' ? ' (arrivals)' : list.length > 1 ? 's' : ''), 'station:' + k, head, list.map(o => row('station', o, hasT ? [opsChk(o, 'station', 'active'), opsIn(o, 'station', 'positions', 'int', o.positions, '', 'min="1" max="4"'), isGate ? '<span class="note" title="Gates open for their flights">flights</span>' : hoursIn(o, 'station'), opsIn(o, 'station', 'tPax', 'num', o.tPax), opsIn(o, 'station', 'failRate', 'pct', pct(o.failRate))].concat(rel ? relIn(o, 'station', true) : []) : [opsChk(o, 'station', 'active'), kind === 'carousel' ? opsIn(o, 'station', 'feedRate', 'num', o.feedRate) : `<select data-o="station|${esc(o.id)}|mode|str"><option value="bridge" ${o.mode !== 'bus' ? 'selected' : ''}>Bridge</option><option value="bus" ${o.mode === 'bus' ? 'selected' : ''}>Bus</option></select>`])), true);
  }
  html += grp('Queues', 'queue', ['Next party goes to', 'Cap. override'], store.scn.queues.map(o => row('queue', o, [`<select data-o="queue|${esc(o.id)}|dispatch|str">${Object.entries<any>(S.DISPATCH).map(([k, l]) => `<option value="${k}" ${(o.dispatch || 'free') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`, opsIn(o, 'queue', 'capOverride', 'int', o.capOverride || 0)])));
  html += grp('Shops, food, toilets, lounges', 'venue', ['Open', 'Hours', 'Capacity', 'Spend €'], store.scn.venues.map(o => row('venue', o, [opsChk(o, 'venue', 'active'), hoursIn(o, 'venue'), o.kind === 'toilet' ? `L ${opsIn(o, 'venue', 'capF', 'int', o.capF, 'xs', 'title="Ladies\' places"')} G ${opsIn(o, 'venue', 'capM', 'int', o.capM, 'xs', 'title="Gents\' places"')}` : opsIn(o, 'venue', 'capacity', 'int', o.capacity), o.kind === 'shop' || o.kind === 'food' ? opsIn(o, 'venue', 'spend', 'num', o.spend) : ''])), true);
  html += grp('Stairs, escalators, lifts', 'connector', ['In service'], store.scn.connectors.map(o => row('connector', o, [opsChk(o, 'connector', 'active')])), true);
  el.innerHTML = `<div class="ops">${html}</div>`; markOpsRow();
}
export function markOpsRow() { const el = $('p-ops'); if (!el || el.hidden) return; el.querySelectorAll('tr[data-oid]').forEach(tr => tr.classList.toggle('sel', isSelected({ type: tr.dataset.ot, id: tr.dataset.oid }))); }
