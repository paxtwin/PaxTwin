import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as GFX from './gfx';
import { buildReport as buildHtmlReport, opsSection } from './report';
import * as DRW from './drawing';
import * as FM from './flowmap';
import { createKernel } from './kernel';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { APP_VERSION, APP_RELEASE, PRODUCT, versionLabel, shortVersion } from './version';
import { store } from './state';
import { addRecent, hideStart, initStart, recentList, recentMode, rememberRecent, showStart, startShown } from './start';
import { LOGO, LOGO_MARK } from './logo';
import { buildUnderlay, copySummary, drBuild, drName, drPreview, exportReport, htmlReport, importParams, importQueues, importUnderlay, keepBaseline, loadScenario, menu, offerFile, openDrawing, pickFile, saveFile, slug, toggleRecord } from './files';
import { flowMapImage, fmGroup, renderFlowMap, saveFlowMapPng, setFlowMap } from './flowmap-view';
import { TYPE_NAMES, addObject, alignSel, boxOf, convert, moveBy, onLayoutChange, onLayoutClick, palItem, renderLayout, renderOutline, renderPalette, renderSelCard, selectAllOnFloor, setPath, setTool, setToolUI } from './panels/design';
import { saveVersionPrompt, showLibrary, showServer } from './panels/library';
import { markOpsRow, renderOps } from './panels/operations';
import { applyOps, opt, renderOpt, renderOptResults, score, variants } from './panels/optimizer';
import { renderPax, setModuleValue } from './panels/passengers';
import { showProblems } from './panels/problems';
import { KIND_NAME, exportTablesCsv, renderResults, repeatRunsDialog, runDayFast, tickCh } from './panels/results';
import { exportCsv, importCsv, renameAirline, renderFlights } from './panels/schedule';
import { IDB, MODELS, rehydrateAssets, showTemplates, tplMat, tplOf, tplUnit } from './panels/templates';
import { $, LS_KEY, PAL, S, clone, esc, r1 } from './util';
export { APP_VERSION };
let quality = (() => { try { return localStorage.getItem('checkin-sim-quality') || 'real'; } catch (e) { return 'real'; } })();
let frames = 0; store.drawMode = null;

// ---------------------------------------------------------------- state
store.scn = S.normalize(loadLocal() || S.defaultScenario());
// modules (cost and income now; sortation, airside, staff planned): they read the scenario and add results sections
export const DESKTOP = (window as any).desktop && (window as any).desktop.kind === 'desktop' ? (window as any).desktop : null;
store.kernel = null;
setTimeout(() => rehydrateAssets(), 0);
createKernel(() => store.scn, () => saveLocal(), DESKTOP ? 'desktop' : 'web', APP_VERSION).then(k => { store.kernel = k; renderPax(); }).catch(e => console.warn('modules did not load', e));
store.ana = S.analyze(store.scn);
store.sim = null;
let speed = 30; store.playing = false; store.view = 'plan';
store.sel = null; // {type, id}: the primary selection
store.multi = []; // everything selected (Shift+click, box select); sel is one of them
store.snap = 0.1;
export const undoStack = [], redoStack = [];
// workspaces: 'design' (the building and what is in it) and 'sim' (operations, running the day, results)
let units = 'm', marquee = null, cursorW = null, spaceDown = false; store.mode = 'design'; store.tool = 'select'; store.showGrid = true; store.measure = null;
store.colorBy = 'area'; store.heatMode = 'off';
const tex = { floor: null, wall: null, tile: 1.2 };

function loadLocal() { try { const t = localStorage.getItem(LS_KEY); return t ? S.normalize(JSON.parse(t)) : null; } catch (e) { return null; } }
// model files are kept in IndexedDB (rehydrated on start); local storage only holds the scenario itself
export function stripAssets(x) { return x.assets && x.assets.some(a => a.data) ? Object.assign({}, x, { assets: x.assets.map(a => Object.assign({}, a, { data: undefined })) }) : x; }
export function saveLocal() { try { for (const a of store.scn.assets || []) if (a.data && !a.stored) { IDB.put(a.sha256, a.data); a.stored = true; } localStorage.setItem(LS_KEY, JSON.stringify(stripAssets(store.scn))); } catch (e) { } rememberRecent(); }
export function toast(msg, ms?) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout((toast as any)._t); (toast as any)._t = setTimeout(() => t.classList.remove('on'), ms || 2600); }
export function pushUndo() { undoStack.push(JSON.stringify(store.scn)); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
function undo() { if (!undoStack.length) return toast('Nothing to undo'); redoStack.push(JSON.stringify(store.scn)); store.scn = S.normalize(JSON.parse(undoStack.pop())); pruneSel(); commit('layout', { noUndo: true }); renderSimPanels(); toast('Undone'); }
function redo() { if (!redoStack.length) return toast('Nothing to redo'); undoStack.push(JSON.stringify(store.scn)); store.scn = S.normalize(JSON.parse(redoStack.pop())); pruneSel(); commit('layout', { noUndo: true }); renderSimPanels(); toast('Redone'); }
function pruneSel() { store.multi = store.multi.filter(s => findObj(s.type, s.id)); if (store.sel && !findObj(store.sel.type, store.sel.id)) store.sel = store.multi[0] || null; }
export const selList = () => store.multi.length ? store.multi : (store.sel ? [store.sel] : []);
export const isSelected = s => selList().some(x => x.type === s.type && x.id === s.id);

export function coll(type) { return { counter: store.scn.counters, kiosk: store.scn.kiosks, queue: store.scn.queues, entrance: store.scn.entrances, exit: store.scn.exits, object: store.scn.objects, station: store.scn.stations, zone: store.scn.zones, venue: store.scn.venues, connector: store.scn.connectors, wall: store.scn.walls, path: store.scn.paths, dim: store.scn.dims }[type]; }
export const POLY = { wall: 1, path: 1, dim: 1 }; // things made of points rather than a box
export function findObj(type, id) { const c = coll(type); return c ? c.find(o => o.id === id) : null; }
export function newId(prefix, list) { let i = 1; while (list.some(o => o.id === prefix + i)) i++; return prefix + i; }

// ---------------------------------------------------------------- three.js setup
export const canvas = $('cv');
store.renderer = undefined;
try { store.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { $('loading').textContent = 'This browser could not start WebGL graphics. Try Chrome or Edge with hardware acceleration on.'; throw e; }
$('loading').remove();
store.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
store.renderer.outputColorSpace = THREE.SRGBColorSpace;
export const scene: any = new THREE.Scene();
scene.background = new THREE.Color('#e9ebee');
const hemi = new THREE.HemisphereLight(0xffffff, 0x8d939b, 1.6); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(30, 60, 50); scene.add(sun); scene.add(sun.target);
sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
const pmrem = new THREE.PMREMGenerator(store.renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const skyTex = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#9ec5e8'); gr.addColorStop(0.55, '#dfe9f2'); gr.addColorStop(1, '#f4f1ea'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const TX = GFX.textures(S.mulberry32);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a9da1, roughness: 0.95, map: TX.asphalt })); TX.asphalt.repeat.set(600, 600); ground.position.y = -0.05; ground.receiveShadow = true; scene.add(ground);
// physically based sky (winter afternoon sun, low in the south-west)
const sky = new Sky(); sky.scale.setScalar(1800); sky.visible = false; scene.add(sky);
{ const u = sky.material.uniforms; u.turbidity.value = 5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82; u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(68), THREE.MathUtils.degToRad(215)); }
if (quality !== 'fast' && quality !== 'real' && quality !== 'cinematic') quality = 'real';
const isReal = () => quality !== 'fast' && store.view !== 'plan';
const isCine = () => quality === 'cinematic' && store.view !== 'plan';
// cinematic: ambient occlusion (soft contact shadows where things meet), sharper shadows, multisampled edges
let composer = null, gtao = null;
function makeComposer() {
  const r = canvas.getBoundingClientRect(), W = Math.max(50, r.width), H = Math.max(50, r.height);
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(store.renderer, rt); composer.setPixelRatio(store.renderer.getPixelRatio()); composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, camPersp));
  gtao = new GTAOPass(scene, aoCam, W, H); gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.2, thickness: 1.5, scale: 1.25, samples: 16 }); gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 }); gtao.blendIntensity = 1.0;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
}
function applyQuality() {
  const real = isReal();
  store.renderer.shadowMap.enabled = real; store.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  store.renderer.toneMapping = real ? THREE.AgXToneMapping : THREE.NoToneMapping; store.renderer.toneMappingExposure = real ? 1.15 : 1;
  scene.environment = real ? envTex : null; scene.background = real ? null : new THREE.Color('#e9ebee'); sky.visible = real; if (!real) scene.background = new THREE.Color('#e9ebee');
  scene.environmentIntensity = 0.85;
  ground.visible = real; hemi.intensity = real ? 0.7 : 1.6; hemi.color.set(real ? 0xdfe8f2 : 0xffffff); hemi.groundColor.set(real ? 0x8a8378 : 0x8d939b); sun.intensity = real ? 2.6 : 1.5; sun.color.set(real ? 0xffe9cf : 0xffffff); sun.castShadow = real;
  sun.shadow.radius = 3; sun.shadow.mapSize.set(isCine() ? 8192 : 4096, isCine() ? 8192 : 4096); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  if (isCine() && !composer) makeComposer();
  const H = store.scn.hall, R = Math.max(H.w, H.d) * 0.62; sun.position.set(H.w / 2 + 60, 110, H.d / 2 + 45); sun.target.position.set(H.w / 2, 0, H.d / 2);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 400 }); sun.shadow.camera.updateProjectionMatrix();
  for (const k in D) D[k].castShadow = real; for (const k in HUM) HUM[k].mesh.castShadow = real;
  scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
}
export const camPlan = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000); camPlan.up.set(0, 0, -1);
const camPersp = new THREE.PerspectiveCamera(50, 1, 0.1, 2000); camPersp.rotation.order = 'YXZ'; camPersp.layers.enable(1);
const aoCam = new THREE.PerspectiveCamera(); // same view, but without labels and glass, so they don't cast ambient occlusion
camPlan.layers.enable(1);
export const plan = { cx: 50, cz: 37.5, zoom: 8 };
const orbit: any = { yaw: 0.35, pitch: 0.72, dist: 95, tx: 50, tz: 37.5 };
const walk = { x: 50, z: 70, yaw: 0, pitch: -0.05, keys: {}, lv: 'L0', y: 0, ride: null };

const M: any = {
  floor: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }),
  wall: new THREE.MeshStandardMaterial({ color: 0xd4d8dd, roughness: 0.9, side: THREE.DoubleSide }),
  desk: new THREE.MeshStandardMaterial({ color: 0xf3f2ef, roughness: 0.6 }),
  manual: new THREE.MeshStandardMaterial({ color: 0x3b4754, roughness: 0.6 }),
  sbd: new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.5 }),
  closed: new THREE.MeshStandardMaterial({ color: 0xa3abb4, roughness: 0.8 }),
  conveyor: new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.7 }),
  agent: new THREE.MeshStandardMaterial({ color: 0x0f2a4a, roughness: 0.7 }),
  kiosk: new THREE.MeshStandardMaterial({ color: 0xf6f6f4, roughness: 0.4 }),
  screen: new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x1d4ed8, emissiveIntensity: 0.6 }),
  post: new THREE.MeshStandardMaterial({ color: 0xb9c0c8, metalness: 0.6, roughness: 0.35 }),
  belt: new THREE.MeshStandardMaterial({ color: 0x1f2a44, roughness: 0.6 }),
  beltLine: new THREE.LineBasicMaterial({ color: 0x1f2a44 }),
  ent: new THREE.MeshBasicMaterial({ color: 0x101418 }),
  exit: new THREE.MeshBasicMaterial({ color: 0xffd84a }),
  selFill: new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.25, depthWrite: false }),
  selLine: new THREE.LineBasicMaterial({ color: 0x1e3a8a }),
  warnFill: new THREE.MeshBasicMaterial({ color: 0xc62828, transparent: true, opacity: 0.18, depthWrite: false }),
  qTint: { manual: new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.07, depthWrite: false }), sbd: new THREE.MeshBasicMaterial({ color: 0x0e7490, transparent: true, opacity: 0.09, depthWrite: false }), kiosk: new THREE.MeshBasicMaterial({ color: 0xa15c00, transparent: true, opacity: 0.08, depthWrite: false }) },
  under: new THREE.LineBasicMaterial({ color: 0x5b6672, transparent: true, opacity: 0.8 })
};
export const G = { cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 40).translate(0, 0.5, 0), box: new THREE.BoxGeometry(1, 1, 1), plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), post: new THREE.CylinderGeometry(0.03, 0.03, 1, 8).translate(0, 0.5, 0), postBase: new THREE.CylinderGeometry(0.17, 0.17, 0.03, 16).translate(0, 0.015, 0), person: new THREE.CapsuleGeometry(0.19, 0.42, 4, 10).translate(0, 1.13, 0), head: new THREE.SphereGeometry(0.11, 14, 10).translate(0, 1.6, 0), legs: new THREE.CylinderGeometry(0.17, 0.12, 0.88, 10).translate(0, 0.44, 0), agent: new THREE.CapsuleGeometry(0.2, 0.9, 4, 10).translate(0, 0.65, 0) };

function gridTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#e8e6e1'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#dad7d0'; g.lineWidth = 2; for (let i = 0; i <= 5; i++) { g.beginPath(); g.moveTo(i * 102.4, 0); g.lineTo(i * 102.4, 512); g.moveTo(0, i * 102.4); g.lineTo(512, i * 102.4); g.stroke(); }
  g.strokeStyle = '#c8c4bb'; g.lineWidth = 4; g.strokeRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const gridTex = gridTexture();
const terrazzo = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#e7e3db'; g.fillRect(0, 0, 1024, 1024);
  const r = S.mulberry32(5); const cols = ['#d8d2c6', '#cbc4b7', '#f3f0ea', '#c2bbaf', '#ddd7cc', '#b3ada3'];
  for (let i = 0; i < 6000; i++) { g.fillStyle = cols[(r() * cols.length) | 0]; const x = r() * 1024, y = r() * 1024, s2 = 1 + r() * r() * 7; g.beginPath(); g.ellipse(x, y, s2, s2 * (0.5 + r() * 0.6), r() * 3, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(120,112,100,.35)'; g.lineWidth = 2; for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * 512, 0); g.lineTo(i * 512, 1024); g.moveTo(0, i * 512); g.lineTo(1024, i * 512); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
})();

const staticGroup = new THREE.Group(); scene.add(staticGroup);
let TG = staticGroup; store.activeLv = 'L0';
export const levelGroups = {}, underGroups = {};
export const elevOf = lv => { const L = (store.scn.levels || []).find(l => l.id === lv); return L ? +L.elev || 0 : 0; };
export const lvOfO = o => (o && o.level) || 'L0';
// layers: kinds of things to show or hide; each floor's group has one sub-group per layer
const LAYERS = [['base', 'Building', 'floor, walls, doors, columns, stairs and lifts'], ['areas', 'Areas', 'waiting areas, shops, food, toilets, lounges'], ['equip', 'Equipment', 'desks, kiosks, checks, gates, arrival units'], ['queues', 'Queues', 'serpentines and drawn queues'], ['links', 'Connections', 'which queue feeds which unit'], ['paths', 'Paths', 'exit paths'], ['props', 'Furniture and props', 'benches, signs, screens, planters'], ['dims', 'Dimensions', 'your measured dimensions'], ['underlay', 'CAD underlay', 'the imported floor plan'], ['people', 'People', 'passengers and visitors (Simulate)']];
let layerOn: any = (() => { const d: any = {}; for (const [k] of LAYERS) d[k] = true; try { Object.assign(d, JSON.parse(localStorage.getItem('tfs-layers') || '{}')); } catch (e) { } return d; })();
let CUR_LAYER = 'base';
function layerSub(g, L) { const sub = g.userData.sub || (g.userData.sub = {}); let x = sub[L]; if (!x || x.parent !== g) { x = new THREE.Group(); x.userData.layer = L; x.visible = layerOn[L] !== false; sub[L] = x; g.add(x); } return x; }
function LG(o) { return layerSub(levelGroups[typeof o === 'string' ? o : lvOfO(o)] || staticGroup, CUR_LAYER); }
const TYPE_LAYER = { counter: 'equip', kiosk: 'equip', station: 'equip', queue: 'queues', zone: 'areas', venue: 'areas', wall: 'base', entrance: 'base', exit: 'base', connector: 'base', path: 'paths', dim: 'dims' };
const layerOfSel = (type, o) => type === 'object' ? (o && (o.type === 'column' || o.type === 'rcolumn') ? 'base' : 'props') : TYPE_LAYER[type] || 'base';
function lvVisible(lv) { return store.view === 'plan' ? lv === store.activeLv : store.view === 'orbit' ? elevOf(lv) <= elevOf(store.activeLv) + 0.01 : true; }
export function applyLevelVis() {
  for (const L of store.scn.levels) { const v = lvVisible(L.id); if (levelGroups[L.id]) levelGroups[L.id].visible = v; if (underGroups[L.id]) underGroups[L.id].visible = v && layerOn.underlay !== false; }
  selGroup.position.y = store.sel ? elevOf(store.sel.type === 'connector' ? (findObj('connector', store.sel.id) || {}).from : lvOfO(findObj(store.sel.type, store.sel.id))) : 0;
  if (store.heatMesh) store.heatMesh.position.y = elevOf(store.activeLv) + 0.04;
}
export const underGroup = new THREE.Group(); scene.add(underGroup);
const selGroup = new THREE.Group(); scene.add(selGroup);
let labels = [];
const disposables = [];

