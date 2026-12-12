// Flow map view: the plan in white on black with only the heat map (presentation only; the run is unchanged).
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.
import * as THREE from 'three';
import * as FM from './flowmap';
import * as DRW from './drawing';
import { store } from './state';
import { LIVE, buildHeatPlane, camPlan, elevOf, scene, setView, toast, updateLiveHeat } from './app';
import { $, S } from './util';
 export const fmGroup = new THREE.Group();
const FM_BG = new THREE.Color('#000000');
function buildFlowMapLines() {
  fmGroup.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); fmGroup.clear();
  fmGroup.add(FM.buildFlowMapObjects(DRW.collect(store.scn, S, store.activeLv), elevOf(store.activeLv))); store.fmDirty = false; store.fmLv = store.activeLv;
}
export function setFlowMap(on) {
  store.flowMap = !!on; $('bFlowMap').classList.toggle('on', store.flowMap); $('bFmPng').hidden = !store.flowMap; $('stage').classList.toggle('flowmap', store.flowMap);
  if (store.flowMap) { if (store.view !== 'plan') setView('plan'); if (store.heatMode === 'off') { store.heatMode = store.sim && store.sim.finished() ? 'occ' : 'flow'; $('heat').value = store.heatMode; } store.fmDirty = true; }
  buildHeatPlane(); if (LIVE.mesh) { LIVE.acc.fill(0); LIVE.lastT = null; updateLiveHeat(); }
}
// everything but the heat and the outlines is hidden for this frame only
export function renderFlowMap() {
  if (store.fmDirty || store.fmLv !== store.activeLv) buildFlowMapLines();
  const hidden = []; for (const c of scene.children) { if (c === fmGroup || c === store.heatMesh || c === LIVE.mesh) continue; if (c.visible) { hidden.push(c); c.visible = false; } }
  const bg = scene.background, env = scene.environment, tm = store.renderer.toneMapping;
  fmGroup.visible = true; scene.background = FM_BG; scene.environment = null; store.renderer.toneMapping = THREE.NoToneMapping;
  store.renderer.render(scene, camPlan);
  scene.background = bg; scene.environment = env; store.renderer.toneMapping = tm; fmGroup.visible = false; for (const c of hidden) c.visible = true;
}
// the values behind the flow map picture: footfall (or crowding) over the run on the 2 m grid, else the live grid
function flowField(lv, kind) {
  if (!store.sim) return null;
  if (kind === 'now' || kind === 'flow') { if (!LIVE.mesh || LIVE.lv !== lv) return null; return { data: kind === 'now' ? LIVE.cnt : LIVE.acc, cols: LIVE.w, rows: LIVE.d, cell: 1 }; }
  const li = Math.max(0, store.scn.levels.findIndex(l => l.id === lv)); return { data: (kind === 'over' ? store.sim.over : store.sim.occ).subarray(li * store.sim.dlv, (li + 1) * store.sim.dlv), cols: store.sim.dcols, rows: store.sim.drows, cell: 2 };
}
const FM_WORDS = { now: ['0.1', '2.2+ per m²', 'people per m² now'], flow: ['few', 'many', 'walked, last 10 min'], over: ['rarely', 'often', 'time crowded'], occ: ['few', 'many', 'footfall'] };
export function flowMapImage(lv, kind, width) {
  const f = flowField(lv, kind); if (!f) return null; const G = DRW.collect(store.scn, S, lv), w = FM_WORDS[kind] || FM_WORDS.occ;
  return FM.flowMapCanvas(G, f, { width: width || 1400, caption: `${store.scn.name || 'Terminal'} · ${G.levelName} · ${w[2]} · ${S.fmtT(store.sim.t).slice(0, -3)}`, low: w[0], high: w[1] });
}
export function saveFlowMapPng() {
  const cv = flowMapImage(store.activeLv, store.heatMode === 'off' ? 'occ' : store.heatMode, 2000); if (!cv) return toast('Run the simulation first');
  cv.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${(store.scn.name || 'terminal').replace(/[^\w\- ]+/g, '')} flow map ${store.activeLv}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
}
