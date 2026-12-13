// Passengers panel: passenger types, shares and behaviour.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { store } from '../state';
import { KIND_NAME } from './results';
import { liveKinds } from './templates';
import { $, S, esc } from '../util';

// ---------------------------------------------------------------- passengers tab
// parameters of the modules (e.g. Cost and income), kept in scn.modules[id]
function moduleParamsHtml() {
  if (!store.kernel) return '';
  return store.kernel.list().filter(m => m.status !== 'planned' && m.params.length).map(m => {
    const d = (store.scn.modules && store.scn.modules[m.id]) || {};
    const groups = [...new Set<any>(m.params.map(q => q.group || ''))];
    return `<h3>${esc(m.name)}${m.status === 'preview' ? ' <span class="tag">preview</span>' : ''}</h3>` + groups.map(g => `${g ? `<p class="note" style="margin:6px 0 2px"><b>${esc(g)}</b></p>` : ''}<div class="grid2">${m.params.filter(q => (q.group || '') === g).map(q => {
      const v: any = d[q.key] != null ? d[q.key] : q.default, shown = q.type === 'pct' ? Math.round(v * 1000) / 10 : v;
      return `<label class="fld" title="${esc(q.help || '')}">${esc(q.label)}${q.unit ? ` (${esc(q.unit)})` : ''}<input type="number" step="any" data-mk="${esc(m.id)}.${esc(q.key)}" data-t="${q.type === 'pct' ? 'pct' : 'num'}" value="${shown}"></label>`;
    }).join('')}</div>`).join('') + `<p class="note">${esc(m.summary)} Shown under Results after a run, and in the HTML report.</p>`;
  }).join('');
}
export function setModuleValue(id, key, v) { store.scn.modules = store.scn.modules || {}; store.scn.modules[id] = Object.assign({ v: 1 }, store.scn.modules[id], { [key]: v }); }
export function renderPax() {
  const P = store.scn.params, el = $('p-pax');
  const f = (l, k, v, t, st?) => `<label class="fld">${l}<input type="number" ${st ? `step="${st}"` : ''} data-k="params.${k}" data-t="${t}" value="${v}"></label>`;
  el.innerHTML = `
  <h3>Party size (% of parties)</h3>
  <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px">${P.groupDist.map((v, i) => `<label class="fld">${i + 1}${i === 4 ? '+' : ''}<input type="number" data-k="params.groupDist.${i}" data-t="pct" value="${Math.round(v * 100)}"></label>`).join('')}</div>
  <p class="note">Parties check in together at one counter and stand together in the queue. Children in groups of 3+ carry fewer bags.</p>
  <h3>Exit paths (defaults)</h3>
  <div class="grid2">${f('Passengers who follow a drawn exit path (%)', 'exitPathFollow', Math.round((P.exitPathFollow ?? 1) * 100), 'pct')}${f('Of those, leave it part-way (%)', 'exitPathLeave', Math.round((P.exitPathLeave ?? 0) * 100), 'pct')}</div>
  <p class="note">Exit paths are the routes the airport prefers. Not everyone keeps to them: the rest take their own shortcut. Each path can set its own shares (select it in Design).</p>
  <h3>Women and men</h3>
  <div class="grid2">${f('Women among passengers (%)', 'femaleShare', Math.round(P.femaleShare * 100), 'pct')}${f('Time in the toilets, women vs men (×)', 'toiletFemaleFactor', P.toiletFemaleFactor, 'num', '0.1')}</div>
  <p class="note">Each person is a woman or a man. Toilets have a ladies' and a gents' side that fill and queue separately. Studies of public toilets put women's time at about 1.5× men's (cubicle use, clothing, more hand washing), which is why ladies' queues form first.</p>
  <h3>Luggage</h3>
  <div class="grid2">${f('Parties with a trolley (%)', 'trolleyShare', Math.round(P.trolleyShare * 100), 'pct')}${f('Passengers with a backpack (%)', 'backpackShare', Math.round(P.backpackShare * 100), 'pct')}</div>
  <h3>Well-wishers</h3>
  <div class="grid2">${f('Parties with well-wishers (%)', 'escortShare', Math.round(P.escortShare * 100), 'pct')}${f('Most well-wishers per party', 'escortMax', P.escortMax, 'int')}
  ${f('Goodbye time min (min)', 'farewellMin', P.farewellMin, 'num', '0.5')}${f('Goodbye time max (min)', 'farewellMax', P.farewellMax, 'num', '0.5')}</div>
  <p class="note">Family and friends come in with the party, wait near its queue (on a bench if one is free), walk with it to the exit, say goodbye there, then leave through the entrance. They add to crowding but not to the passenger figures.</p>
  <h3>Walking and queue behaviour</h3>
  <div class="grid2">${f('Walking speed (m/s)', 'walkSpeed', P.walkSpeed, 'num', '0.05')}${f('Shuffle speed in queue (m/s)', 'queueSpeed', P.queueSpeed, 'num', '0.05')}
  ${f('People through an exit door each second, per metre of door', 'exitFlow', P.exitFlow ?? 1.5, 'num', '0.1')}${f('Walk to another exit when theirs is jammed (%)', 'exitSwitch', Math.round((P.exitSwitch ?? 0.4) * 100), 'pct')}
  ${f('Reaction delay min (s)', 'reactMin', P.reactMin, 'num', '0.1')}${f('Reaction delay max (s)', 'reactMax', P.reactMax, 'num', '0.1')}
  ${f('Gap kept to party ahead (m)', 'gap', P.gap, 'num', '0.05')}${f('Gap before stepping forward (m)', 'startGap', P.startGap, 'num', '0.05')}</div>
  <p class="note">Snake effect: each party waits until the gap ahead opens past the step-forward gap, then reacts after a random delay, so movement ripples back through the lanes in waves.</p>
  <h3>Comfort and space</h3>
  <div class="grid2">${f('Personal bubble (m, centre to centre)', 'bubble', P.bubble, 'num', '0.05')}${f('Crowding limit (people per m²)', 'densityLimit', P.densityLimit, 'num', '0.1')}${f('Minimum aisle between queues (m)', 'minAisle', P.minAisle, 'num', '0.1')}</div>
  <h3>Airside</h3>
  <div class="grid2">${f('EU passengers using e-gates (%)', 'egateShare', Math.round(P.egateShare * 100), 'pct')}${f('Prefer to sit while waiting (%)', 'seatShare', Math.round(P.seatShare * 100), 'pct')}
  ${f('Reaction to boarding call, up to (min)', 'callReactMax', P.callReactMax, 'num', '0.5')}${f('Early queuers arrive up to (min before boarding)', 'earlyMax', P.earlyMax, 'num')}
  ${f('Gates without a queue: one line (% of boardings)', 'crowdOneLine', Math.round((P.crowdOneLine ?? 0.4) * 100), 'pct')}${f('Gates without a queue: loose line length (m)', 'crowdLineLen', P.crowdLineLen ?? 4.5, 'num', '0.5')}</div>
  <p class="note">A gate with no boarding queue drawn: passengers bunch up loosely in front of its scanners. Per flight they form one loose line down the middle or one per scanner side; who doesn't fit stands around the end of the line, on its side.</p>
  <h3>Who they are</h3>
  <div class="grid2">${Object.entries<any>(S.PERSONAS).filter(([k]) => k !== 'family').map(([k, v]) => `<label class="fld">${esc(v.name)} (%)<input type="number" data-k="params.personaMix.${k}" data-t="pct" value="${Math.round((P.personaMix[k] || 0) * 100)}"></label>`).join('')}</div>
  <p class="note">Parties of three or more are mostly families; lounge passengers are mostly business travellers. The rest are drawn from this mix.</p>
  <div class="scroll"><table><thead><tr><th>Kind</th><th class="n">Shops</th><th class="n">Food</th><th class="n">Toilets</th><th class="n">Spend</th></tr></thead><tbody>${Object.values<any>(S.PERSONAS).map(v => `<tr><td>${esc(v.name)}</td><td class="n">×${v.shop}</td><td class="n">×${v.food}</td><td class="n">×${v.toilet}</td><td class="n">×${v.spend}</td></tr>`).join('')}</tbody></table></div>
  <h3>Shops, food and toilets: chance per hour of waiting</h3>
  <div class="grid2">${f('Go to the toilets (% per hour)', 'needToilet', Math.round(P.needToilet * 100), 'pct')}${f('Go into a shop (% per hour)', 'needShop', Math.round(P.needShop * 100), 'pct')}${f('Eat or drink (% per hour)', 'needFood', Math.round(P.needFood * 100), 'pct')}</div>
  <p class="note">Every five minutes of waiting airside, each passenger may decide to go somewhere: the longer they wait, the likelier they go, times their kind's appetite above. The need for the toilets also grows with time since they arrived at the airport. They only go if there is still time before their boarding call.</p>
  <h3>Floors and wayfinding</h3>
  <div class="grid2">${f('Reduced mobility, lift only (%)', 'prmShare', Math.round(P.prmShare * 100), 'pct')}${f('Others who prefer the lift (%)', 'liftShare', Math.round(P.liftShare * 100), 'pct')}${f('Guide line pull (0.5 strong – 1 none)', 'guideCost', P.guideCost, 'num', '0.05')}</div>
  <p class="note">Guide lines make walking along them feel shorter, so people follow them when the detour is small. Compare the footfall heatmap with and without them.</p>
  <h3>Service targets (max wait, minutes)</h3>
  <div class="grid2">${liveKinds().concat('bp').map(k => f(esc(KIND_NAME[k] || S.KIND_NAMES[k] || k), 'targets.' + k, P.targets[k] != null ? P.targets[k] : 15, 'num')).join('')}</div>
  ${moduleParamsHtml()}
  <h3>Simulation</h3>
  <div class="grid2">${f('Random seed', 'seed', P.seed, 'int')}${f('Time step (s)', 'dt', P.dt, 'num', '0.05')}
    <label class="fld">Detail<select data-k="params.detail" data-t="str"><option value="people" ${P.detail !== 'groups' ? 'selected' : ''}>Every person (accurate)</option><option value="groups" ${P.detail === 'groups' ? 'selected' : ''}>Groups only (about 3× faster)</option></select></label></div>
  <p class="note">Same seed and settings give the same day, so layouts compare fairly. Change the seed to test a different day. <b>Every person</b>: each passenger has their own body, pace and personal space, and a group can only move as fast as its members get through the crowd. The live view, the whole-day run, the report and the optimiser all use the same setting, so their figures match. <b>Groups only</b> skips that for quick screening; figures then differ slightly.</p>`;
}
