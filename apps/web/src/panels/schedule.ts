// Schedule panel: departures and arrivals tables, and importing a schedule from any CSV (our format or an AODB export).
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { versionLabel } from '../version';
import { store } from '../state';
import { AREA_COL, commit, findObj, pushUndo, stripAssets, toast } from '../app';
import { offerFile } from '../files';
import { KIND_NAME } from './results';
import { $, PAL, S, esc, r1 } from '../util';

// ---------------------------------------------------------------- flights tab
export function renderFlights(withChart) {
  const P = store.scn.params, el = $('p-flights');
  const aOpts = code => store.scn.airlines.map(a => `<option value="${esc(a.code)}" ${a.code === code ? 'selected' : ''}>${esc(a.code)}</option>`).join('');
  const gates = store.scn.stations.filter(o => o.kind === 'gate');
  el.innerHTML = `
  <h3>Check-in window and show-up</h3>
  <div class="grid2">
    <label class="fld">Check-in opens (min before dep.)<input type="number" data-k="params.ciOpen" data-t="num" value="${P.ciOpen}"></label>
    <label class="fld">Check-in closes (min before dep.)<input type="number" data-k="params.ciClose" data-t="num" value="${P.ciClose}"></label>
    <label class="fld">Average arrival at terminal (min before dep.)<input type="number" data-k="params.showMean" data-t="num" value="${P.showMean}"></label>
    <label class="fld">Arrival spread (± min)<input type="number" data-k="params.showSd" data-t="num" value="${P.showSd}"></label>
    <label class="fld">Demand scale (%)<input type="number" data-k="params.demandScale" data-t="pct" value="${Math.round(P.demandScale * 100)}"></label>
    <label class="fld">Days to simulate<input type="number" min="1" max="14" data-k="params.days" data-t="int" value="${P.days || 1}"></label>
    <label class="fld">Time spent before this model starts (min)<input type="number" min="0" max="240" data-k="params.upstreamMin" data-t="num" value="${P.upstreamMin || 0}"></label>
  </div>
  <p class="note">Modelling only part of the airport, for example the gate area? Departing passengers then come in through its entrance this many minutes after they would reach the terminal (time for check-in, security and the walk). 0 when the model starts at the kerb.</p>
  <p class="note">With more than one day the schedule repeats every day (a flight's ⚙ can limit it to some days). A time like 00:40+1 is 00:40 the next day; a 00:40 flight on day 1 checks in the evening before.</p>
  <h3>Passengers per 15 min <span class="note" style="font-weight:400"><span style="color:#257de0">■</span> into the terminal to fly · <span style="color:#b5179e">■</span> off arriving aircraft</span></h3><div class="fig" id="arrFig" style="height:150px"><svg></svg><div class="tip"></div></div>
  <h3>Airlines</h3>
  ${store.scn.airlines.map((a, i) => { const ap = (k, l, v, t, st?) => `<label class="fld">${l}<input type="number" ${st ? `step="${st}"` : ''} data-k="airlines.${i}.${k}" data-t="${t}" value="${v}"></label>`; return `<div class="card" style="padding:9px 10px;margin-bottom:6px">
    <div style="display:grid;grid-template-columns:54px minmax(0,1fr) 34px 26px;gap:6px;align-items:center">
      <input class="ti" data-k="airlines.${i}.code" data-t="str" value="${esc(a.code)}" aria-label="Code"><input class="ti" data-k="airlines.${i}.name" data-t="str" value="${esc(a.name)}" aria-label="Name">
      <input type="color" data-k="airlines.${i}.color" data-t="str" value="${esc(a.color)}" style="width:32px;height:30px;padding:0;border:0;background:none" aria-label="Colour"><button class="del" data-delA="${i}" title="Remove airline">×</button></div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Self bag drop<span style="height:32px;display:flex;align-items:center"><input type="checkbox" data-k="airlines.${i}.sbd" data-t="chk" ${a.sbd ? 'checked' : ''}></span></label>
      ${ap('sbdShare', 'SBD %', Math.round(a.sbdShare * 100), 'pct')}${ap('etagShare', 'E-tag %', Math.round(a.etagShare * 100), 'pct')}${ap('bagsPerPax', 'Bags per passenger', a.bagsPerPax, 'num', '0.05')}
      ${ap('bagless', 'No bags %', Math.round(a.bagless * 100), 'pct')}${ap('bpShare', 'BP at counter %', Math.round(a.bpShare * 100), 'pct')}${ap('euShare', 'EU passport %', Math.round(a.euShare * 100), 'pct')}</div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Boarding<select data-k="airlines.${i}.boardModel" data-t="str">${[['free', 'Free for all'], ['groups', 'Groups'], ['zones', 'Back to front']].map(([v, l]) => `<option value="${v}" ${a.boardModel === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${ap('groups', 'Groups / zones', a.groups, 'int')}${ap('priorityShare', 'Priority %', Math.round(a.priorityShare * 100), 'pct')}${ap('callInterval', 'Call gap (min)', a.callInterval, 'num', '0.5')}
      ${ap('boardStart', 'Boarding from (min)', a.boardStart, 'num')}${ap('boardClose', 'Gate closes (min)', a.boardClose, 'num')}
      <label class="fld">Early at gate<select data-k="airlines.${i}.strict" data-t="bool"><option value="false" ${!a.strict ? 'selected' : ''}>Boarded anyway</option><option value="true" ${a.strict ? 'selected' : ''}>Sent back</option></select></label>
      ${ap('ignoreShare', 'Ignore call %', Math.round(a.ignoreShare * 100), 'pct')}${ap('loungeShare', 'Lounge access %', Math.round((a.loungeShare || 0) * 100), 'pct')}</div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Check-in desks<select data-k="airlines.${i}.ciAlloc" data-t="str"><option value="airline" ${a.ciAlloc !== 'flight' ? 'selected' : ''}>Shared by the airline</option><option value="flight" ${a.ciAlloc === 'flight' ? 'selected' : ''}>Given to each flight</option></select></label>
      ${a.ciAlloc === 'flight' ? ap('ciDesks', 'Desks per flight', a.ciDesks || 2, 'int') : ''}
      ${ap('loadFactor', 'Load factor %', Math.round((a.loadFactor != null ? a.loadFactor : 0.8) * 100), 'pct')}
      ${[['ciOpen', 'Check-in opens (min)'], ['ciClose', 'Check-in closes (min)'], ['showMean', 'Arrive before dep. (min)'], ['showSd', 'Arrival spread (± min)']].map(([k, l]) => `<label class="fld">${l}<input type="number" data-k="airlines.${i}.${k}" data-t="numb" value="${a[k] == null ? '' : a[k]}" placeholder="${P[k]}"></label>`).join('')}</div>
    <div class="note" style="margin:8px 0 2px;font-weight:600">Its arriving flights (blank = settings for all arrivals)</div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;align-items:end">
      ${[['arrBagShare', 'With checked bags %', 1], ['arrBagsPerPax', 'Bags per passenger', 0], ['bagFirst', 'First bag (min)', 0], ['unloadRate', 'Unloading (bags/min)', 0], ['deboardRate', 'Deboarding (passengers per minute)', 0], ['meetShare', 'Met by welcomers %', 1], ['customsShare', 'Customs checks %', 1]].map(([k, l, pc]) => `<label class="fld">${l}<input type="number" step="any" data-k="airlines.${i}.${k}" data-t="${pc ? 'pctb' : 'numb'}" value="${a[k] == null ? '' : pc ? r1(a[k] * 100) : a[k]}" placeholder="${k === 'customsShare' ? 'by Schengen' : pc ? r1(P[k] * 100) : P[k]}"></label>`).join('')}</div></div>`; }).join('')}
  <p class="note">Every flight of an airline uses its settings unless the flight overrides them (⚙ in the departures table). Load factor turns seats into passengers when a flight has no passenger number. Check-in and arrival times left blank use the scenario values above. SBD % = passengers with bags who use self bag drop, when the airline has it. E-tag % = of those, who skip the bag tag kiosk. No bags % = already checked in online; of those, BP at counter % still queue at a counter for a printed boarding pass. Ignore their call % = passengers who go to the gate early; a strict airline sends them back to wait.</p>
  <div class="row" style="margin-top:6px"><button class="btn sm" id="addA">Add airline</button></div>
  <h3>Departures (${store.scn.flights.length} flights, ${store.scn.flights.reduce((s, f) => s + S.flightPax(store.scn, f), 0)} passengers)</h3>
  <datalist id="acList">${Object.entries<any>(S.AC_TYPES).map(([k, a]) => `<option value="${k}">${esc(a.name)} · ${a.seats} seats</option>`).join('')}</datalist>
  ${(() => { const i = store.scn.flights.findIndex(f => f.id === store.openFlight); return i >= 0 ? flightPanel(store.scn.flights[i], i) : ''; })()}
  <div class="row" style="margin-bottom:8px"><button class="btn sm" id="addF">Add departure</button><button class="btn sm" id="sortF">Sort by time</button><button class="btn sm" id="impF">Import CSV…</button><button class="btn sm" id="expF">Export CSV</button></div>
  <div class="scroll"><table style="min-width:470px"><thead><tr><th>Flight</th><th>Airline</th><th>Departs</th><th>Aircraft</th><th class="n" title="Blank = seats × load factor">Passengers</th><th>Gate</th><th title="Schengen">Sch.</th><th></th><th></th></tr></thead><tbody>
  ${store.scn.flights.map((f, i) => { const auto = store.sim && store.sim.gateOf[f.id] ? (findObj('station', store.sim.gateOf[f.id]) || {}).name : ''; const nOv = Object.keys(f.over || {}).filter(k => f.over[k] != null && f.over[k] !== '').length; const fpx = S.flightPax(store.scn, Object.assign({}, f, { pax: '' })); return `<tr${store.colorBy === 'flight' ? ` style="box-shadow:inset 3px 0 ${store.flightCol[f.id] || 'transparent'}"` : ''}><td><input data-k="flights.${i}.id" data-t="str" value="${esc(f.id)}"></td><td><select data-k="flights.${i}.airline" data-t="str">${aOpts(f.airline)}</select></td><td><input type="time" data-k="flights.${i}.std" data-t="str" value="${esc(f.std)}"></td><td style="width:62px"><input list="acList" data-k="flights.${i}.acType" data-t="str" value="${esc(f.acType || '')}" placeholder="type"></td><td style="width:58px"><input type="number" data-k="flights.${i}.pax" data-t="intb" value="${f.pax === '' || f.pax == null ? '' : f.pax}" placeholder="${fpx || ''}" title="${fpx ? 'Blank = ' + fpx + ' (seats × load factor)' : 'Set an aircraft type or seats to work it out'}"></td><td style="width:78px"><select data-k="flights.${i}.gate" data-t="str"><option value="">auto${auto ? ' · ' + esc(auto) : ''}</option>${gates.map(g => `<option value="${esc(g.id)}" ${f.gate === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></td><td><input type="checkbox" data-k="flights.${i}.schengen" data-t="chk" ${f.schengen !== false ? 'checked' : ''} style="width:18px"></td><td><button class="del" data-ovf="${esc(f.id)}" title="Flight settings${nOv ? ' (' + nOv + ' overridden)' : ''}" style="${nOv ? 'color:var(--acc);font-weight:700' : ''}">⚙${nOv || ''}</button></td><td><button class="del" data-delF="${i}" title="Remove flight">×</button></td></tr>`; }).join('')}
  </tbody></table></div>
  <h3>Arrivals (${store.scn.arrivals.length} flights, ${store.scn.arrivals.reduce((t, f) => t + S.flightPax(store.scn, f), 0)} passengers)</h3>
  <p class="note" style="margin-top:0">Passengers get off at an arrival door, go through the one-way gate (Schengen) or passport control (non-Schengen), wait at one carousel for their bags, may be stopped by customs, and leave by an arrivals exit.</p>
  <div class="card" style="padding:9px 10px;margin:0 0 8px"><b>For all arrivals</b> <span class="note">(a flight's ⚙ overrides these)</span>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
    ${[['arrDoorOpen', 'Doors open after arrival (min)', 'num'], ['deboardRate', 'Deboarding (passengers per minute)', 'num'], ['bagFirst', 'First bag on belt (min after arrival)', 'num'], ['unloadRate', 'Unloading (bags per min)', 'num'], ['arrBagShare', 'Passengers with checked bags %', 'pct'], ['arrBagsPerPax', 'Bags per passenger with bags', 'num'],
      ['customsSch', 'Customs checks, Schengen %', 'pct1'], ['customsNonSch', 'Customs checks, non-Schengen %', 'pct1'], ['pickupSec', 'Taking a bag off the belt (s)', 'num'], ['busCap', 'Bus capacity (passengers)', 'int'], ['busRide', 'Bus ride (min)', 'num'], ['busGap', 'Time between buses (min)', 'num'],
      ['meetShare', 'Parties met by welcomers %', 'pct'], ['meetMax', 'Welcomers per party, up to', 'int'], ['meetEarlyMin', 'Welcomers come early, from (min)', 'num'], ['meetEarlyMax', '… up to (min)', 'num'], ['greetMin', 'Greeting takes, from (min)', 'num'], ['greetMax', '… up to (min)', 'num']]
      .map(([k, l, t]) => `<label class="fld">${l}<input type="number" step="any" data-k="params.${k}" data-t="${t === 'pct1' ? 'pct' : t}" value="${t === 'pct' || t === 'pct1' ? r1(P[k] * 100) : P[k]}"></label>`).join('')}</div></div>
  ${(() => { const i = store.scn.arrivals.findIndex(f => f.id === store.openArr); return i >= 0 ? arrPanel(store.scn.arrivals[i], i) : ''; })()}
  <div class="row" style="margin:6px 0 8px"><button class="btn sm" id="addR">Add arrival</button></div>
  <div class="scroll"><table style="min-width:430px"><thead><tr><th>Flight</th><th>Airline</th><th>Arrives</th><th>Aircraft</th><th class="n">Passengers</th><th title="Schengen">Sch.</th><th></th><th></th></tr></thead><tbody>
  ${store.scn.arrivals.map((f, i) => { const nOv = Object.keys(f.over || {}).filter(k => f.over[k] != null && f.over[k] !== '').length + (f.door ? 1 : 0) + (f.carousel ? 1 : 0); const fpx = S.flightPax(store.scn, Object.assign({}, f, { pax: '' })); return `<tr${store.colorBy === 'flight' ? ` style="box-shadow:inset 3px 0 ${store.flightCol[f.id] || 'transparent'}"` : ''}><td><input data-k="arrivals.${i}.id" data-t="str" value="${esc(f.id)}"></td><td><select data-k="arrivals.${i}.airline" data-t="str">${aOpts(f.airline)}</select></td><td><input type="time" data-k="arrivals.${i}.sta" data-t="str" value="${esc(f.sta)}"></td><td style="width:62px"><input list="acList" data-k="arrivals.${i}.acType" data-t="str" value="${esc(f.acType || '')}" placeholder="type"></td><td style="width:58px"><input type="number" data-k="arrivals.${i}.pax" data-t="intb" value="${f.pax === '' || f.pax == null ? '' : f.pax}" placeholder="${fpx || ''}"></td><td><input type="checkbox" data-k="arrivals.${i}.schengen" data-t="chk" ${f.schengen !== false ? 'checked' : ''} style="width:18px"></td><td><button class="del" data-ova="${esc(f.id)}" title="Flight settings" style="${nOv ? 'color:var(--acc);font-weight:700' : ''}">⚙${nOv || ''}</button></td><td><button class="del" data-delR="${i}" title="Remove flight">×</button></td></tr>`; }).join('')}
  </tbody></table></div>`;
  drawArrivals();
}
const ARR_FIELDS = [['arrDoorOpen', 'Doors open after arrival (min)', 'num'], ['deboardRate', 'Deboarding (passengers per minute)', 'num'], ['bagFirst', 'First bag (min after arrival)', 'num'], ['unloadRate', 'Unloading (bags/min)', 'num'], ['arrBagShare', 'With checked bags %', 'pct'], ['arrBagsPerPax', 'Bags per passenger', 'num'], ['customsShare', 'Customs checks %', 'pct'], ['meetShare', 'Met by welcomers %', 'pct'], ['loadFactor', 'Load factor %', 'pct']];
function arrPanel(f, i) {
  const base = S.flightParams(store.scn, Object.assign({}, f, { over: {} })), ov = f.over || {}, ac = S.acInfo(f.acType);
  const show = (v, t) => v == null || v === '' ? '' : t === 'pct' ? r1(v * 100) : v;
  const doors = store.scn.stations.filter(o => o.kind === 'arrdoor'), belts = store.scn.stations.filter(o => o.kind === 'carousel');
  const autoD = store.sim && store.sim.doorOf[f.id] ? (findObj('station', store.sim.doorOf[f.id]) || {}).name : '', autoB = store.sim && store.sim.carOf[f.id] ? (findObj('station', store.sim.carOf[f.id]) || {}).name : '';
  return `<div class="card" id="ovCardA" style="padding:9px 10px;margin:0 0 8px;border-color:var(--acc)">
    <b>Arrival ${esc(f.id)} · ${esc(f.sta)}</b><p class="note" style="margin:2px 0 0">Grey values come from the settings for all arrivals (or airline ${esc(f.airline)}). Type a value to change it for this flight only.</p>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Door<select data-k="arrivals.${i}.door" data-t="str"><option value="">auto${autoD ? ' · ' + esc(autoD) : ''}</option>${doors.map(d => `<option value="${esc(d.id)}" ${f.door === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
      <label class="fld">Baggage belt<select data-k="arrivals.${i}.carousel" data-t="str"><option value="">auto${autoB ? ' · ' + esc(autoB) : ''}</option>${belts.map(d => `<option value="${esc(d.id)}" ${f.carousel === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
      <label class="fld">Seats<input type="number" data-k="arrivals.${i}.seats" data-t="intb" value="${f.seats == null ? '' : f.seats}" placeholder="${ac ? ac.seats + ' (' + esc(ac.name) + ')' : 'from type'}"></label>
      <label class="fld">From<input data-k="arrivals.${i}.from" data-t="str" value="${esc(f.from || '')}" placeholder="airport"></label>
      ${ARR_FIELDS.map(([k, l, t]) => `<label class="fld">${l}<input type="number" step="any" data-ova2="${i}.${k}" data-t="${t}" value="${show(ov[k], t)}" placeholder="${show(base[k], t)}"${ov[k] != null && ov[k] !== '' ? ' style="border-color:var(--acc)"' : ''}></label>`).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn sm" data-ovaclear="${i}">Clear overrides</button><button class="btn sm" data-ova="${esc(f.id)}">Close</button></div></div>`;
}
const FLIGHT_FIELDS: any[] = [
  ['Passengers', [['seats', 'Seats', 'intb'], ['loadFactor', 'Load factor %', 'pct'], ['to', 'Destination', 'str']]],
  ['Arrival at the terminal and check-in', [['showMean', 'Arrive before dep. (min)', 'num'], ['showSd', 'Spread (± min)', 'num'], ['ciOpen', 'Check-in opens (min)', 'num'], ['ciClose', 'Check-in closes (min)', 'num']]],
  ['Check-in desks', [['ciAlloc', 'Desks', 'alloc'], ['ciDesks', 'Desks for this flight', 'int'], ['ciList', 'Which desks (e.g. 4-5)', 'strov']]],
  ['Bags and documents', [['sbd', 'Self bag drop', 'yn'], ['sbdShare', 'SBD %', 'pct'], ['etagShare', 'E-tag %', 'pct'], ['bagless', 'No bags %', 'pct'], ['bagsPerPax', 'Bags per passenger', 'num'], ['bpShare', 'BP at counter %', 'pct'], ['euShare', 'EU passport %', 'pct'], ['loungeShare', 'Lounge %', 'pct']]],
  ['Boarding', [['boardModel', 'Model', 'model'], ['groups', 'Groups / zones', 'int'], ['priorityShare', 'Priority %', 'pct'], ['callInterval', 'Call gap (min)', 'num'], ['boardStart', 'Boarding from (min)', 'num'], ['boardClose', 'Gate closes (min)', 'num'], ['strict', 'Early at gate', 'strict'], ['ignoreShare', 'Ignore call %', 'pct']]]
];
function flightPanel(f, i) {
  const base = S.flightParams(store.scn, Object.assign({}, f, { over: {} })), ov = f.over || {}, ac = S.acInfo(f.acType);
  const show = (v, t) => v == null || v === '' ? '' : t === 'pct' ? Math.round(v * 100) : v;
  const sel = (k, opts) => `<select data-ov="${i}.${k}" data-t="${k === 'boardModel' || k === 'ciAlloc' ? 'str' : 'bool'}"><option value="">${esc(opts.find(o => String(o[0]) === String(base[k]))?.[1] || '')} ·airline</option>${opts.map(([v, l]) => `<option value="${v}" ${ov[k] !== undefined && ov[k] !== null && String(ov[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const inp = ([k, l, t]) => {
    if (k === 'seats') return `<label class="fld">${l}<input type="number" data-k="flights.${i}.seats" data-t="intb" value="${f.seats == null ? '' : f.seats}" placeholder="${ac ? ac.seats + ' (' + esc(ac.name) + ')' : 'from type'}"></label>`;
    if (k === 'to') return `<label class="fld">${l}<input data-k="flights.${i}.to" data-t="str" value="${esc(f.to || '')}" placeholder="airport"></label>`;
    if (t === 'yn') return `<label class="fld">${l}${sel(k, [['true', 'Yes'], ['false', 'No']])}</label>`;
    if (t === 'strict') return `<label class="fld">${l}${sel(k, [['false', 'Boarded anyway'], ['true', 'Sent back']])}</label>`;
    if (t === 'alloc') return `<label class="fld">${l}${sel(k, [['airline', 'Shared by the airline'], ['flight', 'Given to each flight']])}</label>`;
    if (t === 'strov') return `<label class="fld">${l}<input data-ov="${i}.${k}" data-t="str" value="${esc(ov[k] || '')}" placeholder="${esc(base[k] || 'chosen by the sim')}"${ov[k] ? ' style="border-color:var(--acc)"' : ''}></label>`;
    if (t === 'model') return `<label class="fld">${l}${sel(k, [['free', 'Free for all'], ['groups', 'Groups'], ['zones', 'Back to front']])}</label>`;
    return `<label class="fld">${l}<input type="number" step="any" data-ov="${i}.${k}" data-t="${t}" value="${show(ov[k], t)}" placeholder="${show(base[k], t)}"${ov[k] != null && ov[k] !== '' ? ' style="border-color:var(--acc)"' : ''}></label>`;
  };
  return `<div class="card" id="ovCard" style="padding:9px 10px;margin:0 0 8px;border-color:var(--acc)">
    <b>Flight ${esc(f.id)} · ${esc(f.std)}</b><p class="note" style="margin:2px 0 0">Grey values come from airline ${esc(f.airline)}. Type a value to change it for this flight only; clear it to go back to the airline's.</p>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;align-items:end;margin-top:6px"><label class="fld">Flies on days <span class="note">blank = every day</span><input data-k="flights.${i}.days" data-t="str" value="${esc(f.days || '')}" placeholder="e.g. 1,3 or 2-5"></label></div>
    ${FLIGHT_FIELDS.map(([h, fs]) => `<div class="note" style="margin:8px 0 2px;font-weight:600">${h}</div><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;align-items:end">${fs.map(inp).join('')}</div>`).join('')}
    <div class="row" style="margin-top:8px"><button class="btn sm" data-ovclear="${i}">Clear overrides</button><button class="btn sm" data-ovf="${esc(f.id)}">Close</button></div></div>`;
}
function drawArrivals() {
  const fig = $('arrFig'); if (!fig || !store.sim) return;
  const svg = fig.querySelector('svg'), tip = fig.querySelector('.tip');
  const t0 = store.sim.t0, t1 = store.sim.t1, bin = 900, n = Math.ceil((t1 - t0) / bin), counts = new Array(n).fill(0), arrC = new Array(n).fill(0);
  for (const a of store.sim.arrivals) { if (a.greeter) continue; const k = Math.floor((a.t - t0) / bin); if (k >= 0 && k < n) (a.arr ? arrC : counts)[k] += a.shape.size; }
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (W < 50 || H < 50) return; const pl = 30, pb = 18, pt = 6, mx = Math.max(10, ...counts.map((c, i) => c + arrC[i])), bw = (W - pl) / n;
    let s = '';
    for (let v = 0; v <= mx; v += Math.ceil(mx / 4 / 10) * 10) { const y = pt + (H - pt - pb) * (1 - v / mx); s += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${pl - 4}" y="${y + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity=".6">${v}</text>`; }
    counts.forEach((c, i) => { const h = (H - pt - pb) * c / mx, h2 = (H - pt - pb) * arrC[i] / mx; s += `<rect x="${pl + i * bw + 1}" y="${H - pb - h}" width="${Math.max(1, bw - 2)}" height="${h}" rx="2" fill="#257de0" data-i="${i}"/>`; if (h2 > 0) s += `<rect x="${pl + i * bw + 1}" y="${H - pb - h - h2 - (h > 0 ? 2 : 0)}" width="${Math.max(1, bw - 2)}" height="${h2}" rx="2" fill="${AREA_COL.arrivals}" data-i="${i}"/>`; });
    for (let i = 0; i < n; i += 4) s += `<text x="${pl + i * bw}" y="${H - 4}" font-size="10" fill="currentColor" opacity=".6">${S.fmtT(t0 + i * bin).replace(/:\d\d$/, "")}</text>`;
    svg.innerHTML = s;
  };
  draw(); new ResizeObserver(draw).observe(svg);
  svg.onmousemove = e => { const i = e.target.dataset && e.target.dataset.i; if (i == null) { tip.style.display = 'none'; return; } tip.style.display = 'block'; tip.textContent = `${S.fmtT(t0 + i * bin).replace(/:\d\d$/, "")}–${S.fmtT(t0 + (+i + 1) * bin).replace(/:\d\d$/, "")} · ${counts[i]} departing, ${arrC[i]} arriving`; const r = fig.getBoundingClientRect(); tip.style.left = Math.min(r.width - 150, e.clientX - r.left + 8) + 'px'; tip.style.top = (e.clientY - r.top - 30) + 'px'; };
  svg.onmouseleave = () => { tip.style.display = 'none'; };
}
export function renameAirline(old, nw) {
  if (old === nw || store.scn.airlines.some(a => a.code === nw)) return;
  store.scn.airlines.forEach(a => { if (a.code === old) a.code = nw; });
  store.scn.flights.concat(store.scn.arrivals).forEach(f => { if (f.airline === old) f.airline = nw; });
  store.scn.counters.concat(store.scn.queues).forEach(o => { o.airlines = (o.airlines || []).map(c => c === old ? nw : c); });
}
// ---- schedule import: any CSV (our own format, or an AODB export) with a column-mapping step
const CSV_FIELDS = [
  ['type', 'Arrival / departure', ['type', 'adi', 'a/d', 'arr/dep', 'direction', 'movement', 'flight type', 'leg']],
  ['flight', 'Flight number', ['flight', 'flight no', 'flightno', 'flight number', 'flt', 'callsign', 'id']],
  ['airline', 'Airline', ['airline', 'carrier', 'operator', 'al', 'iata airline', 'icao airline']],
  ['date', 'Date', ['date', 'day', 'sdate', 'flight date', 'op date', 'schedule date']],
  ['time', 'Scheduled time', ['time', 'std', 'sta', 'sobt', 'sibt', 'scheduled', 'sched', 'stod', 'stoa', 'dep', 'arr']],
  ['pax', 'Passengers', ['pax', 'passengers', 'pax total', 'booked', 'total pax', 'pax booked', 'pax actual', 'load']],
  ['seats', 'Seats', ['seats', 'capacity', 'config', 'seat capacity']],
  ['acType', 'Aircraft type', ['ac type', 'a/c type', 'a/c', 'actype', 'aircraft type', 'aircraft', 'ac', 'equipment', 'eqp', 'type ac', 'act']],
  ['gate', 'Gate', ['gate', 'gate1', 'departure gate']],
  ['schengen', 'Schengen flag', ['schengen', 'sch', 'sector', 'region', 'flight category', 'border']],
  ['airport', 'Destination / origin', ['from_to', 'destination', 'dest', 'origin', 'orig', 'airport', 'route', 'ades', 'adep', 'to', 'from', 'routing']]
];
// ICAO country prefixes inside Schengen (2025: incl. Bulgaria and Romania); other 4-letter codes count as non-Schengen
const SCHENGEN_ICAO = ['EB', 'ED', 'ET', 'EE', 'EF', 'EH', 'EK', 'EL', 'EN', 'EP', 'ES', 'EV', 'EY', 'LB', 'LD', 'LE', 'LF', 'LG', 'LH', 'LI', 'LJ', 'LK', 'LM', 'LO', 'LP', 'LR', 'LS', 'LZ', 'BI', 'GC'];
function schengenOf(code) { const c = String(code || '').trim().toUpperCase(); if (!/^[A-Z]{4}$/.test(c)) return null; return SCHENGEN_ICAO.includes(c.slice(0, 2)); }
function parseCsv(txt) {
  const first = txt.split(/\r?\n/, 1)[0], cnt = ch => (first.match(new RegExp('\\' + ch, 'g')) || []).length;
  const sep = cnt('\t') > Math.max(cnt(';'), cnt(',')) ? '\t' : cnt(';') > cnt(',') ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep) { row.push(cell.trim()); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cell.trim()); cell = ''; if (row.some(c => c)) rows.push(row); row = []; } else cell += ch;
  }
  row.push(cell.trim()); if (row.some(c => c)) rows.push(row);
  return rows;
}
function guessMap(head) {
  const h: any = head.map(x => x.toLowerCase().replace(/[_\-.]+/g, ' ').trim()), used = new Set(), map = {};
  for (const [k, , al] of <any[]>CSV_FIELDS) { // exact names first, then "contains"
    let i = h.findIndex((x, j) => !used.has(j) && al.includes(x));
    if (i < 0) i = h.findIndex((x, j) => !used.has(j) && al.some(a => a.length > 2 && x.includes(a)));
    if (i >= 0) { map[k] = i; used.add(i); }
  }
  return map;
}
const dateOf = v => { const s = String(v || ''); let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = /(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return ''; };
const timeOf = v => { const s = String(v || ''); let m = /(?:^|[^\d])(\d{1,2})[:.h](\d{2})(?!\d)/.exec(' ' + s); if (m && +m[1] < 24) return m[1].padStart(2, '0') + ':' + m[2]; m = /^(\d{2})(\d{2})$/.exec(s.trim()); if (m && +m[1] < 24) return m[1] + ':' + m[2]; return ''; };
function csvRows(rows, map, opt) {
  const c = (r, k) => map[k] != null && map[k] >= 0 ? (r[map[k]] || '').trim() : '';
  const dep = [], arr = [], skipped = { date: 0, bad: 0 };
  for (const r of rows) {
    const time = timeOf(c(r, 'time')); if (!time) { skipped.bad++; continue; }
    const date = dateOf(c(r, 'date')) || dateOf(c(r, 'time')); if (opt.date && date && date !== opt.date) { skipped.date++; continue; }
    const fno = c(r, 'flight').toUpperCase().replace(/\s+/g, ''); let al = c(r, 'airline').toUpperCase();
    if (!al) { const m = /^([A-Z0-9]{2}[A-Z]?)\d/.exec(fno); al = m ? m[1] : ''; }
    if (!al) { skipped.bad++; continue; }
    const tv = c(r, 'type').toLowerCase(), isArr = map.type != null && map.type >= 0 ? /^(a|arr|i|in)/.test(tv) : opt.allArr;
    const ap = c(r, 'airport'); let sch;
    const sv = c(r, 'schengen'); if (sv) sch = !/^(n|no|0|false|non|i|int|x)/i.test(sv) || /^(s|schengen|y|yes|1|true)/i.test(sv) && !/non/i.test(sv);
    if (sch === undefined) { const g = schengenOf(ap); sch = g == null ? opt.schDefault : g; }
    const paxS = c(r, 'pax'), seatsS = c(r, 'seats'), ac = c(r, 'acType');
    const f: any = { id: fno || al + (dep.length + arr.length + 1), airline: al, pax: paxS === '' || isNaN(parseInt(paxS, 10)) ? '' : parseInt(paxS, 10), schengen: sch };
    if (seatsS && parseInt(seatsS, 10) > 0) f.seats = parseInt(seatsS, 10); if (ac) f.acType = (S.acInfo(ac) || { code: ac.toUpperCase() }).code;
    if (isArr) arr.push(Object.assign(f, { sta: time, from: ap }));
    else { const gn = c(r, 'gate'), gt = store.scn.stations.find(x => x.kind === 'gate' && (x.id === gn || x.name === gn || x.name === 'Gate ' + gn)); dep.push(Object.assign(f, { std: time, to: ap, gate: gt ? gt.id : '', over: {} })); }
  }
  // the same flight number twice on one day (e.g. two rotations): keep both, make ids unique
  const seen = {}; for (const f of dep.concat(arr)) { if (seen[f.id]) f.id = f.id + '/' + (++seen[f.id]); else seen[f.id] = 1; }
  return { dep, arr, skipped };
}
export function importCsv(txt) {
  const rows = parseCsv(txt); if (rows.length < 2) throw new Error('the file has no data rows');
  const head = rows[0], body = rows.slice(1), sig = head.join('|').toLowerCase();
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('checkin-sim-csvmap') || '{}'); } catch (e) { }
  const map = Object.assign(guessMap(head), saved[sig] || {});
  const opt = { date: '', schDefault: true, allArr: false };
  const dates = () => { const n = {}; for (const r of body) { const d = dateOf(map.date >= 0 ? r[map.date] : '') || dateOf(map.time >= 0 ? r[map.time] : ''); if (d) n[d] = (n[d] || 0) + 1; } return Object.entries<any>(n).sort(); };
  const render = () => {
    const ds = dates(); if (ds.length && !ds.some(d => d[0] === opt.date)) opt.date = ds.slice().sort((a, b) => b[1] - a[1])[0][0]; if (!ds.length) opt.date = '';
    const colOpts = k => `<option value="-1">— not in file —</option>` + head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h || 'column ' + (i + 1))} · e.g. ${esc((body.find(r => r[i]) || [])[i] || '')}</option>`).join('');
    const r = csvRows(body, map, opt);
    $('mapBody').innerHTML = `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 10px">${CSV_FIELDS.map(([k, l]) => `<label class="fld">${l}<select data-map="${k}">${colOpts(k)}</select></label>`).join('')}
      ${ds.length > 1 ? `<label class="fld">Day to simulate<select id="mapDate">${ds.map(([d, n]) => `<option value="${d}" ${d === opt.date ? 'selected' : ''}>${d} · ${n} rows</option>`).join('')}</select></label>` : ''}
      <label class="fld">Schengen when the file doesn't say<select id="mapSch"><option value="true" ${opt.schDefault ? 'selected' : ''}>Schengen</option><option value="false" ${!opt.schDefault ? 'selected' : ''}>Non-Schengen</option></select></label>
      ${map.type == null || map.type < 0 ? `<label class="fld">Rows are<select id="mapDir"><option value="d" ${!opt.allArr ? 'selected' : ''}>Departures</option><option value="a" ${opt.allArr ? 'selected' : ''}>Arrivals</option></select></label>` : ''}</div>
      <table style="margin-top:10px"><thead><tr><th>Flight</th><th>Airline</th><th>Time</th><th>Aircraft</th><th class="n">Passengers</th><th>Gate</th><th>Sch.</th></tr></thead><tbody>${r.dep.slice(0, 6).map(f => `<tr><td>${esc(f.id)}</td><td>${esc(f.airline)}</td><td>${f.std}</td><td>${esc(f.acType || '')}</td><td class="n">${f.pax === '' ? '<span class="note">' + (S.flightPax(store.scn, f) || '?') + '</span>' : f.pax}</td><td>${esc(f.gate || '')}</td><td>${f.schengen ? 'Y' : 'N'}</td></tr>`).join('')}</tbody></table>`;
    $('mapCount').textContent = `${r.dep.length} departures, ${r.arr.length} arrivals${r.skipped.date ? ` · ${r.skipped.date} rows on other days left out` : ''}${r.skipped.bad ? ` · ${r.skipped.bad} rows without a time or airline skipped` : ''}`;
    $('mapNote').textContent = 'Check which column holds what. Grey passenger numbers are worked out from seats × load factor. Destinations given as 4-letter ICAO codes set Schengen automatically. The mapping is remembered for files with the same columns.';
  };
  $('mapBody').onchange = e => { const t = e.target; if (t.dataset.map) map[t.dataset.map] = +t.value; if (t.id === 'mapDate') opt.date = t.value; if (t.id === 'mapSch') opt.schDefault = t.value === 'true'; if (t.id === 'mapDir') opt.allArr = t.value === 'a'; render(); };
  $('mapClose').onclick = () => $('mapModal').classList.remove('on');
  $('mapOk').onclick = () => {
    const r = csvRows(body, map, opt); if (!r.dep.length && !r.arr.length) return toast('Nothing to import with these columns');
    saved[sig] = map; try { localStorage.setItem('checkin-sim-csvmap', JSON.stringify(saved)); } catch (e) { }
    pushUndo();
    for (const f of r.dep.concat(r.arr)) if (!store.scn.airlines.some(a => a.code === f.airline)) store.scn.airlines.push(Object.assign({}, S.AIRLINE_DEFAULTS, { code: f.airline, name: 'Airline ' + f.airline, color: PAL[store.scn.airlines.length % PAL.length] }));
    if (r.dep.length) store.scn.flights = r.dep; if (r.arr.length) store.scn.arrivals = r.arr;
    $('mapModal').classList.remove('on'); commit('data', { noUndo: true }); renderFlights(true);
    toast(`${r.dep.length} departures and ${r.arr.length} arrivals imported${opt.date ? ' for ' + opt.date : ''} · Ctrl+Z to undo`, 4500);
  };
  render(); $('mapModal').classList.add('on');
}
export function exportCsv() {
  const g = id => (findObj('station', id) || {}).name || '', q = v => /[,"]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v;
  const rows = store.scn.flights.map(f => ['D', f.id, f.airline, f.std, f.pax === '' || f.pax == null ? '' : f.pax, f.seats || '', f.acType || '', g(f.gate), f.schengen !== false ? 'Y' : 'N', f.to || ''].map(q).join(','))
    .concat(store.scn.arrivals.map(f => ['A', f.id, f.airline, f.sta, f.pax, f.seats || '', f.acType || '', '', f.schengen !== false ? 'Y' : 'N', f.from || ''].map(q).join(',')));
  offerFile('flight-schedule.csv', 'type,flight,airline,time,pax,seats,ac_type,gate,schengen,from_to\n' + rows.join('\n') + '\n', 'Flight schedule');
}
// whole-day run off the main thread (falls back to the page if workers are blocked)
export function runFullDay(opts, other?) {
  const scnRun = other || store.scn;
  return new Promise((resolve, reject) => {
    let w; try { w = new Worker('worker.js'); } catch (e) { w = null; }
    const local = () => { try { const s = S.create(scnRun, { batch: true }); s.runToEnd(); resolve(s.results(opts)); } catch (e) { reject(e); } };
    if (!w) return setTimeout(local, 30);
    w.onmessage = e => { w.terminate(); e.data.ok ? resolve(e.data.results) : reject(new Error(e.data.error)); };
    w.onerror = () => { w.terminate(); local(); };
    w.postMessage({ id: 0, scenario: stripAssets(scnRun), opts });
  });
}
export async function buildReport() {
  const R = await runFullDay({ series: true, grids: true });
  const caps = {}; for (const k in store.ana.caps) caps[k] = store.ana.caps[k];
  return { schema: 'checkin-sim-report/2', app: 'paxtwin ' + versionLabel() + ' (engine ' + S.VERSION + ')', generated: new Date().toLocaleString(), scenario: store.scn, analysis: { warnings: store.ana.warnings, capacities: caps }, results: R, summaryMarkdown: summaryMd(R) };
}
export function arrivalsHtml(R, kp) {
  const A = R.arrivals; if (!A || !A.passengers) return '';
  const st = R.stages, ak = Object.keys(st).filter(k => k.startsWith('arr-'));
  return `<h3>Arrivals</h3><div class="kpis">
    ${kp('Arriving passengers', A.passengers, `${A.exited} out · ${A.stillInside} still inside`)}
    ${kp('Door to exit', A.doorToExitMin.mean + ' min', `95% within ${A.doorToExitMin.p95} min`)}
    ${kp('Waiting at the belt', A.waitForBagsMin.mean + ' min', `95% within ${A.waitForBagsMin.p95} min, for those with bags`, A.waitForBagsMin.p95 > 15 ? 'bad' : '')}
    ${kp('Customs checks', A.customsChecked, 'passengers stopped')}
    ${A.welcomers ? kp('Welcomers', A.welcomers.total, `peak ${A.welcomers.peakWaiting} waiting · mean wait ${A.welcomers.meanWaitMin} min`) : ''}</div>
  <div class="scroll"><table><thead><tr><th>Check</th><th class="n">Passengers</th><th class="n">Mean</th><th class="n">95%</th><th class="n">Max</th></tr></thead><tbody>${ak.map(k => `<tr><td>${esc(KIND_NAME[k.slice(4)] || k.slice(4))}</td><td class="n">${st[k].pax}</td><td class="n">${st[k].meanWait.toFixed(1)}</td><td class="n" style="${st[k].p95 > st[k].targetMin ? 'color:var(--bad);font-weight:700' : ''}">${st[k].p95.toFixed(1)}</td><td class="n">${st[k].maxWait.toFixed(1)}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">Minutes waiting. For baggage claim: from reaching the belt until the last bag of the party is on it.</p>
  <div class="scroll"><table><thead><tr><th>Flight</th><th>Arr.</th><th>Door</th><th>Belt</th><th class="n">Passengers</th><th class="n">Bags</th><th class="n">First / last bag</th><th class="n">First / last out</th><th class="n">Door→exit</th><th class="n">Belt wait</th></tr></thead><tbody>
  ${A.flights.map(f => `<tr><td>${esc(f.id)}${f.schengen ? '' : ' <span class="note">non-Sch.</span>'}</td><td>${esc(f.sta)}</td><td>${esc(f.door)}</td><td>${esc(f.carousel)}</td><td class="n">${f.pax}</td><td class="n">${f.bags}</td><td class="n">${f.firstBag}–${f.lastBag}</td><td class="n">${f.firstOut}–${f.lastOut}</td><td class="n">${f.meanDoorToExitMin}</td><td class="n">${f.meanWaitForBagsMin}</td></tr>`).join('')}</tbody></table></div>
  <div class="scroll"><table><thead><tr><th>Belt</th><th class="n">Flights</th><th class="n">Bags</th><th class="n">Most at once</th><th class="n">Peak people</th><th class="n">Mean wait</th><th class="n">95% wait</th></tr></thead><tbody>
  ${A.carousels.map(c => `<tr><td>${esc(c.name)}</td><td class="n">${c.flights}</td><td class="n">${c.bags}</td><td class="n">${c.mostFlightsAtOnce}</td><td class="n">${c.peakPeople}</td><td class="n">${c.meanWaitForBagsMin}</td><td class="n">${c.p95WaitForBagsMin}</td></tr>`).join('')}</tbody></table></div>`;
}
export function summaryMd(R) {
  const P = store.scn.params, L = [];
  L.push(`# Terminal flow simulation: ${store.scn.name}`, '', `Report schema checkin-sim-report/2. Floors: ${store.scn.levels.map(l => (l.name || l.id) + ' at ' + l.elev + ' m').join(', ')}. Building ${store.scn.hall.w} × ${store.scn.hall.d} m. Day ${R.simStart}–${R.simEnd}, ${store.scn.flights.length} departures (${store.scn.flights.filter(f => f.schengen === false).length} non-Schengen), ${R.passengers} passengers, seed ${P.seed}.`, '');
  L.push('## Journey', `- Boarded ${R.boarded}, missed their flight ${R.missedFlight}, sent back at the gate for boarding early ${R.rejectedAtGate}`, `- Kerb to aircraft: mean ${R.journeyMin.mean} min, 95% within ${R.journeyMin.p95} min; mean wait airside ${R.airsideDwellMin.mean} min`, `- Peak people: landside ${R.peakByArea.landside}, at APV/security/passport ${R.peakByArea.checks}, airside ${R.peakByArea.airside}`);
  R.zones.forEach(z => L.push(`- ${z.name}: ${z.seats} seats, peak ${z.peakPax} waiting, peak ${z.peakSeated} seated`));
  if ((R.venues || []).length) { L.push('', '## Shops, food, toilets, lounges', '| Venue | Kind | Visitors | Peak inside / capacity | Turned away | Toilet queue max (min) | Spend € |', '|---|---|---:|---:|---:|---:|---:|'); R.venues.forEach(v => L.push(`| ${v.name} | ${v.kind} | ${v.visitors} | ${v.peakInside} / ${v.capacity} | ${v.turnedAway} | ${v.kind === 'toilet' ? (v.ladies ? `ladies ${v.ladies.queueMaxMin}, gents ${v.gents.queueMaxMin}` : v.queueMaxMin) : ''} | ${v.spend || ''} |`)); }
  if ((R.exitPaths || []).some(x => x.offered)) { L.push('', '## Exit paths (passengers)', '| Path | Followed | Left part-way | Own way |', '|---|---:|---:|---:|'); R.exitPaths.filter(x => x.offered).forEach(x => L.push(`| ${x.name} | ${x.followed} | ${x.leftEarly} | ${x.shortcut} |`)); }
  if ((R.connectors || []).length) { L.push('', '## Stairs, escalators, lifts', '| Link | Kind | Floors | Up | Down | Mean wait (s) | Max wait (s) |', '|---|---|---|---:|---:|---:|---:|'); R.connectors.forEach(c => L.push(`| ${c.name} | ${c.kind} | ${c.from}→${c.to} | ${c.ridersUp} | ${c.ridersDown} | ${c.meanWaitS} | ${c.maxWaitS} |`)); }
  L.push(`- Well-wishers: ${R.wellWishers.total}, ${R.goodbyes || 0} goodbyes on the way to security`);
  L.push('', '## Boarding by flight', '| Flight | Dep. | Gate | Schengen | Model | Pax | Boarded | Missed | Sent back | Boarding | Last scan before dep. (min) |', '|---|---|---|---|---|---:|---:|---:|---:|---|---:|');
  R.flights.forEach(f => L.push(`| ${f.id} | ${f.std} | ${f.gate} | ${f.schengen ? 'yes' : 'no'} | ${f.model} | ${f.pax} | ${f.boarded} | ${f.missed} | ${f.rejectedAtGate} | ${f.firstScan}–${f.lastScan} | ${f.lastScanBeforeStdMin == null ? '' : f.lastScanBeforeStdMin} |`));
  L.push('');
  L.push('## Headline', `- Peak people in hall at once: ${R.peakInHall} (well-wishers: ${R.wellWishers.total} in total, peak ${R.wellWishers.peakInHall})`, `- Staffed counter hours: ${R.staffedCounterHours}`, `- Passengers finishing after check-in cut-off: ${R.lateAfterCutoff}`, `- Sent back to a manual counter (bag drop or kiosk failure): ${R.rerouted}`, `- Share of queue time inside the ${P.bubble} m personal bubble: ${R.comfort.queueShareBelowBubble}% (hall ${R.comfort.hallShareBelowBubble}%), peak density ${R.comfort.maxDensity} pax/m²`, '');
  L.push('## Waits by process (minutes)', '| Process | Pax | Mean | Median | 95% | Max | Target | Within target |', '|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const k in R.stages) { const s = R.stages[k]; L.push(`| ${k.startsWith('arr-') ? 'Arrivals: ' + (KIND_NAME[k.slice(4)] || k.slice(4)) : KIND_NAME[k] || k} | ${s.pax} | ${s.meanWait} | ${s.p50} | ${s.p95} | ${s.maxWait} | ${s.targetMin} | ${s.withinTarget}% |`); }
  const A = R.arrivals;
  if (A && A.passengers) {
    L.push('', '## Arrivals', `- ${A.passengers} arriving passengers; door to exit mean ${A.doorToExitMin.mean} min, 95% ${A.doorToExitMin.p95} min; waiting at the belt mean ${A.waitForBagsMin.mean} min, 95% ${A.waitForBagsMin.p95} min; customs checked ${A.customsChecked}`,
      `- Settings: doors open ${P.arrDoorOpen} min after arrival, deboarding ${P.deboardRate} passengers per minute, first bag ${P.bagFirst} min, unloading ${P.unloadRate} bags/min, ${Math.round(P.arrBagShare * 100)}% with checked bags (${P.arrBagsPerPax} each), customs ${r1(P.customsSch * 100)}% Schengen / ${r1(P.customsNonSch * 100)}% non-Schengen`,
      '| Flight | Arr. | Schengen | Door | Belt | Pax | Bags | First–last bag | First–last out | Door→exit mean (min) | Belt wait mean (min) |', '|---|---|---|---|---|---:|---:|---|---|---:|---:|');
    A.flights.forEach(f => L.push(`| ${f.id} | ${f.sta} | ${f.schengen ? 'yes' : 'no'} | ${f.door} | ${f.carousel} | ${f.pax} | ${f.bags} | ${f.firstBag}–${f.lastBag} | ${f.firstOut}–${f.lastOut} | ${f.meanDoorToExitMin} | ${f.meanWaitForBagsMin} |`));
    L.push('', '| Belt | Flights | Bags | Most flights at once | Peak people | Mean wait | 95% wait |', '|---|---:|---:|---:|---:|---:|---:|');
    A.carousels.forEach(c => L.push(`| ${c.name} | ${c.flights} | ${c.bags} | ${c.mostFlightsAtOnce} | ${c.peakPeople} | ${c.meanWaitForBagsMin} | ${c.p95WaitForBagsMin} |`));
    if (A.welcomers) L.push('', `- Welcomers: ${A.welcomers.total} came to meet ${A.welcomers.metPassengers} passengers; peak ${A.welcomers.peakWaiting} waiting at once; waited mean ${A.welcomers.meanWaitMin} min, 95% ${A.welcomers.p95WaitMin} min`);
  }
  if ((R.personas || []).length) { L.push('', '## Passengers by kind', '| Kind | Passengers | Shop visits | Food | Toilets | Lounge | Spend per passenger € |', '|---|---:|---:|---:|---:|---:|---:|'); R.personas.forEach(x => L.push(`| ${x.name} | ${x.pax} | ${x.shop} | ${x.food} | ${x.toilet} | ${x.lounge} | ${x.spendPerPax} |`)); }
  L.push('', '## Queues', '| Queue | Feeds | Lanes × length × width | Fits (passengers) | Peak (passengers) | Peak spill-over | Spill-over passenger-minutes |', '|---|---|---|---:|---:|---:|---:|');
  for (const q of R.queues) { const o = store.scn.queues.find(x => x.id === q.id) || {}; L.push(`| ${q.name || q.id} | ${q.kind}: ${(o.targets || []).join(', ')} | ${q.lanes} × ${q.laneLength} m × ${q.laneWidth} m | ${q.capacityPax} | ${q.maxPax} | ${q.maxOverflowPax} | ${q.overflowPaxMinutes} |`); }
  L.push('', '## Units', '| Unit | Mode | Airlines | Open h | Busy % | Parties |', '|---|---|---|---:|---:|---:|');
  for (const r of R.resources) { const o = store.scn.counters.find(c => c.id === r.id) || store.scn.kiosks.find(k => k.id === r.id) || {}; L.push(`| ${r.kind === 'counter' ? 'Counter ' : ''}${r.name} | ${r.mode} | ${(o.airlines || ['*']).join('+')} | ${r.openHours} | ${r.utilization} | ${r.parties} |`); }
  L.push('', '## Airlines', '| Airline | Boarding | Groups | Early at gate | Ignore call % | EU % | SBD | SBD % | E-tag % | Hand luggage only % | Pax | 95% queue wait |', '|---|---|---:|---|---:|---:|---|---:|---:|---:|---:|---:|');
  for (const a of store.scn.airlines) { const r = R.airlines[a.code] || {}; L.push(`| ${a.name} (${a.code}) | ${a.boardModel} | ${a.groups} | ${a.strict ? 'sent back' : 'boarded'} | ${Math.round(a.ignoreShare * 100)} | ${Math.round(a.euShare * 100)} | ${a.sbd ? 'yes' : 'no'} | ${Math.round(a.sbdShare * 100)} | ${Math.round(a.etagShare * 100)} | ${Math.round(a.bagless * 100)} | ${r.pax || 0} | ${r.p95QueueWait || 0} |`); }
  if (store.scn.objects.length) L.push('', '## Objects in the hall', store.scn.objects.map(o => `${o.name} (${o.type}) ${o.w} × ${o.d} m at x ${o.x}, z ${o.z}`).join('; '));
  if (store.scn.underlay) L.push('', `Underlay: ${store.scn.underlay.name || 'unnamed'} (${store.scn.underlay.layers.length} layers; ${store.scn.underlay.layers.filter(l => l.role !== 'reference').map(l => l.name + ' = ' + l.role).join(', ') || 'no solid layers'}).`);
  if (store.ana.warnings.length) { L.push('', '## Layout check'); store.ana.warnings.forEach(w => L.push(`- ${w.level === 'error' ? 'FIX' : 'CHECK'}: ${w.msg}`)); }
  const hints = [];
  for (const k in R.stages) if (R.stages[k].p95 > R.stages[k].targetMin) hints.push(`${KIND_NAME[k]} 95% wait ${R.stages[k].p95} min is over the ${R.stages[k].targetMin} min target.`);
  for (const q of R.queues) if (q.overflowPaxMinutes > 10) hints.push(`Queue "${q.name}" spills outside its lanes for ${q.minutesOverflowing} min (peak ${q.maxOverflowPax} passengers beyond ${q.capacityPax} capacity).`);
  for (const r of R.resources) if (r.mode !== 'closed' && r.openHours > 1 && r.utilization < 25 && r.kind !== 'station') hints.push(`${r.kind === 'kiosk' ? 'Kiosk' : 'Counter'} ${r.name} is busy only ${r.utilization}% of its open time.`);
  for (const r of R.resources) if (r.utilization > 85) hints.push(`${r.kind === 'counter' ? 'Counter ' : ''}${r.name} is busy ${r.utilization}% of its open time.`);
  for (const f of R.flights) if (f.missed > 0) hints.push(`${f.missed} passengers missed ${f.id} (${f.std}, gate ${f.gate}).`);
  for (const z of R.zones) if (z.peakPax > z.seats) hints.push(`${z.name}: up to ${z.peakPax} people waiting for ${z.seats} seats.`);
  if (hints.length) { L.push('', '## Observed pressure points'); hints.forEach(h => L.push('- ' + h)); }
  L.push('', '## Request', 'Suggest changes to counter modes and staffing, security lanes, APV and passport units, queue sharing (individual vs shared), lane counts and sizes, seating, gate allocation and boarding rules that cut the 95% waits, spill-over and missed flights without adding staff hours, while keeping aisles and the personal bubble. Return the changed queues as JSON in the checkin-sim-queues/1 format so they can be imported.');
  return L.join('\n');
}
