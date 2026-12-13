// Files: saving and opening scenarios, the HTML report, video recording, underlays, technical drawings, the experts' workbook.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import { APP_VERSION, versionLabel, PRODUCT } from './version';
import { buildReport as buildHtmlReport } from './report';
import * as THREE from 'three';
import * as DRW from './drawing';
import { store } from './state';
import { D, DESKTOP, G, HUM, XLSX_URL, applyLevelVis, buildStatic, camPlan, canvas, commit, findObj, fitPlan, followMark, linkGroup, newId, plan, pushUndo, renderSimPanels, scene, selList, setView, sizeLabels, syncLvSel, toast, underGroup, underGroups, undoStack, updatePlanCam } from './app';
import { flowMapImage } from './flowmap-view';
import { renderPax, setModuleValue } from './panels/passengers';
import { problemPicture } from './panels/problems';
import { priorityHtml, proKpisHtml, repsTable } from './panels/results';
import { buildReport, runFullDay, summaryMd } from './panels/schedule';
import { $, S, clone, esc, r1 } from './util';

export async function offerFile(filename, text, title?) {
  if (store.downloads) { try { await store.downloads.save({ filename, data: text }); toast('Saved ' + filename); return; } catch (e) { if (e && e.code === 'declined') return; } }
  $('mTitle').textContent = title || filename; $('mNote').textContent = 'Copy this and save it as ' + filename + '. It loads back through the File menu.';
  $('mText').value = text; $('mSave').hidden = true; $('modal').classList.add('on');
}
export function pickFile(accept, cb, as) {
  const inp = $('fileIn'); inp.value = ''; inp.accept = accept;
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { try { cb(rd.result, f.name); } catch (e) { toast('Could not read ' + f.name + ': ' + e.message, 5000); } }; if (as === 'url') rd.readAsDataURL(f); else if (as === 'buffer') rd.readAsArrayBuffer(f); else rd.readAsText(f); };
  inp.click();
}
export const menu = $('fileMenu');
export const slug = s => String(s || 'scenario').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario';
export function loadScenario(j) { if (!j || !Array.isArray(j.counters)) throw new Error('not a scenario file'); pushUndo(); const from = j.appVersion; delete j.appVersion; store.scn = S.normalize(j); if (from && from !== APP_VERSION) setTimeout(() => toast('Scenario saved with v' + from + ', opened in v' + APP_VERSION, 4000), 2700); store.sel = null; commit('layout', { noUndo: true }); fitPlan(); renderPax(); toast('Scenario loaded: ' + (store.scn.name || '')); }
export function importQueues(txt) {
  const j = JSON.parse(txt); const qs = Array.isArray(j) ? j : j.queues; if (!Array.isArray(qs)) throw new Error('no "queues" list in file');
  pushUndo();
  const ok = qs.filter(q => q && typeof q.x === 'number' && typeof q.L === 'number').map(q => Object.assign({ kind: 'manual', rot: 0, lanes: 4, w: 1.2, flip: false, airlines: ['*'], targets: [], capOverride: 0 }, q));
  ok.forEach(q => { if (!q.id || store.scn.queues.some(x => x.id === q.id) && !ok.includes(q)) q.id = newId('Q', store.scn.queues); q.targets = (q.targets || []).filter(t => findObj('counter', t) || findObj('kiosk', t)); });
  store.scn.queues = ok; store.sel = null; commit('layout', { noUndo: true }); toast(`${ok.length} queues imported (replacing the old ones) · Ctrl+Z to undo`, 4000);
}
export function showBaseNote() { const n = $('baseNote'); if (n) n.textContent = store.baseline ? `Baseline kept: "${store.baseline.scn.name}" (${store.baseline.label}). The HTML report compares the current layout with it.` : 'Tip: keep the current layout as a baseline, change things, then make the HTML report to see the difference.'; }
export function keepBaseline() { store.baseline = { scn: clone(store.scn), label: 'kept at ' + new Date().toLocaleTimeString().slice(0, 5) }; showBaseNote(); toast('Baseline kept. Change the layout or settings, then make the HTML report.', 4000); }
// one flow map picture per floor where people were: footfall over the run (black, white outlines, no people)
function flowMapSection() {
  if (!store.sim || !store.sim.occ) return null; const parts = [];
  for (const L of store.scn.levels) {
    const li = store.scn.levels.indexOf(L), src = store.sim.occ.subarray(li * store.sim.dlv, (li + 1) * store.sim.dlv); let any = false; for (let i = 0; i < src.length; i++) if (src[i] > 0) { any = true; break; }
    if (!any) continue; const cv = flowMapImage(L.id, 'occ', 1400); if (cv) parts.push(`<figure style="margin:0 0 14px;break-inside:avoid"><img src="${cv.toDataURL('image/jpeg', 0.88)}" style="width:100%;border-radius:6px" alt="Flow map ${esc(L.name || L.id)}"></figure>`);
  }
  return parts.length ? { title: 'Flow map', html: '<p class="note">Where people walked and stood over the run: brighter means more footfall. Walls in white, units outlined, entrances and exits in teal.</p>' + parts.join('') } : null;
}
/** The first 12 hex characters of the scenario's SHA-256, for the report's provenance ('' where the browser has no crypto). */
async function sha12(text: string) { try { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 12); } catch (e) { return ''; } }
export async function htmlReport(base) {
  try {
    toast(base ? 'Simulating both days for the comparison…' : 'Simulating the whole day for the report…', 15000);
    const R: any = await runFullDay({ series: true, grids: true });
    const B = base ? { scn: base.scn, label: base.label, R: await runFullDay({ series: true }, base.scn) } : null;
    const images = planImages(R);
    const extra = [{ top: true, title: 'Problems found', html: (R.problems || []).length ? (R.problems.map((p, i) => `<div style="margin:0 0 18px;break-inside:avoid"><p><b>${i + 1}.</b> ${esc(p.text)}<br><span class="note">What to try: ${esc(p.fix)}</span></p>${problemPicture(p, 720)}</div>`).join('')) : '<p>None: no queue over its target for 3 minutes or more, no spill-over, no crowding, nobody missed a flight.</p>' },
      { top: true, title: 'Level of service, walking, throughput', html: proKpisHtml(R) + (store.lastReps ? repsTable(store.lastReps) : '') }, R.priority && R.priority.pax ? { title: 'Priority passengers', html: priorityHtml(R).replace('<h3>Priority passengers</h3>', '') } : null, flowMapSection()].filter(Boolean).concat(store.kernel ? store.kernel.resultsSections(R, store.scn) : []);
    const json = JSON.stringify(store.scn), now = new Date(), p2 = n => String(n).padStart(2, '0');
    const generated = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}`;
    const prov = { version: PRODUCT + ' ' + versionLabel(), engine: S.VERSION, file: store.fileName || '', sha: await sha12(json), generated };
    // repeat runs count only if they were made from this exact scenario
    const reps = store.lastReps && store.lastReps.scnKey === json ? store.lastReps : null;
    const html = buildHtmlReport({ scn: store.scn, R, base: B, images, version: versionLabel(), generated, extra, prov, reps });
    store.lastReportHtml = html;
    await saveFile('report-' + slug(store.scn.name) + (B ? '-vs-baseline' : '') + '.html', html, 'text/html'); toast('Report ready', 3000);
  } catch (e) { toast('Report failed: ' + e.message, 6000); }
}
// a picture of each floor's plan with the day's footfall over it
function planImages(R) {
  const out = [], keep = { view: store.view, lv: store.activeLv, cx: plan.cx, cz: plan.cz, zoom: plan.zoom, sel: store.sel, heat: store.heatMode };
  const dyn = Object.values<any>(D).concat(Object.values<any>(HUM).map(h => h.mesh));
  try {
    store.sel = null; store.heatMode = 'off'; if (store.view !== 'plan') setView('plan');
    dyn.forEach(m => { m.visible = false; }); linkGroup.visible = false; followMark.visible = false;
    const g = R.grids, cw = canvas.width, ch = canvas.height, k = cw / (canvas.getBoundingClientRect().width || cw);
    for (const L of store.scn.levels) {
      // frame just this floor, then crop the picture to it
      const B = L.bounds || { x0: 0, z0: 0, x1: store.scn.hall.w, z1: store.scn.hall.d }, bw = B.x1 - B.x0 + 4, bd = B.z1 - B.z0 + 4, cssW = cw / k, cssH = ch / k;
      store.activeLv = L.id; plan.zoom = Math.min(cssW / bw, cssH / bd); plan.cx = (B.x0 + B.x1) / 2; plan.cz = (B.z0 + B.z1) / 2; updatePlanCam(); sizeLabels(); buildStatic(); applyLevelVis(); store.renderer.render(scene, camPlan);
      const px = v => cw / 2 + (v - plan.cx) * plan.zoom * k, pz = v => ch / 2 + (v - plan.cz) * plan.zoom * k;
      const sx = Math.max(0, Math.floor(px(B.x0 - 2))), sz0 = Math.max(0, Math.floor(pz(B.z0 - 2))), sw = Math.min(cw - sx, Math.ceil(bw * plan.zoom * k)), sh = Math.min(ch - sz0, Math.ceil(bd * plan.zoom * k));
      const full = document.createElement('canvas'); full.width = cw; full.height = ch; const x = full.getContext('2d'); x.fillStyle = '#e9ebee'; x.fillRect(0, 0, cw, ch); x.drawImage(canvas, 0, 0);
      if (g) {
        const li = g.levels.indexOf(L.id), n = g.cols * g.rows, occ = g.occupancy.slice(li * n, (li + 1) * n); let mx = 0; for (const v of occ) mx = Math.max(mx, v);
        const sz = g.cell * plan.zoom * k;
        for (let j = 0; j < g.rows; j++) for (let i = 0; i < g.cols; i++) { const v = occ[j * g.cols + i]; if (!(v > 0) || !mx) continue; const f = Math.sqrt(v / mx); x.fillStyle = `rgba(${Math.round(255 - 79 * f)},${Math.round(214 - 188 * f)},${Math.round(170 - 170 * f)},${(0.12 + 0.55 * f).toFixed(2)})`; x.fillRect(cw / 2 + (i * g.cell - plan.cx) * plan.zoom * k, ch / 2 + (j * g.cell - plan.cz) * plan.zoom * k, sz + 0.5, sz + 0.5); }
      }
      const c = document.createElement('canvas'); c.width = sw; c.height = sh; c.getContext('2d').drawImage(full, sx, sz0, sw, sh, 0, 0, sw, sh);
      out.push({ title: L.name || L.id, src: c.toDataURL('image/jpeg', 0.86) });
    }
  } finally {
    dyn.forEach(m => { m.visible = true; }); linkGroup.visible = true;
    store.activeLv = keep.lv; plan.cx = keep.cx; plan.cz = keep.cz; plan.zoom = keep.zoom; store.sel = keep.sel; store.heatMode = keep.heat;
    if (keep.view !== 'plan') setView(keep.view); else { updatePlanCam(); buildStatic(); } syncLvSel(); applyLevelVis();
  }
  return out;
}
export async function saveFile(filename, data, mime?) {
  if (DESKTOP) { const d = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data; try { await DESKTOP.saveFile(filename, d); } catch (e) { toast('Could not save: ' + e.message, 5000); } return; }
  if (store.downloads) { try { await store.downloads.save({ filename, data }); return; } catch (e) { if (e && e.code === 'declined') return; } }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
// ---- screen recording of the 3D view, for presentations
let rec = null;
export function toggleRecord() {
  const b: any = $('bRec');
  if (rec) { rec.r.stop(); return; }
  if (!canvas.captureStream || !window.MediaRecorder) return toast('This browser cannot record video', 4000);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  const r = new MediaRecorder(canvas.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 8e6 } : undefined), chunks = [], t0 = Date.now();
  r.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  r.onstop = () => { clearInterval(rec.tick); rec = null; b.textContent = '● Record'; b.classList.remove('rec'); store.recorded = new Blob(chunks, { type: 'video/webm' }); saveFile('terminal-' + slug(store.scn.name) + '-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.webm', store.recorded); };
  r.start(1000); rec = { r, tick: setInterval(() => { const s2 = Math.round((Date.now() - t0) / 1000); b.textContent = `■ Stop ${Math.floor(s2 / 60)}:${String(s2 % 60).padStart(2, '0')}`; }, 500) };
  b.classList.add('rec'); b.textContent = '■ Stop 0:00'; toast('Recording the view. Play, walk or follow someone, then press Stop.', 4000);
}
export function exportReport() { toast('Simulating the whole day for the report…', 8000); buildReport().then(r => offerFile('run-report-' + slug(store.scn.name) + '.json', JSON.stringify(r, null, 1), 'Run report')).catch(e => toast('Report failed: ' + e.message, 5000)); }
export function copySummary() {
  toast('Simulating the whole day…', 8000);
  runFullDay({}).then(R => {
    const md = summaryMd(R);
    $('mTitle').textContent = 'Summary for Claude'; $('mNote').textContent = 'Paste this into a Claude chat. For the full data, export the run report (.json) and attach it.';
    $('mText').value = md; $('mSave').hidden = !store.downloads; $('mSave').onclick = () => offerFile('summary-' + slug(store.scn.name) + '.md', md); $('modal').classList.add('on');
    navigator.clipboard.writeText(md).then(() => toast('Summary copied'), () => { });
  }).catch(e => toast('Summary failed: ' + e.message, 5000));
}
// ---------------------------------------------------------------- underlay (checkin-sim-underlay/1)
const underKeys = new WeakMap(); let underBuilt = null, underImg = { data: null, tex: null };
function underKey() { const U = store.scn.underlay; if (!U) return 'none' + store.scn.levels.map(l => l.id + l.elev).join(); if (!underKeys.has(U)) underKeys.set(U, Math.random().toString(36).slice(2)); return underKeys.get(U) + store.view + (U.layers || []).map(l => l.visible === false ? 0 : 1).join('') + store.scn.levels.map(l => l.id + l.elev).join(); }
export function buildUnderlay() {
  const key = underKey(); if (key === underBuilt) return; underBuilt = key;
  underGroup.traverse(o => { if (o.geometry && o.geometry !== G.box) o.geometry.dispose(); if (o.material && o.material.userData.own) o.material.dispose(); }); underGroup.clear();
  for (const k in underGroups) delete underGroups[k];
  for (const L of store.scn.levels) { const g = new THREE.Group(); g.position.y = +L.elev || 0; underGroups[L.id] = g; underGroup.add(g); }
  const UG = lv => underGroups[lv || 'L0'] || underGroup;
  const U = store.scn.underlay; if (!U) { applyLevelVis(); return; }
  const h = store.view === 'walk' ? store.scn.hall.h : store.view === 'orbit' ? 2.6 : 0.4;
  const mat = (c, kind?) => { const m = kind === 'line' ? new THREE.LineBasicMaterial({ color: c }) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }); m.userData.own = true; return m; };
  if (U.image && U.image.data) {
    if (underImg.data !== U.image.data) { underImg.tex && underImg.tex.dispose(); underImg = { data: U.image.data, tex: new THREE.TextureLoader().load(U.image.data, () => { underBuilt = null; buildUnderlay(); }) }; underImg.tex.colorSpace = THREE.SRGBColorSpace; }
    const t = underImg.tex; if (t.image && t.image.width) {
      const w = U.image.width || 100, hh = w * t.image.height / t.image.width; const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: U.image.opacity != null ? U.image.opacity : 0.7, depthWrite: false }); m.userData.own = true;
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, hh).rotateX(-Math.PI / 2), m); pl.position.set((U.image.x || 0) + w / 2, 0.008, (U.image.z || 0) + hh / 2); UG(U.image.level).add(pl);
    }
  }
  for (const L of U.layers || []) {
    if (L.visible === false) continue;
    const lvH = store.view === 'walk' ? Math.max(3, (() => { const lv = store.scn.levels.find(x => x.id === (L.level || 'L0')); const nx = store.scn.levels.filter(x => +x.elev > +(lv ? lv.elev : 0)).map(x => +x.elev).sort((a, b) => a - b)[0]; return nx != null ? nx - (lv ? +lv.elev : 0) : store.scn.hall.h - (lv ? +lv.elev : 0); })()) : h;
    const c = L.color || (L.role === 'reference' ? '#9aa6b2' : '#3b4754');
    const segs = []; const push = (g, closed) => { for (let k = 1; k < g.length; k++) segs.push(g[k - 1], g[k]); if (closed && g.length > 2) segs.push(g[g.length - 1], g[0]); };
    (L.polylines || []).forEach(g => push(g, false)); (L.polygons || []).forEach(g => push(g, true));
    const arr = new Float32Array(segs.length * 3); segs.forEach((p, i) => { arr[i * 3] = p[0]; arr[i * 3 + 1] = L.role === 'reference' ? 0.02 : lvH + 0.01; arr[i * 3 + 2] = p[1]; });
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); UG(L.level).add(new THREE.LineSegments(lg, mat(c, 'line')));
    if (L.role === 'reference') continue;
    // solid walls: one box per segment (polygon edges of walls too)
    const th = L.thickness || 0.2, wallSegs = L.role === 'wall' ? segs : []; if (L.role === 'obstacle') (L.polylines || []).forEach(g => { for (let k = 1; k < g.length; k++) wallSegs.push(g[k - 1], g[k]); });
    if (wallSegs.length) {
      const im = new THREE.InstancedMesh(G.box, mat(c), wallSegs.length / 2); im.frustumCulled = false; const mx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < wallSegs.length; i += 2) { const A = wallSegs[i], B = wallSegs[i + 1], dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); q4.setFromAxisAngle(up, -Math.atan2(dz, dx)); mx.compose(v.set((A[0] + B[0]) / 2, lvH / 2, (A[1] + B[1]) / 2), q4, sc.set(len + th, lvH, th)); im.setMatrixAt(i / 2, mx); }
      UG(L.level).add(im);
    }
    if (L.role === 'obstacle' && (L.polygons || []).length) {
      const shapes = L.polygons.map(g => new THREE.Shape(g.map(p => new THREE.Vector2(p[0], p[1]))));
      const eg = new THREE.ExtrudeGeometry(shapes, { depth: lvH, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, lvH, 0);
      const m = mat(c); m.side = THREE.DoubleSide; UG(L.level).add(new THREE.Mesh(eg, m));
    }
  }
}
function underDone() { applyLevelVis(); }
function underExtent(U) {
  if (U.extent) return U.extent; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const L of U.layers || []) for (const g of (L.polylines || []).concat(L.polygons || [])) for (const p of g) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  return { x0, z0, x1, z1 };
}
export function importUnderlay(txt, name) {
  let u; try { u = JSON.parse(txt); } catch (e) { throw new Error('not valid JSON'); }
  const v = S.validateUnderlay(u);
  pushUndo(); store.scn.underlay = u; commit('layout', { noUndo: true });
  const e = underExtent(u);
  toast(`${u.name || name}: ${u.layers.length} layers, ${v.points.toLocaleString()} points, ${r1(e.x1 - e.x0)} × ${r1(e.z1 - e.z0)} m.${v.warnings.length ? ' ' + v.warnings[0] : ' Use "Fit hall to underlay" if the hall size differs.'}`, 6500);
}
export function fitHallToUnderlay() {
  const U = store.scn.underlay; if (!U) return toast('Import an underlay first');
  const e = underExtent(U); let w = U.hall && U.hall.w || e.x1, d = U.hall && U.hall.d || e.z1;
  if (!(w > 5 && d > 5 && w < 3000 && d < 3000)) return toast(`Underlay is ${r1(w)} × ${r1(d)} m, which looks wrong. Check the converter's units.`);
  pushUndo(); store.scn.hall.w = +(+w).toFixed(1); store.scn.hall.d = +(+d).toFixed(1); if (U.hall && U.hall.h) store.scn.hall.h = U.hall.h;
  commit('layout', { noUndo: true }); fitPlan(); toast(`Hall set to ${store.scn.hall.w} × ${store.scn.hall.d} m`);
}
// ---------------------------------------------------------------- technical drawing of the layout
const drV = () => ({ area: $('drArea').value, paper: $('drPaper').value, scale: +$('drScale').value, title: $('drTitle').value, number: $('drNo').value.trim(), author: $('drBy').value, owner: $('drOwner').value, revision: $('drRev').value.trim() || 'A', approved: $('drAppr').value, code: $('drCode').value.trim(), lang: $('drLang').value, colour: $('drColour').checked, datum: [+$('drDx').value || 0, +$('drDy').value || 0], dims: $('drDims').checked, unitDims: $('drUnitDims').checked, postNumbers: $('drPostNo').checked });
let drCache = null;
export function drBuild() {
  const v = drV(), G = DRW.collect(store.scn, S, store.activeLv);
  let area;
  if (v.area === 'sel' && selList().length) area = DRW.areaOf(G, selList(), 2.5);
  else if (v.area === 'view' && store.view === 'plan') { const r = canvas.getBoundingClientRect(); area = { x0: plan.cx - r.width / 2 / plan.zoom, x1: plan.cx + r.width / 2 / plan.zoom, z0: plan.cz - r.height / 2 / plan.zoom, z1: plan.cz + r.height / 2 / plan.zoom }; }
  else area = DRW.areaOf(G, null);
  const d = new Date(), iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const opts = Object.assign({}, v, { project: store.scn.name || 'Terminal', date: iso, docType: 'Layout plan', supplementary: G.levelName + (v.area === 'sel' && selList().length ? ', ' + (v.title || '').split(' · ')[0] : ''),
    number: v.number || DRW.drawingId(v.code, store.activeLv), generator: `${PRODUCT} ${versionLabel()}, scenario ${store.scn.name || 'untitled'}` });
  const Lw = DRW.layoutSheet(area, opts);
  drCache = { G, area, opts, Lw };
  return drCache;
}
export function drPreview() {
  const { G, area, opts, Lw } = drBuild(), { svg, posts } = DRW.drawingSVG(G, area, opts, Lw);
  $('drPrev').innerHTML = svg;
  const nq = G.queues.filter(q => q.posts.some(p => p[0] >= area.x0 && p[0] <= area.x1 && p[1] >= area.z0 && p[1] <= area.z1)).length;
  $('drNote').textContent = `Scale 1:${Lw.scale} on ${opts.paper}. ${nq} queue${nq === 1 ? '' : 's'} in the area. Datum: plan point (${opts.datum[0]}; ${opts.datum[1]}) m.`;
}
export function openDrawing() {
  if (store.view !== 'plan') setView('plan');
  $('drArea').value = selList().length ? 'sel' : 'floor';
  if (!$('drTitle').dataset.touched) $('drTitle').value = (selList().length === 1 ? (findObj(store.sel.type, store.sel.id) || {}).name || 'Queue layout' : 'Queue layout') + ' · ' + ((store.scn.levels.find(l => l.id === store.activeLv) || {}).name || '');
  $('drawModal').classList.add('on'); drPreview();
}
export const drName = ext => slug((drCache ? drCache.opts.title : 'layout') || 'layout') + '.' + ext;
export async function importParams(buf, name) {
  const XLSX = await import(XLSX_URL), wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
  const rows = n => wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) : [];
  const yes = v => typeof v === 'boolean' ? v : /^(y|yes|true|1|da)$/i.test(String(v).trim());
  const P = store.scn.params, out = [], skip = [], fmt = v => typeof v === 'number' ? +v.toFixed(4) : v;
  pushUndo();
  const setUnits = (list, prop, val, label) => { if (!list.length) { skip.push(label + ' (none in the layout)'); return; } let n = 0; for (const o of list) if (o[prop] !== val) { o[prop] = val; n++; } out.push(`${label} = ${fmt(val)} (${list.length} unit${list.length > 1 ? 's' : ''}${n < list.length ? ', ' + (list.length - n) + ' already' : ''})`); };
  for (const sh of ['Global', 'Units', 'Venues', 'Targets']) for (const r of rows(sh).slice(1)) {
    const key = r[0], v = r[5]; if (typeof key !== 'string' || v == null || v === '') continue;
    const k = key.split('.');
    if (k[0] === 'groupDist') { const i = +k[1] - 1; P.groupDist = (P.groupDist || []).slice(); P.groupDist[i] = +v; out.push(`Parties of ${k[1]} = ${fmt(+v)}`); }
    else if (k[0] === 'personaMix') { P.personaMix = Object.assign({}, P.personaMix, { [k[1]]: +v }); out.push(`${key} = ${fmt(+v)}`); }
    else if (k[0] === 'targets') { P.targets = Object.assign({}, P.targets, { [k[1]]: +v }); out.push(`Target ${k[1]} = ${fmt(+v)} min`); }
    else if (k[0] === 'persona') { P.personas = P.personas || {}; P.personas[k[1]] = Object.assign({}, P.personas[k[1]], { [k[2]]: +v }); out.push(`${key} = ${fmt(+v)}`); }
    else if (k[0] === 'module' && k.length === 3) { setModuleValue(k[1], k[2], typeof v === 'number' ? v : +v); out.push(`${key} = ${fmt(+v)}`); }
    else if (k[0] === 'venue') { const vs = store.scn.venues.filter(o => o.kind === k[1]); setUnits(vs, k[2], +v, `${k[1]} ${k[2]}`); if (k[1] === 'toilet' && (k[2] === 'capF' || k[2] === 'capM')) vs.forEach(o => { o.capacity = Math.max(1, (o.capF | 0) + (o.capM | 0)); }); }
    else if (k[0] === 'unit') {
      const prop = k[k.length - 1], kind = k.slice(1, -1).join('.');
      const list = kind === 'counter.manual' ? store.scn.counters.filter(o => o.mode === 'manual') : kind === 'counter.sbd' ? store.scn.counters.filter(o => o.mode === 'sbd') : kind === 'kiosk' ? store.scn.kiosks : store.scn.stations.filter(o => o.kind === kind);
      setUnits(list, prop, +v, `${kind} ${prop}`);
    }
    else if (key in P) { P[key] = typeof P[key] === 'boolean' ? yes(v) : typeof P[key] === 'number' ? +v : v; out.push(`${key} = ${fmt(P[key])}`); }
    else skip.push(key);
  }
  const AL = rows('Airlines');
  if (AL.length > 2) {
    const codes = AL[1].slice(4, 10);
    codes.forEach((code, j) => {
      if (code == null || code === '') return; const a = store.scn.airlines.find(x => String(x.code).toUpperCase() === String(code).trim().toUpperCase()); if (!a) { skip.push('airline ' + code + ' (not in the schedule)'); return; }
      for (const r of AL.slice(2)) { const key = r[0], v = r[4 + j]; if (typeof key !== 'string' || v == null || v === '') continue; a[key] = key === 'sbd' || key === 'strict' ? yes(v) : typeof v === 'number' ? v : String(v).trim().toLowerCase(); out.push(`Airline ${a.code}: ${key} = ${fmt(a[key])}`); }
    });
  }
  if (!out.length) { undoStack.pop(); toast('No values filled in in ' + name + ' (the yellow "Our value" cells are empty)', 6000); return; }
  P.workbook = name; // shown in the report's provenance
  commit('data', { noUndo: true }); renderPax(); renderSimPanels();
  $('mTitle').textContent = `Imported ${out.length} value${out.length > 1 ? 's' : ''} from ${name}`; $('mNote').textContent = 'Ctrl+Z undoes the whole import.' + (skip.length ? ' Not used: ' + skip.join(', ') + '.' : '');
  $('mText').value = out.join('\n'); $('mSave').hidden = true; $('modal').classList.add('on');
}