// priority-only units, queues and venues carry a star on their label
const PRI = o => (o && o.priority ? '★ ' : '');
function makeLabel(text, opt) {
  opt = opt || {};
  const fs = 44, pad = 14, c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = `700 ${fs}px Manrope, system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + pad * 2, h = fs + pad;
  c.width = w; c.height = h;
  g.font = `700 ${fs}px Manrope, system-ui, sans-serif`;
  g.fillStyle = opt.bg || 'rgba(255,255,255,.92)';
  const r = 12; g.beginPath(); g.moveTo(r, 0); g.arcTo(w, 0, w, h, r); g.arcTo(w, h, 0, h, r); g.arcTo(0, h, 0, 0, r); g.arcTo(0, 0, w, 0, r); g.fill();
  g.fillStyle = opt.fg || '#101418'; g.textBaseline = 'middle'; g.fillText(text, pad, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter;
  const m = new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true });
  const s = new THREE.Sprite(m); s.renderOrder = 10; s.layers.set(1); s.userData.aspect = w / h; s.userData.base = opt.size || 0.8; s.userData.lt = opt.lt || 'other';
  disposables.push(t, m);
  labels.push(s);
  return s;
}
// labels by type, each on or off (remembered on this computer)
const LABEL_TYPES = [['door', 'Entrances and exits'], ['desk', 'Check-in desks and kiosks'], ['queue', 'Queues'], ['zone', 'Waiting areas'], ['unit', 'Checks and other units'], ['gate', 'Gates'], ['venue', 'Shops, food, toilets, lounges'], ['conn', 'Stairs, escalators, lifts']];
let labelOn = (() => { const d = {}; for (const [k] of LABEL_TYPES) d[k] = true; try { const v = JSON.parse(localStorage.getItem('tfs-labels') || 'null'); if (v) Object.assign(d, v); else if (localStorage.getItem('checkin-sim-labels') === 'off') for (const k in d) d[k] = false; } catch (e) { } return d; })();
store.showLabels = LABEL_TYPES.some(([k]) => labelOn[k]); // for the keyboard shortcut: all on / all off
const saveLabels = () => { try { localStorage.setItem('tfs-labels', JSON.stringify(labelOn)); } catch (e) { } };
export function sizeLabels() {
  // on the plan a label keeps its size on screen as you zoom (it may grow by up to a third when zoomed in close)
  const k = store.view === 'plan' ? 20 / plan.zoom * Math.min(1.33, Math.max(1, Math.pow(plan.zoom / 20, 0.2))) : store.view === 'walk' ? 0.3 : 1;
  for (const s of labels) { s.visible = labelOn[s.userData.lt] !== false; const hh = s.userData.base * k; s.scale.set(hh * s.userData.aspect, hh, 1); s.material.depthTest = store.view === 'walk'; }
}
export function boxAt(parent, mat, cx, cz, rot, lx, lz, w, d, h, y0?) {
  const m = new THREE.Mesh(G.box, mat); const p = S.tf({ x: cx, z: cz, rot }, lx, lz);
  m.position.set(p[0], (y0 || 0) + h / 2, p[1]); m.scale.set(w, h, d); m.rotation.y = -rot * Math.PI / 180; m.castShadow = !mat.transparent; m.receiveShadow = true; parent.add(m); return m;
}
// a straight piece of wall from A to B: solid, full-height glass, or a window band (solid sill and head, glass between)
const WM = {
  glass: new THREE.MeshStandardMaterial({ color: 0xcfe3ee, transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide }),
  frame: new THREE.MeshStandardMaterial({ color: 0x3f4650, metalness: 0.7, roughness: 0.35 }),
  panel: new THREE.MeshStandardMaterial({ color: 0xe6e2db, roughness: 0.85 })
};
function wallPiece(parent, A, B, kind, th, h, mat) {
  const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); if (len < 0.02) return;
  const ang = -Math.atan2(dz, dx), cx = (A[0] + B[0]) / 2, cz = (A[1] + B[1]) / 2;
  const box = (m, y0, hh, t, along?, l?) => { const b = new THREE.Mesh(G.box, m); b.scale.set(l == null ? len : l, hh, t); b.rotation.y = ang; const o = along || 0; b.position.set(cx + Math.cos(-ang) * o, y0 + hh / 2, cz + Math.sin(-ang) * o); b.castShadow = !m.transparent; b.receiveShadow = true; parent.add(b); return b; };
  if (kind === 'wall' || h < 1.2) { box(mat || WM.panel, 0, h, th); return; }
  const sill = kind === 'window' ? Math.min(0.9, h * 0.3) : 0.08, head = kind === 'window' ? Math.max(sill + 0.8, Math.min(h, 2.7)) : h - 0.08;
  box(WM.panel, 0, sill, th); box(WM.glass, sill, head - sill, 0.03); if (head < h - 0.01) box(kind === 'window' ? WM.panel : WM.frame, head, h - head, th);
  box(WM.frame, sill, 0.06, 0.08); box(WM.frame, head - 0.06, 0.06, 0.08);
  const n = Math.max(1, Math.round(len / 1.5)); for (let i = 0; i <= n; i++) box(WM.frame, sill, head - sill, 0.12, -len / 2 + len * i / n, 0.06);
  if (kind === 'glass' && h > 4) box(WM.frame, 3.0, 0.08, 0.1);
}

// ---------------------------------------------------------------- static scene
const staff = [];
const signTexture = (t, bg, fg) => GFX.signTexture(t, bg, fg);
function buildStaff() { CUR_LAYER = 'equip'; // check-in agents and border police, as real figures in uniform
  const byLv = {}; for (const st of staff) (byLv[st[0]] || (byLv[st[0]] = [])).push(st);
  for (const lv in byLv) {
    const list = byLv[lv], out = {};
    for (const [k, geo] of Object.entries<any>(HG)) { const cap = list.length * (k === 'thigh' || k === 'shin' || k === 'arm' ? 2 : 1); const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true }), cap); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.castShadow = isReal(); m.frustumCulled = false; m.userData.ownGeo = false; out[k] = { mesh: m, a: m.instanceMatrix.array, c: m.instanceColor.array, cap, n: 0 }; LG(lv).add(m); disposables.push(m.material); }
    const uni = new THREE.Color('#1b2a44'), shirt = new THREE.Color('#d9dde2');
    list.forEach(([, x, z, rot, seed], i) => {
      const a = rot * Math.PI / 180, n0 = {}; for (const k in out) n0[k] = out[k].n;
      GFX.poseHuman(out, x, 0, z, -Math.sin(a), Math.cos(a), 0.97 + 0.06 * GFX.hash(i, 3), 'stand', 0, 0);
      const set = (k, c) => { for (let j = n0[k]; j < out[k].n; j++) { out[k].c[j * 3] = c.r; out[k].c[j * 3 + 1] = c.g; out[k].c[j * 3 + 2] = c.b; } };
      set('torso', GFX.hash(i, 5) < 0.5 ? uni : shirt); set('arm', uni); set('thigh', uni); set('shin', uni); set('head', GFX.pick(GFX.PALETTE.skin, i, 2)); set('hair', GFX.pick(GFX.PALETTE.hair, i, 4));
    });
    for (const k in out) { out[k].mesh.count = out[k].n; out[k].mesh.instanceMatrix.needsUpdate = true; out[k].mesh.instanceColor.needsUpdate = true; }
  }
  staff.length = 0;
}
// realistic materials are swapped in for the 3D views; the plan keeps flat, readable colours
const MAT0 = new Map();
const KIOSK_TX = GFX.kioskTexture();
M.signBox = new THREE.MeshStandardMaterial({ color: 0x2a2e33, metalness: 0.6, roughness: 0.35 });
M.steel = new THREE.MeshStandardMaterial({ color: 0xffffff, map: TX.brushed, metalness: 0.9, roughness: 0.32 });
M.kioskScreen = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: KIOSK_TX, emissiveIntensity: 0.85, roughness: 0.2 });
function styleMaterials() {
  const real = isReal();
  const set = (m, props) => { if (!MAT0.has(m)) MAT0.set(m, { color: m.color.getHex(), map: m.map, roughness: m.roughness, metalness: m.metalness }); const o = MAT0.get(m); if (real) { Object.assign(m, props.other || {}); if (props.color != null) m.color.setHex(props.color); m.map = props.map || null; if (props.roughness != null) m.roughness = props.roughness; if (props.metalness != null) m.metalness = props.metalness; } else { m.color.setHex(o.color); m.map = o.map; m.roughness = o.roughness; m.metalness = o.metalness; } m.needsUpdate = true; };
  set(M.post, { color: 0xf2f4f6, metalness: 1, roughness: 0.16 });
  set(M.belt, { color: 0xffffff, map: TX.webbing, roughness: 0.75 });
  set(M.desk, { color: 0xffffff, map: TX.stone, roughness: 0.45 });
  set(M.manual, { color: 0xffffff, map: TX.wood, roughness: 0.55 });
  set(M.sbd, { color: 0x0f6f86, roughness: 0.28, metalness: 0.15 });
  set(M.conveyor, { color: 0xffffff, map: TX.rubber, roughness: 0.85 });
  set(M.kiosk, { color: 0xf4f5f6, roughness: 0.2, metalness: 0.05 });
  set(M.wall, { color: 0xffffff, map: TX.plaster, roughness: 0.92 });
  set(WM.panel, { color: 0xffffff, map: TX.plaster, roughness: 0.92 });
  set(WM.frame, { color: 0x50575f, metalness: 0.85, roughness: 0.3 });
  set(VM.wall, { color: 0xffffff, map: TX.plaster, roughness: 0.9 });
  set(CM.ceil, { color: 0xffffff, map: TX.ceiling, roughness: 0.95 });
  set(OM.bench, { color: 0xffffff, map: TX.wood, roughness: 0.5 });
  set(OM.benchLeg, { color: 0xc8ccd0, metalness: 0.9, roughness: 0.25 });
  set(SM.arch, { color: 0xcfd3d7, metalness: 0.8, roughness: 0.3 });
  set(SM.frame, { color: 0x9aa1a8, metalness: 0.85, roughness: 0.3 });
  set(VM.esc, { color: 0xd5d9dd, metalness: 0.9, roughness: 0.22 });
  set(OM.planter, { color: 0x6d6a66, roughness: 0.7 });
  TX.ceiling.repeat.set(store.scn.hall.w / 2.4, store.scn.hall.d / 2.4);
}
export function buildStatic() {
  store.fmDirty = true;
  staff.length = 0; styleMaterials();
  for (const d of disposables) d.dispose(); disposables.length = 0; labels = [];
  staticGroup.traverse(o => { if (o.isInstancedMesh || o.userData.ownGeo) o.geometry.dispose(); });
  staticGroup.clear();
  const H = store.scn.hall, wallH = store.view === 'walk' ? H.h : (store.view === 'orbit' ? 2.6 : 0.4);
  for (const k in levelGroups) delete levelGroups[k];
  for (const L of store.scn.levels) { const g = new THREE.Group(); g.position.y = +L.elev || 0; g.userData.lv = L.id; levelGroups[L.id] = g; staticGroup.add(g); }
  CUR_LAYER = 'base'; TG = LG(store.scn.levels[0].id);
  // upper floors: a slab over the floor's area, with a glass balustrade round its edge
  for (const L of store.scn.levels.slice(1)) {
    const B = L.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d }, g = LG(L.id);
    const sl = new THREE.Mesh(G.box, M.floor); sl.position.set((B.x0 + B.x1) / 2, -0.16, (B.z0 + B.z1) / 2); sl.scale.set(B.x1 - B.x0, 0.3, B.z1 - B.z0); sl.receiveShadow = true; sl.castShadow = true; g.add(sl);
    const rail = [[B.x0, B.z0, B.x1, B.z0], [B.x1, B.z0, B.x1, B.z1], [B.x1, B.z1, B.x0, B.z1], [B.x0, B.z1, B.x0, B.z0]];
    for (const r of rail) { const len = Math.hypot(r[2] - r[0], r[3] - r[1]); const m = new THREE.Mesh(G.box, SM.glass); m.position.set((r[0] + r[2]) / 2, 0.55, (r[1] + r[3]) / 2); m.scale.set(len, 1.1, 0.06); m.rotation.y = -Math.atan2(r[3] - r[1], r[2] - r[0]); g.add(m); }
  }
  // floor
  if (isReal()) { terrazzo.repeat.set(H.w / 3.6, H.d / 3.6); M.floor.map = terrazzo; M.floor.roughness = 0.32; M.floor.envMapIntensity = 0.6; M.wall.color.set(0xe6e2db); }
  else { gridTex.repeat.set(H.w / 5, H.d / 5); M.floor.map = gridTex; M.floor.roughness = 0.95; M.wall.color.set(0xd4d8dd); }
  M.floor.needsUpdate = true;
  const fl = new THREE.Mesh(G.plane, M.floor); fl.scale.set(H.w, 1, H.d); fl.position.set(H.w / 2, 0, H.d / 2); fl.receiveShadow = true; TG.add(fl);
  // walls with openings for entrances/exits
  const openings = { N: [], S: [], W: [], E: [] };
  const wallOf = o => { const dN = o.z, dS = H.d - o.z, dW = o.x, dE = H.w - o.x, m = Math.min(dN, dS, dW, dE); return m === dS ? 'S' : m === dN ? 'N' : m === dW ? 'W' : 'E'; };
  for (const o of store.scn.entrances.concat(store.scn.exits)) { const wl = wallOf(o); const c = (wl === 'N' || wl === 'S') ? o.x : o.z; openings[wl].push([c - o.width / 2, c + o.width / 2]); }
  const T = 0.3;
  const wallSeg = (wl, a, b) => {
    if (b - a < 0.05) return; let m;
    const fk = store.view === 'plan' ? 'wall' : (H.facade || 'solid') === 'solid' ? 'wall' : H.facade;
    if (wl === 'N' || wl === 'S') { const z = wl === 'N' ? -T / 2 : H.d + T / 2; wallPiece(TG, [a, z], [b, z], fk, T, wallH, wallMat(b - a)); }
    else { const x = wl === 'W' ? -T / 2 : H.w + T / 2; wallPiece(TG, [x, a], [x, b], fk, T, wallH, wallMat(b - a)); }
  };
  if (H.outerWalls !== false) for (const wl of ['N', 'S', 'W', 'E']) {
    const len = (wl === 'N' || wl === 'S') ? H.w : H.d; const ops = openings[wl].sort((a, b) => a[0] - b[0]);
    let cur = -T; for (const o of ops) { wallSeg(wl, cur, Math.max(cur, o[0])); cur = Math.max(cur, o[1]); } wallSeg(wl, cur, len + T);
  }
  // entrances / exits
  CUR_LAYER = 'base';
  for (const e of store.scn.entrances) { TG = LG(e); boxAt(TG, M.ent, e.x, e.z, e.rot, 0, -0.4, e.width, 0.8, 0.02); const l = makeLabel(e.name || 'Entrance', { lt: 'door', bg: '#101418', fg: '#fff', size: 1.1 }); const p = S.tf(e, 0, -2); l.position.set(p[0], 2.6, p[1]); TG.add(l); }
  for (const x of store.scn.exits) { TG = LG(x); boxAt(TG, M.exit, x.x, x.z, x.rot, 0, -0.4, x.width, 0.8, 0.02); const l = makeLabel(x.name || 'Exit', { lt: 'door', bg: '#ffd84a', fg: '#101418', size: 1.1 }); const p = S.tf(x, 0, -2); l.position.set(p[0], 2.6, p[1]); TG.add(l); }
  // counters
  CUR_LAYER = 'equip';
  for (const c of store.scn.counters) {
    TG = LG(c); const w = c.width || 2.4, front = c.mode === 'sbd' ? M.sbd : c.mode === 'closed' ? M.closed : M.manual;
    boxAt(TG, M.desk, c.x, c.z, c.rot, -0.35, 0, w - 0.75, 0.75, 1.05);
    boxAt(TG, front, c.x, c.z, c.rot, -0.35, 0.39, w - 0.75, 0.04, 1.0);
    if (isReal()) { boxAt(TG, M.steel, c.x, c.z, c.rot, w / 2 - 0.36, 0.05, 0.68, 0.9, 0.34); boxAt(TG, M.conveyor, c.x, c.z, c.rot, w / 2 - 0.36, 0.05, 0.56, 0.86, 0.03, 0.34); boxAt(TG, M.signBox, c.x, c.z, c.rot, w / 2 - 0.36, 0.42, 0.5, 0.06, 0.09, 0.2); }
    else boxAt(TG, M.conveyor, c.x, c.z, c.rot, w / 2 - 0.36, 0.05, 0.68, 0.9, 0.38);
    if (c.mode === 'sbd') boxAt(TG, M.sbd, c.x, c.z, c.rot, w / 2 - 0.85, 0.2, 0.32, 0.3, 1.55);
    if (c.mode === 'manual') { const n = Math.max(1, c.positions | 0); for (let i = 0; i < n; i++) { const p = S.tf(c, n === 1 ? -0.35 : (i - (n - 1) / 2) * (w / n), -0.75); staff.push([lvOfO(c), p[0], p[1], c.rot, c.id + i]); } }
    if (store.view !== 'plan' && c.mode !== 'closed') { // backlit header sign above the counter
      const tx = signTexture(`${c.name || c.id}${c.mode === 'sbd' ? '  Bag drop' : ''}`, c.mode === 'sbd' ? '#0e5f74' : '#14213d', '#ffffff');
      const sm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: 0.9, roughness: 0.4 }); disposables.push(tx, sm);
      boxAt(TG, M.signBox, c.x, c.z, c.rot, -0.1, -0.55, Math.min(1.6, w - 0.4), 0.12, 0.4, 2.35); const f = boxAt(TG, sm, c.x, c.z, c.rot, -0.1, -0.488, Math.min(1.5, w - 0.5), 0.005, 0.32, 2.39); f.castShadow = false;
    }
    const codes = (c.airlines || ['*']).includes('*') ? 'all' : c.airlines.join('+');
    const l = makeLabel(`${PRI(c)}${c.name || c.id} · ${c.mode === 'sbd' ? 'SBD' : c.mode === 'closed' ? 'closed' : codes}`, { lt: 'desk', size: 0.55, bg: c.mode === 'sbd' ? '#0e7490' : c.mode === 'closed' ? '#a3abb4' : '#ffffff', fg: c.mode === 'manual' ? '#101418' : '#ffffff' });
    const p = S.tf(c, 0, -0.2); l.position.set(p[0], 2.1, p[1]); TG.add(l);
  }
  // kiosks
  for (const k of store.scn.kiosks) {
    TG = LG(k); boxAt(TG, k.active === false ? M.closed : M.kiosk, k.x, k.z, k.rot, 0, 0, 0.62, 0.45, 1.55);
    boxAt(TG, isReal() ? M.kioskScreen : M.screen, k.x, k.z, k.rot, 0, 0.23, 0.46, 0.02, 0.34, 1.05);
    if (isReal()) { boxAt(TG, M.signBox, k.x, k.z, k.rot, 0, 0.18, 0.5, 0.12, 0.05, 0.85); boxAt(TG, M.post, k.x, k.z, k.rot, 0.2, 0.24, 0.08, 0.02, 0.03, 0.9); }
    const l = makeLabel(PRI(k) + (k.name || k.id), { lt: 'desk', size: 0.5, bg: k.active === false ? '#a3abb4' : '#a15c00', fg: '#fff' });
    const p = S.tf(k, 0, 0); l.position.set(p[0], 2.0, p[1]); TG.add(l);
  }
  buildStations();
  // queues, floor by floor
  CUR_LAYER = 'queues';
  for (const LV of store.scn.levels) {
  TG = LG(LV.id); const QS = store.scn.queues.filter(q => lvOfO(q) === LV.id);
  let nPosts = 0, nBelts = 0;
  for (const q of QS) { const g = store.ana.geo[q.id]; if (g) { nPosts += g.posts.length; nBelts += g.belts.length; } }
  const posts = new THREE.InstancedMesh(G.post, M.post, Math.max(1, nPosts)); posts.scale.set(1, 1, 1);
  const bases = new THREE.InstancedMesh(G.postBase, M.post, Math.max(1, nPosts));
  const belts = new THREE.InstancedMesh(G.box, M.belt, Math.max(1, nBelts));
  posts.frustumCulled = bases.frustumCulled = belts.frustumCulled = false; posts.castShadow = belts.castShadow = true;
  const lp = new Float32Array(nBelts * 6);
  const mx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  let pi = 0, bi = 0;
  for (const q of QS) {
    const g = store.ana.geo[q.id]; if (!g) continue;
    const tint = new THREE.Mesh(G.plane, M.qTint[q.kind] || M.qTint.manual); const pc = S.tf(q, 0, 0);
    if (S.isCustomQ(q)) { // one tinted strip per straight piece, plus a square at each corner
      const ww = Math.max(0.6, q.w);
      for (let k = 1; k < g.path.length; k++) { const a = g.path[k - 1], b = g.path[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.05) continue; const m = new THREE.Mesh(G.plane, tint.material); m.position.set((a[0] + b[0]) / 2, 0.012, (a[1] + b[1]) / 2); m.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); m.scale.set(len + (k > 1 && k < g.path.length - 1 ? ww : k === 1 && g.path.length > 2 ? ww / 2 : 0), 1, ww); TG.add(m); }
    } else { tint.position.set(pc[0], 0.012, pc[1]); tint.rotation.y = -q.rot * Math.PI / 180; tint.scale.set(q.L, 1, q.lanes * q.w); TG.add(tint); }
    for (const p of g.posts) { mx.makeScale(1, 0.98, 1).setPosition(p[0], 0, p[1]); posts.setMatrixAt(pi, mx); mx.makeTranslation(p[0], 0, p[1]); bases.setMatrixAt(pi, mx); pi++; }
    for (const b of g.belts) {
      const dx = b[2] - b[0], dz = b[3] - b[1], len = Math.hypot(dx, dz);
      q4.setFromAxisAngle(v3.set(0, 1, 0), -Math.atan2(dz, dx)); sc.set(len, 0.05, 0.045);
      mx.compose(v3.set((b[0] + b[2]) / 2, 0.93, (b[1] + b[3]) / 2), q4, sc); belts.setMatrixAt(bi, mx);
      lp.set([b[0], 0.95, b[1], b[2], 0.95, b[3]], bi * 6); bi++;
    }
    const cap = q.capOverride || (store.ana.caps[q.id] && store.ana.caps[q.id].pax) || 0;
    const l = makeLabel(`${PRI(q)}${q.name || q.id} · ${cap} passengers`, { lt: 'queue', size: 0.65, bg: q.priority ? '#b45309' : q.kind === 'sbd' ? '#0e7490' : q.kind === 'kiosk' ? '#a15c00' : '#1d4ed8', fg: '#fff' });
    const lpnt = S.tf(q, 0, 0); l.position.set(lpnt[0], 2.4, lpnt[1]); TG.add(l);
    // entry / exit arrows
    const ar = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 3).rotateX(Math.PI / 2), M.ent); ar.userData.ownGeo = true;
    const e = g.entry, o = g.entryOut; ar.position.set(e[0] + o[0] * 0.2, 0.05, e[1] + o[1] * 0.2); ar.lookAt(e[0] - o[0], 0.05, e[1] - o[1]); ar.scale.set(1, 0.1, 1); TG.add(ar);
  }
  posts.count = bases.count = pi; belts.count = bi;
  TG.add(posts, bases, belts);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  const lines = new THREE.LineSegments(lg, M.beltLine); lines.userData.ownGeo = true; TG.add(lines);
  }
  // spatial warnings tint
  const bad = new Set(); for (const w of store.ana.warnings) if (w.level === 'error') w.ids.forEach(i => bad.add(i));
  for (const q of store.scn.queues) if (bad.has(q.id)) { TG = LG(q); const m = new THREE.Mesh(G.plane, M.warnFill); m.position.set(q.x, 0.02, q.z); m.rotation.y = -q.rot * Math.PI / 180; m.scale.set(q.L, 1, q.lanes * q.w); TG.add(m); }
  buildWalls(); buildCeilings(); buildStaff();
  buildObjects(); buildVenues(); buildConnectors(); buildUnderlay(); buildSelection(); buildLinks(); linkGroup.visible = layerOn.links !== false; sizeLabels(); buildHeatPlane(); applyLevelVis();
  staticGroup.traverse(o => { if (o.material && !Array.isArray(o.material) && o.material.transparent) o.layers.set(1); });
}
function floorHeight(lv) { // room height on a floor: up to the next floor where it mostly covers this one, else the roof
  const L = store.scn.levels.find(l => l.id === lv) || store.scn.levels[0], H = store.scn.hall, B = L.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d };
  const above = store.scn.levels.filter(l => +l.elev > +L.elev).sort((a, b) => a.elev - b.elev)[0];
  if (above) { const A = above.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d }; const ov = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)) * Math.max(0, Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0)); if (ov >= 0.8 * (B.x1 - B.x0) * (B.z1 - B.z0)) return above.elev - L.elev - 0.35; }
  return Math.max(3, H.h - L.elev);
}
const PATH_MAT = new THREE.LineDashedMaterial({ color: 0x1a9e5a, dashSize: 0.6, gapSize: 0.35, linewidth: 2 }), PATH_ARROW = new THREE.MeshBasicMaterial({ color: 0x1a9e5a });
function buildPaths() { CUR_LAYER = 'paths';
  if (store.mode === 'sim' && store.view !== 'plan') return;
  for (const w of store.scn.paths) {
    TG = LG(w); const y = 0.12, pts = w.points.map(p => new THREE.Vector3(p[0], y, p[1]));
    const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), PATH_MAT); ln.computeLineDistances(); ln.userData.ownGeo = true; TG.add(ln);
    for (let k = 1; k < w.points.length; k++) { // an arrow halfway along each leg
      const a = w.points[k - 1], b = w.points[k], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 1.5) continue;
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 3), PATH_ARROW); m.userData.ownGeo = true; m.position.set(a[0] + dx / 2, y, a[1] + dz / 2); m.rotation.x = Math.PI / 2; m.rotation.z = -Math.atan2(dx, dz) + Math.PI; TG.add(m);
    }
  }
}
function buildWalls() {
  buildPaths(); CUR_LAYER = 'base';
  for (const w of store.scn.walls) {
    TG = LG(w); const fullH = floorHeight(lvOfO(w));
    const h = store.view === 'plan' ? 0.4 : store.view === 'orbit' ? Math.min(w.height || fullH, 2.6 + (w.kind === 'wall' ? 0 : 0.3)) : (w.height || fullH);
    for (let k = 1; k < w.points.length; k++) wallPiece(TG, w.points[k - 1], w.points[k], store.view === 'plan' ? 'wall' : w.kind, w.thickness || 0.25, h, w.kind === 'wall' ? null : undefined);
    if (store.view === 'plan') { const g = new THREE.BufferGeometry().setFromPoints(w.points.map(p => new THREE.Vector3(p[0], 0.45, p[1]))); const ln = new THREE.Line(g, w.kind === 'wall' ? M.beltLine : WM.frame); ln.userData.ownGeo = true; TG.add(ln); }
  }
}
const CM = { ceil: new THREE.MeshStandardMaterial({ color: 0xf4f3f0, roughness: 0.9, side: THREE.DoubleSide }), light: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e0, emissiveIntensity: 2.2 }) };
function buildCeilings() { CUR_LAYER = 'base';
  if (store.view !== 'walk') return;
  for (const L of store.scn.levels) {
    const H = store.scn.hall, B = L.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d }, g = LG(L.id), y = floorHeight(L.id);
    const c = new THREE.Mesh(G.plane, CM.ceil); c.scale.set(B.x1 - B.x0, 1, B.z1 - B.z0); c.position.set((B.x0 + B.x1) / 2, y, (B.z0 + B.z1) / 2); g.add(c);
    const nx = Math.floor((B.x1 - B.x0) / 6), nz = Math.floor((B.z1 - B.z0) / 6), im = new THREE.InstancedMesh(G.box, CM.light, Math.max(1, nx * nz)); let i = 0; const m4 = new THREE.Matrix4();
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { m4.makeScale(3.2, 0.04, 0.6).setPosition(B.x0 + 3 + a * 6, y - 0.03, B.z0 + 3 + b * 6); im.setMatrixAt(i++, m4); }
    im.count = i; g.add(im);
  }
}
export const SM = {
  frame: new THREE.MeshStandardMaterial({ color: 0x5b6672, metalness: 0.4, roughness: 0.4 }), glass: new THREE.MeshStandardMaterial({ color: 0xb9d3e6, transparent: true, opacity: 0.45, roughness: 0.1 }),
  belt: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7 }), xray: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.5 }),
  arch: new THREE.MeshStandardMaterial({ color: 0x8d96a0, metalness: 0.5, roughness: 0.35 }), booth: new THREE.MeshStandardMaterial({ color: 0x2f3b4a, roughness: 0.6 }),
  gate: new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 }), off: new THREE.MeshStandardMaterial({ color: 0xa3abb4, roughness: 0.8 }),
  zone: { schengen: new THREE.MeshBasicMaterial({ color: 0x257de0, transparent: true, opacity: 0.05, depthWrite: false }), nonschengen: new THREE.MeshBasicMaterial({ color: 0x6a4ce2, transparent: true, opacity: 0.06, depthWrite: false }) },
  zoneLine: new THREE.LineDashedMaterial({ color: 0x5b6672, dashSize: 0.8, gapSize: 0.6 })
};
const ST_COL = { apv: '#0e7490', security: '#a15c00', egate: '#6a4ce2', 'passport-eu': '#1d4ed8', passport: '#1d4ed8', gate: '#101418', arrdoor: '#8a5a2b', oneway: '#8a5a2b', carousel: '#5b6672', customs: '#7a2e2e' };
function buildStations() {
  const H = store.scn.hall; CUR_LAYER = 'areas';
  for (const z of store.scn.zones) {
    TG = LG(z); const m = new THREE.Mesh(G.plane, SM.zone[z.kind] || SM.zone.schengen); m.position.set(z.x, 0.01, z.z); m.rotation.y = -(z.rot || 0) * Math.PI / 180; m.scale.set(z.w, 1, z.d); TG.add(m);
    const cs = S.rectCorners(z, S.zoneRect(z)); const g = new THREE.BufferGeometry().setFromPoints(cs.concat([cs[0]]).map(c => new THREE.Vector3(c[0], 0.03, c[1])));
    const ln = new THREE.Line(g, SM.zoneLine); ln.computeLineDistances(); ln.userData.ownGeo = true; TG.add(ln);
    const l = makeLabel(z.name || 'Waiting area', { lt: 'zone', size: 0.9, bg: 'rgba(255,255,255,.85)', fg: z.kind === 'nonschengen' ? '#4b2fb8' : '#1d4ed8' }); const p = S.tf(z, -z.w / 2 + 6, -z.d / 2 + 1.2); l.position.set(p[0], 0.5, p[1]); TG.add(l);
  }
  CUR_LAYER = 'equip';
  for (const o of store.scn.stations) {
    TG = LG(o); const off = o.active === false, r = o.rot || 0, k = o.kind;
    if (k === 'apv' || k === 'egate') {
      boxAt(TG, off ? SM.off : SM.frame, o.x, o.z, r, -o.w / 2 + 0.08, 0, 0.16, o.d, 1.0); boxAt(TG, off ? SM.off : SM.frame, o.x, o.z, r, o.w / 2 - 0.08, 0, 0.16, o.d, 1.0);
      boxAt(TG, SM.glass, o.x, o.z, r, -0.18, k === 'egate' ? -0.5 : 0, 0.32, 0.04, 0.9, 0.2); boxAt(TG, SM.glass, o.x, o.z, r, 0.18, k === 'egate' ? -0.5 : 0, 0.32, 0.04, 0.9, 0.2);
      boxAt(TG, M.screen, o.x, o.z, r, o.w / 2 - 0.08, o.d / 2 - 0.2, 0.2, 0.15, 0.12, 1.0);
      if (k === 'egate') boxAt(TG, SM.glass, o.x, o.z, r, 0, 0.6, o.w - 0.3, 0.04, 0.9, 0.2);
    } else if (k === 'security') {
      boxAt(TG, off ? SM.off : SM.belt, o.x, o.z, r, -o.w / 2 + 0.6, 0, 0.9, o.d, 0.72);
      boxAt(TG, SM.xray, o.x, o.z, r, -o.w / 2 + 0.6, 0, 1.25, 2.2, 1.45);
      boxAt(TG, SM.arch, o.x, o.z, r, 0.5, 0, 0.12, 0.7, 2.1); boxAt(TG, SM.arch, o.x, o.z, r, o.w / 2 - 0.25, 0, 0.12, 0.7, 2.1); boxAt(TG, SM.arch, o.x, o.z, r, (0.5 + o.w / 2 - 0.25) / 2, 0, o.w / 2 - 0.6, 0.7, 0.12, 2.1);
      boxAt(TG, M.desk, o.x, o.z, r, -o.w / 2 + 0.6, -o.d / 2 - 0.4, 1.2, 0.8, 0.8);
    } else if (k === 'passport' || k === 'passport-eu') {
      boxAt(TG, off ? SM.off : SM.booth, o.x, o.z, r, 0, 0, o.w, o.d - 1.2, 1.1); boxAt(TG, SM.glass, o.x, o.z, r, 0, 0, o.w, o.d - 1.2, 0.9, 1.1);
      if (!off) { const p = S.tf(o, 0, -0.1); staff.push([lvOfO(o), p[0], p[1], (o.rot || 0) + 180, o.id]); }
    } else if (k === 'carousel') { // flat-plate claim belt: steel skirt, rubber plates, a feed hatch at one end
      boxAt(TG, off ? SM.off : (M.steel || SM.arch), o.x, o.z, r, 0, 0, o.w, o.d, 0.42);
      boxAt(TG, SM.belt, o.x, o.z, r, 0, 0, o.w - 0.25, o.d - 0.25, 0.04, 0.42);
      boxAt(TG, M.desk, o.x, o.z, r, 0, 0, Math.max(0.4, o.w - 2.3), Math.max(0.4, o.d - 2.3), 0.12, 0.42);
      boxAt(TG, SM.frame, o.x, o.z, r, 0, -o.d / 2 + 0.6, Math.max(0.6, o.w - 2.6), 1.0, 1.4, 0.46);
      if (store.view !== 'plan') boxAt(TG, OM.screenBank, o.x, o.z, r, 0, -o.d / 2 + 0.6, 1.4, 0.12, 0.6, 2.4);
    } else if (k === 'arrdoor') {
      boxAt(TG, off ? SM.off : SM.frame, o.x, o.z, r, -o.w / 2, 0, 0.1, Math.max(0.2, o.d), 2.3); boxAt(TG, off ? SM.off : SM.frame, o.x, o.z, r, o.w / 2, 0, 0.1, Math.max(0.2, o.d), 2.3);
      boxAt(TG, SM.frame, o.x, o.z, r, 0, 0, o.w + 0.1, Math.max(0.2, o.d), 0.15, 2.3);
      boxAt(TG, M.exit, o.x, o.z, r, 0, o.d / 2 + 0.6, o.w * 0.8, 0.5, 0.02);
    } else if (k === 'oneway') { // mousetrap door: a glass vestibule with sliding leaves
      boxAt(TG, off ? SM.off : SM.frame, o.x, o.z, r, -o.w / 2 + 0.05, 0, 0.1, o.d, 2.2); boxAt(TG, off ? SM.off : SM.frame, o.x, o.z, r, o.w / 2 - 0.05, 0, 0.1, o.d, 2.2);
      boxAt(TG, SM.glass, o.x, o.z, r, 0, o.d / 2 - 0.05, o.w - 0.2, 0.04, 2.1); boxAt(TG, SM.glass, o.x, o.z, r, 0, -o.d / 2 + 0.05, o.w - 0.2, 0.04, 2.1);
      boxAt(TG, SM.frame, o.x, o.z, r, 0, 0, o.w, o.d, 0.12, 2.2);
    } else if (k === 'customs') {
      boxAt(TG, off ? SM.off : M.desk, o.x, o.z, r, 0, 0, o.w, o.d * 0.55, 0.9, 0);
      boxAt(TG, M.conveyor, o.x, o.z, r, 0, o.d * 0.35, o.w * 0.9, o.d * 0.3, 0.05, 0.75);
      if (!off) { const p = S.tf(o, 0, -o.d / 2 - 0.3); staff.push([lvOfO(o), p[0], p[1], (o.rot || 0), o.id]); }
    } else if (k.startsWith('tpl:')) { tplUnit(TG, tplOf(k), o, off);
    } else if (k === 'gate') {
      boxAt(TG, M.desk, o.x, o.z, r, 0, 0, o.w, o.d, 1.05); boxAt(TG, off ? SM.off : SM.gate, o.x, o.z, r, 0, o.d / 2 + 0.01, o.w, 0.03, 1.0);
      boxAt(TG, SM.frame, o.x, o.z, r, o.w / 2 + 0.3, 0, 0.12, 0.12, 2.4); boxAt(TG, SM.gate, o.x, o.z, r, o.w / 2 + 0.3, 0.07, 0.9, 0.04, 0.5, 2.0);
    }
    const l = makeLabel(PRI(o) + (o.name || o.id), { lt: k === 'gate' ? 'gate' : 'unit', size: k === 'gate' ? 1.2 : k === 'carousel' ? 1.0 : 0.5, bg: off ? '#a3abb4' : ST_COL[k] || (tplOf(k) || {}).color || '#101418', fg: '#fff' });
    const p = S.tf(o, 0, k === 'gate' ? 0 : 0); l.position.set(p[0], k === 'gate' ? 3 : 2.3, p[1]); TG.add(l);
  }
}
export const OM = {
  bench: new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.7 }), benchLeg: new THREE.MeshStandardMaterial({ color: 0x55595f, metalness: 0.5, roughness: 0.4 }),
  planter: new THREE.MeshStandardMaterial({ color: 0xb8b2a7, roughness: 0.9 }), leaves: new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 0.9 }),
  table: new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.5 }), column: new THREE.MeshStandardMaterial({ color: 0xc9c5bc, roughness: 0.9 }),
  sign: new THREE.MeshStandardMaterial({ color: 0x101418, roughness: 0.5 }), signFace: new THREE.MeshStandardMaterial({ color: 0xffd84a, emissive: 0x6b5a10, roughness: 0.5 }),
  post: new THREE.MeshStandardMaterial({ color: 0x5b6672, metalness: 0.5, roughness: 0.4 }), screenBank: new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.5 }), screenFace: new THREE.MeshStandardMaterial({ color: 0x0b2a6b, emissive: 0x16357a, emissiveIntensity: 0.8 }),
  adFrame: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.4 }), adFace: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf2a600, emissiveIntensity: 0.35 }), carpet: new THREE.MeshStandardMaterial({ color: 0x6b5b4b, roughness: 1 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fb3c8, transparent: true, opacity: 0.45, roughness: 0.1 }), block: new THREE.MeshStandardMaterial({ color: 0xa3abb4, roughness: 0.8 })
};
function buildObjects() {
  const H = store.scn.hall;
  let fidsMat = OM.screenFace, adN = 0;
  if (isReal() && store.scn.objects.some(o => o.type === 'fids' || o.type === 'fidsHang')) {
    const fl = store.scn.flights.slice().sort((a, b) => S.hm(a.std) - S.hm(b.std)).map(f => Object.assign({}, f, { gateName: store.sim && store.sim.gateOf[f.id] ? (findObj('station', store.sim.gateOf[f.id]) || {}).name || '' : '' }));
    const t = GFX.fidsTexture(fl, 'Departures'); fidsMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.8, roughness: 0.25 }); disposables.push(t, fidsMat);
  }
  const adMat = () => { if (!isReal()) return OM.adFace; const t = GFX.posterTexture(adN++); const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.75, roughness: 0.3 }); disposables.push(t, m); return m; };
  for (const o of store.scn.objects) {
    CUR_LAYER = o.type === 'column' || o.type === 'rcolumn' ? 'base' : 'props'; TG = LG(o); const r = o.rot || 0;
    if (o.type && o.type.startsWith('tpl:')) { const T = tplOf(o.type); if (T && T.kind === 'prop' && T.walkable && !T.model) { const m = new THREE.Mesh(G.plane, tplMat(T)); const c = S.tf(o, 0, 0); m.position.set(c[0], 0.007, c[1]); m.rotation.y = -r * Math.PI / 180; m.scale.set(o.w, 1, o.d); TG.add(m); } else tplUnit(TG, T, o, false); continue; }
    if (o.type === 'bench') { boxAt(TG, OM.bench, o.x, o.z, r, 0, 0, o.w, o.d, 0.08, 0.38); boxAt(TG, OM.benchLeg, o.x, o.z, r, -o.w / 2 + 0.15, 0, 0.08, o.d * 0.8, 0.38); boxAt(TG, OM.benchLeg, o.x, o.z, r, o.w / 2 - 0.15, 0, 0.08, o.d * 0.8, 0.38); }
    else if (o.type === 'planter') { boxAt(TG, OM.planter, o.x, o.z, r, 0, 0, o.w, o.d, 0.6); boxAt(TG, OM.leaves, o.x, o.z, r, 0, 0, o.w * 0.85, o.d * 0.85, 0.7, 0.6); }
    else if (o.type === 'table') { boxAt(TG, OM.table, o.x, o.z, r, 0, 0, o.w, o.d, 0.05, 0.7); boxAt(TG, OM.benchLeg, o.x, o.z, r, 0, 0, 0.1, 0.1, 0.7); }
    else if (o.type === 'column') boxAt(TG, OM.column, o.x, o.z, r, 0, 0, o.w, o.d, store.view === 'walk' ? H.h : store.view === 'orbit' ? 2.6 : 0.4);
    else if (o.type === 'rcolumn') { const m = new THREE.Mesh(G.cyl, OM.column); m.position.set(o.x, 0, o.z); m.rotation.y = -r * Math.PI / 180; m.scale.set(o.w, store.view === 'walk' ? H.h : store.view === 'orbit' ? 2.6 : 0.4, o.d); m.castShadow = m.receiveShadow = true; TG.add(m); }
    else if (o.type === 'sign') { boxAt(TG, OM.sign, o.x, o.z, r, 0, 0, o.w, o.d, 2.2); boxAt(TG, OM.signFace, o.x, o.z, r, 0, o.d / 2 + 0.01, o.w * 0.9, 0.02, 0.5, 1.6); }
    else if (o.type === 'barrier') boxAt(TG, OM.glass, o.x, o.z, r, 0, 0, o.w, o.d, 1.1);
    else if (o.type === 'desk') { boxAt(TG, M.desk, o.x, o.z, r, 0, 0, o.w, o.d, 1.05); boxAt(TG, M.manual, o.x, o.z, r, 0, o.d / 2 + 0.01, o.w, 0.03, 1.0); }
    else if (o.type === 'fids') { boxAt(TG, OM.post, o.x, o.z, r, 0, 0, 0.15, 0.15, 1.2); boxAt(TG, OM.screenBank, o.x, o.z, r, 0, 0, o.w, Math.max(0.1, o.d * 0.4), 1.1, 1.2); boxAt(TG, fidsMat, o.x, o.z, r, 0, o.d * 0.2 + 0.01, o.w * 0.94, 0.02, 1.0, 1.25); }
    else if (o.type === 'fidsHang') { boxAt(TG, OM.screenBank, o.x, o.z, r, 0, 0, o.w, Math.max(0.1, o.d), 0.8, 2.6); boxAt(TG, fidsMat, o.x, o.z, r, 0, o.d / 2 + 0.01, o.w * 0.94, 0.02, 0.7, 2.65); boxAt(TG, fidsMat, o.x, o.z, r, 0, -o.d / 2 - 0.01, o.w * 0.94, 0.02, 0.7, 2.65); boxAt(TG, OM.post, o.x, o.z, r, 0, 0, 0.05, 0.05, 1.5, 3.4); }
    else if (o.type === 'ad') { boxAt(TG, OM.adFrame, o.x, o.z, r, 0, 0, o.w, o.d, 2.2); const am = adMat(); boxAt(TG, am, o.x, o.z, r, 0, o.d / 2 + 0.01, o.w * 0.88, 0.02, 1.9, 0.15); boxAt(TG, am, o.x, o.z, r, 0, -o.d / 2 - 0.01, o.w * 0.88, 0.02, 1.9, 0.15); }
    else if (o.type === 'totem') { boxAt(TG, OM.sign, o.x, o.z, r, 0, 0, o.w, o.d, 2.4); boxAt(TG, OM.signFace, o.x, o.z, r, 0, 0, o.w + 0.02, o.d + 0.02, 0.5, 1.8); }
    else if (o.type === 'carpet') { const m = new THREE.Mesh(G.plane, OM.carpet); const c = S.tf(o, 0, 0); m.position.set(c[0], 0.006, c[1]); m.rotation.y = -r * Math.PI / 180; m.scale.set(o.w, 1, o.d); TG.add(m); }
    else if (o.type === 'guide') {
      const m = new THREE.Mesh(G.plane, guideMat(o.w)); const c = S.tf(o, 0, 0); m.position.set(c[0], 0.015, c[1]); m.rotation.y = -r * Math.PI / 180; m.scale.set(o.w, 1, Math.max(0.15, o.d) * 2.2); TG.add(m);
    }
    else boxAt(TG, OM.block, o.x, o.z, r, 0, 0, o.w, o.d, 1.0);
  }
}
const guideTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#16a34a'; g.fillRect(0, 12, 128, 8); g.fillStyle = '#16a34a'; g.beginPath(); g.moveTo(84, 2); g.lineTo(120, 16); g.lineTo(84, 30); g.fill(); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
function guideMat(len) { const t = guideTex.clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, Math.round(len / 2.5)), 1); const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }); disposables.push(t, m); return m; }
const VM = {
  wall: new THREE.MeshStandardMaterial({ color: 0xe7e3dc, roughness: 0.8 }), glass: new THREE.MeshStandardMaterial({ color: 0xbcd6e8, transparent: true, opacity: 0.35, roughness: 0.1 }),
  floor: { shop: new THREE.MeshBasicMaterial({ color: 0xf2a600, transparent: true, opacity: 0.12, depthWrite: false }), food: new THREE.MeshBasicMaterial({ color: 0xf47230, transparent: true, opacity: 0.12, depthWrite: false }), toilet: new THREE.MeshBasicMaterial({ color: 0x0e7490, transparent: true, opacity: 0.12, depthWrite: false }), lounge: new THREE.MeshBasicMaterial({ color: 0x6a4ce2, transparent: true, opacity: 0.12, depthWrite: false }) },
  esc: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.5, roughness: 0.35 }), escStep: new THREE.MeshStandardMaterial({ color: 0x3b4754, roughness: 0.6 }), stairs: new THREE.MeshStandardMaterial({ color: 0xcfc9bf, roughness: 0.8 }),
  shaft: new THREE.MeshStandardMaterial({ color: 0x9fb3c8, transparent: true, opacity: 0.4, roughness: 0.1 }), liftDoor: new THREE.MeshStandardMaterial({ color: 0x5b6672, metalness: 0.6, roughness: 0.3 })
};
const VEN_COL = { shop: '#a15c00', food: '#c2410c', toilet: '#0e7490', lounge: '#4b2fb8' };
function buildVenues() { CUR_LAYER = 'areas';
  for (const v of store.scn.venues) {
    TG = LG(v); const r = v.rot || 0, hw = v.w / 2, hd = v.d / 2, H = 3.2, off = v.active === false;
    const f = new THREE.Mesh(G.plane, VM.floor[v.kind] || VM.floor.shop); const c = S.tf(v, 0, 0); f.position.set(c[0], 0.008, c[1]); f.rotation.y = -r * Math.PI / 180; f.scale.set(v.w, 1, v.d); TG.add(f);
    boxAt(TG, VM.wall, v.x, v.z, r, 0, -hd, v.w, 0.2, H); boxAt(TG, VM.wall, v.x, v.z, r, -hw, 0, 0.2, v.d, H); boxAt(TG, VM.wall, v.x, v.z, r, hw, 0, 0.2, v.d, H);
    // glass front with a door gap in the middle
    const gap = Math.min(3, v.w * 0.35); boxAt(TG, VM.glass, v.x, v.z, r, -(hw + gap / 2) / 2, hd, hw - gap / 2, 0.08, H); boxAt(TG, VM.glass, v.x, v.z, r, (hw + gap / 2) / 2, hd, hw - gap / 2, 0.08, H);
    boxAt(TG, off ? OM.block : OM.sign, v.x, v.z, r, 0, hd + 0.05, v.w * 0.6, 0.12, 0.5, H - 0.6);
    if (v.kind === 'food') for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) boxAt(TG, OM.table, v.x, v.z, r, (i - 1.5) * v.w / 4.5, (j - 0.5) * v.d / 2.5, 0.8, 0.8, 0.05, 0.7);
    if (v.kind === 'shop') for (let i = 0; i < 3; i++) boxAt(TG, OM.planter, v.x, v.z, r, (i - 1) * v.w / 3.5, -hd * 0.2, v.w / 5, 0.6, 1.4);
    if (v.kind.startsWith('tpl:')) { const T = tplOf(v.kind); if (T && T.model) tplUnit(TG, Object.assign({}, T, { h: Math.min(T.h, H - 0.4) }), { x: v.x, z: v.z, rot: r, w: v.w * 0.8, d: v.d * 0.7 }, off, true); }
    if (v.kind === 'lounge') for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) boxAt(TG, OM.bench, v.x, v.z, r, (i - 1.5) * v.w / 4.6, (j - 1) * v.d / 3.4, 1.6, 0.8, 0.45);
    const l = makeLabel(`${PRI(v)}${v.name || (S.VENUE_TYPES[v.kind] || {}).name || v.kind} · ${v.capacity}`, { lt: 'venue', size: 0.7, bg: off ? '#a3abb4' : VEN_COL[v.kind] || (tplOf(v.kind) || {}).color || '#101418', fg: '#fff' });
    const lp = S.tf(v, 0, hd); l.position.set(lp[0], H + 0.6, lp[1]); TG.add(l);
  }
}
function buildConnectors() { CUR_LAYER = 'base';
  for (const c of store.scn.connectors) {
    TG = LG(c.from); const r = c.rot || 0, rise = Math.max(0.5, elevOf(c.to) - elevOf(c.from));
    const mid = S.tf(c, 0, 0);
    if (c.kind === 'lift') {
      const m = new THREE.Mesh(G.box, VM.shaft); m.position.set(mid[0], (rise + 3) / 2, mid[1]); m.scale.set(c.w, rise + 3, c.len); m.rotation.y = -r * Math.PI / 180; TG.add(m);
      for (const y of [0, rise]) boxAt(TG, VM.liftDoor, c.x, c.z, r, 0, c.len / 2 + 0.03, c.w * 0.6, 0.06, 2.1, y);
    } else {
      // inclined flight from the bottom end (local +z) up to the top end (local -z)
      const run = c.len, slope = Math.hypot(run, rise), ang = Math.atan2(rise, run);
      const g = new THREE.Group(); g.position.set(mid[0], rise / 2, mid[1]); g.rotation.y = -r * Math.PI / 180; TG.add(g);
      const body = new THREE.Mesh(G.box, c.kind === 'stairs' ? VM.stairs : VM.escStep); body.scale.set(c.w - (c.kind === 'escalator' ? 0.3 : 0), 0.35, slope); body.rotation.x = ang; g.add(body);
      if (c.kind === 'escalator') for (const sx of [-1, 1]) { const b = new THREE.Mesh(G.box, VM.esc); b.scale.set(0.15, 1.0, slope); b.position.set(sx * (c.w / 2 - 0.08), 0.5, 0); b.rotation.x = ang; g.add(b); }
      else for (const sx of [-1, 1]) { const b = new THREE.Mesh(G.box, VM.glass); b.scale.set(0.05, 1.0, slope); b.position.set(sx * (c.w / 2 - 0.03), 0.5, 0); b.rotation.x = ang; g.add(b); }
    }
    const l = makeLabel(`${c.name || c.id}${c.kind === 'escalator' ? (c.dir === 'up' ? ' ▲' : ' ▼') : ''}`, { lt: 'conn', size: 0.55, bg: '#101418', fg: '#fff' }); const lp = S.tf(c, 0, c.kind === 'lift' ? 0 : c.len / 2); l.position.set(lp[0], 2.4, lp[1]); TG.add(l);
  }
}
const wallMats0 = [];
const wallMats = [];
function wallMat(len) {
  if (!tex.wall) return M.wall;
  const t = tex.wall.clone(); t.needsUpdate = true; t.repeat.set(len / tex.tile, (store.view === 'walk' ? store.scn.hall.h : 2.6) / tex.tile);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, side: THREE.DoubleSide }); disposables.push(t, m); return m;
}

export function objRect(type, o) {
  if (type === 'counter') return S.counterRect(o);
  if (type === 'kiosk') return S.kioskRect(o);
  if (type === 'queue') return S.queueRect(o);
  if (type === 'object') return S.objectRect(o);
  if (type === 'station') return S.stationRect(o);
  if (type === 'zone') return S.zoneRect(o);
  if (type === 'venue') return S.venueRect(o);
  if (type === 'connector') return S.connectorRect(o);
  return { x0: -o.width / 2, x1: o.width / 2, z0: -1, z1: 0.3 };
}
// ---------------------------------------------------------------- queue → unit links (plan view)
export const linkGroup = new THREE.Group(); scene.add(linkGroup);
const LM = { line: new THREE.LineBasicMaterial({ color: 0x8a939d, transparent: true, opacity: 0.55 }), sel: new THREE.LineBasicMaterial({ color: 0xb08900 }), rubber: new THREE.LineBasicMaterial({ color: 0xd97706 }),
  node: new THREE.MeshBasicMaterial({ color: 0x5b6672 }), nodeSel: new THREE.MeshBasicMaterial({ color: 0xf2a600 }) };
const NODE_G = new THREE.CircleGeometry(0.35, 20).rotateX(-Math.PI / 2);
function unitOf(id) { return findObj('counter', id) || findObj('kiosk', id) || findObj('station', id); }
function unitKind(u) { if (!u) return null; if (store.scn.counters.includes(u)) return u.mode === 'closed' ? null : u.mode; if (store.scn.kiosks.includes(u)) return 'kiosk'; return u.kind === 'gate' ? 'board' : u.kind; }
export function buildLinks(rubber?) {
  linkGroup.traverse(o => { if (o.geometry && o.geometry !== NODE_G) o.geometry.dispose(); }); linkGroup.clear();
  if (store.view !== 'plan') return;
  linkGroup.position.y = elevOf(store.activeLv);
  const segs = [], selSegs = [];
  for (const q of store.scn.queues) {
    if (lvOfO(q) !== store.activeLv) continue; const g = store.ana.geo[q.id]; if (!g) continue;
    const isSel = store.sel && ((store.sel.type === 'queue' && store.sel.id === q.id) || (q.targets.includes(store.sel.id)));
    for (const id of q.targets) { const u = unitOf(id); if (!u) continue; (isSel ? selSegs : segs).push((g.end || g.exit)[0], 0.6, (g.end || g.exit)[1], u.x, 0.6, u.z); }
    const n = new THREE.Mesh(NODE_G, isSel ? LM.nodeSel : LM.node); n.position.set((g.end || g.exit)[0], 0.7, (g.end || g.exit)[1]); n.scale.setScalar(isSel ? 1.2 : 0.8); linkGroup.add(n);
  }
  const mk = (arr, m) => { if (!arr.length) return; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); linkGroup.add(new THREE.LineSegments(geo, m)); };
  mk(segs, LM.line); mk(selSegs, LM.sel);
  if (rubber) mk([rubber[0], 0.8, rubber[1], rubber[2], 0.8, rubber[3]], LM.rubber);
}
function linkNodeAt(w) { // a queue's exit node under the pointer
  if (!w || store.view !== 'plan') return null; let best = null, bd = Math.max(0.6, 9 / plan.zoom);
  for (const q of store.scn.queues) { if (lvOfO(q) !== store.activeLv) continue; const g = store.ana.geo[q.id]; if (!g) continue; const d = Math.hypot((g.end || g.exit)[0] - w[0], (g.end || g.exit)[1] - w[1]); if (d < bd) { bd = d; best = q; } }
  return best;
}
function toggleLink(q, u) {
  const uk = unitKind(u); if (!uk) return toast('That unit is closed; open it first');
  if (q.targets.length && uk !== q.kind) return toast(`${q.name || q.id} feeds ${KIND_NAME[q.kind] || q.kind}; ${u.name || u.id} is ${KIND_NAME[uk] || uk}`);
  pushUndo(); if (!q.targets.length) q.kind = uk;
  const had = q.targets.includes(u.id); q.targets = had ? q.targets.filter(t => t !== u.id) : q.targets.concat(u.id);
  commit('layout', { noUndo: true }); toast(had ? `Unlinked ${u.name || u.id}` : `${q.name || q.id} now feeds ${u.name || u.id}`);
}
export function buildSelection() {
  selGroup.traverse(o => { if (o.geometry && o.userData.ownGeo) o.geometry.dispose(); }); selGroup.clear();
  for (const s of selList()) buildSelOne(s);
}
function buildSelOne(sel) {
  const o = findObj(sel.type, sel.id); if (!o) return;
  if (POLY[sel.type]) {
    const g = new THREE.BufferGeometry().setFromPoints(o.points.map(p => new THREE.Vector3(p[0], 1.3, p[1]))); const ln = new THREE.Line(g, M.selLine); ln.userData.ownGeo = true; selGroup.add(ln);
    if (!o.curve) for (const p of o.points) { const d = new THREE.Mesh(G.box, M.selFill); d.position.set(p[0], 0.05, p[1]); d.scale.set(0.7, 0.1, 0.7); selGroup.add(d); }
    return;
  }
  if (sel.type === 'queue' && S.isCustomQ(o)) {
    const pts = o.path.map(p => S.tf(o, p[0], p[1]));
    const g = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0], 1.25, p[1]))); const ln = new THREE.Line(g, M.selLine); ln.userData.ownGeo = true; selGroup.add(ln);
    pts.forEach((p, i) => { const d = new THREE.Mesh(G.box, M.selFill); d.position.set(p[0], 0.05, p[1]); const sz = i === 0 ? 0.9 : 0.6; d.scale.set(sz, 0.1, sz); selGroup.add(d); });
    return;
  }
  const r = objRect(sel.type, o), pad = 0.15;
  const cs = S.rectCorners(o, { x0: r.x0 - pad, x1: r.x1 + pad, z0: r.z0 - pad, z1: r.z1 + pad });
  const g = new THREE.BufferGeometry().setFromPoints(cs.concat([cs[0]]).map(c => new THREE.Vector3(c[0], 1.25, c[1])));
  const ln = new THREE.Line(g, M.selLine); ln.userData.ownGeo = true; selGroup.add(ln);
  const f = new THREE.Mesh(G.plane, M.selFill); const c = S.tf(o, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
  f.position.set(c[0], 0.03, c[1]); f.rotation.y = -(o.rot || 0) * Math.PI / 180; f.scale.set(r.x1 - r.x0 + 2 * pad, 1, r.z1 - r.z0 + 2 * pad); selGroup.add(f);
}

// ---------------------------------------------------------------- dynamic instances (passengers & luggage)
const CAP = { s: 8000, t: 2000, b: 6000, tb: 5000, cb: 6000 };
function inst(geo, mat, n, colors) { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (colors) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); } scene.add(m); return m; }
const LG_ = GFX.luggageGeometries();
export const D = {
  s: inst(LG_.suitcase, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.05, vertexColors: true }), CAP.s, true),
  t: inst(LG_.trolley, new THREE.MeshStandardMaterial({ color: 0xb5bac0, metalness: 0.85, roughness: 0.35, vertexColors: true }), CAP.t, true),
  b: inst(LG_.pack, new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true }), CAP.b, true),
  tb: inst(LG_.flat, new THREE.MeshStandardMaterial({ roughness: 0.45, vertexColors: true }), CAP.tb, true),
  cb: inst(LG_.cabin, new THREE.MeshStandardMaterial({ roughness: 0.6, vertexColors: true }), CAP.cb, true)
};
// out-of-order markers above broken machines
const BRK = inst(new THREE.ConeGeometry(0.38, 0.75, 4).rotateX(Math.PI), new THREE.MeshStandardMaterial({ color: 0xe53935, emissive: 0xb71c1c, emissiveIntensity: 0.9, roughness: 0.5 }), 96, false);
const brkM = new THREE.Matrix4(), brkQ = new THREE.Quaternion(), brkS = new THREE.Vector3(1, 1, 1), brkP = new THREE.Vector3();
function updateBroken() {
  let n = 0; if (store.sim && store.mode === 'sim') for (const sv of store.sim.servers) if (sv.down && n < 96 && lvVisible(sv.res.lv)) { brkP.set(sv.x, elevOf(sv.res.lv) + 2.5 + 0.12 * Math.sin(performance.now() / 250), sv.z); brkQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), performance.now() / 900); brkM.compose(brkP, brkQ, brkS); BRK.setMatrixAt(n++, brkM); }
  BRK.count = n; BRK.instanceMatrix.needsUpdate = true;
}
// people: one instanced mesh per body part, posed every frame
const HG = GFX.humanGeometries(), NP = 9000;
export const HUM: any = {};
for (const [k, geo, rough, cap] of [['torso', HG.torso, 0.88, NP], ['head', HG.head, 0.55, NP], ['hair', HG.hair, 0.75, NP], ['hairL', HG.hairL, 0.75, NP], ['thigh', HG.thigh, 0.85, NP * 2], ['shin', HG.shin, 0.85, NP * 2], ['arm', HG.arm, 0.88, NP * 2]]) {
  const mesh = inst(geo, new THREE.MeshStandardMaterial({ roughness: rough, vertexColors: true }), cap, true);
  HUM[k] = { mesh, a: mesh.instanceMatrix.array, c: mesh.instanceColor.array, cap, n: 0 };
}
const NATURAL = { coat: GFX.PALETTE.coat, trousers: GFX.PALETTE.trousers, hair: GFX.PALETTE.hair, skin: GFX.PALETTE.skin };
function paint(part, i, c) { const a = HUM[part].c; a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
// one person, coloured: coat (category colour or natural), trousers, skin, hair
function drawPerson(x, y, z, sn, cs, scale, pose, phase, amp, coat, seedA, seedB, female) {
  const n0 = { torso: HUM.torso.n, head: HUM.head.n, hair: HUM.hair.n, hairL: HUM.hairL.n, thigh: HUM.thigh.n, shin: HUM.shin.n, arm: HUM.arm.n };
  GFX.poseHuman(HUM, x, y, z, sn, cs, scale, pose, phase, amp, female && GFX.hash(seedA, seedB + 13) < 0.75);
  const tr = GFX.pick(NATURAL.trousers, seedA, seedB + 3), sk = GFX.pick(NATURAL.skin, seedA, seedB + 5), hr = GFX.pick(NATURAL.hair, seedA, seedB + 7);
  for (let i = n0.torso; i < HUM.torso.n; i++) paint('torso', i, coat);
  for (let i = n0.head; i < HUM.head.n; i++) paint('head', i, sk);
  for (let i = n0.hair; i < HUM.hair.n; i++) paint('hair', i, hr);
  for (let i = n0.hairL; i < HUM.hairL.n; i++) paint('hairL', i, hr);
  for (let i = n0.thigh; i < HUM.thigh.n; i++) paint('thigh', i, tr);
  for (let i = n0.shin; i < HUM.shin.n; i++) paint('shin', i, tr);
  for (let i = n0.arm; i < HUM.arm.n; i++) paint('arm', i, coat);
}
const TROUSERS = ['#2b3442', '#1f2933', '#3d4a5c', '#4a3f35', '#6b7280', '#22303f', '#5b4636'].map(c => new THREE.Color(c));
const SKIN = ['#f1c7a5', '#d9a47e', '#a8714e', '#6e4630', '#e8b996'].map(c => new THREE.Color(c));
const CASE_COLS = ['#2f3338', '#5a2a2a', '#1f3b5c', '#3d4a36', '#6b6f75', '#7a4b1c'].map(c => new THREE.Color(c));
const colCache = {};
function col(hex) { return colCache[hex] || (colCache[hex] = new THREE.Color(hex)); }
const ROUTE_COL = { manual: '#257de0', kiosk: '#f47230', etag: '#00b894', none: '#8a939d', fallback: '#ec4647' };
export const AREA_COL = { landside: '#257de0', checks: '#f47230', airside: '#00b894', venue: '#f2a600', board: '#6a4ce2', arrivals: '#b5179e' };
const STATE_COL = { walk: '#8a939d', queue: '#257de0', overflow: '#ec4647', toServer: '#00b894', service: '#00b894', through: '#00b894', recompose: '#00b894', dwell: '#6a4ce2', exit: '#8a939d' };
const ESC_COL = '#b4bac1';
// colours for flights: flights whose passengers are in the terminal at the same time never share a colour
const FPAL = ['#257de0', '#f47230', '#00b894', '#6a4ce2', '#f2a600', '#ee7fac', '#008a17', '#8a5a2b', '#00a3c4', '#b5179e', '#5c6b7a', '#c2a200'];
let oneFlight = ''; store.flightCol = {};
function computeFlightColors() {
  const fl = store.scn.flights.map(f => { const fp = S.flightParams(store.scn, f), std = S.hm(f.std); return { id: f.id, a: std - ((+fp.ciOpen || 120) + 20) * 60, b: std }; })
    .concat(store.scn.arrivals.map(f => { const a = S.hm(f.sta); return { id: f.id, a, b: a + 45 * 60 }; })).sort((x, y) => x.a - y.a);
  const used = []; store.flightCol = {};
  for (const f of fl) { const busy = new Set(used.filter(u => u.b > f.a && u.a < f.b).map(u => u.c)); let c = 0; while (busy.has(c) && c < FPAL.length - 1) c++; f.c = c; used.push(f); store.flightCol[f.id] = FPAL[c]; }
  const fs = $('fSel'); if (fs) { if (!store.scn.flights.some(f => f.id === oneFlight)) oneFlight = store.scn.flights[0] ? store.scn.flights[0].id : ''; fs.innerHTML = store.scn.flights.map(f => `<option value="${esc(f.id)}" ${f.id === oneFlight ? 'selected' : ''}>${esc(f.id)} ${esc(f.std)}</option>`).join('') + store.scn.arrivals.map(f => `<option value="${esc(f.id)}" ${f.id === oneFlight ? 'selected' : ''}>${esc(f.id)} arr. ${esc(f.sta)}</option>`).join(''); }
}
const SEX_COL = { f: '#b5338a', m: '#1f6fb2' };
const PRI_COL = '#d97706';
function partyColor(p) {
  if (p.escort || p.greeter) return col(ESC_COL);
  if (store.colorBy === 'priority') return col(p.pri ? PRI_COL : '#c3c8cf');
  if (store.colorBy === 'flight') return col(store.flightCol[p.f] || '#888');
  if (store.colorBy === 'oneflight') { if (p.f !== oneFlight) return col('#d3d7dc'); const k = p.cur ? p.cur.kind : p.route[p.stage]; return col(k === 'board' ? AREA_COL.board : AREA_COL[store.sim.area(p)] || '#888'); }
  if (store.colorBy === 'airline') { const a = store.sim.airline[p.al]; return col(a ? a.color : '#888'); }
  if (store.colorBy === 'route') { if (p.fallback || p.failed) return col(ROUTE_COL.fallback); if (!p.route.length) return col(ROUTE_COL.none); if (p.route[0] === 'kiosk') return col(ROUTE_COL.kiosk); if (p.route[0] === 'sbd') return col(ROUTE_COL.etag); return col(ROUTE_COL.manual); }
  if (store.colorBy === 'area') { const k = p.cur ? p.cur.kind : p.route[p.stage]; if (k === 'board') return col(AREA_COL.board); return col(AREA_COL[store.sim.area(p)] || '#888'); }
  if (store.colorBy === 'comfort') { const b = store.scn.params.bubble; return col(p.near < b ? '#d32f2f' : p.near < b * 1.35 ? '#f2a600' : '#18794e'); }
  const st = p.state === 'walk' && p.goal === 'exit' ? 'exit' : p.state; return col(STATE_COL[st] || '#888');
}
function updateDynamic() {
  if (!store.sim) return;
  updateBroken();
  if (store.mode === 'design') { for (const k in D) D[k].count = 0; for (const k in HUM) HUM[k].mesh.count = 0; return; }
  const cnt = { s: 0, t: 0, b: 0, tb: 0, cb: 0 };
  for (const k in HUM) HUM[k].n = 0;
  const arr = { s: D.s.instanceMatrix.array, t: D.t.instanceMatrix.array, b: D.b.instanceMatrix.array, tb: D.tb.instanceMatrix.array, cb: D.cb.instanceMatrix.array };
  const colArr = { s: D.s.instanceColor.array, t: D.t.instanceColor.array, b: D.b.instanceColor.array, tb: D.tb.instanceColor.array, cb: D.cb.instanceColor.array };
  const key = ['p', 's', 't', 'b', 'tb', 'cb'];
  const actE = elevOf(store.activeLv), natural = store.colorBy === 'natural', T = store.sim.t, steel = new THREE.Color(1, 1, 1);
  for (const p of store.sim.active) {
    if (p.state === 'gone') continue;
    if (store.view === 'plan' ? (p.lv !== store.activeLv && !(p.ride && p.ride.toLv === store.activeLv)) : store.view === 'orbit' ? (p.elev || 0) > actE + 0.5 : false) continue;
    const cat = natural ? null : partyColor(p), pe = p.elev || 0;
    const spd = p.state === 'queue' ? (p.moving ? Math.abs(p.v || 0) : 0) : (p.state === 'ride' || p.state === 'claim' || p.state === 'await' || p.state === 'greet' || p.state === 'service' || p.state === 'dwell' || p.state === 'inside' || p.state === 'bye' || p.state === 'conn' || p.state === 'vqueue' || p.state === 'overflow') ? 0 : Math.hypot(p.vx || 0, p.vz || 0);
    const moving = spd > 0.12, amp = moving ? Math.min(0.42, 0.12 + spd * 0.24) : 0, hz = 0.55 + 0.32 * spd;
    let ci = p.id * 3;
    store.sim.drawItems(p, (t, x, z, hx, hz2, it) => {
      const len = Math.hypot(hx, hz2) || 1, sn = hx / len, cs = hz2 / len;
      if (t === 0) {
        const m = it.m || 0, kid = p.size >= 3 && m >= 2 && GFX.hash(p.id, m) < 0.7;
        const fem = p.mem && p.mem[m] && p.mem[m].sex === 'f';
        const scale = kid ? 0.62 + 0.12 * GFX.hash(p.id, m + 9) : (fem ? 0.9 : 0.96) + 0.1 * GFX.hash(p.id, m + 11); // women about 7 % shorter on average
        // each person's own state: someone on a separate seat sits, someone off to the toilets walks while the others wait
        const mp = p.memPos && p.memPos[m], bd = p.body && p.body[m], bsp = bd ? Math.hypot(bd.vx || 0, bd.vz || 0) : 0;
        const mMoving = mp ? (mp.walking || mp.state === 'toServer' || mp.state === 'through' || mp.state === 'regroup' || bsp > 0.3) : (moving || bsp > 0.35);
        const sitting = mp ? !!mp.seated : p.seated;
        const pose = sitting ? 'sit' : p.trolley && m === 0 && !p.escort ? (mMoving ? 'push' : 'stand') : mMoving ? 'walk' : 'stand';
        const ampM = mMoving ? (amp || Math.min(0.42, 0.12 + Math.max(bsp, 0.9) * 0.24)) : 0;
        const phase = T * 2 * Math.PI * hz + p.id * 1.7 + m * 2.3;
        drawPerson(x, pe, z, sn, cs, scale, pose, phase, pose === 'push' ? ampM * 0.8 : ampM, store.colorBy === 'sex' ? col(fem ? SEX_COL.f : SEX_COL.m) : cat || GFX.pick(NATURAL.coat, p.id, m), p.id, m, fem);
        return;
      }
      const k = key[t]; const i = cnt[k]; if (i >= CAP[k]) return; cnt[k]++;
      const a = arr[k], o = i * 16;
      GFX.setM(a, o, x, pe + (t === 4 ? it.h : 0), z, sn, cs, 0, 1);
      const c = t === 2 ? steel : GFX.pick(GFX.PALETTE.luggage, p.id, ci++), ca = colArr[k]; ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b;
    });
  }
  for (const k in D) { D[k].count = cnt[k]; D[k].instanceMatrix.needsUpdate = true; if (D[k].instanceColor) D[k].instanceColor.needsUpdate = true; }
  for (const k in HUM) { const h = HUM[k]; h.mesh.count = h.n; h.mesh.instanceMatrix.needsUpdate = true; h.mesh.instanceColor.needsUpdate = true; }
}

// ---------------------------------------------------------------- heatmap
let heatTex = null; store.heatMesh = null;
// live heat: density right now (people per m²), or a fading trail of where people walked over the last ten minutes
export const LIVE = { tex: null, mesh: null, w: 0, d: 0, cnt: null, acc: null, tmp: null, lastT: null, lv: null };
const DENS_STOPS: any[] = [[0.15, [255, 236, 179, 70]], [0.4, [255, 204, 92, 140]], [0.7, [245, 144, 40, 175]], [1.0, [222, 74, 26, 200]], [1.5, [176, 26, 0, 215]], [2.2, [110, 0, 60, 230]]];
function densColor(v, out, o) {
  if (v < DENS_STOPS[0][0] * 0.5) { out[o + 3] = 0; return; }
  let a = DENS_STOPS[0], b = DENS_STOPS[DENS_STOPS.length - 1];
  for (let i = 0; i < DENS_STOPS.length - 1; i++) if (v >= DENS_STOPS[i][0] && v < DENS_STOPS[i + 1][0]) { a = DENS_STOPS[i]; b = DENS_STOPS[i + 1]; break; }
  if (v < DENS_STOPS[0][0]) b = a; const f = b === a ? (v >= a[0] ? 1 : v / a[0]) : (v - a[0]) / (b[0] - a[0]);
  for (let k = 0; k < 4; k++) out[o + k] = a[1][k] + (b[1][k] - a[1][k]) * Math.min(1, Math.max(0, f));
}
function buildLiveHeat() {
  if (LIVE.mesh) { scene.remove(LIVE.mesh); LIVE.mesh.material.dispose(); LIVE.tex.dispose(); LIVE.mesh = null; }
  const leg = $('heatLeg');
  if (store.heatMode !== 'now' && store.heatMode !== 'flow') { leg.hidden = true; leg.style.display = 'none'; return; }
  const W = Math.ceil(store.scn.hall.w), Dd = Math.ceil(store.scn.hall.d);
  Object.assign(LIVE, { w: W, d: Dd, cnt: new Float32Array(W * Dd), acc: new Float32Array(W * Dd), tmp: new Float32Array(W * Dd), lastT: null, lv: store.activeLv });
  LIVE.tex = new THREE.DataTexture(new Uint8Array(W * Dd * 4), W, Dd, THREE.RGBAFormat); LIVE.tex.magFilter = THREE.LinearFilter; LIVE.tex.minFilter = THREE.LinearFilter; LIVE.tex.flipY = false; LIVE.tex.colorSpace = THREE.SRGBColorSpace;
  LIVE.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, Dd).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: LIVE.tex, transparent: true, depthWrite: false, toneMapped: false }));
  LIVE.mesh.scale.z = -1; LIVE.mesh.position.set(W / 2, elevOf(store.activeLv) + 0.05, Dd / 2); LIVE.mesh.renderOrder = 3; LIVE.mesh.layers.set(1); scene.add(LIVE.mesh);
  leg.hidden = false; leg.style.display = '';
  leg.innerHTML = store.flowMap ? FM.fmLegendHtml(store.heatMode) : store.heatMode === 'now' ? DENS_STOPS.map(([v, c]) => `<span><i style="background:rgb(${c[0]},${c[1]},${c[2]})"></i>${v}${v === 2.2 ? '+' : ''}</span>`).join('') + '<span class="note">people per m² (above 1 is crowded, above 2 is a crush)</span>'
    : '<span><i style="background:rgb(255,214,170)"></i>few</span><span><i style="background:rgb(176,26,0)"></i>many people passed</span><span class="note">fades over about 10 minutes</span>';
  updateLiveHeat();
}
export function updateLiveHeat() {
  if (!LIVE.mesh || !store.sim) return;
  const W = LIVE.w, Dd = LIVE.d, cnt = LIVE.cnt, tmp = LIVE.tmp; cnt.fill(0);
  if (LIVE.lv !== store.activeLv) { LIVE.lv = store.activeLv; LIVE.acc.fill(0); LIVE.lastT = null; LIVE.mesh.position.y = elevOf(store.activeLv) + 0.05; }
  for (const p of store.sim.active) {
    if (p.state === 'gone' || p.lv !== store.activeLv || p.state === 'ride') continue;
    store.sim.drawItems(p, (t, x, z) => { if (t !== 0) return; const i = Math.floor(x), j = Math.floor(z); if (i >= 0 && j >= 0 && i < W && j < Dd) cnt[j * W + i] += 1; });
  }
  // smooth over neighbouring square metres (people stand across cell edges)
  const K = [0.25, 0.5, 0.25];
  for (let j = 0; j < Dd; j++) for (let i = 0; i < W; i++) { let v = 0; for (let k = -1; k <= 1; k++) { const ii = i + k; if (ii >= 0 && ii < W) v += cnt[j * W + ii] * K[k + 1]; } tmp[j * W + i] = v; }
  for (let j = 0; j < Dd; j++) for (let i = 0; i < W; i++) { let v = 0; for (let k = -1; k <= 1; k++) { const jj = j + k; if (jj >= 0 && jj < Dd) v += tmp[jj * W + i] * K[k + 1]; } cnt[j * W + i] = v; }
  const img = LIVE.tex.image.data;
  if (store.heatMode === 'now') { for (let i = 0; i < W * Dd; i++) store.flowMap ? FM.fmColor(cnt[i] * 1.6 / 2.2, img, i * 4) : densColor(cnt[i] * 1.6, img, i * 4); } // 1.6: undo the smoothing's spread at a crowd's core
  else {
    const dt = LIVE.lastT == null ? 0 : store.sim.t - LIVE.lastT; if (dt < 0) LIVE.acc.fill(0); LIVE.lastT = store.sim.t;
    const dec = Math.exp(-Math.max(0, dt) / 600), acc = LIVE.acc; let mx = 0;
    for (let i = 0; i < W * Dd; i++) { acc[i] = acc[i] * dec + cnt[i] * Math.max(0, dt); if (acc[i] > mx) mx = acc[i]; }
    for (let i = 0; i < W * Dd; i++) { const v = mx > 0 ? Math.sqrt(acc[i] / mx) : 0, o = i * 4; if (store.flowMap) { FM.fmColor(v, img, o); continue; } if (v < 0.03) { img[o + 3] = 0; continue; } img[o] = 255 - 79 * v; img[o + 1] = 214 - 188 * v; img[o + 2] = 170 - 170 * v; img[o + 3] = 60 + 170 * v; }
  }
  LIVE.tex.needsUpdate = true;
}
export function buildHeatPlane() {
  buildLiveHeat();
  if (store.heatMesh) { scene.remove(store.heatMesh); store.heatMesh.material.dispose(); heatTex && heatTex.dispose(); store.heatMesh = null; }
  if (store.heatMode === 'over' || store.heatMode === 'occ') { const leg = $('heatLeg'); leg.hidden = false; leg.style.display = ''; leg.innerHTML = store.flowMap ? FM.fmLegendHtml(store.heatMode) : (store.heatMode === 'over' ? '<span class="note">red: often crowded over the run</span>' : '<span class="note">red: most footfall over the run</span>'); }
  if (store.heatMode === 'off' || store.heatMode === 'now' || store.heatMode === 'flow' || !store.sim) return;
  const w = store.sim.dcols, h = store.sim.drows; heatTex = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat); heatTex.magFilter = THREE.LinearFilter; heatTex.minFilter = THREE.LinearFilter; heatTex.flipY = false;
  store.heatMesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, h * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: heatTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  // PlaneGeometry UV v=0 at bottom (z = +h); texture row 0 must be z = 0 → flip via scale
  store.heatMesh.scale.z = -1; store.heatMesh.position.set(w, elevOf(store.activeLv) + 0.04, h); store.heatMesh.renderOrder = 2; scene.add(store.heatMesh); updateHeat();
}
export function updateHeat() {
  if (!store.heatMesh || !store.sim) return;
  const li = Math.max(0, store.scn.levels.findIndex(l => l.id === store.activeLv)), src = (store.heatMode === 'over' ? store.sim.over : store.sim.occ).subarray(li * store.sim.dlv, (li + 1) * store.sim.dlv); let mx = 0; for (const v of src) mx = Math.max(mx, v);
  const d = heatTex.image.data; const lo = [255, 214, 170], hi = [176, 26, 0];
  for (let i = 0; i < src.length; i++) {
    const v = mx > 0 ? Math.sqrt(src[i] / mx) : 0;
    if (store.flowMap) { FM.fmColor(v, d, i * 4); continue; }
    d[i * 4] = lo[0] + (hi[0] - lo[0]) * v; d[i * 4 + 1] = lo[1] + (hi[1] - lo[1]) * v; d[i * 4 + 2] = lo[2] + (hi[2] - lo[2]) * v; d[i * 4 + 3] = src[i] > 0 ? 60 + 170 * v : 0;
  }
  heatTex.needsUpdate = true;
}

// ---------------------------------------------------------------- flow map: white outlines on black with only the heat map (a presentation; the run is unchanged)
store.flowMap = false; store.fmDirty = true; store.fmLv = null; fmGroup.visible = false; scene.add(fmGroup);

// ---------------------------------------------------------------- cameras & views
function resize() {
  const r = $('stage').getBoundingClientRect(); const W = Math.max(50, r.width), H = Math.max(50, r.height);
  store.renderer.setSize(W, H, false); camPersp.aspect = W / H; camPersp.updateProjectionMatrix(); updatePlanCam();
  if (composer) { composer.setSize(W, H); if (gtao) gtao.setSize(W, H); }
}
export function updatePlanCam() {
  const r = canvas.getBoundingClientRect(), W = r.width || 800, H = r.height || 600;
  camPlan.left = -W / 2 / plan.zoom; camPlan.right = W / 2 / plan.zoom; camPlan.top = H / 2 / plan.zoom; camPlan.bottom = -H / 2 / plan.zoom;
  camPlan.position.set(plan.cx, 300, plan.cz); camPlan.lookAt(plan.cx, 0, plan.cz); camPlan.updateProjectionMatrix();
}
function fitZoom() {
  const r = canvas.getBoundingClientRect(), W = r.width || 800, H = r.height || 600;
  const l = store.mode === 'design' ? 74 : 12, t = store.mode === 'design' ? 30 : 12, rt = 12, bt = store.mode === 'sim' ? 90 : 52; // room for the tools, rulers and HUD
  return Math.max(0.5, Math.min((W - l - rt) / (store.scn.hall.w + 2), (H - t - bt) / (store.scn.hall.d + 2)));
}
// Zoom the plan by a factor, keeping the point under (sx, sy) in place (the middle of the plan when not given). The plan
// zooms out to half the whole floor and in to 120 px a metre (a person is then about 60 px wide).
export function zoomPlan(f, sx?, sy?) {
  const r = canvas.getBoundingClientRect(); if (sx == null) { sx = r.left + r.width / 2; sy = r.top + r.height / 2; }
  const before = screenToWorld({ clientX: sx, clientY: sy });
  plan.zoom = Math.min(120, Math.max(Math.min(2, fitZoom() * 0.5), plan.zoom * f));
  plan.cx = before[0] - (sx - r.left - r.width / 2) / plan.zoom; plan.cz = before[1] - (sy - r.top - r.height / 2) / plan.zoom; updatePlanCam(); sizeLabels();
}
export function fitPlan() {
  const r = canvas.getBoundingClientRect(), W = r.width || 800, H = r.height || 600;
  const l = store.mode === 'design' ? 74 : 12, t = store.mode === 'design' ? 30 : 12, rt = 12, bt = store.mode === 'sim' ? 90 : 52;
  plan.zoom = fitZoom();
  plan.cx = store.scn.hall.w / 2 - (l - rt) / 2 / plan.zoom; plan.cz = store.scn.hall.d / 2 - (t - bt) / 2 / plan.zoom; updatePlanCam(); sizeLabels();
}
function updateOrbitCam() {
  const c = Math.cos(orbit.pitch), ty = orbit.ty || 0; camPersp.position.set(orbit.tx + orbit.dist * c * Math.sin(orbit.yaw), ty + orbit.dist * Math.sin(orbit.pitch), orbit.tz + orbit.dist * c * Math.cos(orbit.yaw));
  camPersp.lookAt(orbit.tx, ty, orbit.tz);
}
function updateWalkCam() { camPersp.position.set(walk.x, walk.y + 1.65, walk.z); camPersp.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ'); }
let colorBeforeWalk = null;
export function setView(v) {
  if (v !== 'plan' && store.flowMap) setFlowMap(false);
  if (document.pointerLockElement) document.exitPointerLock();
  if (v === 'walk' && store.view !== 'walk' && store.colorBy !== 'natural') { colorBeforeWalk = store.colorBy; store.colorBy = 'natural'; $('colorBy').value = 'natural'; $('fSel').hidden = true; legend(); }
  else if (v !== 'walk' && store.view === 'walk' && colorBeforeWalk && store.colorBy === 'natural') { store.colorBy = colorBeforeWalk; colorBeforeWalk = null; $('colorBy').value = store.colorBy; $('fSel').hidden = store.colorBy !== 'oneflight'; legend(); }
  store.view = v; ['Plan', 'Orbit', 'Walk'].forEach(n => $('v' + n).setAttribute('aria-pressed', String(v === n.toLowerCase())));
  if (v === 'orbit' && !follow) { orbit.tx = store.scn.hall.w / 2; orbit.tz = store.scn.hall.d / 2; orbit.ty = 0; }
  if (v === 'orbit' && follow) { orbit.dist = Math.min(orbit.dist, 16); orbit.pitch = Math.min(orbit.pitch, 0.6); }
  if (v === 'walk' && !follow) { const e = store.scn.entrances[0]; if (e) { const p = S.entrancePoint(e, store.scn, 0.5); walk.x = p[0]; walk.z = p[1] - 2; walk.lv = lvOfO(e); walk.y = elevOf(walk.lv); } walk.yaw = 0; walk.pitch = -0.05; walk.ride = null; }
  applyQuality(); buildStatic(); applyLevelVis();
  const help = $('help');
  if (v === 'walk') { help.innerHTML = 'Click the view to look around · <b>W A S D</b> move · <b>Shift</b> run · <b>Esc</b> release mouse'; help.style.display = 'block'; $('cross').style.display = 'block'; }
  else if (v === 'orbit') { help.innerHTML = 'Drag to orbit · right-drag to pan · wheel to zoom · click an object to select it'; help.style.display = 'block'; $('cross').style.display = 'none'; setTimeout(() => { if (store.view === 'orbit') help.style.display = 'none'; }, 4000); }
  else { help.style.display = 'none'; $('cross').style.display = 'none'; }
}
function screenToWorld(ev) {
  const r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top;
  if (store.view === 'plan') return [plan.cx + (sx - r.width / 2) / plan.zoom, plan.cz + (sy - r.height / 2) / plan.zoom];
  const ndc = new THREE.Vector2(sx / r.width * 2 - 1, -(sy / r.height) * 2 + 1); const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, camPersp);
  const t = (elevOf(store.activeLv) - rc.ray.origin.y) / rc.ray.direction.y; if (!(t > 0)) return null; return [rc.ray.origin.x + rc.ray.direction.x * t, rc.ray.origin.z + rc.ray.direction.z * t];
}
function pick(w) {
  if (!w) return null;
  const onLv = (type, o) => type === 'connector' ? (o.from === store.activeLv || o.to === store.activeLv) : lvOfO(o) === store.activeLv;
  const order = [['counter', store.scn.counters], ['kiosk', store.scn.kiosks], ['station', store.scn.stations], ['connector', store.scn.connectors], ['object', store.scn.objects.filter(o => o.type !== 'carpet')], ['entrance', store.scn.entrances], ['exit', store.scn.exits], ['venue', store.scn.venues], ['queue', store.scn.queues], ['object', store.scn.objects.filter(o => o.type === 'carpet')]];
  let best = null, ba = Infinity;
  for (const [type, list] of order) for (const o of list) {
    if (!onLv(type, o) || layerOn[layerOfSel(type, o)] === false) continue;
    const r = objRect(type, o), l = S.toLocal(o, w[0], w[1]), pad = type === 'kiosk' || type === 'object' ? 0.3 : 0.15;
    if (type === 'queue' && S.isCustomQ(o)) { if (S.queueDist(o, w[0], w[1]) < 0.3) { let len = 0; for (let k = 1; k < o.path.length; k++) len += Math.hypot(o.path[k][0] - o.path[k - 1][0], o.path[k][1] - o.path[k - 1][1]); const a = len * o.w; if (a < ba) { ba = a; best = { type, id: o.id }; } } continue; }
    if (l[0] >= r.x0 - pad && l[0] <= r.x1 + pad && l[1] >= r.z0 - pad && l[1] <= r.z1 + pad) { const a = (r.x1 - r.x0) * (r.z1 - r.z0); if (a < ba) { ba = a; best = { type, id: o.id }; } }
  }
  for (const [wtype, wl] of store.scn.walls.map(x => ['wall', x]).concat(store.scn.paths.map(x => ['path', x]), store.scn.dims.map(x => ['dim', x]))) { // walls, exit paths, dimensions: within half a metre of a segment
    if (lvOfO(wl) !== store.activeLv || layerOn[TYPE_LAYER[wtype]] === false) continue;
    for (let k = 1; k < wl.points.length; k++) { const a = wl.points[k - 1], b = wl.points[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((w[0] - a[0]) * dx + (w[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); if (Math.hypot(w[0] - a[0] - t * dx, w[1] - a[1] - t * dz) < (wl.thickness || 0.25) / 2 + 0.35) { if (!best || best.type === 'queue' || best.type === 'venue' || best.type === 'object') return { type: wtype, id: wl.id }; } }
  }
  if (!best && layerOn.areas !== false) for (const z of store.scn.zones.filter(z => lvOfO(z) === store.activeLv)) { // waiting areas: pick by their edge only, so dragging inside them still pans
    const r = S.zoneRect(z), l = S.toLocal(z, w[0], w[1]); const inside = l[0] >= r.x0 - 0.8 && l[0] <= r.x1 + 0.8 && l[1] >= r.z0 - 0.8 && l[1] <= r.z1 + 0.8;
    const edge = Math.min(Math.abs(l[0] - r.x0), Math.abs(l[0] - r.x1), Math.abs(l[1] - r.z0), Math.abs(l[1] - r.z1)); if (inside && edge < 0.8) return { type: 'zone', id: z.id };
  }
  return best;
}

// ---------------------------------------------------------------- follow a passenger
let follow = null, followPick = false;
export const followMark = new THREE.Group(); scene.add(followMark); followMark.visible = false;
{
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2a600, transparent: true, opacity: 0.95, depthWrite: false }));
  ring.position.y = 0.04; followMark.add(ring);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.55, 16).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xf2a600 })); cone.position.y = 2.6; cone.name = 'arrow'; followMark.add(cone);
}
function findParty(id) { if (!store.sim) return null; return store.sim.active.find(p => p.id === id) || store.sim.done.find(p => p.id === id) || null; }
function pickParty(w) {
  if (!w || !store.sim) return null; let best = null, bd = 2.5;
  for (const p of store.sim.active) { if (p.lv !== store.activeLv && store.view !== 'walk') continue; const d = Math.hypot(p.x - w[0], p.z - w[1]) + (p.escort ? 0.6 : 0); if (d < bd) { bd = d; best = p; } }
  return best;
}
// click a passenger (Simulate): the person nearest the pointer on screen, in plan or 3D
const _pv = new THREE.Vector3();
function pickPerson(ev) {
  if (!store.sim || store.view === 'walk') return null;
  const r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, cam = store.view === 'plan' ? camPlan : camPersp, actE = elevOf(store.activeLv);
  let best = null, bd = store.view === 'plan' ? Math.max(9, 0.45 * plan.zoom) : 16;
  for (const p of store.sim.active) {
    if (p.state === 'gone') continue;
    if (store.view === 'plan' ? (p.lv !== store.activeLv && !(p.ride && p.ride.toLv === store.activeLv)) : (p.elev || 0) > actE + 0.5) continue;
    const pe = p.elev || 0;
    store.sim.drawItems(p, (t, x, z, hx, hz, it) => {
      if (t !== 0) return; _pv.set(x, pe + (store.view === 'plan' ? 0 : 1.0), z).project(cam); if (_pv.z > 1) return;
      const d = Math.hypot((_pv.x + 1) / 2 * r.width - mx, (1 - _pv.y) / 2 * r.height - my); if (d < bd) { bd = d; best = { p, m: it.m || 0 }; }
    });
  }
  return best;
}
// the card for one person; the camera stays where it is until they press Follow
function inspectPerson(h) {
  followPick = false; canvas.style.cursor = ''; const p = h.p;
  follow = { id: p.id, m: h.m, mode: follow ? follow.mode : 'eyes', yaw: Math.atan2(-(p.hx || 0), -(p.hz || -1)), since: store.sim.t, inspect: true };
  followMark.visible = true; followMark.scale.setScalar(0.6); renderFollow(); $('follow').classList.add('on');
}
// where one member of a party stands
function memberPos(p, m) { let at = null; store.sim.drawItems(p, (t, x, z, hx, hz, it) => { if (t === 0 && (it.m || 0) === m && !at) at = [x, z]; }); return at || [p.x, p.z]; }
function followRandom() {
  if (!store.sim || !store.sim.active.length) return toast('Nobody in the terminal yet · press Play first');
  const pool = store.sim.active.filter(p => !p.escort && p.route.length && p.stage < 2 && (store.view === 'walk' || p.lv === store.activeLv));
  const all = pool.length ? pool : store.sim.active.filter(p => !p.escort);
  if (!all.length) return toast('Nobody to follow right now');
  startFollow(all[Math.floor(Math.random() * all.length)]);
}
function startFollow(p) {
  followPick = false; canvas.style.cursor = ''; $('help').style.display = 'none';
  const prevMode = follow ? follow.mode : 'eyes';
  follow = { id: p.id, m: follow && follow.id === p.id ? follow.m : null, mode: prevMode, yaw: Math.atan2(-(p.hx || 0), -(p.hz || -1)), since: store.sim.t }; followMark.scale.setScalar(1);
  if (store.view === 'orbit') { orbit.dist = Math.min(orbit.dist, 16); orbit.pitch = Math.min(Math.max(orbit.pitch, 0.35), 0.6); }
  if (store.view === 'plan') plan.zoom = Math.max(plan.zoom, 12);
  if (store.view === 'walk' && document.pointerLockElement) document.exitPointerLock();
  followMark.visible = true; $('bFollow').textContent = 'Stop following'; renderFollow(); $('follow').classList.add('on');
}
function stopFollow() {
  follow = null; followPick = false; canvas.style.cursor = ''; followMark.visible = false; followMark.scale.setScalar(1); $('follow').classList.remove('on'); $('bFollow').textContent = 'Follow';
  if (store.view !== 'walk' || !$('help').textContent.includes('W A S D')) $('help').style.display = 'none';
  if (store.view === 'walk') { walk.pitch = -0.05; walk.y = elevOf(walk.lv); }
}
function followStep(dt) {
  const p = findParty(follow.id); if (!p) { followMark.visible = false; return; }
  const el = p.elev != null ? p.elev : elevOf(p.lv), gone = p.state === 'gone';
  const mp = follow.m != null && !gone ? memberPos(p, follow.m) : [p.x, p.z];
  followMark.visible = !gone && (!follow.inspect || store.view !== 'plan' || p.lv === store.activeLv); followMark.position.set(mp[0], el, mp[1]); const ar = followMark.getObjectByName('arrow'); ar.position.y = 2.6 + Math.sin(performance.now() / 300) * 0.12; ar.visible = store.view !== 'walk';
  if (follow.inspect) return; // just looking: the camera stays put
  if (p.lv !== store.activeLv && !gone) { store.activeLv = p.lv; syncLvSel(); applyLevelVis(); }
  // heading, smoothed so the camera doesn't jitter when people shuffle in a queue
  const sp = Math.hypot(p.vx || 0, p.vz || 0), hx = sp > 0.15 ? p.vx / sp : (p.hx || 0), hz = sp > 0.15 ? p.vz / sp : (p.hz || -1);
  const target: any = Math.atan2(-hx, -hz); let d = target - follow.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  follow.yaw += d * Math.min(1, dt * (sp > 0.15 ? 2.5 : 0.8));
  const k = Math.min(1, dt * 6);
  if (store.view === 'plan') { plan.cx += (p.x - plan.cx) * k; plan.cz += (p.z - plan.cz) * k; updatePlanCam(); }
  else if (store.view === 'orbit') { orbit.tx += (p.x - orbit.tx) * k; orbit.tz += (p.z - orbit.tz) * k; orbit.ty = (orbit.ty || 0) + (el + 1 - (orbit.ty || 0)) * k; }
  else if (store.view === 'walk') {
    const fx = -Math.sin(follow.yaw), fz = -Math.cos(follow.yaw);
    if (follow.mode === 'eyes') { walk.x = p.x + fx * 0.25; walk.z = p.z + fz * 0.25; walk.y = el; walk.yaw = follow.yaw; walk.pitch = -0.08; }
    else { const tx = p.x - fx * 4, tz = p.z - fz * 4; walk.x += (tx - walk.x) * k; walk.z += (tz - walk.z) * k; walk.y = el + 0.9; walk.yaw = follow.yaw; walk.pitch = -0.28; }
    walk.lv = p.lv;
  }
}
const STEP_NAME = Object.assign({}, S.KIND_NAMES, { wait: 'Wait airside', board: 'Boarding', claim: 'Baggage claim' });
const mmss = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min' : m + ' min'; };
function doingNow(p) {
  if (p.state === 'claim') return p.bagReady > store.sim.t ? `At the belt, waiting for ${p.claimBags} bag${p.claimBags > 1 ? 's' : ''} (${mmss(p.bagReady - store.sim.t)} to go)` : 'Taking bags off the belt';
  if (p.arr && p.state === 'gone') return `Left the building at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}`;
  if (p.arr && p.state === 'walk' && p.goal === 'claim') return 'Walking to the baggage belt';
  if (p.arr && p.state === 'walk' && p.goal === 'exit') return 'Walking to the exit';
  if (p.state === 'gone') return p.boarded ? `Boarded at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}` : p.missed ? `Missed the flight (${S.fmtT(p.tExit).replace(/:\d\d$/, "")})` : p.escort ? `Went home at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}` : `Left the terminal at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}`;
  if (p.escort) return p.state === 'bye' ? 'Saying goodbye' : p.goal === 'exit' ? 'Walking home' : 'Accompanying the party';
  if (p.greeter) return p.state === 'greet' ? 'Welcoming their party' : p.state === 'await' ? `Waiting for ${p.f} to come out${p.tReady ? ' · ' + mmss(store.sim.t - p.tReady) + ' so far' : ''}` : p.goal === 'exit' ? 'Leaving with their party' : 'Walking to the meeting point';
  if (p.state === 'await') return 'Looking for whoever came to meet them';
  if (p.state === 'greet') return 'Hugs and hellos with their welcomers';
  if (p.goal === 'meet') return 'Spotted their welcomers, walking over';
  const k = p.cur ? p.cur.kind : p.route[p.stage], nm = (STEP_NAME[k] || k || '').toLowerCase(), since = p.cur && p.cur.tJoin != null ? ' · ' + mmss(store.sim.t - p.cur.tJoin) + ' so far' : '';
  switch (p.state) {
    case 'queue': return `Queuing for ${nm}${since}`;
    case 'overflow': return `Waiting outside the full queue for ${nm}${since}`;
    case 'toServer': return `Called forward to ${nm}`;
    case 'service': return k === 'board' ? 'Scanning boarding pass' : `Being served at ${nm}`;
    case 'through': case 'recompose': return `Passing through ${nm}`;
    case 'conn': return 'Waiting for the escalator, stairs or lift';
    case 'ride': return 'On the escalator, stairs or lift';
    case 'inside': return `In ${p.venue && p.venue.o ? p.venue.o.name : 'a shop'}`;
    case 'vqueue': return `Queuing at ${p.venue && p.venue.o ? p.venue.o.name : 'the toilets'}`;
    case 'dwell': return p.seated ? 'Sitting, waiting for the boarding call' : 'Standing, waiting for the boarding call';
    case 'bye': return 'Saying goodbye to well-wishers';
    default: return p.goal === 'venue' ? `Walking to ${p.venue && p.venue.o ? p.venue.o.name : 'a shop'}` : p.goal === 'exit' ? 'Walking out' : nm ? `Walking to ${nm}` : 'Walking';
  }
}
function renderFollow() {
  const el = $('follow'), p = follow && findParty(follow.id); if (!follow) return;
  // body and buttons are updated separately, and only when they change, so a click never lands on a button that is being replaced
  const put = (cls, html) => { let n = el.querySelector('.' + cls); if (!n) { n = document.createElement('div'); n.className = cls; el.appendChild(n); } if (n._h !== html) { n._h = html; n.innerHTML = html; } };
  if (!el.querySelector('.fb')) { el.innerHTML = ''; put('fb', ''); put('fbtn', ''); }
  if (!p) { put('fb', `<h4>Passenger #${follow.id}</h4><p class="note">Not in the terminal at this time.</p>`); put('fbtn', `<div class="row"><button class="btn sm" data-fl="next">Another passenger</button><button class="btn sm" data-fl="stop">Stop</button></div>`); return; }
  const f = store.scn.flights.find(x => x.id === p.f) || store.scn.arrivals.find(x => x.id === p.f), al = store.scn.airlines.find(a => a.code === p.al), gate = p.arr ? (store.sim.carOf[p.f] ? 'belt ' + ((findObj('station', store.sim.carOf[p.f]) || {}).name || '') : '') : store.sim.gateOf[p.f] ? (findObj('station', store.sim.gateOf[p.f]) || {}).name : '';
  const std = f && !p.arr ? S.hm(f.std) : null, bags = p.arr && p.claimBags ? p.claimBags : p.bags || 0;
  const who = p.escort ? `${p.size} well-wisher${p.size > 1 ? 's' : ''}` : p.greeter ? `${p.size} welcomer${p.size > 1 ? 's' : ''}` : p.size === 1 ? 'Travelling alone' : `Party of ${p.size}`;
  const pers = p.persona && S.PERSONAS[p.persona] ? S.PERSONAS[p.persona].name : '', needs = p.need ? Object.entries<any>(p.need).map(([k, v]) => `${k}${v > 1 ? ' ×' + v : ''}`).join(', ') : '';
  let steps = '';
  if (!p.escort && !p.greeter) {
    const recByKind = {}; for (const r of p.rec || []) recByKind[r.kind] = r;
    steps = '<ol>' + p.route.map((k, i) => {
      const r = recByKind[k], done = i < p.stage || p.state === 'gone' && (p.boarded || p.exited), now = i === p.stage && p.state !== 'gone';
      let t = '';
      if (r && r.tJoin != null && r.tDisp != null) t = 'waited ' + mmss(r.tDisp - r.tJoin); else if (now && p.cur && p.cur.tJoin != null) t = mmss(store.sim.t - p.cur.tJoin) + '…';
      if (k === 'wait' && p.visits && p.visits.length) t = p.visits.length + ' stop' + (p.visits.length > 1 ? 's' : '');
      return `<li class="${done ? 'done' : now ? 'now' : 'todo'}"><span>${done ? '✓' : now ? '▶' : '○'}</span><span>${esc(STEP_NAME[k] || k)}</span><span class="note">${t}</span></li>`;
    }).join('') + '</ol>';
  }
  const inT = (p.state === 'gone' ? p.tExit : store.sim.t) - p.tArr;
  // the person clicked
  let person = '';
  const m = follow.m, mm = m != null && p.mem ? p.mem[m] : null;
  if (mm) {
    const kid = p.size >= 3 && m >= 2 && GFX.hash(p.id, m) < 0.7, fem = mm.sex === 'f';
    const what = kid ? (fem ? 'girl' : 'boy') : (fem ? 'woman' : 'man');
    const carry = [];
    const cb = p.arr ? (mm.claim || 0) : (mm.bags || 0); if (cb) carry.push(cb + ' checked bag' + (cb > 1 ? 's' : '') + (p.arr ? ' to collect' : ''));
    if (mm.cabin) carry.push('cabin bag'); if (mm.bp) carry.push('backpack');
    const spd = mm.spd || p.speed;
    person = `<div class="pcard-me"><b>${p.size > 1 ? `Person ${m + 1} of ${p.size}: ` : ''}${what}</b> · ${carry.length ? esc(carry.join(', ')) : 'nothing to carry'}${spd ? ` · walks at ${(spd * 3.6).toFixed(1)} km/h` : ''}</div>`;
  }
  const facts = [];
  if (!p.escort && !p.greeter) {
    if (p.pri) facts.push('★ priority passenger');
    const T = !p.arr && store.sim.ft && store.sim.ft[p.f]; if (T && T.model !== 'free') facts.push(p.group === 0 ? 'boards with the priority group' : 'boarding group ' + p.group);
    facts.push(p.eu ? (p.egate ? 'EU passport, uses e-gates' : 'EU passport') : 'non-EU passport');
    if (p.walked) facts.push('walked ' + Math.round(p.walked) + ' m so far');
  }
  put('fb', `<h4>${esc(who)}${f ? ' · ' + esc(f.id) : ''}</h4>
    <div class="note">${al ? esc(al.name) : esc(p.al)}${f ? (p.arr ? ' · arrived ' + esc(f.sta) : ' · departs ' + esc(f.std)) : ''}${gate ? (p.arr ? ' · ' : ' · gate ') + esc(gate) : ''}${p.escort ? '' : ` · ${bags} bag${bags === 1 ? '' : 's'}${p.trolley ? ', trolley' : ''}${p.prm ? ' · reduced mobility' : ''}${p.lounge ? ' · lounge access' : ''}`}</div>
    ${pers ? `<div class="note">${esc(pers)}${needs ? ' · stopped at: ' + esc(needs) : ''}${p.meet && !p.greeter ? ' · being met' : ''}</div>` : p.meet && !p.greeter ? '<div class="note">Someone is coming to meet them</div>' : ''}
    ${person}${facts.length ? `<div class="note">${esc(facts.join(' · '))}</div>` : ''}
    <div class="st">${esc(doingNow(p))}</div>
    ${steps}
    <div class="note">In the terminal ${mmss(inT)} (arrived ${S.fmtT(p.tArr).replace(/:\d\d$/, "")})${std != null && p.state !== 'gone' ? ` · departure in ${mmss(std - store.sim.t)}` : ''}</div>`);
  if (follow.inspect) { put('fbtn', `<div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn sm" data-fl="follow">Follow them</button><button class="btn sm" data-fl="stop">Close (Esc)</button></div>`); return; }
  put('fbtn', `<div class="row" style="margin-top:8px;flex-wrap:wrap">${store.view === 'walk' ? `<button class="btn sm" data-fl="eyes" aria-pressed="${follow.mode === 'eyes'}">Their eyes</button><button class="btn sm" data-fl="behind" aria-pressed="${follow.mode === 'behind'}">Behind them</button>` : `<button class="btn sm" data-fl="walk">Ride along in 3D</button>`}<button class="btn sm" data-fl="next">Another</button><button class="btn sm" data-fl="stop">Stop (Esc)</button></div>`);
}
$('follow').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('button'); if (!b) return; const a = b.dataset.fl;
  if (a === 'stop') stopFollow(); else if (a === 'next') followRandom();
  else if (a === 'follow') { const p = findParty(follow.id); if (p) startFollow(p); }
  else if (a === 'eyes' || a === 'behind') { follow.mode = a; renderFollow(); }
  else if (a === 'walk') { follow.mode = 'behind'; setView('walk'); $('help').style.display = 'none'; $('cross').style.display = 'none'; renderFollow(); }
});

