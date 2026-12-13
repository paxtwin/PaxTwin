// Project library (desktop): projects, versions of the scenario and runs with their results.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { store } from '../state';
import { DESKTOP, showHtml, toast } from '../app';
import { loadScenario } from '../files';
import { $, esc } from '../util';

// ---- project library (desktop): projects → versions of the scenario → runs with their results
let libProject = null, libVersion = null;
export async function showLibrary() {
  if (!DESKTOP) return toast('The project library is in the desktop app');
  const L = DESKTOP.library, projects = await L.listProjects();
  if (!libProject && projects[0]) libProject = projects[0].id;
  const versions = libProject ? await L.listVersions(libProject) : [], runs = libProject ? await L.listRuns(libProject) : [];
  const when = t => new Date(t).toLocaleString();
  showHtml('Project library', `<div class="lib"><div><div class="row"><input id="libNew" placeholder="New project name" style="flex:1"><button class="btn sm" id="libAdd">Add</button></div>
    <ul id="libP">${projects.map(p => `<li data-p="${esc(p.id)}" class="${p.id === libProject ? 'on' : ''}"><b>${esc(p.name)}</b><small>changed ${esc(when(p.updatedAt))}</small></li>`).join('') || '<li class="note">No projects yet</li>'}</ul></div>
    <div><div class="row"><input id="libLabel" placeholder="Label for a new version, e.g. 12 desks, winter peak" style="flex:1" ${libProject ? '' : 'disabled'}><button class="btn pri sm" id="libSave" ${libProject ? '' : 'disabled'}>Save current layout</button></div>
    <h3>Versions</h3><table><tbody>${versions.map(v => `<tr><td><b>${esc(v.label)}</b><br><small>${esc(when(v.createdAt))}${v.author ? ' · ' + esc(v.author) : ''} · v${esc(v.appVersion)}</small></td><td style="text-align:right"><button class="btn sm" data-open="${esc(v.id)}">Open</button></td></tr>`).join('') || '<tr><td class="note">No versions saved yet</td></tr>'}</tbody></table>
    <h3>Runs</h3><table><tbody>${runs.map(r => { const v = versions.find(x => x.id === r.versionId); return `<tr><td>${esc(v ? v.label : '?')}<br><small>${esc(when(r.createdAt))} · ${esc(r.where)}</small></td><td class="n">${r.summary ? `${r.summary.passengers} passengers · ${r.summary.missedFlight} missed${r.summary.securityP95 != null ? ` · security p95 ${r.summary.securityP95} min` : ''}` : esc(r.status)}</td></tr>`; }).join('') || '<tr><td class="note">Results are saved here when you run the whole day after opening or saving a version.</td></tr>'}</tbody></table></div></div>
    <p class="note">Kept on this computer${(await DESKTOP.sync.status()).url ? ' and synced with the server' : ''}. Versions are never overwritten: each save is a new version.</p>`);
  $('libAdd').onclick = async () => { const n = $('libNew').value.trim(); if (!n) return; const p = await L.createProject(n); libProject = p.id; showLibrary(); };
  $('libP').onclick = e => { const li = e.target.closest('li[data-p]'); if (li) { libProject = li.dataset.p; showLibrary(); } };
  $('libSave').onclick = async () => { const v = await L.saveVersion(libProject, JSON.parse(JSON.stringify(store.scn)), $('libLabel').value.trim() || store.scn.name || 'Untitled', '', libVersion || undefined); libVersion = v.id; toast('Saved as a new version'); showLibrary(); };
  $('hBody').querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { const v = await L.getVersion(b.dataset.open); if (!v) return; loadScenario(v.scenario); libVersion = v.id; $('hModal').classList.remove('on'); toast('Opened "' + v.label + '"'); });
}
export async function saveVersionPrompt() {
  if (!DESKTOP) return;
  if (!libProject) return showLibrary();
  const v = await DESKTOP.library.saveVersion(libProject, JSON.parse(JSON.stringify(store.scn)), store.scn.name || 'Untitled', '', libVersion || undefined); libVersion = v.id; toast('Saved a new version to the library');
}
// a whole-day run on the desktop is kept with the version it was made from
export async function keepRun(R) { if (DESKTOP && libProject && libVersion) { try { await DESKTOP.library.saveRun(libProject, libVersion, R, store.scn.params.seed); } catch (e) { console.warn(e); } } }
export async function showServer() {
  if (!DESKTOP) return;
  const st = await DESKTOP.sync.status();
  showHtml('Server connection', `<p class="note" style="margin-top:0">Optional. The app works on its own; with a server, projects, versions and results are shared with colleagues and kept centrally. Ask the administrator for the address and your token.</p>
    <div class="grid2"><label class="fld">Server address<input id="svUrl" placeholder="https://sim.example.si" value="${esc(st.url || '')}"></label><label class="fld">Your token<input id="svTok" type="password" placeholder="from the administrator"></label>
    <label class="fld">Sync every (s, 0 = by hand)<input id="svEvery" type="number" value="120"></label></div>
    ${st.canEncrypt === false ? '<label class="chk" style="display:block;margin:6px 0"><input type="checkbox" id="svPlain"> This computer has no key store, so the token cannot be kept encrypted. Keep it in the settings file unencrypted (readable by your user account only).</label>' : ''}
    <div class="row"><button class="btn pri sm" id="svSave">Save</button><button class="btn sm" id="svNow">Sync now</button><button class="btn sm" id="svOff">Disconnect</button></div>
    <p class="note" id="svState">${st.lastOk ? 'Last synced ' + esc(new Date(st.lastOk).toLocaleString()) : 'Not synced yet'}${st.lastError ? ' · last problem: ' + esc(st.lastError) : ''}</p>`);
  $('svSave').onclick = async () => {
    try { await DESKTOP.sync.configure($('svUrl').value.trim(), $('svTok').value.trim(), +$('svEvery').value || 0, !!($('svPlain') && $('svPlain').checked)); toast('Server saved'); }
    catch (e) { toast(String(e && e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')); } // e.g. an http:// address
  };
  $('svOff').onclick = async () => { await DESKTOP.sync.configure('', '', 0); toast('Disconnected: working on this computer only'); showServer(); };
  $('svNow').onclick = async () => { $('svState').textContent = 'Syncing…'; const r = await DESKTOP.sync.now(); $('svState').textContent = r.ok ? `Done: sent ${r.pushed}, received ${r.pulled}` : 'Could not sync: ' + r.error; };
}
