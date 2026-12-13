// The start screen (docs/specs/ux-modules.md, rule 4 and Screens): the logo, Open airport, Try the sample airport, the
// recent files and one line of disclaimer. No top bar, no questions, no tour. A recent file opens in the workspace it
// was left in. Help for first-time users lives in the workspaces (empty states, the sample airport).
// The recent files are kept in this browser (desktop: this computer): the list in local storage, a copy of each
// airport in IndexedDB, so a recent file reopens without asking for the file again.
import { store } from './state';
import { $, S, esc } from './util';
import { IDB } from './panels/templates';
import { LOGO } from './logo';

export interface Recent { id: string; name: string; mode: 'design' | 'sim'; at: number; sample?: boolean }
export interface StartActions { openFile(done: () => void): void; loadSample(): void; loadJson(j: any): void; setMode(m: string): void; pause(): void; toast(msg: string, ms?: number): void }

const KEY = 'paxtwin-recent', MAX = 6;
let A: StartActions = null, cur: string = null, timer = 0;

export function recentList(): Recent[] { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
function saveList(l: Recent[]) {
  for (const r of l.slice(MAX)) IDB.del('recent:' + r.id);
  try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, MAX))); } catch (e) { }
}
const scnJson = () => JSON.stringify(Object.assign({}, store.scn, { assets: (store.scn.assets || []).map(a => Object.assign({}, a, { data: undefined })) }));

// a file was opened (or the sample): it goes on top of the list and its copy follows every change from now on
export function addRecent(opts: { sample?: boolean } = {}) {
  let l = recentList(); const old = opts.sample ? l.find(r => r.sample) : null;
  const id = old ? old.id : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  l = l.filter(r => r.id !== id);
  l.unshift({ id, name: store.scn.name || 'Untitled airport', mode: store.mode === 'sim' ? 'sim' : 'design', at: Date.now(), sample: !!opts.sample || undefined });
  cur = id; saveList(l); IDB.put('recent:' + id, scnJson());
}
// called whenever the airport is saved locally: keep the open file's copy, name and time up to date
export function rememberRecent() {
  if (!cur) return; clearTimeout(timer);
  timer = window.setTimeout(flushRecent, 800);
}
function flushRecent() {
  if (!cur) return; const l = recentList(), r = l.find(x => x.id === cur); if (!r) return;
  r.name = store.scn.name || r.name; r.mode = store.mode === 'sim' ? 'sim' : 'design'; r.at = Date.now();
  saveList([r, ...l.filter(x => x !== r)]); IDB.put('recent:' + cur, scnJson());
}
// the workspace changed: the open file reopens there next time
export function recentMode(m: string) {
  if (!cur || startShown()) return; const l = recentList(), r = l.find(x => x.id === cur); if (!r) return;
  r.mode = m === 'sim' ? 'sim' : 'design'; saveList(l);
}

const WS = { design: 'Design', sim: 'Simulate' };
function when(t: number) {
  const d = new Date(t), now = new Date(), hm = d.toTimeString().slice(0, 5);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 864e5);
  if (days === 0) return 'today, ' + hm;
  if (days === 1) return 'yesterday, ' + hm;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

function render() {
  const l = recentList();
  $('startRecent').innerHTML = l.length ? `<h2 class="micro">Recent</h2><ul>${l.map(r => `<li><button data-r="${esc(r.id)}"><b>${esc(r.name)}</b><span>${WS[r.mode] || 'Design'} · ${esc(when(r.at))}</span></button></li>`).join('')}</ul>` : '';
}

export function showStart() {
  if (cur) { clearTimeout(timer); flushRecent(); }
  A.pause();
  render(); $('start').hidden = false; document.body.classList.add('start');
  setTimeout(() => ($('stOpen') as HTMLElement).focus(), 0);
}
export function hideStart() { $('start').hidden = true; document.body.classList.remove('start'); window.dispatchEvent(new Event('resize')); }
export const startShown = () => document.body.classList.contains('start');

async function openRecent(id: string) {
  const r = recentList().find(x => x.id === id); if (!r) return;
  const txt = await IDB.get('recent:' + id) as string;
  if (!txt) { saveList(recentList().filter(x => x.id !== id)); render(); return A.toast('This airport is no longer kept here. Open it again with Open airport.', 5000); }
  A.loadJson(JSON.parse(txt)); cur = id; hideStart(); A.setMode(r.mode); flushRecent();
}

export function initStart(actions: StartActions) {
  A = actions;
  $('startLogo').innerHTML = LOGO;
  $('stOpen').onclick = () => A.openFile(() => { hideStart(); A.setMode('design'); addRecent(); });
  $('stSample').onclick = (e: Event) => { e.preventDefault(); A.loadSample(); hideStart(); A.setMode('design'); addRecent({ sample: true }); };
  $('startRecent').addEventListener('click', (e: MouseEvent) => { const b = (e.target as HTMLElement).closest('button[data-r]') as HTMLElement; if (b) openRecent(b.dataset.r); });
  // someone who used PaxTwin before this screen existed finds the airport they were working on as the first recent file
  if (!recentList().length && store.scn && store.scn.name !== S.defaultScenario().name) { addRecent(); cur = null; }
  showStart();
}