// ---------------------------------------------------------------- input
let drag = null;
canvas.addEventListener('contextmenu', (e: any) => e.preventDefault());
const snapW = (w, prev?, shift?) => snapPt(w, prev, shift);
// a second press within 450 ms and a few pixels of the first is a double-click. Pointer events don't count clicks
// (Chromium and Electron give pointerdown a detail of 0), so ev.detail alone never saw one.
let lastDown = { t: -1e9, x: 0, y: 0 };
function isDouble(ev) {
  const now = performance.now(), dbl = ev.detail >= 2 || (now - lastDown.t < 450 && Math.hypot(ev.clientX - lastDown.x, ev.clientY - lastDown.y) < 6);
  lastDown = dbl ? { t: -1e9, x: 0, y: 0 } : { t: now, x: ev.clientX, y: ev.clientY }; return dbl;
}
canvas.addEventListener('pointerdown', (ev: any) => {
  canvas.setPointerCapture(ev.pointerId);
  const dbl = isDouble(ev);
  const w = screenToWorld(ev);
  if (store.view === 'walk') {
    if (!document.pointerLockElement) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
    drag = { mode: 'look', x: ev.clientX, y: ev.clientY }; return;
  }
  if (followPick && ev.button === 0 && store.view !== 'walk') { const p = pickParty(w); if (p) startFollow(p); else toast('No passenger there · click closer to someone, or press F for a random one'); return; }
  if (store.view === 'orbit') { drag = { mode: ev.button === 2 || ev.shiftKey ? 'opan' : 'orbit', x: ev.clientX, y: ev.clientY, moved: 0, w, shift: ev.shiftKey }; return; }
  const panNow = ev.button !== 0 || spaceDown || store.tool === 'pan';
  if (panNow) { drag = { mode: 'pan', x: ev.clientX, y: ev.clientY, moved: 0 }; canvas.style.cursor = 'grabbing'; return; }
  // Simulate: the layout is locked; a click selects a unit to see how it runs, a drag pans
  if (store.mode === 'sim') { drag = { mode: 'pan', x: ev.clientX, y: ev.clientY, moved: 0, click: true, w }; return; }
  if (store.drawMode) { drawClick(drawAssist(w, ev).p, dbl, true); return; }
  if (store.tool === 'measure') { const p = (!ev.altKey && featureSnap(w)) || snapW(w); store.measure = { a: p, b: p }; drag = { mode: 'measure', moved: 0 }; return; }
  if (store.tool === 'dimension') { const p = (!ev.altKey && featureSnap(w)) || snapW(w); store.measure = { a: p, b: p, dim: true }; drag = { mode: 'measure', moved: 0, dim: true }; return; }
  if (store.view === 'plan') { const nq = linkNodeAt(w); if (nq) { setSel({ type: 'queue', id: nq.id }); drag = { mode: 'link', q: nq, moved: 0 }; return; } }
  const hit = pick(w);
  if (hit && ev.shiftKey) { setSel(hit, true); return; }
  if (hit && store.multi.length > 1 && isSelected(hit)) { // move everything selected together
    pushUndo(); drag = { mode: 'gmove', start: w, items: store.multi.map(s => { const o = findObj(s.type, s.id); return { s, o, x: o.x, z: o.z, pts: o.points ? clone(o.points) : null }; }), moved: 0 }; return;
  }
  if (hit && POLY[hit.type]) {
    setSel(hit); const o = findObj(hit.type, hit.id); pushUndo();
    const vi = o.curve ? -1 : o.points.findIndex(p => Math.hypot(p[0] - w[0], p[1] - w[1]) < Math.max(0.5, 8 / plan.zoom));
    drag = { mode: 'wall', o, vi, start: w, orig: clone(o.points), moved: 0 }; return;
  }
  if (hit && hit.type === 'queue' && S.isCustomQ(findObj('queue', hit.id))) {
    const o = findObj('queue', hit.id); setSel(hit); pushUndo();
    const wp = o.path.map(p => S.tf(o, p[0], p[1])), vi = wp.findIndex(p => Math.hypot(p[0] - w[0], p[1] - w[1]) < Math.max(0.45, 8 / plan.zoom));
    if (dbl) { // double-click: on a corner removes it, on a belt opens or closes it there, on a lane adds a corner
      if (vi >= 0) { if (o.path.length > 2) { o.path.splice(vi, 1); shiftStretches(o, 'remove', vi); } else { undoStack.pop(); return toast('A queue needs at least two points'); } }
      else {
        const l = S.toLocal(o, w[0], w[1]), { bi, bd, bs, bside } = projectOnPath(o, l[0], l[1]);
        if (bd > Math.max(0.6, o.w) / 2 - 0.25) { // on a belt: an opening, e.g. in front of a desk
          const gaps = o.gaps || (o.gaps = []), near = gaps.findIndex(g => g.side === bside && Math.abs(g.s - bs) < 0.8);
          if (near >= 0) gaps.splice(near, 1); else gaps.push({ s: +bs.toFixed(2), side: bside });
          if (!gaps.length) delete o.gaps; toast(near >= 0 ? 'Opening closed' : 'Opening in the belt: the person at the front steps out here when the unit beyond it is free');
        } else { o.path.splice(bi, 0, [+l[0].toFixed(2), +l[1].toFixed(2)]); shiftStretches(o, 'insert', bi); }
      }
      commit('layout', { noUndo: true }); return;
    }
    if (vi >= 0) { drag = { mode: 'qvert', o, vi, moved: 0 }; return; }
    drag = { mode: 'move', o, dx: w[0] - o.x, dz: w[1] - o.z, moved: 0 }; return;
  }
  if (hit) { setSel(hit); const o = findObj(hit.type, hit.id); pushUndo(); drag = { mode: 'move', o, dx: w[0] - o.x, dz: w[1] - o.z, moved: 0 }; return; }
  if (ev.pointerType === 'touch') { drag = { mode: 'pan', x: ev.clientX, y: ev.clientY, moved: 0, click: true }; return; }
  marquee = { a: w, b: w }; drag = { mode: 'marquee', moved: 0, x: ev.clientX, y: ev.clientY };
});
canvas.addEventListener('pointerleave', () => { if (!drag) cursorW = null; });
canvas.addEventListener('pointermove', (ev: any) => {
  if (store.view === 'plan') cursorW = screenToWorld(ev);
  if (!drag) return;
  const dx = ev.clientX - (drag.x || 0), dy = ev.clientY - (drag.y || 0);
  if (drag.mode === 'measure') { const w0 = screenToWorld(ev); store.measure.b = (!ev.shiftKey && !ev.altKey && featureSnap(w0)) || snapW(w0, store.measure.a, ev.shiftKey); drag.moved++; return; }
  if (drag.mode === 'marquee') { marquee.b = screenToWorld(ev); drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = ev.clientX; drag.y = ev.clientY; return; }
  if (drag.mode === 'gmove') {
    const w = screenToWorld(ev), sn = v => store.snap ? Math.round(v / store.snap) * store.snap : v, ddx = sn(w[0] - drag.start[0]), ddz = sn(w[1] - drag.start[1]);
    for (const it of drag.items) { if (it.pts) it.o.points = it.pts.map(p => [+(p[0] + ddx).toFixed(2), +(p[1] + ddz).toFixed(2)]); else { it.o.x = +(it.x + ddx).toFixed(2); it.o.z = +(it.z + ddz).toFixed(2); } }
    drag.moved++; liveLayout(); return;
  }
  if (drag.mode === 'wall') {
    const w = screenToWorld(ev), sn = v => store.snap ? Math.round(v / store.snap) * store.snap : v, o = drag.o;
    const fs: any = store.scn.dims.includes(o) ? featureSnap(w, o) : null;
    if (drag.vi >= 0) { if (fs) o.points[drag.vi] = fs.slice(); else { drag.ast = cornerAssist(o.points, drag.vi, w, ev, o, 0); o.points[drag.vi] = drag.ast.p; } }
    else { const ddx = sn(w[0] - drag.start[0]), ddz = sn(w[1] - drag.start[1]); o.points = drag.orig.map(p => [+(p[0] + ddx).toFixed(2), +(p[1] + ddz).toFixed(2)]); }
    drag.moved++; liveLayout(); return;
  }
  if (drag.mode === 'link') { const w = screenToWorld(ev), g = store.ana.geo[drag.q.id]; if (w && g) buildLinks([(g.end || g.exit)[0], (g.end || g.exit)[1], w[0], w[1]]); drag.moved++; return; }
  if (drag.mode === 'qvert') {
    const w = screenToWorld(ev), sn = v => store.snap ? Math.round(v / store.snap) * store.snap : v, o = drag.o;
    drag.ast = cornerAssist(o.path.map(q => S.tf(o, q[0], q[1])), drag.vi, w, ev, o, Math.max(0.6, o.w)); const p = drag.ast.p;
    const l = S.toLocal(o, p[0], p[1]); o.path[drag.vi] = [+l[0].toFixed(2), +l[1].toFixed(2)]; drag.moved++; liveLayout(); return;
  }
  if (drag.mode === 'pan') { plan.cx -= dx / plan.zoom; plan.cz -= dy / plan.zoom; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); updatePlanCam(); }
  else if (drag.mode === 'move') {
    const w = screenToWorld(ev); const sn = v => store.snap ? Math.round(v / store.snap) * store.snap : v;
    drag.o.x = +sn(w[0] - drag.dx).toFixed(2); drag.o.z = +sn(w[1] - drag.dz).toFixed(2); drag.moved++;
    liveLayout();
  }
  else if (drag.mode === 'orbit') { orbit.yaw -= dx * 0.005; orbit.pitch = Math.min(1.5, Math.max(0.08, orbit.pitch + dy * 0.004)); drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); }
  else if (drag.mode === 'opan') { const k = orbit.dist / 700, c = Math.cos(orbit.yaw), s = Math.sin(orbit.yaw); orbit.tx -= (dx * c + dy * s) * k; orbit.tz -= (-dx * s + dy * c) * k; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); }
  else if (drag.mode === 'look' && !document.pointerLockElement) { walk.yaw -= dx * 0.004; walk.pitch = Math.max(-1.3, Math.min(1.3, walk.pitch - dy * 0.004)); drag.x = ev.clientX; drag.y = ev.clientY; }
});
// dragging one corner of a wall, path or drawn queue: the aids, measured from the corner before it (or after, for the first)
function cornerAssist(P, vi, w, ev, skip, lane) {
  const prev = P[vi - 1] || P[vi + 1], pp = vi > 0 ? P[vi - 2] : P[vi + 2], prevDir = prev && pp ? [prev[0] - pp[0], prev[1] - pp[1]] : null;
  const own = P.filter((_, i) => i !== vi);
  const r: any = assistPt(w, prev, { own: own.concat([prev]), skip, lane, alt: ev.altKey, shift: ev.shiftKey, prevDir }); r.P = P; r.vi = vi; return r;
}
// ---- drawing freeform walls: click corners, double-click or Enter to finish, Esc to cancel
const drawGroup = new THREE.Group(); scene.add(drawGroup);
function drawRefresh(hover?) {
  drawGroup.traverse(o => { if (o.geometry && o.geometry !== G.box) o.geometry.dispose(); }); drawGroup.clear(); if (!store.drawMode) return;
  drawGroup.position.y = elevOf(store.activeLv);
  const pts = store.drawMode.shape ? curveDraft(store.drawMode, hover) : store.drawMode.points.concat(hover ? [hover] : []);
  if (pts.length >= 2) {
    const lines = store.drawMode.kind === 'queue' ? [S.offsetLine(pts, store.drawMode.w / 2), S.offsetLine(pts, -store.drawMode.w / 2), pts] : [pts];
    for (const L of lines) { const g = new THREE.BufferGeometry().setFromPoints(L.map(p => new THREE.Vector3(p[0], 0.5, p[1]))); drawGroup.add(new THREE.Line(g, M.selLine)); }
  }
  for (const p of store.drawMode.points) { const d = new THREE.Mesh(G.box, M.selFill); d.position.set(p[0], 0.05, p[1]); d.scale.set(0.6, 0.1, 0.6); drawGroup.add(d); }
  if (hover && store.drawMode.points.length) {
    const a = store.drawMode.points[store.drawMode.points.length - 1]; let tot = 0; for (let k = 1; k < pts.length; k++) tot += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const what = { wall: 'Wall', glass: 'Glass wall', window: 'Window wall', queue: 'Queue lane' }[store.drawMode.kind];
    $('help').textContent = `${what}: this piece ${r1(Math.hypot(hover[0] - a[0], hover[1] - a[1]))} m, total ${r1(tot)} m · click to add a corner · double-click or Enter to finish · Backspace removes the last corner · Esc cancels`;
  }
}
function snapPt(w, prev, shift) {
  const sn = v => store.snap ? Math.round(v / store.snap) * store.snap : v; let p = [sn(w[0]), sn(w[1])];
  if (prev && shift) { const dx = p[0] - prev[0], dz = p[1] - prev[1], a = Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dz); p = [prev[0] + Math.cos(a) * l, prev[1] + Math.sin(a) * l]; } // Shift: 45° steps
  return [+p[0].toFixed(2), +p[1].toFixed(2)];
}
// A drawn queue's open belt sides are numbered by stretch (q.open, e.g. 'L2'): keep them on the same stretches when a
// corner is added (the stretch it splits stays open on both halves) or removed (the two stretches it joins stay open
// only where both were).
// the nearest point of a drawn queue's centre line to a local point: stretch (1 = first), distance, path length to it, side (as people walk)
export function projectOnPath(o, lx, lz) {
  let bi = 1, bd = Infinity, bs = 0, bside = 'R', run = 0;
  for (let k = 1; k < o.path.length; k++) {
    const a = o.path[k - 1], b = o.path[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, sl = Math.sqrt(l2);
    let t = ((lx - a[0]) * dx + (lz - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
    const fx = lx - a[0] - t * dx, fz = lz - a[1] - t * dz, d = Math.hypot(fx, fz);
    if (d < bd) { bd = d; bi = k; bs = run + t * sl; bside = (-dz * fx + dx * fz) > 0 ? 'R' : 'L'; } run += sl;
  }
  return { bi, bd, bs, bside };
}
function shiftStretches(o, op, vi) {
  if (!Array.isArray(o.open) || !o.open.length) return;
  const set = new Set(o.open), out = new Set<string>();
  for (const side of ['L', 'R']) for (let k = 1; k <= o.path.length + 1; k++) {
    let on;
    if (op === 'insert') on = k < vi ? set.has(side + k) : k === vi || k === vi + 1 ? set.has(side + vi) : set.has(side + (k - 1));
    else on = k < vi ? set.has(side + k) : k === vi ? set.has(side + vi) && set.has(side + (vi + 1)) : set.has(side + (k + 1));
    if (on && k <= o.path.length - 1) out.add(side + k);
  }
  if (out.size) o.open = [...out]; else delete o.open;
}
// ---- drawing aids: where the next corner goes while drawing or dragging a corner, and why.
// Snaps (strongest first): onto a corner of something already there; the line's direction to 0°, 45° and 90° and to
// parallel or square to nearby lines; its length to the same length as another piece, to one lane width (queues) and to
// the grid; and the corner in line with other corners. Alt draws freely (grid only); Shift keeps 45° steps as before.
// What snapped is shown as dashed guide lines and in the label at the pointer.
type Seg = [number[], number[]];
const segLen = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
function nearbySegs(w, skip?): Seg[] {
  const out: Seg[] = [], R = 25, near = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((w[0] - a[0]) * dx + (w[1] - a[1]) * dz) / L2)); return Math.hypot(w[0] - a[0] - t * dx, w[1] - a[1] - t * dz) < R; };
  for (const o of store.scn.walls) if (o !== skip && lvOfO(o) === store.activeLv && !o.curve) for (let i = 1; i < o.points.length; i++) if (near(o.points[i - 1], o.points[i])) out.push([o.points[i - 1], o.points[i]]);
  for (const o of store.scn.paths) if (o !== skip && lvOfO(o) === store.activeLv) for (let i = 1; i < o.points.length; i++) if (near(o.points[i - 1], o.points[i])) out.push([o.points[i - 1], o.points[i]]);
  for (const q of store.scn.queues) if (q !== skip && lvOfO(q) === store.activeLv && S.isCustomQ(q)) { const P = q.path.map(p => S.tf(q, p[0], p[1])); for (let i = 1; i < P.length; i++) if (near(P[i - 1], P[i])) out.push([P[i - 1], P[i]]); }
  return out.slice(0, 80);
}
function assistPt(w, prev, o: { own?: number[][]; skip?: any; lane?: number; alt?: boolean; shift?: boolean; prevDir?: number[] } = {}) {
  const tol = 9 / plan.zoom, sn = v => store.snap ? Math.round(v / store.snap) * store.snap : v, guides: any[] = [], why: string[] = [];
  const own = o.own || [], ownSegs: Seg[] = []; for (let i = 1; i < own.length; i++) ownSegs.push([own[i - 1], own[i]]);
  const fin = (p) => ({ p: [+p[0].toFixed(2), +p[1].toFixed(2)], guides, why });
  if (o.alt) return fin([sn(w[0]), sn(w[1])]);
  // onto a corner that is already there (desks, units, belt posts, walls) or of this drawing
  const corners = own.slice(0, -1); const fs = featureSnap(w, o.skip);
  let best = null, bd = tol; for (const c of corners) { const d = segLen(c, w); if (d < bd) { bd = d; best = c; } }
  if (best || fs) { const c = best || fs; why.push(best && segLen(best, own[0] || [NaN, NaN]) < 1e-6 ? 'closes the shape' : 'on a corner'); return fin(c); }
  const refs = ownSegs.concat(nearbySegs(w, o.skip)), cornersAll = own.concat(refs.flatMap(r => r));
  let p = [sn(w[0]), sn(w[1])];
  if (prev && segLen(prev, w) > tol) {
    const dx = w[0] - prev[0], dz = w[1] - prev[1], L = Math.hypot(dx, dz), ang = Math.atan2(dz, dx);
    // directions to try: 0/45/90°, then parallel or square to the last piece and to nearby lines
    const dirs: any[] = []; for (let k = 0; k < 8; k++) dirs.push({ a: k * Math.PI / 4, why: k % 2 ? '45°' : (k % 4 === 0 ? 'across' : 'up and down'), ax: true });
    if (o.prevDir) { const a = Math.atan2(o.prevDir[1], o.prevDir[0]); for (const [d, t] of [[Math.PI / 2, 'square to the last piece'], [-Math.PI / 2, 'square to the last piece'], [Math.PI, 'back along the last piece']] as any[]) dirs.push({ a: a + d, why: t }); }
    for (const r of refs) { const a = Math.atan2(r[1][1] - r[0][1], r[1][0] - r[0][0]); for (const d of [0, Math.PI]) dirs.push({ a: a + d, why: 'parallel', ref: r }); for (const d of [Math.PI / 2, -Math.PI / 2]) dirs.push({ a: a + d, why: 'square to a line', ref: r }); }
    let pick = null, pd = Infinity;
    for (const d of dirs) { let da = Math.abs(((ang - d.a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI); const lat = L * Math.sin(Math.min(da, Math.PI / 2)); const lim = o.shift ? (d.ax ? Infinity : -1) : (d.ax ? Math.max(tol, L * 0.07) : tol * 0.8); if (lat <= lim && (lat < pd - 1e-9 || (Math.abs(lat - pd) < 1e-9 && d.ax))) { pd = lat; pick = d; } }
    if (pick) {
      const u = [Math.cos(pick.a), Math.sin(pick.a)]; let l = dx * u[0] + dz * u[1], lw = '';
      // length: same as another piece, one lane width (queues), in line with a corner, or the grid
      const lens: any[] = ownSegs.map((sg, i) => ({ v: segLen(sg[0], sg[1]), why: 'same length as piece ' + (i + 1), seg: sg }));
      if (o.lane) lens.push({ v: o.lane, why: 'one lane width' }, { v: o.lane * 2, why: 'two lane widths' });
      let lb = null, ld = tol; for (const c of lens) { const d = Math.abs(l - c.v); if (c.v > 0.2 && d < ld) { ld = d; lb = c; } }
      if (lb) { l = lb.v; lw = lb.why; if (lb.seg) guides.push({ a: lb.seg[0], b: lb.seg[1], kind: 'len' }); }
      else {
        let ab = null, ad = tol; for (const c of cornersAll) for (const k of [0, 1]) { if (Math.abs(u[k]) < 0.2) continue; const t = (c[k] - prev[k]) / u[k], d = Math.abs(t - l); if (t > 0.1 && d < ad) { ad = d; ab = { t, c }; } }
        if (ab) { l = ab.t; lw = 'in line with a corner'; guides.push({ a: ab.c, b: [prev[0] + u[0] * l, prev[1] + u[1] * l], kind: 'align' }); }
        else if (store.snap) l = Math.round(l / store.snap) * store.snap;
      }
      p = [prev[0] + u[0] * l, prev[1] + u[1] * l];
      if (pick.why) why.push(pick.why); if (lw) why.push(lw);
      if (pick.ref) guides.push({ a: pick.ref[0], b: pick.ref[1], kind: 'par' });
      guides.push({ a: prev, b: [prev[0] + u[0] * (l + 3 / plan.zoom * 20), prev[1] + u[1] * (l + 3 / plan.zoom * 20)], kind: 'dir' });
      return fin(p);
    }
  }
  // no direction: the corner in line (across or down) with another corner
  for (const k of [0, 1]) { let cb = null, cd = tol; for (const c of cornersAll) { const d = Math.abs(c[k] - w[k]); if (d < cd) { cd = d; cb = c; } } if (cb) { p[k] = cb[k]; why.push('in line with a corner'); guides.push({ a: cb, b: null, kind: 'align', k }); } }
  for (const g of guides) if (g.b === null) g.b = p.slice();
  return fin(p);
}
// curved walls: stored as many short straight pieces (one about every half metre), so the simulation needs nothing new;
// the wall remembers its shape (o.curve) so an oval can be resized and the wall moves as one piece
export const fx2 = v => +v.toFixed(2);
export function ovalPts(cx, cz, rx, rz, rotDeg) {
  const n = Math.max(24, Math.min(240, Math.ceil(Math.PI * (3 * (rx + rz) - Math.sqrt((3 * rx + rz) * (rx + 3 * rz))) / 0.5))), a = (rotDeg || 0) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, x = Math.cos(t) * rx, z = Math.sin(t) * rz; pts.push([fx2(cx + x * cs - z * sn), fx2(cz + x * sn + z * cs)]); }
  pts[n] = pts[0].slice(); return pts;
}
// an arc from a to b through m (the circle through the three points); null if they lie on a line
function arcInfo(a, b, m) {
  const d = 2 * (a[0] * (b[1] - m[1]) + b[0] * (m[1] - a[1]) + m[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-6) return null;
  const s2 = p => p[0] * p[0] + p[1] * p[1], cx = (s2(a) * (b[1] - m[1]) + s2(b) * (m[1] - a[1]) + s2(m) * (a[1] - b[1])) / d, cz = (s2(a) * (m[0] - b[0]) + s2(b) * (a[0] - m[0]) + s2(m) * (b[0] - a[0])) / d;
  const r = Math.hypot(a[0] - cx, a[1] - cz), ang = p => Math.atan2(p[1] - cz, p[0] - cx), TAU = Math.PI * 2, norm = x => ((x % TAU) + TAU) % TAU;
  const a0 = ang(a), sweepB = norm(ang(b) - a0), sweepM = norm(ang(m) - a0), sweep = sweepM < sweepB ? sweepB : sweepB - TAU; // go the way that passes through m
  return { cx, cz, r, a0, sweep };
}
function arcPts(a, b, m) {
  const k = arcInfo(a, b, m); if (!k) return [a, b];
  const n = Math.max(6, Math.min(240, Math.ceil(Math.abs(k.sweep) * k.r / 0.5))), pts = [];
  for (let i = 0; i <= n; i++) { const t = k.a0 + k.sweep * i / n; pts.push([fx2(k.cx + Math.cos(t) * k.r), fx2(k.cz + Math.sin(t) * k.r)]); }
  pts[0] = [fx2(a[0]), fx2(a[1])]; pts[n] = [fx2(b[0]), fx2(b[1])]; return pts;
}
export const ptsCentre = pts => { const q = pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-6 ? pts.slice(0, -1) : pts; return q.reduce((s, p) => [s[0] + p[0] / q.length, s[1] + p[1] / q.length], [0, 0]); };
// the shape being drawn, from the clicks so far and the pointer
function curveDraft(d, hover) {
  const P = d.points.concat(hover ? [hover] : []);
  if (d.shape === 'oval') { if (P.length < 2) return P; const c = P[0], h = P[1]; let rx = Math.abs(h[0] - c[0]), rz = Math.abs(h[1] - c[1]); if (d.shift) rx = rz = Math.max(rx, rz, Math.hypot(h[0] - c[0], h[1] - c[1]) / Math.SQRT2); rx = Math.max(0.5, rx); rz = Math.max(0.5, rz); return ovalPts(c[0], c[1], rx, rz, 0); }
  if (d.shape === 'arc') { if (P.length < 3) return P; return arcPts(P[0], P[1], P[2]); }
  return P;
}
export function startDraw(kind, shape?) {
  if (store.view !== 'plan') { setView('plan'); fitPlan(); }
  store.drawMode = { kind, shape: shape || null, points: [], w: kind === 'queue' ? 1.2 : 0 }; setSel(null); setToolUI(kind === 'queue' ? 'queue' : kind === 'path' ? 'path' : 'wall');
  const h = $('help'); h.style.display = 'block'; h.textContent = kind === 'path' ? 'Click from where people leave the desks or units, then each corner of the way they should walk · double-click or Enter to finish · Esc cancels' : kind === 'queue' ? 'Click where people join the queue, then each corner along the lane, ending at the counters · lines snap to 0°, 45° and 90°, to parallel lines, one lane apart and to equal lengths · Alt draws freely · Esc cancels' : 'Click to place the first corner · lines snap to 0°, 45° and 90°, to parallel lines, equal lengths and corners in line · Alt draws freely · Esc cancels';
  if (shape === 'arc') h.textContent = 'Curved wall: click where it starts, where it ends, then a point the curve passes through · Esc cancels';
  if (shape === 'oval') h.textContent = 'Round or oval wall: click the centre, then click to set its size (hold Shift for a circle) · Esc cancels';
}
// the drawing aids for the next corner of what is being drawn (mouse only; points given in code are used as they are)
function drawAssist(w, ev) {
  const d = store.drawMode, P = d.points, prev = P[P.length - 1];
  if (d.shape) { const p = snapPt(w, prev, ev.shiftKey); d.ast = { p, guides: [], why: [] }; return d.ast; }
  const prevDir = P.length >= 2 ? [prev[0] - P[P.length - 2][0], prev[1] - P[P.length - 2][1]] : null;
  d.ast = assistPt(w, prev, { own: P, lane: d.kind === 'queue' ? d.w : 0, alt: ev.altKey, shift: ev.shiftKey, prevDir }); d.ast.w = w; return d.ast;
}
function drawClick(w, dbl, assisted?) {
  const p = assisted ? w : snapPt(w, store.drawMode.points[store.drawMode.points.length - 1], store.drawMode.shift);
  if (dbl) { finishDraw(); return; }
  const last = store.drawMode.points[store.drawMode.points.length - 1];
  if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.05) store.drawMode.points.push(p);
  if ((store.drawMode.shape === 'oval' && store.drawMode.points.length >= 2) || (store.drawMode.shape === 'arc' && store.drawMode.points.length >= 3)) { finishDraw(); return; }
  drawRefresh();
}
function finishDraw() {
  if (!store.drawMode) return; const d = store.drawMode; store.drawMode = null; drawRefresh(); $('help').style.display = 'none'; setToolUI(store.tool);
  if (d.points.length < 2) return toast(d.kind === 'queue' ? 'A queue needs a start and an end' : d.kind === 'path' ? 'An exit path needs at least two points' : 'A wall needs at least two corners');
  if (d.kind === 'path') {
    pushUndo(); const a = d.points[0];
    // link the desks, kiosks and units along the first stretch of the path (within 4 m of it)
    const segD = (x, z) => { let b = 1e9; for (let i = 0; i < d.points.length - 1; i++) { const [ax, az] = d.points[i], [bx, bz] = d.points[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); b = Math.min(b, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return b; };
    const near = [].concat(store.scn.counters.map(o => ['counter', o]), store.scn.kiosks.map(o => ['kiosk', o]), store.scn.stations.filter(o => o.kind !== 'gate' && o.kind !== 'arrdoor' && o.kind !== 'carousel').map(o => ['station', o])).filter(([t, o]) => lvOfO(o) === store.activeLv && (Math.hypot(o.x - a[0], o.z - a[1]) < 6 || segD(o.x, o.z) < 4)).map(([, o]) => o.id);
    const w = { id: newId('P', store.scn.paths), name: 'Exit path ' + (store.scn.paths.length + 1), level: store.activeLv, points: d.points, units: near, next: '' };
    store.scn.paths.push(w); store.sel = { type: 'path', id: w.id }; store.multi = [store.sel]; commit('layout', { noUndo: true });
    return toast(near.length ? `Exit path drawn for ${near.length} unit${near.length > 1 ? 's' : ''} next to its start · pick others in the Inspector` : 'Exit path drawn · pick the desks or units that use it in the Inspector');
  }
  if (d.kind === 'queue') {
    pushUndo(); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of d.points) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const cx = +((x0 + x1) / 2).toFixed(2), cz = +((z0 + z1) / 2).toFixed(2);
    const q = { id: newId('Q', store.scn.queues), name: 'Queue ' + (store.scn.queues.length + 1), kind: 'manual', level: store.activeLv, x: cx, z: cz, rot: 0, L: +(x1 - x0).toFixed(2) || 1, lanes: 1, w: d.w, flip: false, airlines: ['*'], targets: [], capOverride: 0, path: d.points.map(p => [+(p[0] - cx).toFixed(2), +(p[1] - cz).toFixed(2)]) };
    // feed the counters or kiosks nearest to where the queue ends
    const end = d.points[d.points.length - 1], near = store.scn.counters.filter(c => lvOfO(c) === store.activeLv && c.mode !== 'closed').map(c => [c, Math.hypot(c.x - end[0], c.z - end[1])]).sort((a, b) => a[1] - b[1]);
    if (near.length && near[0][1] < 12) { q.kind = near[0][0].mode === 'sbd' ? 'sbd' : 'manual'; q.targets = near.filter(n => n[1] < near[0][1] + 6 && (n[0].mode === 'sbd') === (q.kind === 'sbd')).slice(0, 4).map(n => n[0].id); }
    store.scn.queues.push(q); store.sel = { type: 'queue', id: q.id }; store.multi = [store.sel]; commit('layout', { noUndo: true });
    return toast(q.targets.length ? `Queue drawn, feeding ${q.targets.length} counter${q.targets.length > 1 ? 's' : ''} · drag corners to adjust, double-click a lane to add a corner` : 'Queue drawn · choose what it feeds in the card on the left');
  }
  let curve = null, pts = d.points;
  if (d.shape === 'oval') { const c = d.points[0], h = d.points[1]; let rx = Math.abs(h[0] - c[0]), rz = Math.abs(h[1] - c[1]); if (d.shift) rx = rz = Math.max(rx, rz, Math.hypot(h[0] - c[0], h[1] - c[1]) / Math.SQRT2); rx = fx2(Math.max(0.5, rx)); rz = fx2(Math.max(0.5, rz)); curve = { type: 'oval', rx, rz, rot: 0 }; pts = ovalPts(c[0], c[1], rx, rz, 0); }
  else if (d.shape === 'arc') { if (d.points.length < 3 || !arcInfo(d.points[0], d.points[1], d.points[2])) return toast('A curved wall needs a start, an end and a point the curve passes through, not on one line'); const k = arcInfo(d.points[0], d.points[1], d.points[2]); curve = { type: 'arc', r: fx2(k.r) }; pts = arcPts(d.points[0], d.points[1], d.points[2]); }
  pushUndo(); const w: any = { id: newId('W', store.scn.walls), kind: d.kind, level: store.activeLv, points: pts, thickness: d.kind === 'wall' ? 0.25 : 0.15 }; if (curve) w.curve = curve;
  store.scn.walls.push(w); store.sel = { type: 'wall', id: w.id }; store.multi = [store.sel]; commit('layout', { noUndo: true }); toast('Wall added · drag a corner to reshape it, or the wall to move it');
}
export function cancelDraw() { store.drawMode = null; drawRefresh(); $('help').style.display = 'none'; setToolUI(store.tool); }
canvas.addEventListener('mousemove', (ev: any) => { if (store.drawMode) { store.drawMode.shift = ev.shiftKey; drawRefresh(drawAssist(screenToWorld(ev), ev).p); } });
canvas.addEventListener('pointerup', (ev: any) => {
  if (!drag) return;
  drag.ast = null;
  setToolUI(store.tool);
  if (drag.mode === 'measure') {
    const len = Math.hypot(store.measure.b[0] - store.measure.a[0], store.measure.b[1] - store.measure.a[1]);
    if (drag.dim && len >= 0.05) { pushUndo(); const d = { id: newId('D', store.scn.dims), level: store.activeLv, points: [store.measure.a.slice(), store.measure.b.slice()], offset: 0.6, text: '' }; store.scn.dims.push(d); store.measure = null; drag = null; store.sel = { type: 'dim', id: d.id }; store.multi = [store.sel]; commit('layout', { noUndo: true }); toast('Dimension added · it prints on technical drawings · Delete removes it'); return; }
    if (len < 0.05) store.measure = null; drag = null; return;
  }
  if (drag.mode === 'marquee') {
    const m = marquee; marquee = null; drag = null;
    if (!m || Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) * plan.zoom < 5) { if (!ev.shiftKey) setSel(null); return; }
    const x0 = Math.min(m.a[0], m.b[0]), x1 = Math.max(m.a[0], m.b[0]), z0 = Math.min(m.a[1], m.b[1]), z1 = Math.max(m.a[1], m.b[1]), got = ev.shiftKey ? selList().slice() : [];
    for (const t of Object.keys(TYPE_NAMES)) for (const o of coll(t)) { if (t === 'connector' ? (o.from !== store.activeLv && o.to !== store.activeLv) : lvOfO(o) !== store.activeLv) continue; const b: any = boxOf({ type: t, id: o.id }); if (b && b.x0 >= x0 && b.x1 <= x1 && b.z0 >= z0 && b.z1 <= z1 && !got.some(g => g.type === t && g.id === o.id)) got.push({ type: t, id: o.id }); }
    store.multi = got; store.sel = got[got.length - 1] || null; buildSelection(); buildLinks(); renderSelCard(); renderOutline(); if (got.length) showTab('insp'); return;
  }
  if (drag.mode === 'gmove') { if (drag.moved) commit('layout', { noUndo: true }); else undoStack.pop(); drag = null; return; }
  if (drag.mode === 'pan' && drag.click && drag.moved < 4 && store.mode === 'sim') { const hp = pickPerson(ev); if (hp) inspectPerson(hp); else setSel(pick(drag.w)); drag = null; return; }
  if (drag.mode === 'link') { const w = screenToWorld(ev), hit = w && pick(w); buildLinks(); const u = hit && (hit.type === 'counter' || hit.type === 'kiosk' || hit.type === 'station') ? findObj(hit.type, hit.id) : null; if (u) toggleLink(drag.q, u); else if (drag.moved > 2) toast('Drop the line on a counter, kiosk or station to link it'); drag = null; return; }
  if (drag.mode === 'move' || drag.mode === 'wall' || drag.mode === 'qvert') { if (drag.moved) commit('layout', { noUndo: true }); else undoStack.pop(); }
  else if (drag.mode === 'pan' && drag.click && drag.moved < 4) setSel(null);
  else if (drag.mode === 'orbit' && drag.moved < 4) { const hp = store.mode === 'sim' ? pickPerson(ev) : null; if (hp) inspectPerson(hp); else setSel(pick(drag.w), drag.shift && store.mode === 'design'); }
  drag = null;
});
document.addEventListener('mousemove', (ev: any) => { if (document.pointerLockElement === canvas && store.view === 'walk') { walk.yaw -= ev.movementX * 0.0025; walk.pitch = Math.max(-1.3, Math.min(1.3, walk.pitch - ev.movementY * 0.0025)); } });
canvas.addEventListener('wheel', (ev: any) => {
  ev.preventDefault();
  // one mouse-wheel notch zooms about 15 %; Firefox counts lines or pages instead of pixels; a fast spin or a touchpad
  // burst is capped so the plan never jumps
  const dy = Math.max(-240, Math.min(240, ev.deltaY * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 400 : 1)));
  if (store.view === 'plan') zoomPlan(Math.exp(-dy * 0.0014), ev.clientX, ev.clientY);
  else if (store.view === 'orbit') orbit.dist = Math.min(400, Math.max(5, orbit.dist * Math.exp(dy * 0.0012)));
}, { passive: false });
let liveRaf = 0;
function liveLayout() { if (liveRaf) return; liveRaf = requestAnimationFrame(() => { liveRaf = 0; if (drag && drag.o && store.sel && store.sel.type === 'queue') store.ana.geo[drag.o.id] = S.queueGeometry(drag.o); if (drag && drag.items) for (const it of drag.items) if (it.s.type === 'queue') store.ana.geo[it.o.id] = S.queueGeometry(it.o); buildStatic(); renderSelCard(); }); }

