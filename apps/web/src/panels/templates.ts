// Unit templates and 3D models.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { store } from '../state';
import { OM, SM, boxAt, commit, pushUndo, showHtml, toast } from '../app';
import { pickFile } from '../files';
import { convert, renderLayout, renderPalette } from './design';
import { $, S, esc } from '../util';

// ---------------------------------------------------------------- unit templates and 3D models (v5.2)
// queue kinds in use: the built-in ones and this scenario's template service steps
export const liveKinds = () => S.QUEUE_KINDS.filter(k => !k.startsWith('tpl:') || tplOf(k));
export const tplOf = k => k && k.startsWith('tpl:') ? (store.scn.templates || []).find(T => 'tpl:' + T.id === k) || null : null;
const TPL_MATS = {};
export function tplMat(T) { const c = (T && T.color) || '#5b6b7d'; return TPL_MATS[c] || (TPL_MATS[c] = new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.6 })); }
// models: parsed once per asset, then cloned for every unit that uses it
export const MODELS = {}; let gltfLoader = null;
const b64ToBuf = b => { const s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
const bufToB64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
function parseModel(buf): Promise<any> { gltfLoader = gltfLoader || new GLTFLoader(); return new Promise((res, rej) => gltfLoader.parse(buf, '', g => res(g.scene), e => rej(e instanceof Error ? e : new Error(String(e && e.message || e))))); }
function modelOf(id) {
  const a = (store.scn.assets || []).find(x => x.id === id); if (!a || !a.data) return null;
  const m = MODELS[id]; if (m && m.sha === a.sha256) return m.state === 'ok' ? m : null;
  MODELS[id] = { state: 'loading', sha: a.sha256 };
  parseModel(b64ToBuf(a.data)).then(scene => { scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); MODELS[id] = { state: 'ok', sha: a.sha256, scene, box: new THREE.Box3().setFromObject(scene) }; scheduleRelayout(); })
    .catch(e => { MODELS[id] = { state: 'err', sha: a.sha256 }; toast('Model ' + a.name + ' could not be read: ' + e.message, 5000); });
  return null;
}
let relayoutT = null; function scheduleRelayout() { clearTimeout(relayoutT); relayoutT = setTimeout(() => renderLayout(), 60); }
// a template unit: its model fitted to the unit's footprint and height, or a coloured block
export function tplUnit(TG, T, o, off, noBlock?) {
  if (!T) { boxAt(TG, OM.block, o.x, o.z, o.rot || 0, 0, 0, o.w, o.d, 1.0); return; }
  const h = +T.h || 1, M3 = T.model ? modelOf(T.model) : null;
  if (M3) {
    const g = M3.scene.clone(true), sz = new THREE.Vector3(), c = new THREE.Vector3(); M3.box.getSize(sz); M3.box.getCenter(c);
    const sx = o.w / Math.max(1e-3, sz.x), sz2 = o.d / Math.max(1e-3, sz.z), sy = T.fit === 'uniform' ? Math.min(sx, sz2) : h / Math.max(1e-3, sz.y);
    const k = T.fit === 'uniform' ? [Math.min(sx, sz2), sy, Math.min(sx, sz2)] : [sx, sy, sz2];
    const inner = new THREE.Group(); g.position.set(-c.x, -M3.box.min.y, -c.z); inner.add(g); inner.scale.set(k[0], k[1], k[2]);
    const outer = new THREE.Group(); outer.add(inner); const p = S.tf(o, 0, 0); outer.position.set(p[0], 0, p[1]); outer.rotation.y = -(o.rot || 0) * Math.PI / 180; TG.add(outer);
    return;
  }
  if (!noBlock) boxAt(TG, off ? SM.off : tplMat(T), o.x, o.z, o.rot || 0, 0, 0, o.w, o.d, T.kind === 'seat' ? Math.min(h, 0.5) : h);
}
// keep the scenario's model files out of the browser's small local storage: they go to IndexedDB
export const IDB = { db: null, open() { return this.db || (this.db = new Promise((res, rej) => { try { const r = indexedDB.open('tfs-assets', 1); r.onupgradeneeded = () => r.result.createObjectStore('assets'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } })); },
  async put(id, data) { try { const db = await this.open(); await new Promise((res, rej) => { const t = db.transaction('assets', 'readwrite'); t.objectStore('assets').put(data, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) { } },
  async del(id) { try { const db = await this.open(); await new Promise((res, rej) => { const t = db.transaction('assets', 'readwrite'); t.objectStore('assets').delete(id); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) { } },
  async get(id) { try { const db = await this.open(); return await new Promise((res, rej) => { const r = db.transaction('assets').objectStore('assets').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } catch (e) { return null; } } };
export async function rehydrateAssets() { let n = 0; for (const a of store.scn.assets || []) if (!a.data) { const d = await IDB.get(a.sha256); if (d) { a.data = d; n++; } } if (n) scheduleRelayout(); }
async function sha256hex(buf) { try { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return String(buf.byteLength) + '-' + Date.now(); } }
// import a .glb (or a self-contained .gltf) for a template
async function importModel(T, buf, name) {
  if (buf.byteLength > 25 * 1024 * 1024) return toast('That model is ' + Math.round(buf.byteLength / 1048576) + ' MB; the limit is 25 MB. Reduce it (e.g. glTF-Transform or Blender "decimate") and try again.', 7000);
  let scene; try { scene = await parseModel(buf); } catch (e) { return toast('Not a model this app can read (use .glb, or .gltf with everything embedded): ' + e.message, 7000); }
  const box = new THREE.Box3().setFromObject(scene), sz = new THREE.Vector3(); box.getSize(sz);
  // models are usually in metres; a building model in millimetres or centimetres is recognised by its size
  let unit = 1; const mx = Math.max(sz.x, sz.y, sz.z); if (mx > 300) unit = 0.001; else if (mx > 30 && T.kind !== 'venue') unit = 0.01;
  const sha = await sha256hex(buf), id = 'M' + sha.slice(0, 10);
  pushUndo(); T = (store.scn.templates || []).find(x => x.id === T.id) || T; store.scn.assets = store.scn.assets || [];
  if (!store.scn.assets.some(a => a.id === id)) store.scn.assets.push({ id, name, mime: 'model/gltf-binary', size: buf.byteLength, sha256: sha, bbox: { w: +(sz.x * unit).toFixed(2), d: +(sz.z * unit).toFixed(2), h: +(sz.y * unit).toFixed(2) }, data: bufToB64(buf) });
  IDB.put(sha, store.scn.assets.find(a => a.id === id).data);
  const a = store.scn.assets.find(x => x.id === id); T.model = id;
  if (a.bbox.w > 0.05 && a.bbox.d > 0.05) { T.w = a.bbox.w; T.d = a.bbox.d; T.h = a.bbox.h || T.h; applyTemplate(T); }
  commit('layout', { noUndo: true }); renderPalette(); showTemplates(T.id);
  toast(`Model ${name}: ${a.bbox.w} × ${a.bbox.d} m, ${a.bbox.h} m high${unit !== 1 ? ' (read as ' + (unit === 0.001 ? 'millimetres' : 'centimetres') + ')' : ''}. The custom asset now has that size.`, 6000);
}
// a change to a template reaches every unit made from it
function applyTemplate(T) {
  S.registerTemplates(store.scn);
  const k = 'tpl:' + T.id, copy = (o, keys) => { for (const x of keys) if (T[x] != null) o[x] = T[x]; };
  if (T.kind === 'service') for (const o of store.scn.stations) if (o.kind === k) copy(o, ['w', 'd', 'tPax', 'tPax2', 'cv', 'positions', 'failRate', 'tFail', 'tAfter']);
  if (T.kind === 'venue') for (const o of store.scn.venues) if (o.kind === k) copy(o, ['w', 'd', 'capacity', 'dwellMin', 'dwellMax', 'spend', 'seated']);
  if (T.kind === 'seat' || T.kind === 'prop') for (const o of store.scn.objects) if (o.type === k) copy(o, ['w', 'd']);
}
const TPL_KIND_NAMES = { service: 'Service step', venue: 'Venue', seat: 'Seating', prop: 'Prop' };
const TPL_FIELDS = {
  service: [['flow', 'For', 'sel', [['dep', 'Departing passengers'], ['arr', 'Arriving passengers']]], ['after', 'Where in the journey', 'after'], ['share', 'Share who go (%)', 'pct'], ['who', 'Who', 'sel', [['all', 'Everyone'], ['schengen', 'Schengen flights'], ['nonschengen', 'Non-Schengen flights'], ['bags', 'Those with checked bags'], ['nobags', 'Those without checked bags']]], ['airlines', 'Only airlines (codes, blank = all)', 'str'],
    ['tPax', 'Time per person (s)', 'num'], ['cv', 'Variability (CV)', 'num'], ['positions', 'Staffed positions per unit', 'int'], ['indiv', 'Served', 'sel', [['true', 'One person at a time'], ['false', 'Whole group together']]], ['failRate', 'Problem cases (%)', 'pct'], ['tFail', 'Extra time for a problem (s)', 'num']],
  venue: [['capacity', 'Capacity (people)', 'int'], ['dwellMin', 'Stay from (min)', 'num'], ['dwellMax', 'Stay up to (min)', 'num'], ['need', 'Chance to go, per hour waiting (%)', 'pct'], ['spend', 'Spend per person (€)', 'num'], ['like', 'Behaves like', 'sel', [['shop', 'a shop (keen shoppers go more)'], ['food', 'food & drink'], ['none', 'neither']]], ['seated', 'People inside', 'sel', [['false', 'stand or walk'], ['true', 'sit']]]],
  seat: [['seats', 'Seats', 'int']],
  prop: [['walkable', 'People', 'sel', [['false', 'walk round it'], ['true', 'walk over it (floor finish)']]]]
};
const AFTER_OPTS = { dep: [['start', 'On arrival, before check-in'], ['checkin', 'After check-in or bag drop'], ['security', 'After security'], ['passport', 'After passport control'], ['gate', 'Just before going to the gate']], arr: [['start', 'Off the aircraft'], ['passport', 'After passport control'], ['claim', 'After baggage claim'], ['end', 'Before leaving']] };
let tplOpen = null;
export function showTemplates(openId?) {
  if (openId !== undefined) tplOpen = openId;
  const L = store.scn.templates || [], cnt = T => { const k = 'tpl:' + T.id; return store.scn.stations.filter(o => o.kind === k).length + store.scn.venues.filter(o => o.kind === k).length + store.scn.objects.filter(o => o.type === k).length; };
  const T = L.find(x => x.id === tplOpen);
  const field = ([key, label, t, opts]: any[]) => {
    const v = T[key];
    if (t === 'sel' || t === 'after') { const os = t === 'after' ? AFTER_OPTS[T.flow || 'dep'] : opts; return `<label class="fld">${label}<select data-tk="${key}" data-t="${t === 'after' ? 'str' : (os[0][0] === 'true' || os[0][0] === 'false' ? 'bool' : 'str')}">${os.map(([val, l]) => `<option value="${val}" ${String(v) === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`; }
    return `<label class="fld">${label}<input ${t === 'str' ? '' : 'type="number" step="any"'} data-tk="${key}" data-t="${t}" value="${esc(t === 'pct' ? Math.round((+v || 0) * 1000) / 10 : v == null ? '' : v)}"></label>`;
  };
  const asset = T && T.model ? (store.scn.assets || []).find(a => a.id === T.model) : null;
  showHtml('Custom assets', `<p class="note" style="margin-top:0">Make the airport's own kinds of unit from the simulator's building blocks: a <b>service step</b> people are served at (a document check, bag wrapping, a tax refund desk), a <b>venue</b> they may visit while waiting (pharmacy, play area, prayer room), <b>seating</b>, or a <b>prop</b>. Each can carry its own 3D model. Place them from "Custom assets" in the Add tab; changes here apply to every unit made from the asset.</p>
    <div class="lib"><div><div class="row" style="flex-wrap:wrap">${Object.entries<any>(TPL_KIND_NAMES).map(([k, n]) => `<button class="btn sm" data-newtpl="${k}">+ ${n}</button>`).join('')}</div>
    <ul id="tplList">${L.map(x => `<li data-tpl="${esc(x.id)}" class="${x.id === tplOpen ? 'on' : ''}"><b><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(x.color)};margin-right:6px"></i>${esc(x.name)}</b><small>${TPL_KIND_NAMES[x.kind]} · ${cnt(x)} placed${x.model ? ' · 3D model' : ''}</small></li>`).join('') || '<li class="note">None yet</li>'}</ul></div>
    <div>${T ? `<h3 style="margin-top:0">${esc(TPL_KIND_NAMES[T.kind])}: ${esc(T.name)}</h3><div class="grid2">${field(['name', 'Name', 'str'])}<label class="fld">Colour<input type="color" data-tk="color" data-t="str" value="${esc(T.color)}"></label>${field(['w', 'Width (m)', 'num'])}${field(['d', 'Depth (m)', 'num'])}${field(['h', 'Height (m)', 'num'])}${TPL_FIELDS[T.kind].map(field).join('')}</div>
      <h3>3D model</h3><p class="note" style="margin:0 0 6px">${asset ? `${esc(asset.name)}: ${asset.bbox.w} × ${asset.bbox.d} × ${asset.bbox.h} m, ${Math.round(asset.size / 1024)} kB` : 'None: shown as a coloured block. Import a .glb (from SketchUp, Revit, Blender or a supplier) to show the real thing.'}</p>
      <div class="row" style="flex-wrap:wrap"><button class="btn sm" id="tplModel">${asset ? 'Replace model…' : 'Import model (.glb)…'}</button>${asset ? `<button class="btn sm" id="tplNoModel">Remove model</button><button class="btn sm" id="tplFitSize">Use the model's size</button><label class="fld" style="margin:0">Fit<select data-tk="fit" data-t="str"><option value="stretch" ${T.fit !== 'uniform' ? 'selected' : ''}>stretch to the unit's size</option><option value="uniform" ${T.fit === 'uniform' ? 'selected' : ''}>keep proportions</option></select></label>` : ''}</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="tplDel">${cnt(T) ? `Delete asset and its ${cnt(T)} unit${cnt(T) > 1 ? 's' : ''}` : 'Delete asset'}</button></div>
      <p class="note">${T.kind === 'service' ? 'Each unit gets a queue; who goes there is fixed per passenger, so changing the share does not change who the passengers are. Results list it as its own process.' : T.kind === 'venue' ? 'People decide while waiting airside, like for shops; its spend counts in cost and income as what it behaves like.' : T.kind === 'seat' ? 'Waiting passengers and well-wishers use the seats like benches.' : 'Blocks walking unless set to a floor finish.'}</p>`
    : '<p class="note">Choose an asset on the left, or make a new one.</p>'}</div></div>`);
  $('hBody').querySelectorAll('[data-newtpl]').forEach(b => b.onclick = () => {
    const kind = b.dataset.newtpl, n = (store.scn.templates || []).length + 1; let id = 'T' + n; while ((store.scn.templates || []).some(x => x.id === id)) id = 'T' + Math.floor(Math.random() * 9000 + 1000);
    pushUndo(); store.scn.templates = (store.scn.templates || []).concat([Object.assign({ id, kind, name: { service: 'New service step', venue: 'New venue', seat: 'New seating', prop: 'New prop' }[kind] + ' ' + n, color: ['#0f766e', '#9333ea', '#b45309', '#2563eb', '#be123c'][n % 5] }, JSON.parse(JSON.stringify(S.TPL_DEFAULTS[kind])))]);
    S.registerTemplates(store.scn); commit('layout', { noUndo: true }); renderPalette(); showTemplates(id);
  });
  const li = $('tplList'); if (li) li.onclick = e => { const x = e.target.closest('li[data-tpl]'); if (x) showTemplates(x.dataset.tpl); };
  if (!T) return;
  const tid = T.id, cur = () => (store.scn.templates || []).find(x => x.id === tid);
  $('hBody').querySelectorAll('[data-tk]').forEach(inp => inp.onchange = () => {
    const T = cur(); if (!T) return;
    const key = inp.dataset.tk; let v: any = convert(inp.value, inp.dataset.t);
    if (['w', 'd', 'h'].includes(key)) v = Math.max(0.1, Math.min(100, v)); if (key === 'positions' || key === 'capacity' || key === 'seats') v = Math.max(1, v | 0); if (key === 'share') v = Math.max(0, Math.min(1, v));
    pushUndo(); T[key] = v; if (key === 'flow') T.after = T.flow === 'arr' ? 'passport' : 'security';
    if (key === 'flow') for (const o of store.scn.stations) if (o.kind === 'tpl:' + T.id) { if (v === 'arr') o.flow = 'arr'; else delete o.flow; }
    applyTemplate(T); commit('layout', { noUndo: true }); renderPalette(); if (key === 'flow' || key === 'name') showTemplates(T.id);
  });
  $('tplModel').onclick = () => pickFile('.glb,.gltf,model/gltf-binary,model/gltf+json', (buf, name) => importModel(cur(), buf, name), 'buffer');
  if ($('tplNoModel')) $('tplNoModel').onclick = () => { const T = cur(); pushUndo(); const id = T.model; T.model = ''; if (!(store.scn.templates || []).some(x => x.model === id)) store.scn.assets = (store.scn.assets || []).filter(a => a.id !== id); commit('layout', { noUndo: true }); renderPalette(); showTemplates(T.id); };
  if ($('tplFitSize')) $('tplFitSize').onclick = () => { const T = cur(); const a = (store.scn.assets || []).find(x => x.id === T.model); if (!a) return; pushUndo(); T.w = a.bbox.w; T.d = a.bbox.d; T.h = a.bbox.h; applyTemplate(T); commit('layout', { noUndo: true }); showTemplates(T.id); };
  let armed = false; $('tplDel').onclick = () => {
    const T = cur(); if (!T) return;
    if (cnt(T) && !armed) { armed = true; $('tplDel').textContent = 'Click again to delete it and its units'; return; }
    pushUndo(); const k: any = 'tpl:' + T.id;
    store.scn.stations = store.scn.stations.filter(o => o.kind !== k); store.scn.venues = store.scn.venues.filter(o => o.kind !== k); store.scn.objects = store.scn.objects.filter(o => o.type !== k);
    store.scn.queues = store.scn.queues.filter(q => q.kind !== k); store.scn.templates = store.scn.templates.filter(x => x !== T);
    if (T.model && !store.scn.templates.some(x => x.model === T.model)) store.scn.assets = (store.scn.assets || []).filter(a => a.id !== T.model);
    tplOpen = null; store.sel = null; store.multi = []; commit('layout', { noUndo: true }); renderPalette(); showTemplates();
  };
}
