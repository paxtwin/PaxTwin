// Problems found in a run, each with a picture of the moment.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import * as DRW from '../drawing';
import { store } from '../state';
import { showHtml } from '../app';
import { htmlReport } from '../files';
import { exportTablesCsv } from './results';
import { $, S, esc } from '../util';

// ---------------------------------------------------------------- problems found in a run, with a picture of each
// level of service: ok for optimum, bad for sub-optimum, mute for over-design, always with the word (design system, Reports)
export const GRADE_COL = { 'over-design': 'var(--mute)', optimum: 'var(--ok)', 'sub-optimum': 'var(--bad)' };
const PROB_ICON = { wait: '⏱', spill: '⇶', toilet: 'WC', crowd: '▦', missed: '✈', unreach: '⊘' };
export function problemPicture(pr, width) {
  if (!pr.snap) return '';
  try {
    const G = DRW.collect(store.scn, S, pr.snap.lv);
    return DRW.snapshotSVG(G, pr.snap.box, pr.snap.pts, { x: pr.x, z: pr.z, r: pr.r }, { width: width || 520, caption: S.fmtT(pr.snap.t).slice(0, -3) + ' · ' + ((store.scn.levels.find(l => l.id === pr.snap.lv) || {}).name || pr.snap.lv) });
  } catch (e) { return ''; }
}
function problemCard(pr, i, width) {
  return `<div class="pcard"><div class="ptxt"><b>${i + 1}. ${PROB_ICON[pr.type] || '!'}</b> ${esc(pr.text)}<div class="note">What to try: ${esc(pr.fix)}</div>${pr.id && pr.type !== 'missed' && pr.type !== 'crowd' && pr.type !== 'skip' ? `<button class="btn sm" data-goto="${esc(pr.type === 'toilet' ? 'venue' : 'queue')}:${esc(pr.id)}">Show on the plan</button>` : ''}</div>${problemPicture(pr, width)}</div>`;
}
export function problemsSummaryHtml(R) {
  const L = R.problems || []; if (!L.length) return store.sim && store.sim.finished() ? '<p class="note" style="color:var(--good)"><b>No problems found:</b> no queue over its target for 3 minutes or more, no spill-over, no crowding, nobody missed a flight.</p>' : '';
  return `<h3>Problems found (${L.length})</h3>${L.slice(0, 3).map((p, i) => problemCard(p, i, 460)).join('')}${L.length > 3 ? `<button class="btn sm" id="allProbs">All ${L.length} problems with pictures</button>` : ''}`;
}
export function showProblems(R) {
  const L = R.problems || [];
  showHtml(L.length ? `What went wrong: ${L.length} problem${L.length > 1 ? 's' : ''} found` : 'No problems found', (L.length ? `<p class="note" style="margin-top:0">Worst first. Each picture shows everyone near the spot at its worst minute (orange = in a queue). Times are when it started and ended.</p>${L.map((p, i) => problemCard(p, i, 640)).join('')}` : '<p>No queue went over its target for 3 minutes or more, nothing spilled over, no crowding, and nobody missed a flight.</p>')
    + `<div class="row"><button class="btn pri sm" id="pRep">Full HTML report</button><button class="btn sm" id="pCsv">Tables (CSV)</button></div>`);
  $('pRep').onclick = () => { $('hModal').classList.remove('on'); htmlReport(store.baseline); };
  $('pCsv').onclick = () => exportTablesCsv(R);
}