const typing = el => el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
document.addEventListener('keydown', (ev: any) => {
  if (startShown()) return; // the start screen has no shortcuts
  if (typing(document.activeElement)) { if (ev.key === 'Escape') (document.activeElement as HTMLElement).blur(); return; }
  if ($('modal').classList.contains('on')) { if (ev.key === 'Escape') $('modal').classList.remove('on'); return; }
  if ((follow || followPick) && ev.key === 'Escape') { stopFollow(); return; }
  if (ev.key === 'Escape' && document.body.classList.contains('right-on') && innerWidth <= 1250) { document.body.classList.remove('right-on'); return; }
  const k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
  if (mod && k === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); return; }
  if (mod && k === 'y') { ev.preventDefault(); redo(); return; }
  if (store.mode === 'sim' && (k === 'f') && !mod) { followRandom(); return; }
  if (follow && store.view === 'walk' && /^[wasd]$/i.test(ev.key)) { stopFollow(); walk.lv = store.activeLv; }
  if (store.drawMode) { if (ev.key === 'Enter') { ev.preventDefault(); finishDraw(); } else if (ev.key === 'Escape') cancelDraw(); else if (ev.key === 'Backspace') { ev.preventDefault(); store.drawMode.points.pop(); drawRefresh(); } return; }
  if (store.view === 'walk') { walk.keys[k] = true; if (k === ' ') { ev.preventDefault(); togglePlay(); } return; }
  if (k === '?' || (k === '/' && ev.shiftKey)) { showKeys(); return; }
  if (!mod && !ev.altKey) {
    if (k === '1') { setView('plan'); fitPlan(); return; } if (k === '2') { setView('orbit'); return; } if (k === '3') { setView('walk'); return; }
    if (k === '0') { setView('plan'); fitPlan(); return; }
    if (k === '+' || k === '=') { if (store.view === 'plan') zoomPlan(1.4); else if (store.view === 'orbit') orbit.dist = Math.max(5, orbit.dist / 1.4); return; }
    if (k === '-' || k === '_') { if (store.view === 'plan') zoomPlan(1 / 1.4); else if (store.view === 'orbit') orbit.dist = Math.min(400, orbit.dist * 1.4); return; }
    if (k === 'd' && store.mode !== 'design') { setMode('design'); return; }
    if (k === 'd' && store.mode === 'design' && store.view === 'plan' && !store.drawMode) { setTool('dimension'); return; } if (k === 's' && store.mode !== 'sim') { setMode('sim'); return; }
  }
  if (k === 'home') { resetSim(); return; }
  if (store.mode === 'sim') { if (k === ' ') { ev.preventDefault(); togglePlay(); } else if (k === 'escape') setSel(null); return; }
  // Design
  if (k === ' ') { ev.preventDefault(); if (!spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; } return; }
  if (!mod && !ev.altKey) {
    const tk = { v: 'select', h: 'pan', m: 'measure', w: 'wall', q: 'queue', e: 'path' }[k]; if (tk) { setTool(tk); return; }
    if (k === 'g') { $('tools').querySelector('[data-tool=snap]').click(); return; }
    if (k === 'l') { toggleAllLabels(); return; }
  }
  if (mod && k === 'a') { ev.preventDefault(); selectAllOnFloor(); return; }
  if (mod && k === 'd') { ev.preventDefault(); duplicateSel(); return; }
  if (k === 'escape') { if (store.measure) { store.measure = null; return; } setSel(null); return; }
  const L = selList(); if (!L.length) return;
  if (k === 'delete' || k === 'backspace') { ev.preventDefault(); deleteSel(); }
  else if (k === 'r') rotateSel(ev.shiftKey ? -15 : 15);
  else if (k.startsWith('arrow')) { ev.preventDefault(); pushUndo(); const st = ev.shiftKey ? 1 : 0.1; const dx = k === 'arrowleft' ? -st : k === 'arrowright' ? st : 0, dz = k === 'arrowup' ? -st : k === 'arrowdown' ? st : 0; for (const s of L) moveBy(s, dx, dz); commit('layout', { noUndo: true }); }
});
document.addEventListener('keyup', (ev: any) => { walk.keys[ev.key.toLowerCase()] = false; if (ev.key === ' ' && spaceDown) { spaceDown = false; setToolUI(store.tool); } });
window.addEventListener('blur', () => { walk.keys = {}; });

