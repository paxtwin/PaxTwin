// Getting started: a small card over the plan that takes a first-time user (an operations manager, a board member)
// from the sample airport to a useful answer in three steps: look at the layout, run the day, read the results.
// It opens by itself the first time PaxTwin is opened in a browser or on a desktop, and from "Getting started" in the
// top bar at any time. It only calls what the buttons in the app call; it never changes a run.
import { store } from './state';
import { $, S } from './util';

export interface GuideActions {
  setMode(m: 'design' | 'sim'): void;
  setView(v: 'plan' | 'orbit' | 'walk'): void;
  showTab(t: string, open?: boolean): void;
  runDayFast(): void;
  htmlReport(base: any): void;
  loadSample(): void;
}

const KEY = 'paxtwin-guide';
let A: GuideActions = null, timer = 0, resultsSeen = false;

const isSample = () => store.scn && store.scn.name === S.defaultScenario().name;
const dayDone = () => !!(store.sim && store.sim.finished());
const running = () => { const pr = $('runProg'); return !!(pr && !pr.hidden); };

function steps() {
  const s1 = isSample(), s2 = dayDone(), s3 = resultsSeen;
  const tick = (done: boolean, n: number) => `<span class="gnum${done ? ' done' : ''}" aria-hidden="true">${done ? '✓' : n}</span>`;
  return `
  <li>${tick(s1 && (store.view !== 'plan' || s2), 1)}<div><b>Look at the sample airport</b>
    <p>A small regional airport through one day: departing passengers come in at the <i>Entrance</i>, check in, go through security and board at the gates; arriving passengers collect their bags and leave by the <i>Arrivals exit</i>.</p>
    <div class="row">${s1 ? '' : '<button class="btn sm" data-g="sample">Open the sample airport</button>'}<button class="btn sm" data-g="3d">See it in 3D</button>${store.view !== 'plan' ? '<button class="btn sm" data-g="plan">Back to the plan</button>' : ''}</div></div></li>
  <li>${tick(s2, 2)}<div><b>Run the day</b>
    <p>PaxTwin follows every passenger through the day, about 3,000 people. It takes a minute or two.</p>
    <div class="row">${running() ? '<span class="note">Running…</span>' : s2 ? '<span class="note">Done.</span>' : '<button class="btn pri sm" data-g="run">Run the whole day</button>'}<button class="btn sm" data-g="watch">Watch it play instead</button></div></div></li>
  <li>${tick(s3, 3)}<div><b>Read the results</b>
    <p>Waiting times at each step, queues that grew too long, passengers who missed their flight, and what to change.</p>
    <div class="row"><button class="btn sm" data-g="results" ${s2 ? '' : 'disabled title="Run the day first"'}>Open the results</button><button class="btn sm" data-g="report" ${s2 ? '' : 'disabled title="Run the day first"'}>Report for the board</button></div></div></li>`;
}

function render() {
  const g = $('guide'); if (!g || g.hidden) return;
  const ol = g.querySelector('ol'), html = steps();
  if (ol.dataset.html !== html) { ol.innerHTML = html; ol.dataset.html = html; }
}

function act(what: string) {
  if (what === 'sample') { A.loadSample(); }
  else if (what === '3d') A.setView('orbit');
  else if (what === 'plan') A.setView('plan');
  else if (what === 'run') { A.setMode('sim'); A.runDayFast(); }
  else if (what === 'watch') { A.setMode('sim'); if (!store.playing) $('bPlay').click(); }
  else if (what === 'results') { resultsSeen = true; A.setMode('sim'); A.showTab('results'); }
  else if (what === 'report') { resultsSeen = true; A.htmlReport(null); }
  render();
}

export function openGuide() {
  const g = $('guide'); if (!g) return;
  g.hidden = false; render();
  clearInterval(timer); timer = window.setInterval(render, 700);
}
export function closeGuide() {
  const g = $('guide'); if (!g) return;
  g.hidden = true; clearInterval(timer);
  try { localStorage.setItem(KEY, 'closed'); } catch (e) { }
}

export function initGuide(actions: GuideActions) {
  A = actions;
  const g = $('guide');
  g.addEventListener('click', (ev: MouseEvent) => {
    const b = (ev.target as HTMLElement).closest('button') as HTMLButtonElement; if (!b || b.disabled) return;
    if (b.dataset.g) act(b.dataset.g); else if (b.classList.contains('gclose')) closeGuide();
  });
  $('bGuide').onclick = () => (g.hidden ? openGuide() : closeGuide());
  let seen = null; try { seen = localStorage.getItem(KEY); } catch (e) { }
  if (!seen) openGuide();
}