function walkStep(dt) {
  if (walk.ride) { // riding stairs, escalator or lift
    const r = walk.ride; r.f = Math.min(1, r.f + dt / r.dur); walk.x = r.a[0] + (r.b[0] - r.a[0]) * r.f; walk.z = r.a[1] + (r.b[1] - r.a[1]) * r.f; walk.y = r.a[2] + (r.b[2] - r.a[2]) * r.f;
    if (r.f >= 1) { walk.lv = r.toLv; walk.y = elevOf(walk.lv); walk.ride = null; store.activeLv = walk.lv; syncLvSel(); }
    return;
  }
  for (const c of store.scn.connectors) { // step onto a connector end to ride it
    const pts = S.connectorPts(c);
    for (const [end, here, there, other] of [[0, c.from, c.to, 1], [1, c.to, c.from, 0]]) {
      if (here !== walk.lv) continue; if (c.kind === 'escalator' && ((end === 0 && c.dir !== 'up') || (end === 1 && c.dir !== 'down'))) continue;
      const p = pts[end]; if (Math.hypot(p[0] - walk.x, p[1] - walk.z) < 0.9) { const q = pts[other]; walk.ride = { a: [walk.x, walk.z, walk.y], b: [q[0] + (q[0] - p[0]) * 0.05, q[1] + (q[1] - p[1]) * 0.05, elevOf(there)], toLv: there, f: 0, dur: c.kind === 'lift' ? 6 : 5 }; toast(c.name || 'Riding…', 1500); return; }
    }
  }
  const K: any = walk.keys, sp = (K.shift ? 4.2 : 1.5) * dt;
  let f = (K.w || K.arrowup ? 1 : 0) - (K.s || K.arrowdown ? 1 : 0), s = (K.d || K.arrowright ? 1 : 0) - (K.a || K.arrowleft ? 1 : 0);
  if (!f && !s) return; const l = Math.hypot(f, s); f /= l; s /= l;
  const sy = Math.sin(walk.yaw), cy = Math.cos(walk.yaw);
  const dx = (-sy * f + cy * s) * sp, dz = (-cy * f - sy * s) * sp;
  const ok = (x, z) => x > 0.3 && z > 0.3 && x < store.scn.hall.w - 0.3 && z < store.scn.hall.d - 0.3 && !(store.sim && store.sim.G(walk.lv).isHard(x, z));
  if (ok(walk.x + dx, walk.z)) walk.x += dx; if (ok(walk.x, walk.z + dz)) walk.z += dz;
}

// ---------------------------------------------------------------- simulation control
let replayJob = 0;
function resetSim(toTime?) {
  store.sim = S.create(store.scn); const job = ++replayJob;
  $('tStart').textContent = S.fmtT(store.sim.t0).replace(/:\d\d$/, ""); $('tEnd').textContent = S.fmtT(store.sim.t1).replace(/:\d\d$/, "");
  buildHeatPlane(); updateDynamic(); hud(); renderResults(true);
  if (toTime && toTime > store.sim.t0 + 30) { // replay to where we were, in slices so the page stays responsive
    const wasPlaying = store.playing; store.playing = false; updatePlayBtn(); const me = store.sim;
    const tick = () => { if (job !== replayJob || store.sim !== me) return; store.sim.runUntil(Math.min(toTime, store.sim.t + 900), 25); hud(); if (store.sim.t < toTime) { toast('Replaying to ' + S.fmtT(toTime).replace(/:\d\d$/, "") + '…', 800); requestAnimationFrame(tick); } else { updateHeat(); renderResults(true); if (wasPlaying) { store.playing = true; updatePlayBtn(); } } };
    tick();
  }
}
function togglePlay() { if (store.sim && store.sim.finished()) resetSim(); store.playing = !store.playing; updatePlayBtn(); }
export function updatePlayBtn() { $('playTxt').textContent = store.playing ? 'Pause' : 'Play'; $('playIco').innerHTML = store.playing ? '<path d="M4 2h3v12H4zM9 2h3v12H9z" fill="currentColor"/>' : '<path d="M4 2l10 6-10 6z" fill="currentColor"/>'; }
$('bPlay').onclick = togglePlay;
$('bReset').onclick = () => { resetSim(); toast('Day restarted at ' + S.fmtT(store.sim.t0).replace(/:\d\d$/, "")); };
$('speed').onchange = e => { speed = +e.target.value; };
let scrubPending = null;
$('scrub').addEventListener('input', (e: any) => { scrubPending = +e.target.value; });
// one clock for every workspace (docs/specs/ux-modules.md, rule 3): a time set in Design is where Simulate opens
let designT = 0;
function doScrub() {
  if (scrubPending == null || !store.sim) return; const v = scrubPending; scrubPending = null;
  const t = store.sim.t0 + v / 1000 * (store.sim.t1 - store.sim.t0);
  if (store.mode === 'design') { designT = t; $('clock').textContent = clockText(t); return; }
  if (t < store.sim.t) resetSim(t); else store.sim.runUntil(t, 400);
  updateHeat();
}
export function syncLvSel() {
  if (!store.scn.levels.some(l => l.id === store.activeLv)) store.activeLv = store.scn.levels[0].id;
  $('lvSel').innerHTML = store.scn.levels.map(l => `<option value="${esc(l.id)}" ${l.id === store.activeLv ? 'selected' : ''}>${esc(l.name || l.id)}</option>`).join('');
  $('lvSel').style.display = store.scn.levels.length > 1 ? '' : 'none';
  applyLevelVis(); buildHeatPlane();
}
$('lvSel').onchange = e => { store.activeLv = e.target.value; setTimeout(buildLinks, 0); if (store.sel) { const o = findObj(store.sel.type, store.sel.id); if (o && (store.sel.type === 'connector' ? o.from !== store.activeLv && o.to !== store.activeLv : lvOfO(o) !== store.activeLv)) { store.sel = null; buildSelection(); } } store.multi = store.sel ? [store.sel] : []; buildSelection(); applyLevelVis(); buildHeatPlane(); renderLayout(); };
$('vPlan').onclick = () => { setView('plan'); fitPlan(); };
$('vOrbit').onclick = () => setView('orbit');
$('vWalk').onclick = () => setView('walk');
$('bRec').onclick = toggleRecord;
$('bFlowMap').onclick = () => setFlowMap(!store.flowMap);
$('bFmPng').onclick = saveFlowMapPng;
$('bFollow').onclick = () => { if (follow && follow.inspect) { const p = findParty(follow.id); if (p) return startFollow(p); } if (follow) return stopFollow(); followPick = true; if (store.view === 'walk') return followRandom(); const h = $('help'); h.style.display = 'block'; h.textContent = 'Click a passenger to follow them · F picks a random one · Esc cancels'; canvas.style.cursor = 'crosshair'; };
$('colorBy').onchange = e => { store.colorBy = e.target.value; colorBeforeWalk = null; $('fSel').hidden = store.colorBy !== 'oneflight'; lastLegend = ''; legend(); };
$('fSel').onchange = e => { oneFlight = e.target.value; legend(); };
$('quality').value = quality;
function applyLayers() {
  const walk = g => { if (!g) return; const sub = g.userData.sub || {}; for (const k in sub) sub[k].visible = layerOn[k] !== false; };
  walk(staticGroup); for (const k in levelGroups) walk(levelGroups[k]);
  linkGroup.visible = layerOn.links !== false; applyLevelVis();
  for (const k in D) D[k].visible = layerOn.people !== false; for (const k in HUM) HUM[k].mesh.visible = layerOn.people !== false;
  if (followMark) followMark.visible = followMark.visible && layerOn.people !== false;
  try { localStorage.setItem('tfs-layers', JSON.stringify(layerOn)); } catch (e) { }
  renderLayerMenu(); if (typeof drawOverlay === 'function') drawOverlay();
}
function renderLayerMenu() {
  const n = LAYERS.filter(([k]) => layerOn[k] !== false).length;
  $('layersBtn').textContent = 'Layers: ' + (n === LAYERS.length ? 'all' : n + ' of ' + LAYERS.length) + ' ▾';
  $('layersList').innerHTML = `<div class="row" style="gap:6px;margin-bottom:6px"><button class="btn sm" data-lyall="1">All</button><button class="btn sm" data-lyall="0">None</button></div>` + LAYERS.map(([k, nm, d]) => `<label style="display:grid;grid-template-columns:20px minmax(0,1fr);gap:6px;font-size:12.5px;padding:3px 0;align-items:start;cursor:pointer"><input type="checkbox" data-ly="${k}" ${layerOn[k] !== false ? 'checked' : ''} style="margin-top:2px"><span><b>${esc(nm)}</b><br><span class="note">${esc(d)}</span></span></label>`).join('');
}
function openLayerMenu(btn) {
  const l = $('layersList'); if (!l.hidden && l._from === btn) { l.hidden = true; return; }
  const r = btn.getBoundingClientRect(); l._from = btn; l.hidden = false;
  l.style.left = (btn.id === 'layersBtn' ? Math.min(r.left, innerWidth - 290) : r.right + 8) + 'px'; l.style.top = (btn.id === 'layersBtn' ? r.bottom + 4 : Math.min(r.top, innerHeight - 520)) + 'px';
}
function renderLabelMenu() {
  const n = LABEL_TYPES.filter(([k]) => labelOn[k]).length;
  $('labelsBtn').textContent = 'Labels: ' + (n === LABEL_TYPES.length ? 'all' : n === 0 ? 'none' : n + ' of ' + LABEL_TYPES.length) + ' ▾';
  $('labelsList').innerHTML = `<div class="row" style="gap:6px;margin-bottom:6px"><button class="btn sm" data-lball="1">All</button><button class="btn sm" data-lball="0">None</button></div>` + LABEL_TYPES.map(([k, nm]) => `<label class="row" style="gap:8px;font-size:12.5px;padding:2px 0"><input type="checkbox" data-lbt="${k}" ${labelOn[k] ? 'checked' : ''}>${esc(nm)}</label>`).join('');
}
renderLabelMenu(); renderLayerMenu();
$('labelsList').addEventListener('change', (e: any) => { const k = e.target.dataset.lbt; if (!k) return; labelOn[k] = e.target.checked; store.showLabels = LABEL_TYPES.some(([t]) => labelOn[t]); saveLabels(); renderLabelMenu(); sizeLabels(); setToolUI(store.tool); });
$('labelsList').addEventListener('click', (e: any) => { const b = e.target.closest('[data-lball]'); if (!b) return; for (const [k] of LABEL_TYPES) labelOn[k] = b.dataset.lball === '1'; store.showLabels = b.dataset.lball === '1'; saveLabels(); renderLabelMenu(); sizeLabels(); setToolUI(store.tool); });
// one floating menu, opened from the Labels button (Simulate) or the labels button on the tool rail (Design)
function openLabelMenu(btn) {
  const l = $('labelsList'); if (!l.hidden && l._from === btn) { l.hidden = true; return; }
  const r = btn.getBoundingClientRect(); l._from = btn; l.hidden = false;
  const left = r.right + 240 > innerWidth ? Math.max(8, r.right - 240) : (btn.id === 'labelsBtn' ? r.left : r.right + 8);
  l.style.left = left + 'px'; l.style.top = (btn.id === 'labelsBtn' ? r.bottom + 4 : r.top) + 'px';
}
function toggleAllLabels() { const any = LABEL_TYPES.some(([t]) => labelOn[t]); for (const [t] of LABEL_TYPES) labelOn[t] = !any; store.showLabels = !any; saveLabels(); renderLabelMenu(); sizeLabels(); setToolUI(store.tool); }
$('labelsBtn').onclick = () => openLabelMenu($('labelsBtn'));
$('layersBtn').onclick = () => openLayerMenu($('layersBtn'));
$('layersList').addEventListener('change', (e: any) => { const k = e.target.dataset.ly; if (!k) return; layerOn[k] = e.target.checked; if (store.sel && !e.target.checked) { const o = findObj(store.sel.type, store.sel.id); if (o && layerOfSel(store.sel.type, o) === k) setSel(null); } applyLayers(); });
$('layersList').addEventListener('click', (e: any) => { const b = e.target.closest('[data-lyall]'); if (!b) return; for (const [k] of LAYERS) layerOn[k] = b.dataset.lyall === '1'; if (b.dataset.lyall === '0') setSel(null); applyLayers(); });
document.addEventListener('pointerdown', (e: any) => { if (!e.target.closest('#layersList') && !e.target.closest('#layersBtn') && !e.target.closest('[data-tool=layers]')) $('layersList').hidden = true; });
document.addEventListener('pointerdown', (e: any) => { if (!e.target.closest('#labelsList') && !e.target.closest('#labelsBtn') && !e.target.closest('[data-tool=labels]')) $('labelsList').hidden = true; });
$('colorBy').value = store.colorBy;

$('quality').onchange = e => setQuality(e.target.value);
function setQuality(q) { quality = q; try { localStorage.setItem('checkin-sim-quality', q); } catch (e) { } applyQuality(); buildStatic(); }
$('heat').onchange = e => { store.heatMode = e.target.value; buildHeatPlane(); };

function legend() {
  let items = [];
  if (store.colorBy === 'airline') items = store.scn.airlines.map(a => [a.color, a.name]);
  else if (store.colorBy === 'flight') { items = flightLegend(); if (!items.length) items = [['#888', 'Flights appear here while their passengers are in the terminal']]; }
  else if (store.colorBy === 'oneflight') items = [[AREA_COL.landside, oneFlight + ' landside'], [AREA_COL.checks, 'at checks'], [AREA_COL.airside, 'airside'], [AREA_COL.venue, 'shops, lounge'], [AREA_COL.board, 'boarding'], ['#d3d7dc', 'Other flights']];
  else if (store.colorBy === 'route') items = [[ROUTE_COL.manual, 'Manual check-in'], [ROUTE_COL.kiosk, 'Bag tag kiosk → SBD'], [ROUTE_COL.etag, 'E-tag → SBD'], [ROUTE_COL.none, 'Hand luggage only'], [ROUTE_COL.fallback, 'Sent to manual']];
  else if (store.colorBy === 'area') items = [[AREA_COL.landside, 'Landside'], [AREA_COL.checks, 'APV, security, passport'], [AREA_COL.airside, 'Waiting airside'], [AREA_COL.venue, 'Shops, food, toilets, lounge'], [AREA_COL.board, 'Boarding'], [AREA_COL.arrivals, 'Arriving']];
  else if (store.colorBy === 'comfort') items = [['#18794e', 'Comfortable'], ['#f2a600', 'Close'], ['#d32f2f', `Inside ${store.scn.params.bubble} m bubble`]];
  else if (store.colorBy === 'natural') items = [];
  else if (store.colorBy === 'sex') items = [[SEX_COL.f, 'Women'], [SEX_COL.m, 'Men']];
  else if (store.colorBy === 'priority') items = [[PRI_COL, 'Priority passengers'], ['#c3c8cf', 'Everyone else']];
  else items = [[STATE_COL.walk, 'Walking'], [STATE_COL.queue, 'In queue'], [STATE_COL.overflow, 'Spill-over'], [STATE_COL.service, 'Being served'], [STATE_COL.dwell, 'Waiting / seated']];
  if (store.colorBy !== 'natural') items.push([ESC_COL, 'Well-wishers, welcomers']);
  $('legend').innerHTML = items.map(i => `<span><i style="background:${esc(i[0])}"></i>${esc(i[1])}</span>`).join('');
}

function flightLegend() {
  if (!store.sim) return []; const n = {}; for (const p of store.sim.active) if (!p.escort) n[p.f] = (n[p.f] || 0) + p.size;
  return store.scn.flights.filter(f => n[f.id]).map(f => [store.flightCol[f.id] || '#888', `${f.id} ${f.std} · ${n[f.id]}`]).concat(store.scn.arrivals.filter(f => n[f.id]).map(f => [store.flightCol[f.id] || '#888', `${f.id} arr. ${f.sta} · ${n[f.id]}`]));
}
let lastLegend = '';
// the selected unit right now: open or closed, staffed positions, its flight, breakdowns
function unitLive() {
  const el = document.getElementById('unitLive'); if (!el || !store.sim || !store.sel) return;
  const hh = t => S.fmtT(t).replace(/:\d\d$/, "");
  if (store.sel.type === 'venue') { const v = store.sim.venues.find(x => x.o.id === store.sel.id); if (!v) { el.textContent = 'Closed all day'; return; } const open = store.sim.venueOpen(v, store.sim.t); el.innerHTML = v.kind === 'toilet' ? `<b>${open ? 'Open' : 'Closed'}</b> · ladies ${v.inF}/${v.o.capF}, gents ${v.inM}/${v.o.capM} · ${v.queue.length} waiting · ${v.visits} visits so far` : `<b>${open ? 'Open' : 'Closed'}</b> · ${v.inside} inside of ${v.o.capacity} · ${v.visits} visits so far`; return; }
  const r = store.sim.res[store.sel.id]; if (!r) { el.textContent = ''; return; }
  const up = r.servers.filter(s => !s.off).length, down = r.servers.filter(s => s.down), busy = r.servers.filter(s => s.party).length;
  const how = r.sched && r.sched.demand ? ' (on demand)' : r.sched && r.sched.spans ? ' (own hours)' : r.alloc ? ' (desk for flights)' : '';
  let t = `<b>${r.openNow ? 'Open' : 'Closed'}</b>${how}`;
  if (r.openNow) t += ` · ${up} of ${r.servers.length} position${r.servers.length > 1 ? 's' : ''} working · ${busy} busy`;
  if (r.curF) t += ` · now for <b>${esc(r.curF)}</b>`;
  if (r.alloc) { const nx = r.alloc.filter(a => a[1] > store.sim.t).slice(0, 3); if (nx.length) t += `<br>Flights: ${nx.map(a => `${esc(a[2])} ${hh(a[0])}–${hh(a[1])}`).join(', ')}`; }
  if (down.length) t += `<br><span style="color:#c62828;font-weight:700">Out of order</span>: ${down.map(s => `position ${s.i + 1} back about ${hh(s.upAt)}`).join(', ')}`;
  const nb = store.sim.breaks.filter(b => b.id === r.id).length; if (nb) t += `<br>${nb} breakdown${nb > 1 ? 's' : ''} so far today`;
  t += `<br>${r.pax} passengers so far`;
  el.innerHTML = t;
}
export function hud() {
  if (!store.sim) return;
  if (store.colorBy === 'flight') { const k = flightLegend().map(i => i[1]).join('|'); if (k !== lastLegend) { lastLegend = k; legend(); } }
  let land = 0, chk = 0, air = 0, ven = 0, spill = 0, maxW = 0, escN = 0, arrN = 0, beltN = 0, gwN = 0;
  for (const p of store.sim.active) {
    if (p.escort) { escN += p.size; continue; }
    if (p.greeter) { gwN += p.size; continue; }
    if (p.arr) { arrN += p.size; if (p.state === 'claim') beltN += p.size; continue; }
    const a: any = store.sim.area(p); if (a === 'landside') land += p.size; else if (a === 'checks') chk += p.size; else air += p.size; if (a === 'venue') ven += p.size;
    if (p.state === 'overflow' && p.cur && p.cur.kind !== 'board') spill += p.size;
    if ((p.state === 'queue' || p.state === 'overflow') && p.cur && p.cur.tJoin != null && p.cur.kind !== 'board') maxW = Math.max(maxW, store.sim.t - p.cur.tJoin);
  }
  let boarded = 0, missed = 0; for (const p of store.sim.done) { if (p.boarded) boarded += p.size; if (p.missed) missed += p.size; }
  $('hud').innerHTML = `<div><span>Landside</span><b>${land}</b></div><div><span>At checks</span><b>${chk}</b></div><div><span>Airside</span><b>${air}</b></div><div><span>In shops / lounge</span><b>${ven}</b></div><div><span>Well-wishers</span><b>${escN}</b></div><div><span>Arriving</span><b>${arrN}</b></div><div><span>At the belts</span><b>${beltN}</b></div><div><span>Welcomers</span><b>${gwN}</b></div><div><span>Spill-over</span><b style="color:${spill ? 'var(--bad)' : 'inherit'}">${spill}</b></div><div><span>Longest wait now</span><b>${Math.round(maxW / 60)} min</b></div><div><span>Boarded</span><b>${boarded}</b></div><div><span>Missed flight</span><b style="color:${missed ? 'var(--bad)' : 'inherit'}">${missed}</b></div>`;
  { const dn = store.sim.servers.filter(s => s.down && s.res.openNow).length; $('hud').insertAdjacentHTML('beforeend', `<div><span>Out of order</span><b${dn ? ' style="color:#c62828"' : ''}>${dn}</b></div>`); }
  $('clock').textContent = clockText(store.sim.t);
  unitLive();
  if (store.mode === 'design' && designT) { $('clock').textContent = clockText(designT); return; }
  if (scrubPending == null && document.activeElement !== $('scrub')) $('scrub').value = Math.round(Math.min(1, Math.max(0, (store.sim.t - store.sim.t0) / (store.sim.t1 - store.sim.t0))) * 1000);
}

// ---------------------------------------------------------------- commit changes
export function commit(kind, opt) {
  opt = opt || {}; pruneSel();
  store.ana = S.analyze(store.scn); saveLocal(); computeFlightColors(); showCtx();
  const t = store.sim ? store.sim.t : 0;
  buildStatic();
  resetSim(store.mode === 'sim' ? t : 0);
  renderLayout(); if (kind !== 'layout' && kind !== 'ops') { renderFlights(false); }
  legend(); syncLvSel(); buildSelection(); buildLinks();
}
export function setSel(s, add?) {
  if (add && s) { if (isSelected(s)) { store.multi = selList().filter(x => !(x.type === s.type && x.id === s.id)); store.sel = store.multi[store.multi.length - 1] || null; } else { store.multi = selList().concat([s]); store.sel = s; } }
  else { store.sel = s; store.multi = s ? [s] : []; }
  buildSelection(); buildLinks(); applyLevelVis(); renderSelCard(); renderOutline(); markOpsRow();
  if (store.sel) showTab(store.mode === 'design' ? 'insp' : 'unit');
}
export function deleteSel() {
  const list = selList(); if (!list.length) return; pushUndo();
  for (const sel of list) {
    const c = coll(sel.type); const i = c.findIndex(o => o.id === sel.id); if (i < 0) continue;
    c.splice(i, 1);
    if (sel.type === 'counter' || sel.type === 'kiosk' || sel.type === 'station') for (const q of store.scn.queues) q.targets = q.targets.filter(t => t !== sel.id);
    if (sel.type === 'station') store.scn.flights.forEach(f => { if (f.gate === sel.id) f.gate = ''; });
  }
  store.sel = null; store.multi = []; commit('layout', { noUndo: true }); toast((list.length > 1 ? list.length + ' items deleted' : 'Deleted') + ' · Ctrl+Z to undo');
}
export function rotateObj(o, deg) {
  if (store.sel && POLY[store.sel.type] && o.curve && o.curve.type === 'oval') o.curve.rot = (((o.curve.rot || 0) + deg) % 360 + 360) % 360;
  if (store.sel && POLY[store.sel.type]) { const c = o.points.reduce((a, p) => [a[0] + p[0] / o.points.length, a[1] + p[1] / o.points.length], [0, 0]), a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a); o.points = o.points.map(p => [+(c[0] + (p[0] - c[0]) * cs - (p[1] - c[1]) * sn).toFixed(2), +(c[1] + (p[0] - c[0]) * sn + (p[1] - c[1]) * cs).toFixed(2)]); return; }
  o.rot = (((o.rot || 0) + deg) % 360 + 360) % 360;
}
export function duplicateSel() {
  if (store.multi.length > 1) { // copies of everything selected, one metre down and right
    pushUndo(); const made = [];
    for (const s of store.multi) { const o = findObj(s.type, s.id); if (!o) continue; const c = coll(s.type), n = clone(o); n.id = newId(POLY[s.type] ? { wall: 'W', path: 'P', dim: 'D' }[s.type] : { counter: 'C', kiosk: 'K', queue: 'Q', entrance: 'E', exit: 'X', object: 'O', station: 'S', zone: 'Z', venue: 'V', connector: 'T' }[s.type], c); if (POLY[s.type]) n.points = n.points.map(p => [p[0] + 1, p[1] + 1]); else { n.x = +(n.x + 1).toFixed(2); n.z = +(n.z + 1).toFixed(2); if (n.name) n.name += ' copy'; } c.push(n); made.push({ type: s.type, id: n.id }); }
    store.multi = made; store.sel = made[made.length - 1] || null; commit('layout', { noUndo: true }); toast(made.length + ' items duplicated'); return;
  }
  if (!store.sel) return; const o = findObj(store.sel.type, store.sel.id); if (!o) return; pushUndo();
  if (POLY[store.sel.type]) { const c0 = coll(store.sel.type), n = clone(o); n.id = newId({ wall: 'W', path: 'P', dim: 'D' }[store.sel.type], c0); n.points = n.points.map(p => [p[0] + 1, p[1] + 1]); c0.push(n); store.sel = { type: store.sel.type, id: n.id }; store.multi = [store.sel]; commit('layout', { noUndo: true }); return; }
  const c = coll(store.sel.type), prefix = { counter: 'C', kiosk: 'K', queue: 'Q', entrance: 'E', exit: 'X', object: 'O', station: 'S', zone: 'Z', venue: 'V', connector: 'T' }[store.sel.type];
  const n = clone(o); n.id = newId(prefix, c); if (store.sel.type === 'counter') n.name = String(store.scn.counters.length + 1); else n.name = (o.name || '') + ' copy';
  const r = objRect(store.sel.type, o), off = store.sel.type === 'queue' ? (r.x1 - r.x0) + 1.5 : (r.x1 - r.x0) + 0.4; const p = S.tf(o, off, 0); n.x = +p[0].toFixed(2); n.z = +p[1].toFixed(2);
  c.push(n); store.sel = { type: store.sel.type, id: n.id }; store.multi = [store.sel]; commit('layout', { noUndo: true });
}

// ---------------------------------------------------------------- side panels
const PANES = { add: 'left', outline: 'left', building: 'left', flights: 'left', pax: 'left', ops: 'left', insp: 'right', unit: 'right', results: 'right', opt: 'right' };
/** Show a panel tab. open = false switches the tab without opening the right-hand panel over the plan on small screens. */
export function showTab(t, open = true) {
  if (t === 'layout') t = store.mode === 'design' ? 'add' : 'unit';
  if (!PANES[t]) return;
  const side = $(PANES[t]);
  side.querySelectorAll('.tabs button[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  for (const n in PANES) if (PANES[n] === PANES[t]) { const pane = $('p-' + (n === 'unit' ? 'insp' : n)); if (pane) pane.hidden = true; }
  $('p-' + (t === 'unit' ? 'insp' : t)).hidden = false;
  if (PANES[t] === 'right' && open) document.body.classList.add('right-on');
  if (t === 'results') renderResults(true);
  if (t === 'flights') renderFlights(true);
  if (t === 'opt') renderOpt();
  if (t === 'ops') renderOps();
  if (t === 'outline') renderOutline();
}
document.querySelectorAll<HTMLElement>('.tabs button[data-tab]').forEach(b => b.onclick = () => showTab(b.dataset.tab));

export const QTEMPLATES = { s4: { name: 'Serpentine 4 × 8 m', lanes: 4, L: 8, w: 1.2 }, s6: { name: 'Serpentine 6 × 10 m', lanes: 6, L: 10, w: 1.2 }, s3: { name: 'Serpentine 3 × 6 m', lanes: 3, L: 6, w: 1.2 }, wide: { name: 'Wide lanes (pairs) 4 × 9 m', lanes: 4, L: 9, w: 1.6 }, single: { name: 'Single lane 10 m', lanes: 1, L: 10, w: 1.2 } };

$('selCard').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('[data-wact]'); if (!b || !store.sel || store.sel.type !== 'wall') return; const o = findObj('wall', store.sel.id); if (!o) return;
  if (b.dataset.wact === 'straighten') { pushUndo(); delete o.curve; commit('layout', { noUndo: true }); toast('Now an ordinary wall: drag any corner to reshape it'); }
});
for (const id of ['p-add', 'p-outline', 'p-building', 'p-insp']) { $(id).addEventListener('change', onLayoutChange); $(id).addEventListener('click', onLayoutClick); }
// per-flight settings: blank = inherited from the airline (shown greyed as placeholder)
store.openFlight = ''; store.openArr = '';
$('p-flights').addEventListener('change', (ev: any) => {
  const t = ev.target;
  if (t.dataset.ova2) { const [i, k] = t.dataset.ova2.split('.'), f = store.scn.arrivals[+i]; pushUndo(); f.over = f.over || {}; if (t.value === '') delete f.over[k]; else f.over[k] = convert(t.value, t.dataset.t); commit('data', { noUndo: true }); return; }
  if (t.dataset.ov) { const [i, k] = t.dataset.ov.split('.'), f = store.scn.flights[+i]; pushUndo(); f.over = f.over || {}; if (t.value === '') delete f.over[k]; else f.over[k] = convert(t.value, t.dataset.t); commit('data', { noUndo: true }); return; }
  if (!t.dataset.k) return; pushUndo();
  if (/^airlines\.\d+\.code$/.test(t.dataset.k)) { const i = +t.dataset.k.split('.')[1], old = store.scn.airlines[i].code, nw = t.value.trim().toUpperCase() || old; renameAirline(old, nw); }
  else setPath(store.scn, t.dataset.k, t.dataset.t === 'chk' ? t.checked : convert(t.value, t.dataset.t));
  commit('data', { noUndo: true });
});
$('p-flights').addEventListener('click', (ev: any) => {
  const t = ev.target.closest('button'); if (!t) return;
  if (t.dataset.ovf != null) { store.openFlight = store.openFlight === t.dataset.ovf ? '' : t.dataset.ovf; renderFlights(false); const c = $('ovCard'); if (c) c.scrollIntoView({ block: 'nearest' }); return; }
  if (t.dataset.ova != null) { store.openArr = store.openArr === t.dataset.ova ? '' : t.dataset.ova; renderFlights(false); const c = $('ovCardA'); if (c) c.scrollIntoView({ block: 'nearest' }); return; }
  if (t.dataset.ovaclear != null) { pushUndo(); const f = store.scn.arrivals[+t.dataset.ovaclear]; f.over = {}; f.door = ''; f.carousel = ''; commit('data', { noUndo: true }); return; }
  if (t.dataset.ovclear != null) { pushUndo(); store.scn.flights[+t.dataset.ovclear].over = {}; commit('data', { noUndo: true }); return; }
  if (t.dataset.dela != null) { if (store.scn.airlines.length <= 1) return toast('Keep at least one airline'); pushUndo(); const code = store.scn.airlines[+t.dataset.dela].code; store.scn.airlines.splice(+t.dataset.dela, 1); store.scn.flights = store.scn.flights.filter(f => f.airline !== code); commit('data', { noUndo: true }); }
  else if (t.dataset.delf != null) { pushUndo(); store.scn.flights.splice(+t.dataset.delf, 1); commit('data', { noUndo: true }); }
  else if (t.dataset.delr != null) { pushUndo(); store.scn.arrivals.splice(+t.dataset.delr, 1); commit('data', { noUndo: true }); }
  else if (t.id === 'addR') { pushUndo(); const last = store.scn.arrivals[store.scn.arrivals.length - 1]; store.scn.arrivals.push({ id: 'ARR' + (store.scn.arrivals.length + 1), airline: last ? last.airline : store.scn.airlines[0].code, sta: last ? last.sta : '10:00', acType: last ? last.acType || 'A320' : 'A320', pax: '', from: '', schengen: true, door: '', carousel: '', over: {} }); commit('data', { noUndo: true }); }
  else if (t.id === 'addA') { pushUndo(); let code = 'E'; while (store.scn.airlines.some(a => a.code === code)) code = String.fromCharCode(code.charCodeAt(0) + 1); store.scn.airlines.push(Object.assign({}, S.AIRLINE_DEFAULTS, { code, name: 'Airline ' + code, color: PAL[store.scn.airlines.length % PAL.length] })); commit('data', { noUndo: true }); }
  else if (t.id === 'addF') { pushUndo(); const last = store.scn.flights[store.scn.flights.length - 1]; store.scn.flights.push({ id: 'NEW' + (store.scn.flights.length + 1), airline: last ? last.airline : store.scn.airlines[0].code, std: last ? last.std : '10:00', acType: last ? last.acType || 'A320' : 'A320', pax: '', gate: '', schengen: true, over: {} }); commit('data', { noUndo: true }); }
  else if (t.id === 'sortF') { pushUndo(); store.scn.flights.sort((a, b) => S.hm(a.std) - S.hm(b.std)); commit('data', { noUndo: true }); }
  else if (t.id === 'impF') pickFile('.csv,text/csv', importCsv, 'text');
  else if (t.id === 'expF') exportCsv();
});
$('p-pax').addEventListener('change', (ev: any) => { const t = ev.target; if (t.dataset.mk) { const [id, key] = t.dataset.mk.split('.'); pushUndo(); setModuleValue(id, key, convert(t.value, t.dataset.t)); commit('data', { noUndo: true }); renderResults(true); return; } if (!t.dataset.k) return; pushUndo(); setPath(store.scn, t.dataset.k, convert(t.value, t.dataset.t)); if (t.dataset.k === 'params.dt') store.scn.params.dt = Math.min(1, Math.max(0.05, store.scn.params.dt)); commit('data', { noUndo: true }); renderPax(); });
document.addEventListener('click', (e: any) => {
  const b = e.target.closest('[data-goto]'); if (b) { const [type, id] = b.dataset.goto.split(':'); $('hModal').classList.remove('on'); const o = findObj(type, id); if (o) { store.activeLv = lvOfO(o); syncLvSel(); setView('plan'); setSel({ type, id }); centreOn({ type, id }); renderLayout(); } return; }
  if (e.target.id === 'allProbs' && store.sim) showProblems(store.sim.results());
});
store.lastCsvZip = null;
store.lastReps = null; store.tickFn = null; tickCh.port1.onmessage = () => { const f = store.tickFn; store.tickFn = null; if (f) f(); };
$('p-opt').addEventListener('change', (ev: any) => {
  const t = ev.target;
  if (t.dataset.o) { const [i, k] = t.dataset.o.split('.'); opt.knobs[+i][k] = t.type === 'checkbox' ? t.checked : (k === 'lanes' ? t.value : +t.value); $('optCount').textContent = variants().length + ' variants'; }
  if (t.dataset.w) { opt.weights[t.dataset.w] = +t.value || 0; opt.results.forEach(r => r.score = score(r.res)); renderOptResults(); }
});
$('p-opt').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('button[data-apply]'); if (!b) return;
  const r = opt.results.find(x => x.i === +b.dataset.apply); if (!r) return; pushUndo();
  store.scn = S.normalize(applyOps(store.scn, r.ops)); commit('layout', { noUndo: true }); toast('Variant applied to the layout · Ctrl+Z to undo');
});

// ---------------------------------------------------------------- files
store.downloads = null;
(async () => { try { if ((window as any).claude && (window as any).claude.use) store.downloads = await (window as any).claude.use('downloads'); } catch (e) { store.downloads = null; } })();
$('mClose').onclick = () => $('modal').classList.remove('on');
$('mCopy').onclick = async () => { try { await navigator.clipboard.writeText($('mText').value); toast('Copied'); } catch (e) { $('mText').select(); toast('Select all and copy with Ctrl+C'); } };
$('bFile').onclick = e => { e.stopPropagation(); $('editMenu').classList.remove('open'); menu.classList.toggle('open'); };
document.addEventListener('click', () => menu.classList.remove('open'));
menu.querySelector('div').addEventListener('click', (e: any) => {
  const a = e.target.dataset.act; if (!a) return; menu.classList.remove('open');
  if (a === 'new') { pushUndo(); store.fileName = ''; store.scn = S.normalize(S.defaultScenario()); store.sel = null; store.multi = []; commit('layout', { noUndo: true }); fitPlan(); renderPax(); if (!startShown()) addRecent({ sample: true }); toast('Mock layout loaded · Ctrl+Z to undo'); }
  if (a === 'openScn') openProject(() => addRecent());
  if (a === 'newTest') { pushUndo(); store.fileName = ''; store.scn = S.normalize(S.testTerminal()); store.sel = null; store.multi = []; store.activeLv = store.scn.levels[0].id; syncLvSel(); commit('layout', { noUndo: true }); fitPlan(); renderPax(); renderPalette(); addRecent(); toast('Test terminal loaded · Ctrl+Z to undo'); }
  if (a === 'saveScn') store.fileName = slug(store.scn.name) + '.json';
  if (a === 'saveScn') offerFile(slug(store.scn.name) + '.json', JSON.stringify(Object.assign({}, store.scn, { appVersion: APP_VERSION }), null, 2), 'Scenario');
  if (a === 'impQ') pickFile('.json,application/json', importQueues, 'text');
  if (a === 'expQ') offerFile('queue-definitions.json', JSON.stringify({ schema: 'checkin-sim-queues/1', hall: store.scn.hall, queues: store.scn.queues }, null, 2), 'Queue definitions');
  if (a === 'impCsv') pickFile('.csv,text/csv', importCsv, 'text');
  if (a === 'expCsv') exportCsv();
  if (a === 'report') exportReport();
  if (a === 'impUnd') pickFile('.json,application/json', importUnderlay, 'text');
  if (a === 'drawing') openDrawing();
  if (a === 'impPar') pickFile('.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (buf, name) => importParams(buf, name).catch(e => toast('Could not read ' + name + ': ' + e.message, 6000)), 'buffer');
  if (a === 'html') { if (store.mode !== 'sim') setMode('sim'); showTab('results'); htmlReport(store.baseline); }
  if (a === 'summary') copySummary();
});
// ---- HTML report, with an optional baseline to compare against
store.baseline = null;
store.lastReportHtml = '';
store.recorded = null;
$('drClose').onclick = () => $('drawModal').classList.remove('open', 'on');
$('drawModal').addEventListener('change', (e: any) => { if (e.target.id === 'drTitle') e.target.dataset.touched = '1'; drPreview(); });
$('drawModal').addEventListener('input', (e: any) => { if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { clearTimeout((drPreview as any).t); (drPreview as any).t = setTimeout(drPreview, 300); } });
$('drDatumArea').onclick = () => { const a = drBuild().area; $('drDx').value = a.x0.toFixed(2); $('drDy').value = a.z1.toFixed(2); drPreview(); };
$('drDatumSel').onclick = () => { if (!store.sel) return toast('Select something on the plan first'); const o = findObj(store.sel.type, store.sel.id); const p = o.points ? o.points[0] : [o.x, o.z]; $('drDx').value = (+p[0]).toFixed(2); $('drDy').value = (+p[1]).toFixed(2); drPreview(); };
$('drHtml').onclick = () => { const c = drBuild(); saveFile(drName('html'), DRW.drawingHTML(c.G, c.area, c.opts), 'text/html'); toast('Open the file and print it at 100 % (actual size), or save it as PDF', 5000); };
$('drSvg').onclick = () => { const c = drBuild(); saveFile(drName('svg'), DRW.drawingSVG(c.G, c.area, c.opts, c.Lw).svg, 'image/svg+xml'); };
$('drDxf').onclick = () => { const c = drBuild(); saveFile(drName('zip'), DRW.zipFiles([{ name: drName('dxf'), data: DRW.drawingDXF(c.G, c.area, c.opts) }, { name: 'layers.txt', data: DRW.dxfLayerNotes(c.Lw.scale) }, { name: drName('csv').replace(/\.csv$/, '-posts.csv'), data: DRW.postsCSV(c.G, c.area, c.opts.datum) }]), 'application/zip'); };
$('drCsv').onclick = () => { const c = drBuild(); saveFile(drName('csv'), DRW.postsCSV(c.G, c.area, c.opts.datum), 'text/csv'); };

// ---------------------------------------------------------------- parameters back from the experts' spreadsheet
// SheetJS 0.20.3 is served with the app (assets/vendor), in the browser and the desktop app alike: the copy on npm
// (0.18.5) has known flaws when reading a crafted spreadsheet, and the fixed versions are published only by SheetJS.
export const XLSX_URL = './assets/vendor/xlsx.full.min.js';
export function loadXLSX(): Promise<any> {
  const w = window as any; if (w.XLSX && w.XLSX.read) return Promise.resolve(w.XLSX);
  return new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = XLSX_URL;
    s.onload = () => w.XLSX && w.XLSX.read ? ok(w.XLSX) : no(new Error('the spreadsheet reader did not start'));
    s.onerror = () => no(new Error('the spreadsheet reader could not be loaded')); document.head.appendChild(s);
  });
}

// ---------------------------------------------------------------- workspaces: Design and Simulate
let heatSaved = 'off';
export function setMode(m) {
  if (m === store.mode) return; store.mode = m;
  document.body.classList.toggle('m-design', m === 'design'); document.body.classList.toggle('m-sim', m === 'sim');
  $('mDesign').setAttribute('aria-pressed', String(m === 'design')); $('mSim').setAttribute('aria-pressed', String(m === 'sim'));
  document.querySelectorAll<HTMLElement>('.tabs button[data-m]').forEach(b => { b.hidden = b.dataset.m !== m; });
  if (m === 'design') {
    store.playing = false; updatePlayBtn(); if (follow || followPick) stopFollow();
    heatSaved = store.heatMode; if (store.heatMode !== 'off') { store.heatMode = 'off'; buildHeatPlane(); buildLiveHeat(); }
    showTab('add'); showTab('insp', !!store.sel);
  } else {
    if (store.drawMode) cancelDraw(); store.measure = null; marquee = null; setTool('select');
    if (store.multi.length > 1) { store.multi = store.sel ? [store.sel] : []; buildSelection(); }
    if (heatSaved !== 'off') { store.heatMode = heatSaved; $('heat').value = store.heatMode; buildHeatPlane(); buildLiveHeat(); }
    const keep = designT; designT = 0; resetSim(keep); showTab('flights'); showTab(store.sel ? 'unit' : 'results', !!store.sel);
  }
  renderSelCard(); buildLinks(); setTimeout(() => { resize(); if (store.view === 'plan') fitPlan(); }, 0);
  try { localStorage.setItem('checkin-sim-mode', m); } catch (e) { }
  recentMode(m); showCtx();
}
// one main action per workspace, last in the top bar (docs/specs/ux-modules.md, rule 5)
function checkLayout() {
  store.ana = S.analyze(store.scn); renderLayout(); showTab('insp', true);
  const w = store.ana.warnings, fix = w.filter(x => x.level === 'error').length, chk = w.length - fix;
  toast(!w.length ? 'Layout checked: no problems found' : 'Layout checked: ' + [fix ? fix + ' to fix' : '', chk ? chk + ' to check' : ''].filter(Boolean).join(', ') + ' · see the list on the right', 4000);
}
$('bCheck').onclick = checkLayout;
$('bRunDay').onclick = () => { showTab('results', true); runDayFast(); };
// what is being looked at, in plain words
function showCtx() {
  const sc = store.scn, d = sc.flights.length, a = (sc.arrivals || []).length, days = sc.params.days | 0;
  $('ctx').textContent = [sc.name || 'Untitled project', days > 1 ? days + ' days' : 'one day', d + ' departures' + (a ? ', ' + a + ' arrivals' : '')].join(' · ');
  $('ctx').title = $('ctx').textContent;
}
// open an airport file (.json): the start screen and File → Open use the same path
/** The clock shows HH:MM, like a departures board (design system, Clock); a multi-day run keeps its day prefix. */
function clockText(t) { return S.fmtT(t).replace(/:\d\d$/, ''); }
function openProject(done?: () => void) {
  pickFile('.json,application/json', (txt, name) => { const j = JSON.parse(txt); loadScenario(!j.counters && j.scenario ? j.scenario : j); store.fileName = name || ''; if (done) done(); }, 'text');
}
$('mDesign').onclick = () => setMode('design');
$('mSim').onclick = () => setMode('sim');
// About: product, release and build
$('ver').textContent = shortVersion(); $('ver').title = 'About ' + PRODUCT + ' · ' + versionLabel();
$('ver').onclick = () => showAbout();
function showAbout() {
  showHtml('About ' + PRODUCT, `<div class="aboutlogo">${LOGO}</div><p><b>${PRODUCT}</b>: passenger flow simulator for small and regional airports.</p>
    <table><tbody><tr><th>Release</th><td>${esc(APP_RELEASE || 'not released yet')}</td></tr><tr><th>Build</th><td>${esc(APP_VERSION)}</td></tr><tr><th>Engine</th><td>${esc(S.VERSION)}</td></tr><tr><th>Runs as</th><td>${DESKTOP ? 'desktop app' : 'web page'}</td></tr></tbody></table>
    <p class="note">Free software under the GNU Affero General Public License, version 3 (AGPL-3.0): you may use, study, change and share it; a changed version you offer to others, also over a network, must come with its source code. No warranty. The licence text is in LICENSE.txt and the parts by others are listed in THIRD_PARTY_NOTICES.md, both next to the app.</p>
    <p class="note">Developed by the PaxTwin team with AI assistance (Claude, by Anthropic). Results are plausible, not yet checked against a measured day.</p>`);
}
$('bRight').onclick = () => document.body.classList.toggle('right-on');
// small screens: the right-hand panel lies over the plan; its × and Esc close it
document.querySelectorAll<HTMLElement>('.side.right .closeRight').forEach(b => b.onclick = () => document.body.classList.remove('right-on'));
$('legToggle').onclick = () => { const l = document.querySelector<HTMLElement>('.lay'); l.classList.toggle('noleg'); try { localStorage.setItem('checkin-sim-key', l.classList.contains('noleg') ? 'off' : 'on'); } catch (e) { } };
try { if (localStorage.getItem('checkin-sim-key') === 'off') document.querySelector<HTMLElement>('.lay').classList.add('noleg'); } catch (e) { }
export function renderSimPanels() { if (store.mode !== 'sim') return; if (!$('p-ops').hidden) renderOps(); if (!$('p-flights').hidden) renderFlights(false); }
export function centreOn(s) {
  const o = findObj(s.type, s.id); if (!o) return; let c;
  if (POLY[s.type]) c = o.points.reduce((a, p) => [a[0] + p[0] / o.points.length, a[1] + p[1] / o.points.length], [0, 0]);
  else c = [o.x, o.z];
  if (store.view === 'plan') { plan.cx = c[0]; plan.cz = c[1]; updatePlanCam(); sizeLabels(); } else if (store.view === 'orbit') { orbit.tx = c[0]; orbit.tz = c[1]; }
}

// ---- palette: drag a tile onto the plan, or click it
store.palDrag = null;
$('p-add').addEventListener('pointerdown', (ev: any) => {
  const t = ev.target.closest('.tile'); if (!t || store.mode !== 'design') return; const it = palItem(+t.dataset.pal); if (!it) return;
  ev.preventDefault(); store.palDrag = { it, x: ev.clientX, y: ev.clientY, moved: false, ghost: null, id: ev.pointerId };
});
document.addEventListener('pointermove', (ev: any) => {
  if (!store.palDrag) return;
  if (!store.palDrag.moved && Math.hypot(ev.clientX - store.palDrag.x, ev.clientY - store.palDrag.y) > 6 && !store.palDrag.it.tool && !store.palDrag.it.act) { store.palDrag.moved = true; const g = document.createElement('div'); g.className = 'ghost'; g.textContent = store.palDrag.it.name + (store.palDrag.it.size ? ' · ' + store.palDrag.it.size : ''); document.body.appendChild(g); store.palDrag.ghost = g; }
  if (store.palDrag.ghost) { store.palDrag.ghost.style.left = ev.clientX + 'px'; store.palDrag.ghost.style.top = ev.clientY + 'px'; const r = canvas.getBoundingClientRect(), over = ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom; store.palDrag.ghost.style.opacity = over ? 1 : 0.6; if (over) cursorW = screenToWorld(ev); }
});
document.addEventListener('pointerup', (ev: any) => {
  if (!store.palDrag) return; const d = store.palDrag; store.palDrag = null; if (d.ghost) d.ghost.remove();
  const it = d.it;
  if (it.act === 'templates') { showTemplates(); return; }
  if (it.tool) { startDraw(it.tool, it.shape); return; }
  let at = null;
  if (d.moved) { const r = canvas.getBoundingClientRect(); if (!(ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom)) return; const w = screenToWorld(ev); if (!w) return; at = store.snap ? [Math.round(w[0] / store.snap) * store.snap, Math.round(w[1] / store.snap) * store.snap] : w; }
  addObject(it.add, { tpl: it.tpl, flow: it.flow, at });
  // a template service unit gets a short queue in front of it, already linked
  if (it.add === 'station' && it.tpl && it.tpl.startsWith('tpl:') && store.sel && store.sel.type === 'station') {
    const o = findObj('station', store.sel.id), q: any = { id: newId('Q', store.scn.queues), name: 'Queue ' + (store.scn.queues.length + 1), kind: it.tpl, level: o.level, x: 0, z: 0, rot: o.rot || 0, L: 6, lanes: 3, w: 1.2, flip: false, airlines: ['*'], targets: [o.id] };
    const c = S.tf(o, 0, o.d / 2 + 2 + q.L / 2); q.x = +c[0].toFixed(1); q.z = +c[1].toFixed(1); if (it.flow) q.flow = it.flow;
    store.scn.queues.push(q); commit('layout', { noUndo: true }); toast('Placed with a short queue in front, linked to it: move or reshape the queue as needed', 4500);
  }
});
store.lastSnap = 0.1;
$('tools').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('button[data-tool]'); if (!b) return; const k = b.dataset.tool;
  if (k === 'snap') { if (store.snap) { store.lastSnap = store.snap; store.snap = 0; } else store.snap = store.lastSnap || 0.1; $('snapSel').value = String(store.snap); setToolUI(store.tool); return; }
  if (k === 'grid') { store.showGrid = !store.showGrid; setToolUI(store.tool); return; }
  if (k === 'labels') { openLabelMenu(b); return; }
  if (k === 'layers') { openLayerMenu(b); return; }
  if (k === 'fit') { if (store.view !== 'plan') setView('plan'); fitPlan(); return; }
  if (k === 'zoomin' || k === 'zoomout') { const f = k === 'zoomin' ? 1.4 : 1 / 1.4; if (store.view === 'plan') zoomPlan(f); else if (store.view === 'orbit') orbit.dist = Math.min(400, Math.max(5, orbit.dist / f)); return; }
  setTool(k);
});
$('snapSel').onchange = e => { store.snap = +e.target.value; if (store.snap) store.lastSnap = store.snap; setToolUI(store.tool); };
$('units').onchange = e => { units = e.target.value; try { localStorage.setItem('checkin-sim-units', units); } catch (er) { } };
try { const u = localStorage.getItem('checkin-sim-units'); if (u === 'ft') { units = 'ft'; $('units').value = 'ft'; } } catch (e) { }

// ---- overlay: grid, rulers, scale bar, dimensions, measuring, box select
const ovl = $('ovl'), og = ovl.getContext('2d');
const UF = () => units === 'ft' ? 0.3048 : 1;
export function fmtLen(m) { const v = m / UF(); return (Math.abs(v) < 10 ? v.toFixed(2) : Math.abs(v) < 100 ? v.toFixed(1) : Math.round(v)) + ' ' + units; }
function w2s(x, z, W, H) { return [W / 2 + (x - plan.cx) * plan.zoom, H / 2 + (z - plan.cz) * plan.zoom]; }
function planRight() { // right edge of the plan that the side panel does not cover, in overlay pixels
  const o = ovl.getBoundingClientRect(), r = document.getElementById('right')?.getBoundingClientRect();
  return r && r.width && r.left > o.left ? Math.min(o.width, r.left - o.left) : o.width;
}
function pill(x, y, text, bg, fg?) {
  og.font = '600 11px Manrope, system-ui, sans-serif'; const w = og.measureText(text).width + 10;
  x = Math.max(w / 2 + 4, Math.min(planRight() - w / 2 - 4, x)); // keep it on the visible plan, clear of the right panel
  og.fillStyle = bg || '#101418'; og.beginPath(); og.roundRect(x - w / 2, y - 9, w, 18, 5); og.fill(); og.fillStyle = fg || '#fff'; og.textAlign = 'center'; og.textBaseline = 'middle'; og.fillText(text, x, y + 0.5);
}
function dimLine(a, b, off, text) { // dimension line between two screen points, offset to one side
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 24) return; const nx = -dy / l * off, ny = dx / l * off;
  const A = [a[0] + nx, a[1] + ny], B = [b[0] + nx, b[1] + ny];
  og.strokeStyle = '#b08900'; og.lineWidth = 1; og.beginPath(); og.moveTo(a[0], a[1]); og.lineTo(A[0] + nx * 0.25, A[1] + ny * 0.25); og.moveTo(b[0], b[1]); og.lineTo(B[0] + nx * 0.25, B[1] + ny * 0.25); og.moveTo(A[0], A[1]); og.lineTo(B[0], B[1]); og.stroke();
  for (const [P, s] of <any[]>[[A, 1], [B, -1]]) { og.beginPath(); og.moveTo(P[0], P[1]); og.lineTo(P[0] + s * dx / l * 7 + nx / off * 3, P[1] + s * dy / l * 7 + ny / off * 3); og.lineTo(P[0] + s * dx / l * 7 - nx / off * 3, P[1] + s * dy / l * 7 - ny / off * 3); og.closePath(); og.fillStyle = '#b08900'; og.fill(); }
  pill((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, text, '#b08900');
}
// corners of desks and units, belt posts, wall and path points: what a dimension or a measurement should hook onto
function featureSnap(w, skip?) {
  if (!w) return null; const tol = 10 / plan.zoom; let best = null, bd = tol;
  const test = p => { const d = Math.hypot(p[0] - w[0], p[1] - w[1]); if (d < bd) { bd = d; best = [+(+p[0]).toFixed(3), +(+p[1]).toFixed(3)]; } };
  for (const t of ['counter', 'kiosk', 'station', 'venue', 'object', 'zone', 'queue', 'connector']) for (const o of coll(t)) { if (t === 'connector' ? (o.from !== store.activeLv && o.to !== store.activeLv) : lvOfO(o) !== store.activeLv) continue; if (t === 'queue' && S.isCustomQ(o)) continue; S.rectCorners(o, objRect(t, o)).forEach(test); }
  for (const q of store.scn.queues) if (q !== skip && lvOfO(q) === store.activeLv && store.ana.geo[q.id]) store.ana.geo[q.id].posts.forEach(test);
  for (const c of [store.scn.walls, store.scn.paths, store.scn.dims]) for (const o of c) if (o !== skip && lvOfO(o) === store.activeLv) o.points.forEach(test);
  return best;
}
function drawOverlay() {
  const r = ovl.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1), W = r.width, H = r.height;
  if (ovl.width !== Math.round(W * dpr) || ovl.height !== Math.round(H * dpr)) { ovl.width = Math.round(W * dpr); ovl.height = Math.round(H * dpr); }
  og.setTransform(dpr, 0, 0, dpr, 0, 0); og.clearRect(0, 0, W, H);
  document.body.classList.toggle('v-plan', store.view === 'plan');
  if (store.view !== 'plan') return;
  const z = plan.zoom, uf = UF();
  // scale bar and cursor position (both workspaces)
  const nice = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500]; let L = nice[nice.length - 1]; for (const n of nice) if (n * uf * z >= 60) { L = n; break; }
  const sb = $('sbar'); sb.firstChild.style.width = Math.round(L * uf * z) + 'px'; sb.lastChild.textContent = L + ' ' + units;
  $('cxz').textContent = cursorW ? `x ${fmtLen(cursorW[0])} · z ${fmtLen(cursorW[1])}` : '';
  // north arrow, top right of the plan, turned by the angle set in Design (Hall)
  { const nd = +(store.scn.hall.north || 0) || 0, cx = W - 30, cy = 34; og.save(); og.translate(cx, cy);
    og.fillStyle = 'rgba(255,255,255,.85)'; og.strokeStyle = '#101418'; og.lineWidth = 1; og.beginPath(); og.arc(0, 0, 15, 0, Math.PI * 2); og.fill(); og.stroke();
    og.rotate(nd * Math.PI / 180); og.fillStyle = '#101418'; og.beginPath(); og.moveTo(0, -12); og.lineTo(5, 7); og.lineTo(0, 3); og.lineTo(-5, 7); og.closePath(); og.fill(); og.restore();
    og.font = '600 11px Manrope, system-ui, sans-serif'; og.fillStyle = '#101418'; og.textAlign = 'center'; og.textBaseline = 'top'; og.fillText(nd ? `N ${Math.round(nd)}°` : 'N', cx, cy + 18); }
  if (store.mode !== 'design') return;
  const lv = store.scn.levels.find(l => l.id === store.activeLv), B = (lv && lv.bounds) || { x0: 0, z0: 0, x1: store.scn.hall.w, z1: store.scn.hall.d };
  const ladder = [[0.1, 1], [0.5, 2.5], [1, 5], [5, 25], [10, 50], [50, 250]]; let st = ladder[ladder.length - 1]; for (const s of ladder) if (s[0] * uf * z >= 7) { st = s; break; }
  const mi = st[0] * uf, ma = st[1] * uf;
  if (store.showGrid) {
    const a = w2s(B.x0, B.z0, W, H), b = w2s(B.x1, B.z1, W, H);
    og.save(); og.beginPath(); og.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); og.clip();
    for (const [step, alpha] of [[mi, 0.07], [ma, 0.17]]) {
      og.strokeStyle = `rgba(16,20,24,${alpha})`; og.lineWidth = 1; og.beginPath();
      for (let x = Math.ceil(B.x0 / step) * step; x <= B.x1 + 1e-6; x += step) { const sx = Math.round(w2s(x, 0, W, H)[0]) + 0.5; og.moveTo(sx, a[1]); og.lineTo(sx, b[1]); }
      for (let zz = Math.ceil(B.z0 / step) * step; zz <= B.z1 + 1e-6; zz += step) { const sy = Math.round(w2s(0, zz, W, H)[1]) + 0.5; og.moveTo(a[0], sy); og.lineTo(b[0], sy); }
      og.stroke();
    }
    og.restore();
  }
  // drawing aids: guide lines, the length of every piece drawn so far, and the piece under the pointer with what it snapped to
  const ast = store.drawMode ? store.drawMode.ast : drag && drag.ast;
  if (store.drawMode && !store.drawMode.shape) { const P = store.drawMode.points; for (let k = 1; k < P.length; k++) dimLine(w2s(P[k - 1][0], P[k - 1][1], W, H), w2s(P[k][0], P[k][1], W, H), 16, fmtLen(segLen(P[k - 1], P[k]))); }
  if (ast) {
    og.save(); og.setLineDash([5, 4]); og.lineWidth = 1.2;
    for (const g of ast.guides) { if (!g.a || !g.b) continue; const a = w2s(g.a[0], g.a[1], W, H), b = w2s(g.b[0], g.b[1], W, H); og.strokeStyle = g.kind === 'dir' ? 'rgba(31,111,178,.6)' : '#c2410c'; og.beginPath(); og.moveTo(a[0], a[1]); og.lineTo(b[0], b[1]); og.stroke(); }
    og.restore();
    const P = store.drawMode ? store.drawMode.points : ast.P, vi = store.drawMode ? P.length : ast.vi, prev = P[vi - 1] || (!store.drawMode && P[vi + 1]), next = !store.drawMode && vi > 0 && P[vi + 1];
    const sp = w2s(ast.p[0], ast.p[1], W, H); og.strokeStyle = '#c2410c'; og.lineWidth = 1.5; og.beginPath(); og.arc(sp[0], sp[1], 4, 0, Math.PI * 2); og.stroke();
    if (next) dimLine(sp, w2s(next[0], next[1], W, H), 16, fmtLen(segLen(ast.p, next)));
    if (prev && segLen(prev, ast.p) > 0.05) {
      const pp = store.drawMode ? P[vi - 2] : (P[vi - 1] ? P[vi - 2] : P[vi + 2]);
      let ang;
      if (pp) { const u = [prev[0] - pp[0], prev[1] - pp[1]], v = [ast.p[0] - prev[0], ast.p[1] - prev[1]]; ang = Math.round(Math.acos(Math.max(-1, Math.min(1, -(u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1)))) * 180 / Math.PI) + '° corner'; }
      else ang = ((Math.round(Math.atan2(-(ast.p[1] - prev[1]), ast.p[0] - prev[0]) * 180 / Math.PI) + 360) % 360) + '°';
      const t1 = `${fmtLen(segLen(prev, ast.p))} · ${ang}`, t2 = ast.why.join(' · ');
      og.font = '600 11px Manrope, system-ui, sans-serif'; const pw = Math.max(og.measureText(t1).width, t2 ? og.measureText(t2).width : 0) + 10;
      const px = sp[0] + 14 + pw / 2 + 8 > planRight() ? sp[0] - 14 - pw / 2 : sp[0] + 14 + pw / 2; // labels flip to the left near the panel
      pill(px, sp[1] - 18, t1, '#101418');
      if (t2) pill(px, sp[1] + 2, t2, '#c2410c');
    }
  }
  // selection dimensions
  const list = selList();
  if (list.length === 1 && !drag) {
    const s = list[0], o = findObj(s.type, s.id);
    if (o && s.type === 'dim') { }
    else if (o && POLY[s.type]) { for (let k: any = 1; k < o.points.length; k++) dimLine(w2s(o.points[k - 1][0], o.points[k - 1][1], W, H), w2s(o.points[k][0], o.points[k][1], W, H), 16, fmtLen(Math.hypot(o.points[k][0] - o.points[k - 1][0], o.points[k][1] - o.points[k - 1][1]))); }
    else if (o && !(s.type === 'queue' && S.isCustomQ(o))) {
      const rr = objRect(s.type, o), cs = S.rectCorners(o, rr).map(p => w2s(p[0], p[1], W, H)), c = w2s(o.x, o.z, W, H);
      const side = (p, q) => { const mx = (p[0] + q[0]) / 2 - c[0], my = (p[1] + q[1]) / 2 - c[1], dx = q[0] - p[0], dy = q[1] - p[1]; return (-dy * mx + dx * my) > 0 ? 18 : -18; };
      dimLine(cs[0], cs[1], side(cs[0], cs[1]), fmtLen(rr.x1 - rr.x0)); dimLine(cs[1], cs[2], side(cs[1], cs[2]), fmtLen(rr.z1 - rr.z0));
    }
  } else if (list.length > 1 && !drag) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const s of list) { const b = boxOf(s); if (!b) continue; x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1); }
    const a = w2s(x0, z0, W, H), b = w2s(x1, z1, W, H); og.setLineDash([5, 4]); og.strokeStyle = '#b08900'; og.strokeRect(a[0] - 4, a[1] - 4, b[0] - a[0] + 8, b[1] - a[1] + 8); og.setLineDash([]);
    dimLine([a[0] - 4, a[1] - 4], [b[0] + 4, a[1] - 4], -14, fmtLen(x1 - x0)); dimLine([b[0] + 4, a[1] - 4], [b[0] + 4, b[1] + 4], -14, fmtLen(z1 - z0));
  }
  // dimensions placed by the user
  for (const d of store.scn.dims) {
    if (lvOfO(d) !== store.activeLv || layerOn.dims === false) continue;
    const a = w2s(d.points[0][0], d.points[0][1], W, H), b = w2s(d.points[1][0], d.points[1][1], W, H);
    const len = Math.hypot(d.points[1][0] - d.points[0][0], d.points[1][1] - d.points[0][1]);
    dimLine(a, b, -(d.offset || 0) * z || -0.001, d.text || fmtLen(len));
    if (isSelected({ type: 'dim', id: d.id })) for (const P of [a, b]) { og.beginPath(); og.arc(P[0], P[1], 4, 0, 7); og.fillStyle = '#e8b400'; og.fill(); }
  }
  // measuring
  if (store.measure) {
    const a = w2s(store.measure.a[0], store.measure.a[1], W, H), b = w2s(store.measure.b[0], store.measure.b[1], W, H), d = Math.hypot(store.measure.b[0] - store.measure.a[0], store.measure.b[1] - store.measure.a[1]);
    og.strokeStyle = store.measure.dim ? '#b08900' : '#d32f2f'; og.lineWidth = 2; og.beginPath(); og.moveTo(a[0], a[1]); og.lineTo(b[0], b[1]); og.stroke();
    for (const P of [a, b]) { og.beginPath(); og.arc(P[0], P[1], 3.5, 0, 7); og.fillStyle = '#d32f2f'; og.fill(); }
    pill((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 14, `${fmtLen(d)}  (Δx ${fmtLen(Math.abs(store.measure.b[0] - store.measure.a[0]))}, Δz ${fmtLen(Math.abs(store.measure.b[1] - store.measure.a[1]))})`, '#d32f2f');
  }
  if (marquee) { const a = w2s(marquee.a[0], marquee.a[1], W, H), b = w2s(marquee.b[0], marquee.b[1], W, H); og.fillStyle = 'rgba(29,78,216,.08)'; og.strokeStyle = 'rgba(29,78,216,.8)'; og.setLineDash([4, 3]); og.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); og.strokeRect(a[0] + 0.5, a[1] + 0.5, b[0] - a[0], b[1] - a[1]); og.setLineDash([]); }
  // rulers
  if (store.showGrid) {
    const R = 20; og.fillStyle = 'rgba(255,255,255,.94)'; og.fillRect(0, 0, W, R); og.fillRect(0, 0, R, H);
    og.strokeStyle = 'rgba(16,20,24,.35)'; og.fillStyle = '#5b6672'; og.font = '600 10px Manrope, system-ui, sans-serif'; og.lineWidth = 1;
    let lab = ma; while (lab * z < 56) lab *= 2;
    const x0 = plan.cx - W / 2 / z, x1 = plan.cx + W / 2 / z, z0w = plan.cz - H / 2 / z, z1w = plan.cz + H / 2 / z;
    og.beginPath();
    for (let x = Math.ceil(x0 / mi) * mi; x <= x1; x += mi) { const sx = Math.round(w2s(x, 0, W, H)[0]) + 0.5, isM = Math.abs(x / ma - Math.round(x / ma)) < 1e-6; og.moveTo(sx, R); og.lineTo(sx, R - (isM ? 9 : 4)); }
    for (let zz = Math.ceil(z0w / mi) * mi; zz <= z1w; zz += mi) { const sy = Math.round(w2s(0, zz, W, H)[1]) + 0.5, isM = Math.abs(zz / ma - Math.round(zz / ma)) < 1e-6; og.moveTo(R, sy); og.lineTo(R - (isM ? 9 : 4), sy); }
    og.stroke();
    og.textBaseline = 'top'; og.textAlign = 'left';
    for (let x = Math.ceil(x0 / lab) * lab; x <= x1; x += lab) { const sx = w2s(x, 0, W, H)[0]; if (sx > R + 2) og.fillText(String(+(x / uf).toFixed(1)), sx + 3, 2); }
    og.save(); og.rotate(-Math.PI / 2);
    for (let zz = Math.ceil(z0w / lab) * lab; zz <= z1w; zz += lab) { const sy = w2s(0, zz, W, H)[1]; if (sy > R + 2) og.fillText(String(+(zz / uf).toFixed(1)), -sy + 3, 2); }
    og.restore();
    if (cursorW) { const c = w2s(cursorW[0], cursorW[1], W, H); og.strokeStyle = '#d32f2f'; og.beginPath(); og.moveTo(c[0] + 0.5, 0); og.lineTo(c[0] + 0.5, R); og.moveTo(0, c[1] + 0.5); og.lineTo(R, c[1] + 0.5); og.stroke(); }
    og.fillStyle = '#101418'; og.fillRect(0, 0, R, R); og.fillStyle = '#fff'; og.textAlign = 'center'; og.textBaseline = 'middle'; og.fillText(units, R / 2, R / 2 + 0.5);
  }
}
$('p-ops').addEventListener('change', (ev: any) => {
  const t = ev.target;
  if (t.dataset.pk) { pushUndo(); store.scn.params[t.dataset.pk] = convert(t.value, t.dataset.t); commit('ops', { noUndo: true }); return; }
  if (!t.dataset.o) return; const [type, id, p, ty] = t.dataset.o.split('|'), o = findObj(type, id); if (!o) return;
  pushUndo(); let v = ty === 'bool' ? t.checked : convert(t.value, ty); if (p === 'positions') v = Math.max(1, Math.min(4, v)); o[p] = v;
  if (type === 'venue' && (p === 'capF' || p === 'capM')) { o.capF = Math.max(0, o.capF | 0); o.capM = Math.max(0, o.capM | 0); o.capacity = Math.max(1, o.capF + o.capM); }
  if (p === 'hours') { const P = S.parseHours(v); t.classList.toggle('bad', !!(P && P.bad)); if (P && P.bad) toast('Hours not understood: use auto, demand, closed or 05:00-09:00@2, 09:00-12:00'); }
  commit('ops', { noUndo: true });
});
$('p-ops').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('[data-bulk]');
  if (b) { const [key, on] = b.dataset.bulk.split('|'), [type, k] = key.split(':'); const list = type === 'station' ? store.scn.stations.filter(o => o.kind + (o.flow === 'arr' ? ':arr' : '') === key.slice(8)) : coll(type); pushUndo(); list.forEach(o => { o.active = on === 'on'; }); commit('ops', { noUndo: true }); renderOps(); return; }
  const a = ev.target.closest('a[data-loc]'); if (a) { ev.preventDefault(); const tr = a.closest('tr'), s = { type: tr.dataset.ot, id: tr.dataset.oid }; const o = findObj(s.type, s.id); if (o && s.type !== 'connector') { store.activeLv = lvOfO(o); syncLvSel(); } setSel(s); centreOn(s); }
});

// ---- Edit menu and shortcuts
const editMenu = $('editMenu');
$('bEdit').onclick = e => { e.stopPropagation(); $('fileMenu').classList.remove('open'); editMenu.classList.toggle('open'); editMenu.querySelectorAll('button[data-act]').forEach(b => { const a = b.dataset.act; b.disabled = (a === 'undo' && !undoStack.length) || (a === 'redo' && !redoStack.length) || (['dup', 'del', 'rot', 'all'].includes(a) && store.mode !== 'design') || (['dup', 'del', 'rot', 'none'].includes(a) && !selList().length); }); };
document.addEventListener('click', () => editMenu.classList.remove('open'));
editMenu.querySelector('div').addEventListener('click', (e: any) => {
  const b: any = e.target.closest('button[data-act]'); if (!b || b.disabled) return; const a = b.dataset.act; editMenu.classList.remove('open');
  if (a === 'undo') undo(); if (a === 'redo') redo(); if (a === 'dup') duplicateSel(); if (a === 'del') deleteSel(); if (a === 'all') selectAllOnFloor(); if (a === 'none') setSel(null); if (a === 'keys') showKeys();
  if (a === 'rot') rotateSel(15);
});
// File menu actions that live outside the menu handler: modules list, project library, server (desktop)
menu.querySelector('div').addEventListener('click', (e: any) => {
  const a = e.target.closest('[data-act]') && e.target.closest('[data-act]').dataset.act;
  if (a === 'modules') showModules(); if (a === 'library') showLibrary(); if (a === 'saveVersion') saveVersionPrompt(); if (a === 'server') showServer();
});
export function showHtml(title, html) { $('hTitle').textContent = title; $('hBody').innerHTML = html; $('hModal').classList.add('on'); }
$('hClose').onclick = () => $('hModal').classList.remove('on');
$('hModal').addEventListener('click', (e: any) => { if (e.target === $('hModal')) $('hModal').classList.remove('on'); });
function showModules() {
  if (!store.kernel) return toast('Modules are still loading');
  const L = store.kernel.list(), name = { ready: 'ready', preview: 'preview', planned: 'planned' };
  showHtml('Modules', `<p class="note" style="margin-top:0">The simulator is built from modules that share one scenario file, one event bus and one results panel. New ones plug in the same way (see docs/MODULE-SDK.md).</p>
    <table><thead><tr><th>Module</th><th>Status</th><th>What it does</th></tr></thead><tbody>${L.map(m => `<tr><td><b>${esc(m.name)}</b><br><small>${esc(m.id)} ${esc(m.version)}</small></td><td><span class="st ${m.status}">${name[m.status]}</span>${m.error ? `<br><small style="color:var(--bad)">${esc(m.error)}</small>` : ''}</td><td>${esc(m.summary)}</td></tr>`).join('')}</tbody></table>
    <p class="note"><b>Ready</b>: in use. <b>Preview</b>: works; check its figures before relying on them. <b>Planned</b>: specified, interfaces fixed, not built yet.</p>`);
}
if (DESKTOP) {
  document.querySelectorAll<HTMLElement>('.desk-only').forEach(b => { b.hidden = false; });
  // File and Edit live in the window's own menu: it sends the action names of the buttons in the page's menus
  document.body.classList.add('desktop');
  DESKTOP.onMenu(a => {
    if (a === 'start') return showStart();
    if (startShown() && !['library', 'server', 'openScn', 'new', 'newTest', 'modules'].includes(a)) return;
    const b = document.querySelector<HTMLButtonElement>(`#fileMenu [data-act="${a}"], #editMenu [data-act="${a}"]`); if (!b) return;
    if (startShown()) hideStart();
    b.disabled = false; b.click();
  });
}
function rotateSel(deg) { const L = selList(); if (!L.length || store.mode !== 'design') return; pushUndo(); for (const s of L) { const o = findObj(s.type, s.id); if (o) { const keep = store.sel; store.sel = s; rotateObj(o, deg); store.sel = keep; } } commit('layout', { noUndo: true }); }
function showKeys() {
  $('mTitle').textContent = 'Keyboard shortcuts'; $('mNote').textContent = ''; $('mSave').hidden = true;
  $('mText').value = ['Workspaces    D  Design      S  Simulate (not in Walk view)', 'Views         1  Plan        2  3D        3  Walk        0  Fit floor', 'Zoom          +  In          −  Out         mouse wheel  at the pointer', '', 'Design tools  V  Select      H  Pan (or hold Space, or right-drag)', '              M  Measure     D  Dimension (prints on drawings)', '              W  Draw wall   Q  Draw queue     E  Draw exit path', '              G  Snap to grid on/off', '', 'Selection     Shift+click  add or remove     drag on empty space  box select', '              Ctrl+A  everything on this floor     Esc  clear', '              Arrows  nudge 0.1 m (Shift: 1 m)     R  rotate 15° (Shift: back)', '              Ctrl+D  duplicate     Delete  remove', '', 'Edit          Ctrl+Z  undo     Ctrl+Shift+Z or Ctrl+Y  redo', '', 'Simulate      Space  play/pause     Home  restart the day     F  follow a random passenger', 'Walk view     W A S D  move     Shift  run     Esc  release the mouse'].join('\n');
  $('modal').classList.add('on');
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), lastHud = 0, lastRes = 0, lastHeat = 0;
function frame(now) {
  const dtR = Math.min(0.1, (now - last) / 1000); last = now;
  if (startShown()) { requestAnimationFrame(frame); return; }
  doScrub();
  if (store.playing && store.sim && store.mode === 'sim') {
    store.sim.runUntil(store.sim.t + dtR * speed, 30);
    if (store.sim.finished()) { store.playing = false; updatePlayBtn(); toast('Day finished · see Results'); renderResults(true); }
  }
  if (follow) followStep(dtR);
  if (store.view === 'walk') { if (!follow) walkStep(dtR); updateWalkCam(); } else if (store.view === 'orbit') updateOrbitCam();
  updateDynamic();
  drawOverlay();
  if (store.flowMap && store.view === 'plan') renderFlowMap(); else if (isCine() && composer) { aoCam.copy(camPersp); aoCam.layers.set(0); composer.render(); } else store.renderer.render(scene, store.view === 'plan' ? camPlan : camPersp); frames++;
  if (now - lastHud > 200) { hud(); lastHud = now; if (follow) renderFollow(); }
  if (now - lastRes > 1500) { lastRes = now; if (store.mode === 'sim' && !$('p-results').hidden) renderResults(); if (store.sel && store.sel.type === 'queue' && store.playing) { const c = $('selCard'); if (c && !c.contains(document.activeElement)) renderSelCard(); } }
  if (store.heatMode !== 'off' && now - lastHeat > (store.heatMode === 'now' || store.heatMode === 'flow' ? 250 : 1000)) { lastHeat = now; if (store.heatMode === 'now' || store.heatMode === 'flow') updateLiveHeat(); else updateHeat(); }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- init
new ResizeObserver(resize).observe($('stage'));
resize(); fitPlan();
buildStatic(); resetSim();
applyQuality(); buildStatic(); computeFlightColors();
renderLayout(); renderFlights(false); renderPax(); legend(); syncLvSel();
{ let m0 = 'design'; try { m0 = localStorage.getItem('checkin-sim-mode') || 'design'; } catch (e) { } store.mode = ''; setMode(m0 === 'sim' ? 'sim' : 'design'); setToolUI('select'); }
// the start screen comes first (docs/specs/ux-modules.md, rule 4); the logo in the top bar goes back to it
$('bHome').innerHTML = LOGO_MARK + '<span class="sr">PaxTwin</span>'; $('bHome').onclick = () => showStart();
initStart({
  openFile: done => openProject(done),
  loadSample: () => (document.querySelector('#fileMenu [data-act="new"]') as HTMLElement).click(),
  loadJson: j => loadScenario(j), setMode, toast,
  pause: () => { if (store.playing) { store.playing = false; updatePlayBtn(); } },
});
requestAnimationFrame(frame);
(window as any).__app = { screenOf: (x, y, z) => { const r = canvas.getBoundingClientRect(); _pv.set(x, y, z).project(store.view === 'plan' ? camPlan : camPersp); return [r.left + (_pv.x + 1) / 2 * r.width, r.top + (1 - _pv.y) / 2 * r.height]; }, get followState() { return follow && { id: follow.id, m: follow.m, inspect: !!follow.inspect }; }, get planPos() { return [plan.cx, plan.cz, plan.zoom]; }, lookAt: (x, z, zoom) => { plan.cx = x; plan.cz = z; if (zoom) plan.zoom = zoom; updatePlanCam(); }, get flowMap() { return store.flowMap; }, setFlowMap, flowMapImage, resetSim: () => resetSim(0), get kernel() { return store.kernel; }, showModules, showLibrary, showTemplates, showProblems, repeatRunsDialog, exportTablesCsv, get lastCsvZip() { return store.lastCsvZip; }, get lastReps() { return store.lastReps; }, modelState(id) { return (MODELS[id] || {}).state || 'none'; }, findObj, renderPalette, get frames() { return frames; }, htmlReport, keepBaseline, get lastReport() { return store.lastReportHtml; }, get recorded() { return store.recorded; }, toggleRecord, liveHeatCells() { if (!LIVE.mesh) return -1; let n = 0; const d = LIVE.tex.image.data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; }, get geo() { return store.ana.geo; }, get composer() { return composer; }, get follow() { return follow; }, startFollow, followRandom, stopFollow, findParty, setQuality, drawPath(points) { startDraw('path'); for (const p of points) drawClick(p, false); finishDraw(); return store.sel && store.sel.id; }, drawQueue(points) { startDraw('queue'); for (const p of points) drawClick(p, false); finishDraw(); return store.sel && store.sel.id; }, get flightCol() { return store.flightCol; }, get ana() { return store.ana; }, select(type, id) { setSel({ type, id }); }, commit, drawWall(points, kind) { pushUndo(); const w = { id: newId('W', store.scn.walls), kind: kind || 'wall', level: store.activeLv, points, thickness: 0.2 }; store.scn.walls.push(w); commit('layout', { noUndo: true }); return w.id; }, version: APP_VERSION, showStart, hideStart, recentList, setLv(l) { store.activeLv = l; syncLvSel(); renderLayout(); }, get sim() { return store.sim; }, get view() { return store.view; }, get scn() { return store.scn; }, updatePlanCam, sizeLabels, setSel, setView, togglePlay, fitPlan, plan, orbit, walk, runDayFast, renderResults, showTab, setMode, openDrawing, importParams, DRW, get mode() { return store.mode; }, addObject, get multi() { return store.multi; }, get selList() { return selList(); }, setTool, get tool() { return store.tool; }, alignSel, selectAllOnFloor, undo, redo, get measure() { return store.measure; }, renderOps, get units() { return units; } };
