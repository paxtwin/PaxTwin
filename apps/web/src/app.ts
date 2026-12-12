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
export const APP_VERSION = '5.8.0';

const S: any = (window as any).CheckinSim;
const $ = (id: string): any => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = v => (Math.round(v * 10) / 10);
const clone = o => JSON.parse(JSON.stringify(o));
const PAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const LS_KEY = 'checkin-sim-scenario-v1';
let quality = (() => { try { return localStorage.getItem('checkin-sim-quality') || 'real'; } catch (e) { return 'real'; } })();
let frames = 0, drawMode = null;

// ---------------------------------------------------------------- state
let scn = S.normalize(loadLocal() || S.defaultScenario());
// modules (cost and income now; sortation, airside, staff planned): they read the scenario and add results sections
const DESKTOP = (window as any).desktop && (window as any).desktop.kind === 'desktop' ? (window as any).desktop : null;
let kernel = null;
setTimeout(() => rehydrateAssets(), 0);
createKernel(() => scn, () => saveLocal(), DESKTOP ? 'desktop' : 'web', APP_VERSION).then(k => { kernel = k; renderPax(); }).catch(e => console.warn('modules did not load', e));
let ana = S.analyze(scn);
let sim = null;
let playing = false, speed = 30, view = 'plan';
let sel = null; // {type, id}: the primary selection
let multi = []; // everything selected (Shift+click, box select); sel is one of them
let snap = 0.1;
const undoStack = [], redoStack = [];
// workspaces: 'design' (the building and what is in it) and 'sim' (operations, running the day, results)
let mode = 'design', tool = 'select', units = 'm', showGrid = true, measure = null, marquee = null, cursorW = null, spaceDown = false;
let colorBy = 'area', heatMode = 'off';
const tex = { floor: null, wall: null, tile: 1.2 };

function loadLocal() { try { const t = localStorage.getItem(LS_KEY); return t ? S.normalize(JSON.parse(t)) : null; } catch (e) { return null; } }
// model files are kept in IndexedDB (rehydrated on start); local storage only holds the scenario itself
function stripAssets(x) { return x.assets && x.assets.some(a => a.data) ? Object.assign({}, x, { assets: x.assets.map(a => Object.assign({}, a, { data: undefined })) }) : x; }
function saveLocal() { try { for (const a of scn.assets || []) if (a.data && !a.stored) { IDB.put(a.sha256, a.data); a.stored = true; } localStorage.setItem(LS_KEY, JSON.stringify(stripAssets(scn))); } catch (e) { } }
function toast(msg, ms?) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout((toast as any)._t); (toast as any)._t = setTimeout(() => t.classList.remove('on'), ms || 2600); }
function pushUndo() { undoStack.push(JSON.stringify(scn)); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
function undo() { if (!undoStack.length) return toast('Nothing to undo'); redoStack.push(JSON.stringify(scn)); scn = S.normalize(JSON.parse(undoStack.pop())); pruneSel(); commit('layout', { noUndo: true }); renderSimPanels(); toast('Undone'); }
function redo() { if (!redoStack.length) return toast('Nothing to redo'); undoStack.push(JSON.stringify(scn)); scn = S.normalize(JSON.parse(redoStack.pop())); pruneSel(); commit('layout', { noUndo: true }); renderSimPanels(); toast('Redone'); }
function pruneSel() { multi = multi.filter(s => findObj(s.type, s.id)); if (sel && !findObj(sel.type, sel.id)) sel = multi[0] || null; }
const selList = () => multi.length ? multi : (sel ? [sel] : []);
const isSelected = s => selList().some(x => x.type === s.type && x.id === s.id);

function coll(type) { return { counter: scn.counters, kiosk: scn.kiosks, queue: scn.queues, entrance: scn.entrances, exit: scn.exits, object: scn.objects, station: scn.stations, zone: scn.zones, venue: scn.venues, connector: scn.connectors, wall: scn.walls, path: scn.paths, dim: scn.dims }[type]; }
const POLY = { wall: 1, path: 1, dim: 1 }; // things made of points rather than a box
function findObj(type, id) { const c = coll(type); return c ? c.find(o => o.id === id) : null; }
function newId(prefix, list) { let i = 1; while (list.some(o => o.id === prefix + i)) i++; return prefix + i; }

// ---------------------------------------------------------------- three.js setup
const canvas = $('cv');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { $('loading').textContent = 'This browser could not start WebGL graphics. Try Chrome or Edge with hardware acceleration on.'; throw e; }
$('loading').remove();
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene: any = new THREE.Scene();
scene.background = new THREE.Color('#e9ebee');
const hemi = new THREE.HemisphereLight(0xffffff, 0x8d939b, 1.6); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(30, 60, 50); scene.add(sun); scene.add(sun.target);
sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const skyTex = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#9ec5e8'); gr.addColorStop(0.55, '#dfe9f2'); gr.addColorStop(1, '#f4f1ea'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const TX = GFX.textures(S.mulberry32);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a9da1, roughness: 0.95, map: TX.asphalt })); TX.asphalt.repeat.set(600, 600); ground.position.y = -0.05; ground.receiveShadow = true; scene.add(ground);
// physically based sky (winter afternoon sun, low in the south-west)
const sky = new Sky(); sky.scale.setScalar(1800); sky.visible = false; scene.add(sky);
{ const u = sky.material.uniforms; u.turbidity.value = 5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82; u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(68), THREE.MathUtils.degToRad(215)); }
if (quality !== 'fast' && quality !== 'real' && quality !== 'cinematic') quality = 'real';
const isReal = () => quality !== 'fast' && view !== 'plan';
const isCine = () => quality === 'cinematic' && view !== 'plan';
// cinematic: ambient occlusion (soft contact shadows where things meet), sharper shadows, multisampled edges
let composer = null, gtao = null;
function makeComposer() {
  const r = canvas.getBoundingClientRect(), W = Math.max(50, r.width), H = Math.max(50, r.height);
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, camPersp));
  gtao = new GTAOPass(scene, aoCam, W, H); gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.2, thickness: 1.5, scale: 1.25, samples: 16 }); gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 }); gtao.blendIntensity = 1.0;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
}
function applyQuality() {
  const real = isReal();
  renderer.shadowMap.enabled = real; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = real ? THREE.AgXToneMapping : THREE.NoToneMapping; renderer.toneMappingExposure = real ? 1.15 : 1;
  scene.environment = real ? envTex : null; scene.background = real ? null : new THREE.Color('#e9ebee'); sky.visible = real; if (!real) scene.background = new THREE.Color('#e9ebee');
  scene.environmentIntensity = 0.85;
  ground.visible = real; hemi.intensity = real ? 0.7 : 1.6; hemi.color.set(real ? 0xdfe8f2 : 0xffffff); hemi.groundColor.set(real ? 0x8a8378 : 0x8d939b); sun.intensity = real ? 2.6 : 1.5; sun.color.set(real ? 0xffe9cf : 0xffffff); sun.castShadow = real;
  sun.shadow.radius = 3; sun.shadow.mapSize.set(isCine() ? 8192 : 4096, isCine() ? 8192 : 4096); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  if (isCine() && !composer) makeComposer();
  const H = scn.hall, R = Math.max(H.w, H.d) * 0.62; sun.position.set(H.w / 2 + 60, 110, H.d / 2 + 45); sun.target.position.set(H.w / 2, 0, H.d / 2);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 400 }); sun.shadow.camera.updateProjectionMatrix();
  for (const k in D) D[k].castShadow = real; for (const k in HUM) HUM[k].mesh.castShadow = real;
  scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
}
const camPlan = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000); camPlan.up.set(0, 0, -1);
const camPersp = new THREE.PerspectiveCamera(50, 1, 0.1, 2000); camPersp.rotation.order = 'YXZ'; camPersp.layers.enable(1);
const aoCam = new THREE.PerspectiveCamera(); // same view, but without labels and glass, so they don't cast ambient occlusion
camPlan.layers.enable(1);
const plan = { cx: 50, cz: 37.5, zoom: 8 };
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
  selFill: new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.35, depthWrite: false }),
  selLine: new THREE.LineBasicMaterial({ color: 0xb08900 }),
  warnFill: new THREE.MeshBasicMaterial({ color: 0xc62828, transparent: true, opacity: 0.18, depthWrite: false }),
  qTint: { manual: new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.07, depthWrite: false }), sbd: new THREE.MeshBasicMaterial({ color: 0x0e7490, transparent: true, opacity: 0.09, depthWrite: false }), kiosk: new THREE.MeshBasicMaterial({ color: 0xa15c00, transparent: true, opacity: 0.08, depthWrite: false }) },
  under: new THREE.LineBasicMaterial({ color: 0x5b6672, transparent: true, opacity: 0.8 })
};
const G = { cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 40).translate(0, 0.5, 0), box: new THREE.BoxGeometry(1, 1, 1), plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), post: new THREE.CylinderGeometry(0.03, 0.03, 1, 8).translate(0, 0.5, 0), postBase: new THREE.CylinderGeometry(0.17, 0.17, 0.03, 16).translate(0, 0.015, 0), person: new THREE.CapsuleGeometry(0.19, 0.42, 4, 10).translate(0, 1.13, 0), head: new THREE.SphereGeometry(0.11, 14, 10).translate(0, 1.6, 0), legs: new THREE.CylinderGeometry(0.17, 0.12, 0.88, 10).translate(0, 0.44, 0), agent: new THREE.CapsuleGeometry(0.2, 0.9, 4, 10).translate(0, 0.65, 0) };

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
let TG = staticGroup, activeLv = 'L0';
const levelGroups = {}, underGroups = {};
const elevOf = lv => { const L = (scn.levels || []).find(l => l.id === lv); return L ? +L.elev || 0 : 0; };
const lvOfO = o => (o && o.level) || 'L0';
// layers: kinds of things to show or hide; each floor's group has one sub-group per layer
const LAYERS = [['base', 'Building', 'floor, walls, doors, columns, stairs and lifts'], ['areas', 'Areas', 'waiting areas, shops, food, toilets, lounges'], ['equip', 'Equipment', 'desks, kiosks, checks, gates, arrival units'], ['queues', 'Queues', 'serpentines and drawn queues'], ['links', 'Connections', 'which queue feeds which unit'], ['paths', 'Paths', 'exit paths'], ['props', 'Furniture and props', 'benches, signs, screens, planters'], ['dims', 'Dimensions', 'your measured dimensions'], ['underlay', 'CAD underlay', 'the imported floor plan'], ['people', 'People', 'passengers and visitors (Simulate)']];
let layerOn: any = (() => { const d: any = {}; for (const [k] of LAYERS) d[k] = true; try { Object.assign(d, JSON.parse(localStorage.getItem('tfs-layers') || '{}')); } catch (e) { } return d; })();
let CUR_LAYER = 'base';
function layerSub(g, L) { const sub = g.userData.sub || (g.userData.sub = {}); let x = sub[L]; if (!x || x.parent !== g) { x = new THREE.Group(); x.userData.layer = L; x.visible = layerOn[L] !== false; sub[L] = x; g.add(x); } return x; }
function LG(o) { return layerSub(levelGroups[typeof o === 'string' ? o : lvOfO(o)] || staticGroup, CUR_LAYER); }
const TYPE_LAYER = { counter: 'equip', kiosk: 'equip', station: 'equip', queue: 'queues', zone: 'areas', venue: 'areas', wall: 'base', entrance: 'base', exit: 'base', connector: 'base', path: 'paths', dim: 'dims' };
const layerOfSel = (type, o) => type === 'object' ? (o && (o.type === 'column' || o.type === 'rcolumn') ? 'base' : 'props') : TYPE_LAYER[type] || 'base';
function lvVisible(lv) { return view === 'plan' ? lv === activeLv : view === 'orbit' ? elevOf(lv) <= elevOf(activeLv) + 0.01 : true; }
function applyLevelVis() {
  for (const L of scn.levels) { const v = lvVisible(L.id); if (levelGroups[L.id]) levelGroups[L.id].visible = v; if (underGroups[L.id]) underGroups[L.id].visible = v && layerOn.underlay !== false; }
  selGroup.position.y = sel ? elevOf(sel.type === 'connector' ? (findObj('connector', sel.id) || {}).from : lvOfO(findObj(sel.type, sel.id))) : 0;
  if (heatMesh) heatMesh.position.y = elevOf(activeLv) + 0.04;
}
const underGroup = new THREE.Group(); scene.add(underGroup);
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
let showLabels = LABEL_TYPES.some(([k]) => labelOn[k]); // for the keyboard shortcut: all on / all off
const saveLabels = () => { try { localStorage.setItem('tfs-labels', JSON.stringify(labelOn)); } catch (e) { } };
function sizeLabels() {
  const k = view === 'plan' ? Math.max(1, 20 / plan.zoom) : view === 'walk' ? 0.3 : 1;
  for (const s of labels) { s.visible = labelOn[s.userData.lt] !== false; const hh = s.userData.base * k; s.scale.set(hh * s.userData.aspect, hh, 1); s.material.depthTest = view === 'walk'; }
}
function boxAt(parent, mat, cx, cz, rot, lx, lz, w, d, h, y0?) {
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
  TX.ceiling.repeat.set(scn.hall.w / 2.4, scn.hall.d / 2.4);
}
function buildStatic() {
  fmDirty = true;
  staff.length = 0; styleMaterials();
  for (const d of disposables) d.dispose(); disposables.length = 0; labels = [];
  staticGroup.traverse(o => { if (o.isInstancedMesh || o.userData.ownGeo) o.geometry.dispose(); });
  staticGroup.clear();
  const H = scn.hall, wallH = view === 'walk' ? H.h : (view === 'orbit' ? 2.6 : 0.4);
  for (const k in levelGroups) delete levelGroups[k];
  for (const L of scn.levels) { const g = new THREE.Group(); g.position.y = +L.elev || 0; g.userData.lv = L.id; levelGroups[L.id] = g; staticGroup.add(g); }
  CUR_LAYER = 'base'; TG = LG(scn.levels[0].id);
  // upper floors: a slab over the floor's area, with a glass balustrade round its edge
  for (const L of scn.levels.slice(1)) {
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
  for (const o of scn.entrances.concat(scn.exits)) { const wl = wallOf(o); const c = (wl === 'N' || wl === 'S') ? o.x : o.z; openings[wl].push([c - o.width / 2, c + o.width / 2]); }
  const T = 0.3;
  const wallSeg = (wl, a, b) => {
    if (b - a < 0.05) return; let m;
    const fk = view === 'plan' ? 'wall' : (H.facade || 'solid') === 'solid' ? 'wall' : H.facade;
    if (wl === 'N' || wl === 'S') { const z = wl === 'N' ? -T / 2 : H.d + T / 2; wallPiece(TG, [a, z], [b, z], fk, T, wallH, wallMat(b - a)); }
    else { const x = wl === 'W' ? -T / 2 : H.w + T / 2; wallPiece(TG, [x, a], [x, b], fk, T, wallH, wallMat(b - a)); }
  };
  if (H.outerWalls !== false) for (const wl of ['N', 'S', 'W', 'E']) {
    const len = (wl === 'N' || wl === 'S') ? H.w : H.d; const ops = openings[wl].sort((a, b) => a[0] - b[0]);
    let cur = -T; for (const o of ops) { wallSeg(wl, cur, Math.max(cur, o[0])); cur = Math.max(cur, o[1]); } wallSeg(wl, cur, len + T);
  }
  // entrances / exits
  CUR_LAYER = 'base';
  for (const e of scn.entrances) { TG = LG(e); boxAt(TG, M.ent, e.x, e.z, e.rot, 0, -0.4, e.width, 0.8, 0.02); const l = makeLabel(e.name || 'Entrance', { lt: 'door', bg: '#101418', fg: '#fff', size: 1.1 }); const p = S.tf(e, 0, -2); l.position.set(p[0], 2.6, p[1]); TG.add(l); }
  for (const x of scn.exits) { TG = LG(x); boxAt(TG, M.exit, x.x, x.z, x.rot, 0, -0.4, x.width, 0.8, 0.02); const l = makeLabel(x.name || 'Exit', { lt: 'door', bg: '#ffd84a', fg: '#101418', size: 1.1 }); const p = S.tf(x, 0, -2); l.position.set(p[0], 2.6, p[1]); TG.add(l); }
  // counters
  CUR_LAYER = 'equip';
  for (const c of scn.counters) {
    TG = LG(c); const w = c.width || 2.4, front = c.mode === 'sbd' ? M.sbd : c.mode === 'closed' ? M.closed : M.manual;
    boxAt(TG, M.desk, c.x, c.z, c.rot, -0.35, 0, w - 0.75, 0.75, 1.05);
    boxAt(TG, front, c.x, c.z, c.rot, -0.35, 0.39, w - 0.75, 0.04, 1.0);
    if (isReal()) { boxAt(TG, M.steel, c.x, c.z, c.rot, w / 2 - 0.36, 0.05, 0.68, 0.9, 0.34); boxAt(TG, M.conveyor, c.x, c.z, c.rot, w / 2 - 0.36, 0.05, 0.56, 0.86, 0.03, 0.34); boxAt(TG, M.signBox, c.x, c.z, c.rot, w / 2 - 0.36, 0.42, 0.5, 0.06, 0.09, 0.2); }
    else boxAt(TG, M.conveyor, c.x, c.z, c.rot, w / 2 - 0.36, 0.05, 0.68, 0.9, 0.38);
    if (c.mode === 'sbd') boxAt(TG, M.sbd, c.x, c.z, c.rot, w / 2 - 0.85, 0.2, 0.32, 0.3, 1.55);
    if (c.mode === 'manual') { const n = Math.max(1, c.positions | 0); for (let i = 0; i < n; i++) { const p = S.tf(c, n === 1 ? -0.35 : (i - (n - 1) / 2) * (w / n), -0.75); staff.push([lvOfO(c), p[0], p[1], c.rot, c.id + i]); } }
    if (view !== 'plan' && c.mode !== 'closed') { // backlit header sign above the counter
      const tx = signTexture(`${c.name || c.id}${c.mode === 'sbd' ? '  Bag drop' : ''}`, c.mode === 'sbd' ? '#0e5f74' : '#14213d', '#ffffff');
      const sm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: 0.9, roughness: 0.4 }); disposables.push(tx, sm);
      boxAt(TG, M.signBox, c.x, c.z, c.rot, -0.1, -0.55, Math.min(1.6, w - 0.4), 0.12, 0.4, 2.35); const f = boxAt(TG, sm, c.x, c.z, c.rot, -0.1, -0.488, Math.min(1.5, w - 0.5), 0.005, 0.32, 2.39); f.castShadow = false;
    }
    const codes = (c.airlines || ['*']).includes('*') ? 'all' : c.airlines.join('+');
    const l = makeLabel(`${PRI(c)}${c.name || c.id} · ${c.mode === 'sbd' ? 'SBD' : c.mode === 'closed' ? 'closed' : codes}`, { lt: 'desk', size: 0.55, bg: c.mode === 'sbd' ? '#0e7490' : c.mode === 'closed' ? '#a3abb4' : '#ffffff', fg: c.mode === 'manual' ? '#101418' : '#ffffff' });
    const p = S.tf(c, 0, -0.2); l.position.set(p[0], 2.1, p[1]); TG.add(l);
  }
  // kiosks
  for (const k of scn.kiosks) {
    TG = LG(k); boxAt(TG, k.active === false ? M.closed : M.kiosk, k.x, k.z, k.rot, 0, 0, 0.62, 0.45, 1.55);
    boxAt(TG, isReal() ? M.kioskScreen : M.screen, k.x, k.z, k.rot, 0, 0.23, 0.46, 0.02, 0.34, 1.05);
    if (isReal()) { boxAt(TG, M.signBox, k.x, k.z, k.rot, 0, 0.18, 0.5, 0.12, 0.05, 0.85); boxAt(TG, M.post, k.x, k.z, k.rot, 0.2, 0.24, 0.08, 0.02, 0.03, 0.9); }
    const l = makeLabel(PRI(k) + (k.name || k.id), { lt: 'desk', size: 0.5, bg: k.active === false ? '#a3abb4' : '#a15c00', fg: '#fff' });
    const p = S.tf(k, 0, 0); l.position.set(p[0], 2.0, p[1]); TG.add(l);
  }
  buildStations();
  // queues, floor by floor
  CUR_LAYER = 'queues';
  for (const LV of scn.levels) {
  TG = LG(LV.id); const QS = scn.queues.filter(q => lvOfO(q) === LV.id);
  let nPosts = 0, nBelts = 0;
  for (const q of QS) { const g = ana.geo[q.id]; if (g) { nPosts += g.posts.length; nBelts += g.belts.length; } }
  const posts = new THREE.InstancedMesh(G.post, M.post, Math.max(1, nPosts)); posts.scale.set(1, 1, 1);
  const bases = new THREE.InstancedMesh(G.postBase, M.post, Math.max(1, nPosts));
  const belts = new THREE.InstancedMesh(G.box, M.belt, Math.max(1, nBelts));
  posts.frustumCulled = bases.frustumCulled = belts.frustumCulled = false; posts.castShadow = belts.castShadow = true;
  const lp = new Float32Array(nBelts * 6);
  const mx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  let pi = 0, bi = 0;
  for (const q of QS) {
    const g = ana.geo[q.id]; if (!g) continue;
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
    const cap = q.capOverride || (ana.caps[q.id] && ana.caps[q.id].pax) || 0;
    const l = makeLabel(`${PRI(q)}${q.name || q.id} · ${cap} pax`, { lt: 'queue', size: 0.65, bg: q.priority ? '#b45309' : q.kind === 'sbd' ? '#0e7490' : q.kind === 'kiosk' ? '#a15c00' : '#1d4ed8', fg: '#fff' });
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
  const bad = new Set(); for (const w of ana.warnings) if (w.level === 'error') w.ids.forEach(i => bad.add(i));
  for (const q of scn.queues) if (bad.has(q.id)) { TG = LG(q); const m = new THREE.Mesh(G.plane, M.warnFill); m.position.set(q.x, 0.02, q.z); m.rotation.y = -q.rot * Math.PI / 180; m.scale.set(q.L, 1, q.lanes * q.w); TG.add(m); }
  buildWalls(); buildCeilings(); buildStaff();
  buildObjects(); buildVenues(); buildConnectors(); buildUnderlay(); buildSelection(); buildLinks(); linkGroup.visible = layerOn.links !== false; sizeLabels(); buildHeatPlane(); applyLevelVis();
  staticGroup.traverse(o => { if (o.material && !Array.isArray(o.material) && o.material.transparent) o.layers.set(1); });
}
function floorHeight(lv) { // room height on a floor: up to the next floor where it mostly covers this one, else the roof
  const L = scn.levels.find(l => l.id === lv) || scn.levels[0], H = scn.hall, B = L.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d };
  const above = scn.levels.filter(l => +l.elev > +L.elev).sort((a, b) => a.elev - b.elev)[0];
  if (above) { const A = above.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d }; const ov = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)) * Math.max(0, Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0)); if (ov >= 0.8 * (B.x1 - B.x0) * (B.z1 - B.z0)) return above.elev - L.elev - 0.35; }
  return Math.max(3, H.h - L.elev);
}
const PATH_MAT = new THREE.LineDashedMaterial({ color: 0x1a9e5a, dashSize: 0.6, gapSize: 0.35, linewidth: 2 }), PATH_ARROW = new THREE.MeshBasicMaterial({ color: 0x1a9e5a });
function buildPaths() { CUR_LAYER = 'paths';
  if (mode === 'sim' && view !== 'plan') return;
  for (const w of scn.paths) {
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
  for (const w of scn.walls) {
    TG = LG(w); const fullH = floorHeight(lvOfO(w));
    const h = view === 'plan' ? 0.4 : view === 'orbit' ? Math.min(w.height || fullH, 2.6 + (w.kind === 'wall' ? 0 : 0.3)) : (w.height || fullH);
    for (let k = 1; k < w.points.length; k++) wallPiece(TG, w.points[k - 1], w.points[k], view === 'plan' ? 'wall' : w.kind, w.thickness || 0.25, h, w.kind === 'wall' ? null : undefined);
    if (view === 'plan') { const g = new THREE.BufferGeometry().setFromPoints(w.points.map(p => new THREE.Vector3(p[0], 0.45, p[1]))); const ln = new THREE.Line(g, w.kind === 'wall' ? M.beltLine : WM.frame); ln.userData.ownGeo = true; TG.add(ln); }
  }
}
const CM = { ceil: new THREE.MeshStandardMaterial({ color: 0xf4f3f0, roughness: 0.9, side: THREE.DoubleSide }), light: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e0, emissiveIntensity: 2.2 }) };
function buildCeilings() { CUR_LAYER = 'base';
  if (view !== 'walk') return;
  for (const L of scn.levels) {
    const H = scn.hall, B = L.bounds || { x0: 0, z0: 0, x1: H.w, z1: H.d }, g = LG(L.id), y = floorHeight(L.id);
    const c = new THREE.Mesh(G.plane, CM.ceil); c.scale.set(B.x1 - B.x0, 1, B.z1 - B.z0); c.position.set((B.x0 + B.x1) / 2, y, (B.z0 + B.z1) / 2); g.add(c);
    const nx = Math.floor((B.x1 - B.x0) / 6), nz = Math.floor((B.z1 - B.z0) / 6), im = new THREE.InstancedMesh(G.box, CM.light, Math.max(1, nx * nz)); let i = 0; const m4 = new THREE.Matrix4();
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { m4.makeScale(3.2, 0.04, 0.6).setPosition(B.x0 + 3 + a * 6, y - 0.03, B.z0 + 3 + b * 6); im.setMatrixAt(i++, m4); }
    im.count = i; g.add(im);
  }
}
const SM = {
  frame: new THREE.MeshStandardMaterial({ color: 0x5b6672, metalness: 0.4, roughness: 0.4 }), glass: new THREE.MeshStandardMaterial({ color: 0xb9d3e6, transparent: true, opacity: 0.45, roughness: 0.1 }),
  belt: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7 }), xray: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.5 }),
  arch: new THREE.MeshStandardMaterial({ color: 0x8d96a0, metalness: 0.5, roughness: 0.35 }), booth: new THREE.MeshStandardMaterial({ color: 0x2f3b4a, roughness: 0.6 }),
  gate: new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 }), off: new THREE.MeshStandardMaterial({ color: 0xa3abb4, roughness: 0.8 }),
  zone: { schengen: new THREE.MeshBasicMaterial({ color: 0x257de0, transparent: true, opacity: 0.05, depthWrite: false }), nonschengen: new THREE.MeshBasicMaterial({ color: 0x6a4ce2, transparent: true, opacity: 0.06, depthWrite: false }) },
  zoneLine: new THREE.LineDashedMaterial({ color: 0x5b6672, dashSize: 0.8, gapSize: 0.6 })
};
const ST_COL = { apv: '#0e7490', security: '#a15c00', egate: '#6a4ce2', 'passport-eu': '#1d4ed8', passport: '#1d4ed8', gate: '#101418', arrdoor: '#8a5a2b', oneway: '#8a5a2b', carousel: '#5b6672', customs: '#7a2e2e' };
function buildStations() {
  const H = scn.hall; CUR_LAYER = 'areas';
  for (const z of scn.zones) {
    TG = LG(z); const m = new THREE.Mesh(G.plane, SM.zone[z.kind] || SM.zone.schengen); m.position.set(z.x, 0.01, z.z); m.rotation.y = -(z.rot || 0) * Math.PI / 180; m.scale.set(z.w, 1, z.d); TG.add(m);
    const cs = S.rectCorners(z, S.zoneRect(z)); const g = new THREE.BufferGeometry().setFromPoints(cs.concat([cs[0]]).map(c => new THREE.Vector3(c[0], 0.03, c[1])));
    const ln = new THREE.Line(g, SM.zoneLine); ln.computeLineDistances(); ln.userData.ownGeo = true; TG.add(ln);
    const l = makeLabel(z.name || 'Waiting area', { lt: 'zone', size: 0.9, bg: 'rgba(255,255,255,.85)', fg: z.kind === 'nonschengen' ? '#4b2fb8' : '#1d4ed8' }); const p = S.tf(z, -z.w / 2 + 6, -z.d / 2 + 1.2); l.position.set(p[0], 0.5, p[1]); TG.add(l);
  }
  CUR_LAYER = 'equip';
  for (const o of scn.stations) {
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
      if (view !== 'plan') boxAt(TG, OM.screenBank, o.x, o.z, r, 0, -o.d / 2 + 0.6, 1.4, 0.12, 0.6, 2.4);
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
const OM = {
  bench: new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.7 }), benchLeg: new THREE.MeshStandardMaterial({ color: 0x55595f, metalness: 0.5, roughness: 0.4 }),
  planter: new THREE.MeshStandardMaterial({ color: 0xb8b2a7, roughness: 0.9 }), leaves: new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 0.9 }),
  table: new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.5 }), column: new THREE.MeshStandardMaterial({ color: 0xc9c5bc, roughness: 0.9 }),
  sign: new THREE.MeshStandardMaterial({ color: 0x101418, roughness: 0.5 }), signFace: new THREE.MeshStandardMaterial({ color: 0xffd84a, emissive: 0x6b5a10, roughness: 0.5 }),
  post: new THREE.MeshStandardMaterial({ color: 0x5b6672, metalness: 0.5, roughness: 0.4 }), screenBank: new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.5 }), screenFace: new THREE.MeshStandardMaterial({ color: 0x0b2a6b, emissive: 0x16357a, emissiveIntensity: 0.8 }),
  adFrame: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.4 }), adFace: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf2a600, emissiveIntensity: 0.35 }), carpet: new THREE.MeshStandardMaterial({ color: 0x6b5b4b, roughness: 1 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fb3c8, transparent: true, opacity: 0.45, roughness: 0.1 }), block: new THREE.MeshStandardMaterial({ color: 0xa3abb4, roughness: 0.8 })
};
function buildObjects() {
  const H = scn.hall;
  let fidsMat = OM.screenFace, adN = 0;
  if (isReal() && scn.objects.some(o => o.type === 'fids' || o.type === 'fidsHang')) {
    const fl = scn.flights.slice().sort((a, b) => S.hm(a.std) - S.hm(b.std)).map(f => Object.assign({}, f, { gateName: sim && sim.gateOf[f.id] ? (findObj('station', sim.gateOf[f.id]) || {}).name || '' : '' }));
    const t = GFX.fidsTexture(fl, 'Departures'); fidsMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.8, roughness: 0.25 }); disposables.push(t, fidsMat);
  }
  const adMat = () => { if (!isReal()) return OM.adFace; const t = GFX.posterTexture(adN++); const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.75, roughness: 0.3 }); disposables.push(t, m); return m; };
  for (const o of scn.objects) {
    CUR_LAYER = o.type === 'column' || o.type === 'rcolumn' ? 'base' : 'props'; TG = LG(o); const r = o.rot || 0;
    if (o.type && o.type.startsWith('tpl:')) { const T = tplOf(o.type); if (T && T.kind === 'prop' && T.walkable && !T.model) { const m = new THREE.Mesh(G.plane, tplMat(T)); const c = S.tf(o, 0, 0); m.position.set(c[0], 0.007, c[1]); m.rotation.y = -r * Math.PI / 180; m.scale.set(o.w, 1, o.d); TG.add(m); } else tplUnit(TG, T, o, false); continue; }
    if (o.type === 'bench') { boxAt(TG, OM.bench, o.x, o.z, r, 0, 0, o.w, o.d, 0.08, 0.38); boxAt(TG, OM.benchLeg, o.x, o.z, r, -o.w / 2 + 0.15, 0, 0.08, o.d * 0.8, 0.38); boxAt(TG, OM.benchLeg, o.x, o.z, r, o.w / 2 - 0.15, 0, 0.08, o.d * 0.8, 0.38); }
    else if (o.type === 'planter') { boxAt(TG, OM.planter, o.x, o.z, r, 0, 0, o.w, o.d, 0.6); boxAt(TG, OM.leaves, o.x, o.z, r, 0, 0, o.w * 0.85, o.d * 0.85, 0.7, 0.6); }
    else if (o.type === 'table') { boxAt(TG, OM.table, o.x, o.z, r, 0, 0, o.w, o.d, 0.05, 0.7); boxAt(TG, OM.benchLeg, o.x, o.z, r, 0, 0, 0.1, 0.1, 0.7); }
    else if (o.type === 'column') boxAt(TG, OM.column, o.x, o.z, r, 0, 0, o.w, o.d, view === 'walk' ? H.h : view === 'orbit' ? 2.6 : 0.4);
    else if (o.type === 'rcolumn') { const m = new THREE.Mesh(G.cyl, OM.column); m.position.set(o.x, 0, o.z); m.rotation.y = -r * Math.PI / 180; m.scale.set(o.w, view === 'walk' ? H.h : view === 'orbit' ? 2.6 : 0.4, o.d); m.castShadow = m.receiveShadow = true; TG.add(m); }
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
  for (const v of scn.venues) {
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
  for (const c of scn.connectors) {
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
  const t = tex.wall.clone(); t.needsUpdate = true; t.repeat.set(len / tex.tile, (view === 'walk' ? scn.hall.h : 2.6) / tex.tile);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, side: THREE.DoubleSide }); disposables.push(t, m); return m;
}

function objRect(type, o) {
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
const linkGroup = new THREE.Group(); scene.add(linkGroup);
const LM = { line: new THREE.LineBasicMaterial({ color: 0x8a939d, transparent: true, opacity: 0.55 }), sel: new THREE.LineBasicMaterial({ color: 0xb08900 }), rubber: new THREE.LineBasicMaterial({ color: 0xd97706 }),
  node: new THREE.MeshBasicMaterial({ color: 0x5b6672 }), nodeSel: new THREE.MeshBasicMaterial({ color: 0xf2a600 }) };
const NODE_G = new THREE.CircleGeometry(0.35, 20).rotateX(-Math.PI / 2);
function unitOf(id) { return findObj('counter', id) || findObj('kiosk', id) || findObj('station', id); }
function unitKind(u) { if (!u) return null; if (scn.counters.includes(u)) return u.mode === 'closed' ? null : u.mode; if (scn.kiosks.includes(u)) return 'kiosk'; return u.kind === 'gate' ? 'board' : u.kind; }
function buildLinks(rubber?) {
  linkGroup.traverse(o => { if (o.geometry && o.geometry !== NODE_G) o.geometry.dispose(); }); linkGroup.clear();
  if (view !== 'plan') return;
  linkGroup.position.y = elevOf(activeLv);
  const segs = [], selSegs = [];
  for (const q of scn.queues) {
    if (lvOfO(q) !== activeLv) continue; const g = ana.geo[q.id]; if (!g) continue;
    const isSel = sel && ((sel.type === 'queue' && sel.id === q.id) || (q.targets.includes(sel.id)));
    for (const id of q.targets) { const u = unitOf(id); if (!u) continue; (isSel ? selSegs : segs).push(g.exit[0], 0.6, g.exit[1], u.x, 0.6, u.z); }
    const n = new THREE.Mesh(NODE_G, isSel ? LM.nodeSel : LM.node); n.position.set(g.exit[0], 0.7, g.exit[1]); n.scale.setScalar(isSel ? 1.2 : 0.8); linkGroup.add(n);
  }
  const mk = (arr, m) => { if (!arr.length) return; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); linkGroup.add(new THREE.LineSegments(geo, m)); };
  mk(segs, LM.line); mk(selSegs, LM.sel);
  if (rubber) mk([rubber[0], 0.8, rubber[1], rubber[2], 0.8, rubber[3]], LM.rubber);
}
function linkNodeAt(w) { // a queue's exit node under the pointer
  if (!w || view !== 'plan') return null; let best = null, bd = Math.max(0.6, 9 / plan.zoom);
  for (const q of scn.queues) { if (lvOfO(q) !== activeLv) continue; const g = ana.geo[q.id]; if (!g) continue; const d = Math.hypot(g.exit[0] - w[0], g.exit[1] - w[1]); if (d < bd) { bd = d; best = q; } }
  return best;
}
function toggleLink(q, u) {
  const uk = unitKind(u); if (!uk) return toast('That unit is closed; open it first');
  if (q.targets.length && uk !== q.kind) return toast(`${q.name || q.id} feeds ${KIND_NAME[q.kind] || q.kind}; ${u.name || u.id} is ${KIND_NAME[uk] || uk}`);
  pushUndo(); if (!q.targets.length) q.kind = uk;
  const had = q.targets.includes(u.id); q.targets = had ? q.targets.filter(t => t !== u.id) : q.targets.concat(u.id);
  commit('layout', { noUndo: true }); toast(had ? `Unlinked ${u.name || u.id}` : `${q.name || q.id} now feeds ${u.name || u.id}`);
}
function buildSelection() {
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
const D = {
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
  let n = 0; if (sim && mode === 'sim') for (const sv of sim.servers) if (sv.down && n < 96 && lvVisible(sv.res.lv)) { brkP.set(sv.x, elevOf(sv.res.lv) + 2.5 + 0.12 * Math.sin(performance.now() / 250), sv.z); brkQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), performance.now() / 900); brkM.compose(brkP, brkQ, brkS); BRK.setMatrixAt(n++, brkM); }
  BRK.count = n; BRK.instanceMatrix.needsUpdate = true;
}
// people: one instanced mesh per body part, posed every frame
const HG = GFX.humanGeometries(), NP = 9000;
const HUM: any = {};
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
const AREA_COL = { landside: '#257de0', checks: '#f47230', airside: '#00b894', venue: '#f2a600', board: '#6a4ce2', arrivals: '#b5179e' };
const STATE_COL = { walk: '#8a939d', queue: '#257de0', overflow: '#ec4647', toServer: '#00b894', service: '#00b894', through: '#00b894', recompose: '#00b894', dwell: '#6a4ce2', exit: '#8a939d' };
const ESC_COL = '#b4bac1';
// colours for flights: flights whose passengers are in the terminal at the same time never share a colour
const FPAL = ['#257de0', '#f47230', '#00b894', '#6a4ce2', '#f2a600', '#ee7fac', '#008a17', '#8a5a2b', '#00a3c4', '#b5179e', '#5c6b7a', '#c2a200'];
let flightCol = {}, oneFlight = '';
function computeFlightColors() {
  const fl = scn.flights.map(f => { const fp = S.flightParams(scn, f), std = S.hm(f.std); return { id: f.id, a: std - ((+fp.ciOpen || 120) + 20) * 60, b: std }; })
    .concat(scn.arrivals.map(f => { const a = S.hm(f.sta); return { id: f.id, a, b: a + 45 * 60 }; })).sort((x, y) => x.a - y.a);
  const used = []; flightCol = {};
  for (const f of fl) { const busy = new Set(used.filter(u => u.b > f.a && u.a < f.b).map(u => u.c)); let c = 0; while (busy.has(c) && c < FPAL.length - 1) c++; f.c = c; used.push(f); flightCol[f.id] = FPAL[c]; }
  const fs = $('fSel'); if (fs) { if (!scn.flights.some(f => f.id === oneFlight)) oneFlight = scn.flights[0] ? scn.flights[0].id : ''; fs.innerHTML = scn.flights.map(f => `<option value="${esc(f.id)}" ${f.id === oneFlight ? 'selected' : ''}>${esc(f.id)} ${esc(f.std)}</option>`).join('') + scn.arrivals.map(f => `<option value="${esc(f.id)}" ${f.id === oneFlight ? 'selected' : ''}>${esc(f.id)} arr. ${esc(f.sta)}</option>`).join(''); }
}
const SEX_COL = { f: '#b5338a', m: '#1f6fb2' };
const PRI_COL = '#d97706';
function partyColor(p) {
  if (p.escort || p.greeter) return col(ESC_COL);
  if (colorBy === 'priority') return col(p.pri ? PRI_COL : '#c3c8cf');
  if (colorBy === 'flight') return col(flightCol[p.f] || '#888');
  if (colorBy === 'oneflight') { if (p.f !== oneFlight) return col('#d3d7dc'); const k = p.cur ? p.cur.kind : p.route[p.stage]; return col(k === 'board' ? AREA_COL.board : AREA_COL[sim.area(p)] || '#888'); }
  if (colorBy === 'airline') { const a = sim.airline[p.al]; return col(a ? a.color : '#888'); }
  if (colorBy === 'route') { if (p.fallback || p.failed) return col(ROUTE_COL.fallback); if (!p.route.length) return col(ROUTE_COL.none); if (p.route[0] === 'kiosk') return col(ROUTE_COL.kiosk); if (p.route[0] === 'sbd') return col(ROUTE_COL.etag); return col(ROUTE_COL.manual); }
  if (colorBy === 'area') { const k = p.cur ? p.cur.kind : p.route[p.stage]; if (k === 'board') return col(AREA_COL.board); return col(AREA_COL[sim.area(p)] || '#888'); }
  if (colorBy === 'comfort') { const b = scn.params.bubble; return col(p.near < b ? '#d32f2f' : p.near < b * 1.35 ? '#f2a600' : '#18794e'); }
  const st = p.state === 'walk' && p.goal === 'exit' ? 'exit' : p.state; return col(STATE_COL[st] || '#888');
}
function updateDynamic() {
  if (!sim) return;
  updateBroken();
  if (mode === 'design') { for (const k in D) D[k].count = 0; for (const k in HUM) HUM[k].mesh.count = 0; return; }
  const cnt = { s: 0, t: 0, b: 0, tb: 0, cb: 0 };
  for (const k in HUM) HUM[k].n = 0;
  const arr = { s: D.s.instanceMatrix.array, t: D.t.instanceMatrix.array, b: D.b.instanceMatrix.array, tb: D.tb.instanceMatrix.array, cb: D.cb.instanceMatrix.array };
  const colArr = { s: D.s.instanceColor.array, t: D.t.instanceColor.array, b: D.b.instanceColor.array, tb: D.tb.instanceColor.array, cb: D.cb.instanceColor.array };
  const key = ['p', 's', 't', 'b', 'tb', 'cb'];
  const actE = elevOf(activeLv), natural = colorBy === 'natural', T = sim.t, steel = new THREE.Color(1, 1, 1);
  for (const p of sim.active) {
    if (p.state === 'gone') continue;
    if (view === 'plan' ? (p.lv !== activeLv && !(p.ride && p.ride.toLv === activeLv)) : view === 'orbit' ? (p.elev || 0) > actE + 0.5 : false) continue;
    const cat = natural ? null : partyColor(p), pe = p.elev || 0;
    const spd = p.state === 'queue' ? (p.moving ? Math.abs(p.v || 0) : 0) : (p.state === 'ride' || p.state === 'claim' || p.state === 'await' || p.state === 'greet' || p.state === 'service' || p.state === 'dwell' || p.state === 'inside' || p.state === 'bye' || p.state === 'conn' || p.state === 'vqueue' || p.state === 'overflow') ? 0 : Math.hypot(p.vx || 0, p.vz || 0);
    const moving = spd > 0.12, amp = moving ? Math.min(0.42, 0.12 + spd * 0.24) : 0, hz = 0.55 + 0.32 * spd;
    let ci = p.id * 3;
    sim.drawItems(p, (t, x, z, hx, hz2, it) => {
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
        drawPerson(x, pe, z, sn, cs, scale, pose, phase, pose === 'push' ? ampM * 0.8 : ampM, colorBy === 'sex' ? col(fem ? SEX_COL.f : SEX_COL.m) : cat || GFX.pick(NATURAL.coat, p.id, m), p.id, m, fem);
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
let heatMesh = null, heatTex = null;
// live heat: density right now (people per m²), or a fading trail of where people walked over the last ten minutes
const LIVE = { tex: null, mesh: null, w: 0, d: 0, cnt: null, acc: null, tmp: null, lastT: null, lv: null };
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
  if (heatMode !== 'now' && heatMode !== 'flow') { leg.hidden = true; leg.style.display = 'none'; return; }
  const W = Math.ceil(scn.hall.w), Dd = Math.ceil(scn.hall.d);
  Object.assign(LIVE, { w: W, d: Dd, cnt: new Float32Array(W * Dd), acc: new Float32Array(W * Dd), tmp: new Float32Array(W * Dd), lastT: null, lv: activeLv });
  LIVE.tex = new THREE.DataTexture(new Uint8Array(W * Dd * 4), W, Dd, THREE.RGBAFormat); LIVE.tex.magFilter = THREE.LinearFilter; LIVE.tex.minFilter = THREE.LinearFilter; LIVE.tex.flipY = false; LIVE.tex.colorSpace = THREE.SRGBColorSpace;
  LIVE.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, Dd).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: LIVE.tex, transparent: true, depthWrite: false, toneMapped: false }));
  LIVE.mesh.scale.z = -1; LIVE.mesh.position.set(W / 2, elevOf(activeLv) + 0.05, Dd / 2); LIVE.mesh.renderOrder = 3; LIVE.mesh.layers.set(1); scene.add(LIVE.mesh);
  leg.hidden = false; leg.style.display = '';
  leg.innerHTML = flowMap ? FM.fmLegendHtml(heatMode) : heatMode === 'now' ? DENS_STOPS.map(([v, c]) => `<span><i style="background:rgb(${c[0]},${c[1]},${c[2]})"></i>${v}${v === 2.2 ? '+' : ''}</span>`).join('') + '<span class="note">people per m² (above 1 is crowded, above 2 is a crush)</span>'
    : '<span><i style="background:rgb(255,214,170)"></i>few</span><span><i style="background:rgb(176,26,0)"></i>many people passed</span><span class="note">fades over about 10 minutes</span>';
  updateLiveHeat();
}
function updateLiveHeat() {
  if (!LIVE.mesh || !sim) return;
  const W = LIVE.w, Dd = LIVE.d, cnt = LIVE.cnt, tmp = LIVE.tmp; cnt.fill(0);
  if (LIVE.lv !== activeLv) { LIVE.lv = activeLv; LIVE.acc.fill(0); LIVE.lastT = null; LIVE.mesh.position.y = elevOf(activeLv) + 0.05; }
  for (const p of sim.active) {
    if (p.state === 'gone' || p.lv !== activeLv || p.state === 'ride') continue;
    sim.drawItems(p, (t, x, z) => { if (t !== 0) return; const i = Math.floor(x), j = Math.floor(z); if (i >= 0 && j >= 0 && i < W && j < Dd) cnt[j * W + i] += 1; });
  }
  // smooth over neighbouring square metres (people stand across cell edges)
  const K = [0.25, 0.5, 0.25];
  for (let j = 0; j < Dd; j++) for (let i = 0; i < W; i++) { let v = 0; for (let k = -1; k <= 1; k++) { const ii = i + k; if (ii >= 0 && ii < W) v += cnt[j * W + ii] * K[k + 1]; } tmp[j * W + i] = v; }
  for (let j = 0; j < Dd; j++) for (let i = 0; i < W; i++) { let v = 0; for (let k = -1; k <= 1; k++) { const jj = j + k; if (jj >= 0 && jj < Dd) v += tmp[jj * W + i] * K[k + 1]; } cnt[j * W + i] = v; }
  const img = LIVE.tex.image.data;
  if (heatMode === 'now') { for (let i = 0; i < W * Dd; i++) flowMap ? FM.fmColor(cnt[i] * 1.6 / 2.2, img, i * 4) : densColor(cnt[i] * 1.6, img, i * 4); } // 1.6: undo the smoothing's spread at a crowd's core
  else {
    const dt = LIVE.lastT == null ? 0 : sim.t - LIVE.lastT; if (dt < 0) LIVE.acc.fill(0); LIVE.lastT = sim.t;
    const dec = Math.exp(-Math.max(0, dt) / 600), acc = LIVE.acc; let mx = 0;
    for (let i = 0; i < W * Dd; i++) { acc[i] = acc[i] * dec + cnt[i] * Math.max(0, dt); if (acc[i] > mx) mx = acc[i]; }
    for (let i = 0; i < W * Dd; i++) { const v = mx > 0 ? Math.sqrt(acc[i] / mx) : 0, o = i * 4; if (flowMap) { FM.fmColor(v, img, o); continue; } if (v < 0.03) { img[o + 3] = 0; continue; } img[o] = 255 - 79 * v; img[o + 1] = 214 - 188 * v; img[o + 2] = 170 - 170 * v; img[o + 3] = 60 + 170 * v; }
  }
  LIVE.tex.needsUpdate = true;
}
function buildHeatPlane() {
  buildLiveHeat();
  if (heatMesh) { scene.remove(heatMesh); heatMesh.material.dispose(); heatTex && heatTex.dispose(); heatMesh = null; }
  if (heatMode === 'over' || heatMode === 'occ') { const leg = $('heatLeg'); leg.hidden = false; leg.style.display = ''; leg.innerHTML = flowMap ? FM.fmLegendHtml(heatMode) : (heatMode === 'over' ? '<span class="note">red: often crowded over the run</span>' : '<span class="note">red: most footfall over the run</span>'); }
  if (heatMode === 'off' || heatMode === 'now' || heatMode === 'flow' || !sim) return;
  const w = sim.dcols, h = sim.drows; heatTex = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat); heatTex.magFilter = THREE.LinearFilter; heatTex.minFilter = THREE.LinearFilter; heatTex.flipY = false;
  heatMesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, h * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: heatTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  // PlaneGeometry UV v=0 at bottom (z = +h); texture row 0 must be z = 0 → flip via scale
  heatMesh.scale.z = -1; heatMesh.position.set(w, elevOf(activeLv) + 0.04, h); heatMesh.renderOrder = 2; scene.add(heatMesh); updateHeat();
}
function updateHeat() {
  if (!heatMesh || !sim) return;
  const li = Math.max(0, scn.levels.findIndex(l => l.id === activeLv)), src = (heatMode === 'over' ? sim.over : sim.occ).subarray(li * sim.dlv, (li + 1) * sim.dlv); let mx = 0; for (const v of src) mx = Math.max(mx, v);
  const d = heatTex.image.data; const lo = [255, 214, 170], hi = [176, 26, 0];
  for (let i = 0; i < src.length; i++) {
    const v = mx > 0 ? Math.sqrt(src[i] / mx) : 0;
    if (flowMap) { FM.fmColor(v, d, i * 4); continue; }
    d[i * 4] = lo[0] + (hi[0] - lo[0]) * v; d[i * 4 + 1] = lo[1] + (hi[1] - lo[1]) * v; d[i * 4 + 2] = lo[2] + (hi[2] - lo[2]) * v; d[i * 4 + 3] = src[i] > 0 ? 60 + 170 * v : 0;
  }
  heatTex.needsUpdate = true;
}

// ---------------------------------------------------------------- flow map: white outlines on black with only the heat map (a presentation; the run is unchanged)
let flowMap = false, fmDirty = true, fmLv = null; const fmGroup = new THREE.Group(); fmGroup.visible = false; scene.add(fmGroup);
const FM_BG = new THREE.Color('#000000');
function buildFlowMapLines() {
  fmGroup.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); fmGroup.clear();
  fmGroup.add(FM.buildFlowMapObjects(DRW.collect(scn, S, activeLv), elevOf(activeLv))); fmDirty = false; fmLv = activeLv;
}
function setFlowMap(on) {
  flowMap = !!on; $('bFlowMap').classList.toggle('on', flowMap); $('bFmPng').hidden = !flowMap; $('stage').classList.toggle('flowmap', flowMap);
  if (flowMap) { if (view !== 'plan') setView('plan'); if (heatMode === 'off') { heatMode = sim && sim.finished() ? 'occ' : 'flow'; $('heat').value = heatMode; } fmDirty = true; }
  buildHeatPlane(); if (LIVE.mesh) { LIVE.acc.fill(0); LIVE.lastT = null; updateLiveHeat(); }
}
// everything but the heat and the outlines is hidden for this frame only
function renderFlowMap() {
  if (fmDirty || fmLv !== activeLv) buildFlowMapLines();
  const hidden = []; for (const c of scene.children) { if (c === fmGroup || c === heatMesh || c === LIVE.mesh) continue; if (c.visible) { hidden.push(c); c.visible = false; } }
  const bg = scene.background, env = scene.environment, tm = renderer.toneMapping;
  fmGroup.visible = true; scene.background = FM_BG; scene.environment = null; renderer.toneMapping = THREE.NoToneMapping;
  renderer.render(scene, camPlan);
  scene.background = bg; scene.environment = env; renderer.toneMapping = tm; fmGroup.visible = false; for (const c of hidden) c.visible = true;
}
// the values behind the flow map picture: footfall (or crowding) over the run on the 2 m grid, else the live grid
function flowField(lv, kind) {
  if (!sim) return null;
  if (kind === 'now' || kind === 'flow') { if (!LIVE.mesh || LIVE.lv !== lv) return null; return { data: kind === 'now' ? LIVE.cnt : LIVE.acc, cols: LIVE.w, rows: LIVE.d, cell: 1 }; }
  const li = Math.max(0, scn.levels.findIndex(l => l.id === lv)); return { data: (kind === 'over' ? sim.over : sim.occ).subarray(li * sim.dlv, (li + 1) * sim.dlv), cols: sim.dcols, rows: sim.drows, cell: 2 };
}
const FM_WORDS = { now: ['0.1', '2.2+ per m²', 'people per m² now'], flow: ['few', 'many', 'walked, last 10 min'], over: ['rarely', 'often', 'time crowded'], occ: ['few', 'many', 'footfall'] };
function flowMapImage(lv, kind, width) {
  const f = flowField(lv, kind); if (!f) return null; const G = DRW.collect(scn, S, lv), w = FM_WORDS[kind] || FM_WORDS.occ;
  return FM.flowMapCanvas(G, f, { width: width || 1400, caption: `${scn.name || 'Terminal'} · ${G.levelName} · ${w[2]} · ${S.fmtT(sim.t).slice(0, -3)}`, low: w[0], high: w[1] });
}
function saveFlowMapPng() {
  const cv = flowMapImage(activeLv, heatMode === 'off' ? 'occ' : heatMode, 2000); if (!cv) return toast('Run the simulation first');
  cv.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${(scn.name || 'terminal').replace(/[^\w\- ]+/g, '')} flow map ${activeLv}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
}

// ---------------------------------------------------------------- cameras & views
function resize() {
  const r = $('stage').getBoundingClientRect(); const W = Math.max(50, r.width), H = Math.max(50, r.height);
  renderer.setSize(W, H, false); camPersp.aspect = W / H; camPersp.updateProjectionMatrix(); updatePlanCam();
  if (composer) { composer.setSize(W, H); if (gtao) gtao.setSize(W, H); }
}
function updatePlanCam() {
  const r = canvas.getBoundingClientRect(), W = r.width || 800, H = r.height || 600;
  camPlan.left = -W / 2 / plan.zoom; camPlan.right = W / 2 / plan.zoom; camPlan.top = H / 2 / plan.zoom; camPlan.bottom = -H / 2 / plan.zoom;
  camPlan.position.set(plan.cx, 300, plan.cz); camPlan.lookAt(plan.cx, 0, plan.cz); camPlan.updateProjectionMatrix();
}
function fitPlan() {
  const r = canvas.getBoundingClientRect(), W = r.width || 800, H = r.height || 600;
  const l = mode === 'design' ? 74 : 12, t = mode === 'design' ? 30 : 12, rt = 12, bt = mode === 'sim' ? 90 : 52; // room for the tools, rulers and HUD
  plan.zoom = Math.max(1, Math.min((W - l - rt) / (scn.hall.w + 2), (H - t - bt) / (scn.hall.d + 2)));
  plan.cx = scn.hall.w / 2 - (l - rt) / 2 / plan.zoom; plan.cz = scn.hall.d / 2 - (t - bt) / 2 / plan.zoom; updatePlanCam(); sizeLabels();
}
function updateOrbitCam() {
  const c = Math.cos(orbit.pitch), ty = orbit.ty || 0; camPersp.position.set(orbit.tx + orbit.dist * c * Math.sin(orbit.yaw), ty + orbit.dist * Math.sin(orbit.pitch), orbit.tz + orbit.dist * c * Math.cos(orbit.yaw));
  camPersp.lookAt(orbit.tx, ty, orbit.tz);
}
function updateWalkCam() { camPersp.position.set(walk.x, walk.y + 1.65, walk.z); camPersp.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ'); }
let colorBeforeWalk = null;
function setView(v) {
  if (v !== 'plan' && flowMap) setFlowMap(false);
  if (document.pointerLockElement) document.exitPointerLock();
  if (v === 'walk' && view !== 'walk' && colorBy !== 'natural') { colorBeforeWalk = colorBy; colorBy = 'natural'; $('colorBy').value = 'natural'; $('fSel').hidden = true; legend(); }
  else if (v !== 'walk' && view === 'walk' && colorBeforeWalk && colorBy === 'natural') { colorBy = colorBeforeWalk; colorBeforeWalk = null; $('colorBy').value = colorBy; $('fSel').hidden = colorBy !== 'oneflight'; legend(); }
  view = v; ['Plan', 'Orbit', 'Walk'].forEach(n => $('v' + n).setAttribute('aria-pressed', String(v === n.toLowerCase())));
  if (v === 'orbit' && !follow) { orbit.tx = scn.hall.w / 2; orbit.tz = scn.hall.d / 2; orbit.ty = 0; }
  if (v === 'orbit' && follow) { orbit.dist = Math.min(orbit.dist, 16); orbit.pitch = Math.min(orbit.pitch, 0.6); }
  if (v === 'walk' && !follow) { const e = scn.entrances[0]; if (e) { const p = S.entrancePoint(e, scn, 0.5); walk.x = p[0]; walk.z = p[1] - 2; walk.lv = lvOfO(e); walk.y = elevOf(walk.lv); } walk.yaw = 0; walk.pitch = -0.05; walk.ride = null; }
  applyQuality(); buildStatic(); applyLevelVis();
  const help = $('help');
  if (v === 'walk') { help.innerHTML = 'Click the view to look around · <b>W A S D</b> move · <b>Shift</b> run · <b>Esc</b> release mouse'; help.style.display = 'block'; $('cross').style.display = 'block'; }
  else if (v === 'orbit') { help.innerHTML = 'Drag to orbit · right-drag to pan · wheel to zoom · click an object to select it'; help.style.display = 'block'; $('cross').style.display = 'none'; setTimeout(() => { if (view === 'orbit') help.style.display = 'none'; }, 4000); }
  else { help.style.display = 'none'; $('cross').style.display = 'none'; }
}
function screenToWorld(ev) {
  const r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top;
  if (view === 'plan') return [plan.cx + (sx - r.width / 2) / plan.zoom, plan.cz + (sy - r.height / 2) / plan.zoom];
  const ndc = new THREE.Vector2(sx / r.width * 2 - 1, -(sy / r.height) * 2 + 1); const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, camPersp);
  const t = (elevOf(activeLv) - rc.ray.origin.y) / rc.ray.direction.y; if (!(t > 0)) return null; return [rc.ray.origin.x + rc.ray.direction.x * t, rc.ray.origin.z + rc.ray.direction.z * t];
}
function pick(w) {
  if (!w) return null;
  const onLv = (type, o) => type === 'connector' ? (o.from === activeLv || o.to === activeLv) : lvOfO(o) === activeLv;
  const order = [['counter', scn.counters], ['kiosk', scn.kiosks], ['station', scn.stations], ['connector', scn.connectors], ['object', scn.objects.filter(o => o.type !== 'carpet')], ['entrance', scn.entrances], ['exit', scn.exits], ['venue', scn.venues], ['queue', scn.queues], ['object', scn.objects.filter(o => o.type === 'carpet')]];
  let best = null, ba = Infinity;
  for (const [type, list] of order) for (const o of list) {
    if (!onLv(type, o) || layerOn[layerOfSel(type, o)] === false) continue;
    const r = objRect(type, o), l = S.toLocal(o, w[0], w[1]), pad = type === 'kiosk' || type === 'object' ? 0.3 : 0.15;
    if (type === 'queue' && S.isCustomQ(o)) { if (S.queueDist(o, w[0], w[1]) < 0.3) { let len = 0; for (let k = 1; k < o.path.length; k++) len += Math.hypot(o.path[k][0] - o.path[k - 1][0], o.path[k][1] - o.path[k - 1][1]); const a = len * o.w; if (a < ba) { ba = a; best = { type, id: o.id }; } } continue; }
    if (l[0] >= r.x0 - pad && l[0] <= r.x1 + pad && l[1] >= r.z0 - pad && l[1] <= r.z1 + pad) { const a = (r.x1 - r.x0) * (r.z1 - r.z0); if (a < ba) { ba = a; best = { type, id: o.id }; } }
  }
  for (const [wtype, wl] of scn.walls.map(x => ['wall', x]).concat(scn.paths.map(x => ['path', x]), scn.dims.map(x => ['dim', x]))) { // walls, exit paths, dimensions: within half a metre of a segment
    if (lvOfO(wl) !== activeLv || layerOn[TYPE_LAYER[wtype]] === false) continue;
    for (let k = 1; k < wl.points.length; k++) { const a = wl.points[k - 1], b = wl.points[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((w[0] - a[0]) * dx + (w[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); if (Math.hypot(w[0] - a[0] - t * dx, w[1] - a[1] - t * dz) < (wl.thickness || 0.25) / 2 + 0.35) { if (!best || best.type === 'queue' || best.type === 'venue' || best.type === 'object') return { type: wtype, id: wl.id }; } }
  }
  if (!best && layerOn.areas !== false) for (const z of scn.zones.filter(z => lvOfO(z) === activeLv)) { // waiting areas: pick by their edge only, so dragging inside them still pans
    const r = S.zoneRect(z), l = S.toLocal(z, w[0], w[1]); const inside = l[0] >= r.x0 - 0.8 && l[0] <= r.x1 + 0.8 && l[1] >= r.z0 - 0.8 && l[1] <= r.z1 + 0.8;
    const edge = Math.min(Math.abs(l[0] - r.x0), Math.abs(l[0] - r.x1), Math.abs(l[1] - r.z0), Math.abs(l[1] - r.z1)); if (inside && edge < 0.8) return { type: 'zone', id: z.id };
  }
  return best;
}

// ---------------------------------------------------------------- follow a passenger
let follow = null, followPick = false;
const followMark = new THREE.Group(); scene.add(followMark); followMark.visible = false;
{
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2a600, transparent: true, opacity: 0.95, depthWrite: false }));
  ring.position.y = 0.04; followMark.add(ring);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.55, 16).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xf2a600 })); cone.position.y = 2.6; cone.name = 'arrow'; followMark.add(cone);
}
function findParty(id) { if (!sim) return null; return sim.active.find(p => p.id === id) || sim.done.find(p => p.id === id) || null; }
function pickParty(w) {
  if (!w || !sim) return null; let best = null, bd = 2.5;
  for (const p of sim.active) { if (p.lv !== activeLv && view !== 'walk') continue; const d = Math.hypot(p.x - w[0], p.z - w[1]) + (p.escort ? 0.6 : 0); if (d < bd) { bd = d; best = p; } }
  return best;
}
// click a passenger (Simulate): the person nearest the pointer on screen, in plan or 3D
const _pv = new THREE.Vector3();
function pickPerson(ev) {
  if (!sim || view === 'walk') return null;
  const r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, cam = view === 'plan' ? camPlan : camPersp, actE = elevOf(activeLv);
  let best = null, bd = view === 'plan' ? Math.max(9, 0.45 * plan.zoom) : 16;
  for (const p of sim.active) {
    if (p.state === 'gone') continue;
    if (view === 'plan' ? (p.lv !== activeLv && !(p.ride && p.ride.toLv === activeLv)) : (p.elev || 0) > actE + 0.5) continue;
    const pe = p.elev || 0;
    sim.drawItems(p, (t, x, z, hx, hz, it) => {
      if (t !== 0) return; _pv.set(x, pe + (view === 'plan' ? 0 : 1.0), z).project(cam); if (_pv.z > 1) return;
      const d = Math.hypot((_pv.x + 1) / 2 * r.width - mx, (1 - _pv.y) / 2 * r.height - my); if (d < bd) { bd = d; best = { p, m: it.m || 0 }; }
    });
  }
  return best;
}
// the card for one person; the camera stays where it is until they press Follow
function inspectPerson(h) {
  followPick = false; canvas.style.cursor = ''; const p = h.p;
  follow = { id: p.id, m: h.m, mode: follow ? follow.mode : 'eyes', yaw: Math.atan2(-(p.hx || 0), -(p.hz || -1)), since: sim.t, inspect: true };
  followMark.visible = true; followMark.scale.setScalar(0.6); renderFollow(); $('follow').classList.add('on');
}
// where one member of a party stands
function memberPos(p, m) { let at = null; sim.drawItems(p, (t, x, z, hx, hz, it) => { if (t === 0 && (it.m || 0) === m && !at) at = [x, z]; }); return at || [p.x, p.z]; }
function followRandom() {
  if (!sim || !sim.active.length) return toast('Nobody in the terminal yet · press Play first');
  const pool = sim.active.filter(p => !p.escort && p.route.length && p.stage < 2 && (view === 'walk' || p.lv === activeLv));
  const all = pool.length ? pool : sim.active.filter(p => !p.escort);
  if (!all.length) return toast('Nobody to follow right now');
  startFollow(all[Math.floor(Math.random() * all.length)]);
}
function startFollow(p) {
  followPick = false; canvas.style.cursor = ''; $('help').style.display = 'none';
  const prevMode = follow ? follow.mode : 'eyes';
  follow = { id: p.id, m: follow && follow.id === p.id ? follow.m : null, mode: prevMode, yaw: Math.atan2(-(p.hx || 0), -(p.hz || -1)), since: sim.t }; followMark.scale.setScalar(1);
  if (view === 'orbit') { orbit.dist = Math.min(orbit.dist, 16); orbit.pitch = Math.min(Math.max(orbit.pitch, 0.35), 0.6); }
  if (view === 'plan') plan.zoom = Math.max(plan.zoom, 12);
  if (view === 'walk' && document.pointerLockElement) document.exitPointerLock();
  followMark.visible = true; $('bFollow').textContent = 'Stop following'; renderFollow(); $('follow').classList.add('on');
}
function stopFollow() {
  follow = null; followPick = false; canvas.style.cursor = ''; followMark.visible = false; followMark.scale.setScalar(1); $('follow').classList.remove('on'); $('bFollow').textContent = 'Follow';
  if (view !== 'walk' || !$('help').textContent.includes('W A S D')) $('help').style.display = 'none';
  if (view === 'walk') { walk.pitch = -0.05; walk.y = elevOf(walk.lv); }
}
function followStep(dt) {
  const p = findParty(follow.id); if (!p) { followMark.visible = false; return; }
  const el = p.elev != null ? p.elev : elevOf(p.lv), gone = p.state === 'gone';
  const mp = follow.m != null && !gone ? memberPos(p, follow.m) : [p.x, p.z];
  followMark.visible = !gone && (!follow.inspect || view !== 'plan' || p.lv === activeLv); followMark.position.set(mp[0], el, mp[1]); const ar = followMark.getObjectByName('arrow'); ar.position.y = 2.6 + Math.sin(performance.now() / 300) * 0.12; ar.visible = view !== 'walk';
  if (follow.inspect) return; // just looking: the camera stays put
  if (p.lv !== activeLv && !gone) { activeLv = p.lv; syncLvSel(); applyLevelVis(); }
  // heading, smoothed so the camera doesn't jitter when people shuffle in a queue
  const sp = Math.hypot(p.vx || 0, p.vz || 0), hx = sp > 0.15 ? p.vx / sp : (p.hx || 0), hz = sp > 0.15 ? p.vz / sp : (p.hz || -1);
  const target: any = Math.atan2(-hx, -hz); let d = target - follow.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  follow.yaw += d * Math.min(1, dt * (sp > 0.15 ? 2.5 : 0.8));
  const k = Math.min(1, dt * 6);
  if (view === 'plan') { plan.cx += (p.x - plan.cx) * k; plan.cz += (p.z - plan.cz) * k; updatePlanCam(); }
  else if (view === 'orbit') { orbit.tx += (p.x - orbit.tx) * k; orbit.tz += (p.z - orbit.tz) * k; orbit.ty = (orbit.ty || 0) + (el + 1 - (orbit.ty || 0)) * k; }
  else if (view === 'walk') {
    const fx = -Math.sin(follow.yaw), fz = -Math.cos(follow.yaw);
    if (follow.mode === 'eyes') { walk.x = p.x + fx * 0.25; walk.z = p.z + fz * 0.25; walk.y = el; walk.yaw = follow.yaw; walk.pitch = -0.08; }
    else { const tx = p.x - fx * 4, tz = p.z - fz * 4; walk.x += (tx - walk.x) * k; walk.z += (tz - walk.z) * k; walk.y = el + 0.9; walk.yaw = follow.yaw; walk.pitch = -0.28; }
    walk.lv = p.lv;
  }
}
const STEP_NAME = Object.assign({}, S.KIND_NAMES, { wait: 'Wait airside', board: 'Boarding', claim: 'Baggage claim' });
const mmss = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min' : m + ' min'; };
function doingNow(p) {
  if (p.state === 'claim') return p.bagReady > sim.t ? `At the belt, waiting for ${p.claimBags} bag${p.claimBags > 1 ? 's' : ''} (${mmss(p.bagReady - sim.t)} to go)` : 'Taking bags off the belt';
  if (p.arr && p.state === 'gone') return `Left the building at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}`;
  if (p.arr && p.state === 'walk' && p.goal === 'claim') return 'Walking to the baggage belt';
  if (p.arr && p.state === 'walk' && p.goal === 'exit') return 'Walking to the exit';
  if (p.state === 'gone') return p.boarded ? `Boarded at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}` : p.missed ? `Missed the flight (${S.fmtT(p.tExit).replace(/:\d\d$/, "")})` : p.escort ? `Went home at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}` : `Left the terminal at ${S.fmtT(p.tExit).replace(/:\d\d$/, "")}`;
  if (p.escort) return p.state === 'bye' ? 'Saying goodbye' : p.goal === 'exit' ? 'Walking home' : 'Accompanying the party';
  if (p.greeter) return p.state === 'greet' ? 'Welcoming their party' : p.state === 'await' ? `Waiting for ${p.f} to come out${p.tReady ? ' · ' + mmss(sim.t - p.tReady) + ' so far' : ''}` : p.goal === 'exit' ? 'Leaving with their party' : 'Walking to the meeting point';
  if (p.state === 'await') return 'Looking for whoever came to meet them';
  if (p.state === 'greet') return 'Hugs and hellos with their welcomers';
  if (p.goal === 'meet') return 'Spotted their welcomers, walking over';
  const k = p.cur ? p.cur.kind : p.route[p.stage], nm = (STEP_NAME[k] || k || '').toLowerCase(), since = p.cur && p.cur.tJoin != null ? ' · ' + mmss(sim.t - p.cur.tJoin) + ' so far' : '';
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
  const f = scn.flights.find(x => x.id === p.f) || scn.arrivals.find(x => x.id === p.f), al = scn.airlines.find(a => a.code === p.al), gate = p.arr ? (sim.carOf[p.f] ? 'belt ' + ((findObj('station', sim.carOf[p.f]) || {}).name || '') : '') : sim.gateOf[p.f] ? (findObj('station', sim.gateOf[p.f]) || {}).name : '';
  const std = f && !p.arr ? S.hm(f.std) : null, bags = p.arr && p.claimBags ? p.claimBags : p.bags || 0;
  const who = p.escort ? `${p.size} well-wisher${p.size > 1 ? 's' : ''}` : p.greeter ? `${p.size} welcomer${p.size > 1 ? 's' : ''}` : p.size === 1 ? 'Travelling alone' : `Party of ${p.size}`;
  const pers = p.persona && S.PERSONAS[p.persona] ? S.PERSONAS[p.persona].name : '', needs = p.need ? Object.entries<any>(p.need).map(([k, v]) => `${k}${v > 1 ? ' ×' + v : ''}`).join(', ') : '';
  let steps = '';
  if (!p.escort && !p.greeter) {
    const recByKind = {}; for (const r of p.rec || []) recByKind[r.kind] = r;
    steps = '<ol>' + p.route.map((k, i) => {
      const r = recByKind[k], done = i < p.stage || p.state === 'gone' && (p.boarded || p.exited), now = i === p.stage && p.state !== 'gone';
      let t = '';
      if (r && r.tJoin != null && r.tDisp != null) t = 'waited ' + mmss(r.tDisp - r.tJoin); else if (now && p.cur && p.cur.tJoin != null) t = mmss(sim.t - p.cur.tJoin) + '…';
      if (k === 'wait' && p.visits && p.visits.length) t = p.visits.length + ' stop' + (p.visits.length > 1 ? 's' : '');
      return `<li class="${done ? 'done' : now ? 'now' : 'todo'}"><span>${done ? '✓' : now ? '▶' : '○'}</span><span>${esc(STEP_NAME[k] || k)}</span><span class="note">${t}</span></li>`;
    }).join('') + '</ol>';
  }
  const inT = (p.state === 'gone' ? p.tExit : sim.t) - p.tArr;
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
    const T = !p.arr && sim.ft && sim.ft[p.f]; if (T && T.model !== 'free') facts.push(p.group === 0 ? 'boards with the priority group' : 'boarding group ' + p.group);
    facts.push(p.eu ? (p.egate ? 'EU passport, uses e-gates' : 'EU passport') : 'non-EU passport');
    if (p.walked) facts.push('walked ' + Math.round(p.walked) + ' m so far');
  }
  put('fb', `<h4>${esc(who)}${f ? ' · ' + esc(f.id) : ''}</h4>
    <div class="note">${al ? esc(al.name) : esc(p.al)}${f ? (p.arr ? ' · arrived ' + esc(f.sta) : ' · departs ' + esc(f.std)) : ''}${gate ? (p.arr ? ' · ' : ' · gate ') + esc(gate) : ''}${p.escort ? '' : ` · ${bags} bag${bags === 1 ? '' : 's'}${p.trolley ? ', trolley' : ''}${p.prm ? ' · reduced mobility' : ''}${p.lounge ? ' · lounge access' : ''}`}</div>
    ${pers ? `<div class="note">${esc(pers)}${needs ? ' · stopped at: ' + esc(needs) : ''}${p.meet && !p.greeter ? ' · being met' : ''}</div>` : p.meet && !p.greeter ? '<div class="note">Someone is coming to meet them</div>' : ''}
    ${person}${facts.length ? `<div class="note">${esc(facts.join(' · '))}</div>` : ''}
    <div class="st">${esc(doingNow(p))}</div>
    ${steps}
    <div class="note">In the terminal ${mmss(inT)} (arrived ${S.fmtT(p.tArr).replace(/:\d\d$/, "")})${std != null && p.state !== 'gone' ? ` · departure in ${mmss(std - sim.t)}` : ''}</div>`);
  if (follow.inspect) { put('fbtn', `<div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn sm" data-fl="follow">Follow them</button><button class="btn sm" data-fl="stop">Close (Esc)</button></div>`); return; }
  put('fbtn', `<div class="row" style="margin-top:8px;flex-wrap:wrap">${view === 'walk' ? `<button class="btn sm" data-fl="eyes" aria-pressed="${follow.mode === 'eyes'}">Their eyes</button><button class="btn sm" data-fl="behind" aria-pressed="${follow.mode === 'behind'}">Behind them</button>` : `<button class="btn sm" data-fl="walk">Ride along in 3D</button>`}<button class="btn sm" data-fl="next">Another</button><button class="btn sm" data-fl="stop">Stop (Esc)</button></div>`);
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
canvas.addEventListener('pointerdown', (ev: any) => {
  canvas.setPointerCapture(ev.pointerId);
  const w = screenToWorld(ev);
  if (view === 'walk') {
    if (!document.pointerLockElement) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
    drag = { mode: 'look', x: ev.clientX, y: ev.clientY }; return;
  }
  if (followPick && ev.button === 0 && view !== 'walk') { const p = pickParty(w); if (p) startFollow(p); else toast('No passenger there · click closer to someone, or press F for a random one'); return; }
  if (view === 'orbit') { drag = { mode: ev.button === 2 || ev.shiftKey ? 'opan' : 'orbit', x: ev.clientX, y: ev.clientY, moved: 0, w, shift: ev.shiftKey }; return; }
  const panNow = ev.button !== 0 || spaceDown || tool === 'pan';
  if (panNow) { drag = { mode: 'pan', x: ev.clientX, y: ev.clientY, moved: 0 }; canvas.style.cursor = 'grabbing'; return; }
  // Simulate: the layout is locked; a click selects a unit to see how it runs, a drag pans
  if (mode === 'sim') { drag = { mode: 'pan', x: ev.clientX, y: ev.clientY, moved: 0, click: true, w }; return; }
  if (drawMode) { drawClick(w, ev.detail >= 2); return; }
  if (tool === 'measure') { const p = (!ev.altKey && featureSnap(w)) || snapW(w); measure = { a: p, b: p }; drag = { mode: 'measure', moved: 0 }; return; }
  if (tool === 'dimension') { const p = (!ev.altKey && featureSnap(w)) || snapW(w); measure = { a: p, b: p, dim: true }; drag = { mode: 'measure', moved: 0, dim: true }; return; }
  if (view === 'plan') { const nq = linkNodeAt(w); if (nq) { setSel({ type: 'queue', id: nq.id }); drag = { mode: 'link', q: nq, moved: 0 }; return; } }
  const hit = pick(w);
  if (hit && ev.shiftKey) { setSel(hit, true); return; }
  if (hit && multi.length > 1 && isSelected(hit)) { // move everything selected together
    pushUndo(); drag = { mode: 'gmove', start: w, items: multi.map(s => { const o = findObj(s.type, s.id); return { s, o, x: o.x, z: o.z, pts: o.points ? clone(o.points) : null }; }), moved: 0 }; return;
  }
  if (hit && POLY[hit.type]) {
    setSel(hit); const o = findObj(hit.type, hit.id); pushUndo();
    const vi = o.curve ? -1 : o.points.findIndex(p => Math.hypot(p[0] - w[0], p[1] - w[1]) < Math.max(0.5, 8 / plan.zoom));
    drag = { mode: 'wall', o, vi, start: w, orig: clone(o.points), moved: 0 }; return;
  }
  if (hit && hit.type === 'queue' && S.isCustomQ(findObj('queue', hit.id))) {
    const o = findObj('queue', hit.id); setSel(hit); pushUndo();
    const wp = o.path.map(p => S.tf(o, p[0], p[1])), vi = wp.findIndex(p => Math.hypot(p[0] - w[0], p[1] - w[1]) < Math.max(0.45, 8 / plan.zoom));
    if (ev.detail >= 2) { // double-click: on a corner removes it, on a lane adds one
      if (vi >= 0) { if (o.path.length > 2) o.path.splice(vi, 1); else { undoStack.pop(); return toast('A queue needs at least two points'); } }
      else { const l = S.toLocal(o, w[0], w[1]); let bi = 1, bd = Infinity; for (let k = 1; k < o.path.length; k++) { const a = o.path[k - 1], b = o.path[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((l[0] - a[0]) * dx + (l[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(l[0] - a[0] - t * dx, l[1] - a[1] - t * dz); if (d < bd) { bd = d; bi = k; } } o.path.splice(bi, 0, [+l[0].toFixed(2), +l[1].toFixed(2)]); }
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
  if (view === 'plan') cursorW = screenToWorld(ev);
  if (!drag) return;
  const dx = ev.clientX - (drag.x || 0), dy = ev.clientY - (drag.y || 0);
  if (drag.mode === 'measure') { const w0 = screenToWorld(ev); measure.b = (!ev.shiftKey && !ev.altKey && featureSnap(w0)) || snapW(w0, measure.a, ev.shiftKey); drag.moved++; return; }
  if (drag.mode === 'marquee') { marquee.b = screenToWorld(ev); drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = ev.clientX; drag.y = ev.clientY; return; }
  if (drag.mode === 'gmove') {
    const w = screenToWorld(ev), sn = v => snap ? Math.round(v / snap) * snap : v, ddx = sn(w[0] - drag.start[0]), ddz = sn(w[1] - drag.start[1]);
    for (const it of drag.items) { if (it.pts) it.o.points = it.pts.map(p => [+(p[0] + ddx).toFixed(2), +(p[1] + ddz).toFixed(2)]); else { it.o.x = +(it.x + ddx).toFixed(2); it.o.z = +(it.z + ddz).toFixed(2); } }
    drag.moved++; liveLayout(); return;
  }
  if (drag.mode === 'wall') {
    const w = screenToWorld(ev), sn = v => snap ? Math.round(v / snap) * snap : v, o = drag.o;
    const fs: any = scn.dims.includes(o) ? featureSnap(w, o) : null;
    if (drag.vi >= 0) o.points[drag.vi] = fs ? fs.slice() : [+sn(w[0]).toFixed(2), +sn(w[1]).toFixed(2)];
    else { const ddx = sn(w[0] - drag.start[0]), ddz = sn(w[1] - drag.start[1]); o.points = drag.orig.map(p => [+(p[0] + ddx).toFixed(2), +(p[1] + ddz).toFixed(2)]); }
    drag.moved++; liveLayout(); return;
  }
  if (drag.mode === 'link') { const w = screenToWorld(ev), g = ana.geo[drag.q.id]; if (w && g) buildLinks([g.exit[0], g.exit[1], w[0], w[1]]); drag.moved++; return; }
  if (drag.mode === 'qvert') {
    const w = screenToWorld(ev), sn = v => snap ? Math.round(v / snap) * snap : v, o = drag.o;
    let p = [sn(w[0]), sn(w[1])]; const nb = o.path[drag.vi - 1] || o.path[drag.vi + 1];
    if (ev.shiftKey && nb) { const a = S.tf(o, nb[0], nb[1]), dx = p[0] - a[0], dz = p[1] - a[1], ang = Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dz); p = [a[0] + Math.cos(ang) * l, a[1] + Math.sin(ang) * l]; }
    const l = S.toLocal(o, p[0], p[1]); o.path[drag.vi] = [+l[0].toFixed(2), +l[1].toFixed(2)]; drag.moved++; liveLayout(); return;
  }
  if (drag.mode === 'pan') { plan.cx -= dx / plan.zoom; plan.cz -= dy / plan.zoom; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); updatePlanCam(); }
  else if (drag.mode === 'move') {
    const w = screenToWorld(ev); const sn = v => snap ? Math.round(v / snap) * snap : v;
    drag.o.x = +sn(w[0] - drag.dx).toFixed(2); drag.o.z = +sn(w[1] - drag.dz).toFixed(2); drag.moved++;
    liveLayout();
  }
  else if (drag.mode === 'orbit') { orbit.yaw -= dx * 0.005; orbit.pitch = Math.min(1.5, Math.max(0.08, orbit.pitch + dy * 0.004)); drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); }
  else if (drag.mode === 'opan') { const k = orbit.dist / 700, c = Math.cos(orbit.yaw), s = Math.sin(orbit.yaw); orbit.tx -= (dx * c + dy * s) * k; orbit.tz -= (-dx * s + dy * c) * k; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); }
  else if (drag.mode === 'look' && !document.pointerLockElement) { walk.yaw -= dx * 0.004; walk.pitch = Math.max(-1.3, Math.min(1.3, walk.pitch - dy * 0.004)); drag.x = ev.clientX; drag.y = ev.clientY; }
});
// ---- drawing freeform walls: click corners, double-click or Enter to finish, Esc to cancel
const drawGroup = new THREE.Group(); scene.add(drawGroup);
function drawRefresh(hover?) {
  drawGroup.traverse(o => { if (o.geometry && o.geometry !== G.box) o.geometry.dispose(); }); drawGroup.clear(); if (!drawMode) return;
  drawGroup.position.y = elevOf(activeLv);
  const pts = drawMode.shape ? curveDraft(drawMode, hover) : drawMode.points.concat(hover ? [hover] : []);
  if (pts.length >= 2) {
    const lines = drawMode.kind === 'queue' ? [S.offsetLine(pts, drawMode.w / 2), S.offsetLine(pts, -drawMode.w / 2), pts] : [pts];
    for (const L of lines) { const g = new THREE.BufferGeometry().setFromPoints(L.map(p => new THREE.Vector3(p[0], 0.5, p[1]))); drawGroup.add(new THREE.Line(g, M.selLine)); }
  }
  for (const p of drawMode.points) { const d = new THREE.Mesh(G.box, M.selFill); d.position.set(p[0], 0.05, p[1]); d.scale.set(0.6, 0.1, 0.6); drawGroup.add(d); }
  if (hover && drawMode.points.length) {
    const a = drawMode.points[drawMode.points.length - 1]; let tot = 0; for (let k = 1; k < pts.length; k++) tot += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const what = { wall: 'Wall', glass: 'Glass wall', window: 'Window wall', queue: 'Queue lane' }[drawMode.kind];
    $('help').textContent = `${what}: this piece ${r1(Math.hypot(hover[0] - a[0], hover[1] - a[1]))} m, total ${r1(tot)} m · click to add a corner · double-click or Enter to finish · Backspace removes the last corner · Esc cancels`;
  }
}
function snapPt(w, prev, shift) {
  const sn = v => snap ? Math.round(v / snap) * snap : v; let p = [sn(w[0]), sn(w[1])];
  if (prev && shift) { const dx = p[0] - prev[0], dz = p[1] - prev[1], a = Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dz); p = [prev[0] + Math.cos(a) * l, prev[1] + Math.sin(a) * l]; } // Shift: 45° steps
  return [+p[0].toFixed(2), +p[1].toFixed(2)];
}
// curved walls: stored as many short straight pieces (one about every half metre), so the simulation needs nothing new;
// the wall remembers its shape (o.curve) so an oval can be resized and the wall moves as one piece
const fx2 = v => +v.toFixed(2);
function ovalPts(cx, cz, rx, rz, rotDeg) {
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
const ptsCentre = pts => { const q = pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-6 ? pts.slice(0, -1) : pts; return q.reduce((s, p) => [s[0] + p[0] / q.length, s[1] + p[1] / q.length], [0, 0]); };
// the shape being drawn, from the clicks so far and the pointer
function curveDraft(d, hover) {
  const P = d.points.concat(hover ? [hover] : []);
  if (d.shape === 'oval') { if (P.length < 2) return P; const c = P[0], h = P[1]; let rx = Math.abs(h[0] - c[0]), rz = Math.abs(h[1] - c[1]); if (d.shift) rx = rz = Math.max(rx, rz, Math.hypot(h[0] - c[0], h[1] - c[1]) / Math.SQRT2); rx = Math.max(0.5, rx); rz = Math.max(0.5, rz); return ovalPts(c[0], c[1], rx, rz, 0); }
  if (d.shape === 'arc') { if (P.length < 3) return P; return arcPts(P[0], P[1], P[2]); }
  return P;
}
function startDraw(kind, shape?) {
  if (view !== 'plan') { setView('plan'); fitPlan(); }
  drawMode = { kind, shape: shape || null, points: [], w: kind === 'queue' ? 1.2 : 0 }; setSel(null); setToolUI(kind === 'queue' ? 'queue' : kind === 'path' ? 'path' : 'wall');
  const h = $('help'); h.style.display = 'block'; h.textContent = kind === 'path' ? 'Click from where people leave the desks or units, then each corner of the way they should walk · double-click or Enter to finish · Esc cancels' : kind === 'queue' ? 'Click where people join the queue, then click each corner along the lane, ending at the counters · Shift keeps 45° angles · Esc cancels' : 'Click to place the first corner · Shift keeps 45° angles · Esc cancels';
  if (shape === 'arc') h.textContent = 'Curved wall: click where it starts, where it ends, then a point the curve passes through · Esc cancels';
  if (shape === 'oval') h.textContent = 'Round or oval wall: click the centre, then click to set its size (hold Shift for a circle) · Esc cancels';
}
function drawClick(w, dbl) {
  const p = snapPt(w, drawMode.points[drawMode.points.length - 1], drawMode.shift);
  if (dbl) { finishDraw(); return; }
  const last = drawMode.points[drawMode.points.length - 1];
  if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.05) drawMode.points.push(p);
  if ((drawMode.shape === 'oval' && drawMode.points.length >= 2) || (drawMode.shape === 'arc' && drawMode.points.length >= 3)) { finishDraw(); return; }
  drawRefresh();
}
function finishDraw() {
  if (!drawMode) return; const d = drawMode; drawMode = null; drawRefresh(); $('help').style.display = 'none'; setToolUI(tool);
  if (d.points.length < 2) return toast(d.kind === 'queue' ? 'A queue needs a start and an end' : d.kind === 'path' ? 'An exit path needs at least two points' : 'A wall needs at least two corners');
  if (d.kind === 'path') {
    pushUndo(); const a = d.points[0];
    // link the desks, kiosks and units along the first stretch of the path (within 4 m of it)
    const segD = (x, z) => { let b = 1e9; for (let i = 0; i < d.points.length - 1; i++) { const [ax, az] = d.points[i], [bx, bz] = d.points[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); b = Math.min(b, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return b; };
    const near = [].concat(scn.counters.map(o => ['counter', o]), scn.kiosks.map(o => ['kiosk', o]), scn.stations.filter(o => o.kind !== 'gate' && o.kind !== 'arrdoor' && o.kind !== 'carousel').map(o => ['station', o])).filter(([t, o]) => lvOfO(o) === activeLv && (Math.hypot(o.x - a[0], o.z - a[1]) < 6 || segD(o.x, o.z) < 4)).map(([, o]) => o.id);
    const w = { id: newId('P', scn.paths), name: 'Exit path ' + (scn.paths.length + 1), level: activeLv, points: d.points, units: near, next: '' };
    scn.paths.push(w); sel = { type: 'path', id: w.id }; multi = [sel]; commit('layout', { noUndo: true });
    return toast(near.length ? `Exit path drawn for ${near.length} unit${near.length > 1 ? 's' : ''} next to its start · pick others in the Inspector` : 'Exit path drawn · pick the desks or units that use it in the Inspector');
  }
  if (d.kind === 'queue') {
    pushUndo(); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of d.points) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    const cx = +((x0 + x1) / 2).toFixed(2), cz = +((z0 + z1) / 2).toFixed(2);
    const q = { id: newId('Q', scn.queues), name: 'Queue ' + (scn.queues.length + 1), kind: 'manual', level: activeLv, x: cx, z: cz, rot: 0, L: +(x1 - x0).toFixed(2) || 1, lanes: 1, w: d.w, flip: false, airlines: ['*'], targets: [], capOverride: 0, path: d.points.map(p => [+(p[0] - cx).toFixed(2), +(p[1] - cz).toFixed(2)]) };
    // feed the counters or kiosks nearest to where the queue ends
    const end = d.points[d.points.length - 1], near = scn.counters.filter(c => lvOfO(c) === activeLv && c.mode !== 'closed').map(c => [c, Math.hypot(c.x - end[0], c.z - end[1])]).sort((a, b) => a[1] - b[1]);
    if (near.length && near[0][1] < 12) { q.kind = near[0][0].mode === 'sbd' ? 'sbd' : 'manual'; q.targets = near.filter(n => n[1] < near[0][1] + 6 && (n[0].mode === 'sbd') === (q.kind === 'sbd')).slice(0, 4).map(n => n[0].id); }
    scn.queues.push(q); sel = { type: 'queue', id: q.id }; multi = [sel]; commit('layout', { noUndo: true });
    return toast(q.targets.length ? `Queue drawn, feeding ${q.targets.length} counter${q.targets.length > 1 ? 's' : ''} · drag corners to adjust, double-click a lane to add a corner` : 'Queue drawn · choose what it feeds in the card on the left');
  }
  let curve = null, pts = d.points;
  if (d.shape === 'oval') { const c = d.points[0], h = d.points[1]; let rx = Math.abs(h[0] - c[0]), rz = Math.abs(h[1] - c[1]); if (d.shift) rx = rz = Math.max(rx, rz, Math.hypot(h[0] - c[0], h[1] - c[1]) / Math.SQRT2); rx = fx2(Math.max(0.5, rx)); rz = fx2(Math.max(0.5, rz)); curve = { type: 'oval', rx, rz, rot: 0 }; pts = ovalPts(c[0], c[1], rx, rz, 0); }
  else if (d.shape === 'arc') { if (d.points.length < 3 || !arcInfo(d.points[0], d.points[1], d.points[2])) return toast('A curved wall needs a start, an end and a point the curve passes through, not on one line'); const k = arcInfo(d.points[0], d.points[1], d.points[2]); curve = { type: 'arc', r: fx2(k.r) }; pts = arcPts(d.points[0], d.points[1], d.points[2]); }
  pushUndo(); const w: any = { id: newId('W', scn.walls), kind: d.kind, level: activeLv, points: pts, thickness: d.kind === 'wall' ? 0.25 : 0.15 }; if (curve) w.curve = curve;
  scn.walls.push(w); sel = { type: 'wall', id: w.id }; multi = [sel]; commit('layout', { noUndo: true }); toast('Wall added · drag a corner to reshape it, or the wall to move it');
}
function cancelDraw() { drawMode = null; drawRefresh(); $('help').style.display = 'none'; setToolUI(tool); }
canvas.addEventListener('mousemove', (ev: any) => { if (drawMode) { drawMode.shift = ev.shiftKey; drawRefresh(snapPt(screenToWorld(ev), drawMode.points[drawMode.points.length - 1], ev.shiftKey)); } });
canvas.addEventListener('pointerup', (ev: any) => {
  if (!drag) return;
  setToolUI(tool);
  if (drag.mode === 'measure') {
    const len = Math.hypot(measure.b[0] - measure.a[0], measure.b[1] - measure.a[1]);
    if (drag.dim && len >= 0.05) { pushUndo(); const d = { id: newId('D', scn.dims), level: activeLv, points: [measure.a.slice(), measure.b.slice()], offset: 0.6, text: '' }; scn.dims.push(d); measure = null; drag = null; sel = { type: 'dim', id: d.id }; multi = [sel]; commit('layout', { noUndo: true }); toast('Dimension added · it prints on technical drawings · Delete removes it'); return; }
    if (len < 0.05) measure = null; drag = null; return;
  }
  if (drag.mode === 'marquee') {
    const m = marquee; marquee = null; drag = null;
    if (!m || Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) * plan.zoom < 5) { if (!ev.shiftKey) setSel(null); return; }
    const x0 = Math.min(m.a[0], m.b[0]), x1 = Math.max(m.a[0], m.b[0]), z0 = Math.min(m.a[1], m.b[1]), z1 = Math.max(m.a[1], m.b[1]), got = ev.shiftKey ? selList().slice() : [];
    for (const t of Object.keys(TYPE_NAMES)) for (const o of coll(t)) { if (t === 'connector' ? (o.from !== activeLv && o.to !== activeLv) : lvOfO(o) !== activeLv) continue; const b: any = boxOf({ type: t, id: o.id }); if (b && b.x0 >= x0 && b.x1 <= x1 && b.z0 >= z0 && b.z1 <= z1 && !got.some(g => g.type === t && g.id === o.id)) got.push({ type: t, id: o.id }); }
    multi = got; sel = got[got.length - 1] || null; buildSelection(); buildLinks(); renderSelCard(); renderOutline(); if (got.length) showTab('insp'); return;
  }
  if (drag.mode === 'gmove') { if (drag.moved) commit('layout', { noUndo: true }); else undoStack.pop(); drag = null; return; }
  if (drag.mode === 'pan' && drag.click && drag.moved < 4 && mode === 'sim') { const hp = pickPerson(ev); if (hp) inspectPerson(hp); else setSel(pick(drag.w)); drag = null; return; }
  if (drag.mode === 'link') { const w = screenToWorld(ev), hit = w && pick(w); buildLinks(); const u = hit && (hit.type === 'counter' || hit.type === 'kiosk' || hit.type === 'station') ? findObj(hit.type, hit.id) : null; if (u) toggleLink(drag.q, u); else if (drag.moved > 2) toast('Drop the line on a counter, kiosk or station to link it'); drag = null; return; }
  if (drag.mode === 'move' || drag.mode === 'wall' || drag.mode === 'qvert') { if (drag.moved) commit('layout', { noUndo: true }); else undoStack.pop(); }
  else if (drag.mode === 'pan' && drag.click && drag.moved < 4) setSel(null);
  else if (drag.mode === 'orbit' && drag.moved < 4) { const hp = mode === 'sim' ? pickPerson(ev) : null; if (hp) inspectPerson(hp); else setSel(pick(drag.w), drag.shift && mode === 'design'); }
  drag = null;
});
document.addEventListener('mousemove', (ev: any) => { if (document.pointerLockElement === canvas && view === 'walk') { walk.yaw -= ev.movementX * 0.0025; walk.pitch = Math.max(-1.3, Math.min(1.3, walk.pitch - ev.movementY * 0.0025)); } });
canvas.addEventListener('wheel', (ev: any) => {
  ev.preventDefault();
  if (view === 'plan') { const before = screenToWorld(ev); plan.zoom = Math.min(120, Math.max(2, plan.zoom * Math.exp(-ev.deltaY * 0.0015))); const r = canvas.getBoundingClientRect(); plan.cx = before[0] - (ev.clientX - r.left - r.width / 2) / plan.zoom; plan.cz = before[1] - (ev.clientY - r.top - r.height / 2) / plan.zoom; updatePlanCam(); sizeLabels(); }
  else if (view === 'orbit') orbit.dist = Math.min(400, Math.max(5, orbit.dist * Math.exp(ev.deltaY * 0.0012)));
}, { passive: false });
let liveRaf = 0;
function liveLayout() { if (liveRaf) return; liveRaf = requestAnimationFrame(() => { liveRaf = 0; if (drag && drag.o && sel && sel.type === 'queue') ana.geo[drag.o.id] = S.queueGeometry(drag.o); if (drag && drag.items) for (const it of drag.items) if (it.s.type === 'queue') ana.geo[it.o.id] = S.queueGeometry(it.o); buildStatic(); renderSelCard(); }); }

const typing = el => el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
document.addEventListener('keydown', (ev: any) => {
  if (typing(document.activeElement)) { if (ev.key === 'Escape') (document.activeElement as HTMLElement).blur(); return; }
  if ($('modal').classList.contains('on')) { if (ev.key === 'Escape') $('modal').classList.remove('on'); return; }
  if ((follow || followPick) && ev.key === 'Escape') { stopFollow(); return; }
  const k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
  if (mod && k === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); return; }
  if (mod && k === 'y') { ev.preventDefault(); redo(); return; }
  if (mode === 'sim' && (k === 'f') && !mod) { followRandom(); return; }
  if (follow && view === 'walk' && /^[wasd]$/i.test(ev.key)) { stopFollow(); walk.lv = activeLv; }
  if (drawMode) { if (ev.key === 'Enter') { ev.preventDefault(); finishDraw(); } else if (ev.key === 'Escape') cancelDraw(); else if (ev.key === 'Backspace') { ev.preventDefault(); drawMode.points.pop(); drawRefresh(); } return; }
  if (view === 'walk') { walk.keys[k] = true; if (k === ' ') { ev.preventDefault(); togglePlay(); } return; }
  if (k === '?' || (k === '/' && ev.shiftKey)) { showKeys(); return; }
  if (!mod && !ev.altKey) {
    if (k === '1') { setView('plan'); fitPlan(); return; } if (k === '2') { setView('orbit'); return; } if (k === '3') { setView('walk'); return; }
    if (k === '0') { setView('plan'); fitPlan(); return; }
    if (k === 'd' && mode !== 'design') { setMode('design'); return; }
    if (k === 'd' && mode === 'design' && view === 'plan' && !drawMode) { setTool('dimension'); return; } if (k === 's' && mode !== 'sim') { setMode('sim'); return; }
  }
  if (k === 'home') { resetSim(); return; }
  if (mode === 'sim') { if (k === ' ') { ev.preventDefault(); togglePlay(); } else if (k === 'escape') setSel(null); return; }
  // Design
  if (k === ' ') { ev.preventDefault(); if (!spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; } return; }
  if (!mod && !ev.altKey) {
    const tk = { v: 'select', h: 'pan', m: 'measure', w: 'wall', q: 'queue', e: 'path' }[k]; if (tk) { setTool(tk); return; }
    if (k === 'g') { $('tools').querySelector('[data-tool=snap]').click(); return; }
    if (k === 'l') { toggleAllLabels(); return; }
  }
  if (mod && k === 'a') { ev.preventDefault(); selectAllOnFloor(); return; }
  if (mod && k === 'd') { ev.preventDefault(); duplicateSel(); return; }
  if (k === 'escape') { if (measure) { measure = null; return; } setSel(null); return; }
  const L = selList(); if (!L.length) return;
  if (k === 'delete' || k === 'backspace') { ev.preventDefault(); deleteSel(); }
  else if (k === 'r') rotateSel(ev.shiftKey ? -15 : 15);
  else if (k.startsWith('arrow')) { ev.preventDefault(); pushUndo(); const st = ev.shiftKey ? 1 : 0.1; const dx = k === 'arrowleft' ? -st : k === 'arrowright' ? st : 0, dz = k === 'arrowup' ? -st : k === 'arrowdown' ? st : 0; for (const s of L) moveBy(s, dx, dz); commit('layout', { noUndo: true }); }
});
document.addEventListener('keyup', (ev: any) => { walk.keys[ev.key.toLowerCase()] = false; if (ev.key === ' ' && spaceDown) { spaceDown = false; setToolUI(tool); } });
window.addEventListener('blur', () => { walk.keys = {}; });

function walkStep(dt) {
  if (walk.ride) { // riding stairs, escalator or lift
    const r = walk.ride; r.f = Math.min(1, r.f + dt / r.dur); walk.x = r.a[0] + (r.b[0] - r.a[0]) * r.f; walk.z = r.a[1] + (r.b[1] - r.a[1]) * r.f; walk.y = r.a[2] + (r.b[2] - r.a[2]) * r.f;
    if (r.f >= 1) { walk.lv = r.toLv; walk.y = elevOf(walk.lv); walk.ride = null; activeLv = walk.lv; syncLvSel(); }
    return;
  }
  for (const c of scn.connectors) { // step onto a connector end to ride it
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
  const ok = (x, z) => x > 0.3 && z > 0.3 && x < scn.hall.w - 0.3 && z < scn.hall.d - 0.3 && !(sim && sim.G(walk.lv).isHard(x, z));
  if (ok(walk.x + dx, walk.z)) walk.x += dx; if (ok(walk.x, walk.z + dz)) walk.z += dz;
}

// ---------------------------------------------------------------- simulation control
let replayJob = 0;
function resetSim(toTime?) {
  sim = S.create(scn); const job = ++replayJob;
  $('tStart').textContent = S.fmtT(sim.t0).replace(/:\d\d$/, ""); $('tEnd').textContent = S.fmtT(sim.t1).replace(/:\d\d$/, "");
  buildHeatPlane(); updateDynamic(); hud(); renderResults(true);
  if (toTime && toTime > sim.t0 + 30) { // replay to where we were, in slices so the page stays responsive
    const wasPlaying = playing; playing = false; updatePlayBtn(); const me = sim;
    const tick = () => { if (job !== replayJob || sim !== me) return; sim.runUntil(Math.min(toTime, sim.t + 900), 25); hud(); if (sim.t < toTime) { toast('Replaying to ' + S.fmtT(toTime).replace(/:\d\d$/, "") + '…', 800); requestAnimationFrame(tick); } else { updateHeat(); renderResults(true); if (wasPlaying) { playing = true; updatePlayBtn(); } } };
    tick();
  }
}
function togglePlay() { if (sim && sim.finished()) resetSim(); playing = !playing; updatePlayBtn(); }
function updatePlayBtn() { $('playTxt').textContent = playing ? 'Pause' : 'Play'; $('playIco').innerHTML = playing ? '<path d="M4 2h3v12H4zM9 2h3v12H9z" fill="currentColor"/>' : '<path d="M4 2l10 6-10 6z" fill="currentColor"/>'; }
$('bPlay').onclick = togglePlay;
$('bReset').onclick = () => { resetSim(); toast('Day restarted at ' + S.fmtT(sim.t0).replace(/:\d\d$/, "")); };
$('speed').onchange = e => { speed = +e.target.value; };
let scrubPending = null;
$('scrub').addEventListener('input', (e: any) => { scrubPending = +e.target.value; });
function doScrub() {
  if (scrubPending == null || !sim) return; const v = scrubPending; scrubPending = null;
  const t = sim.t0 + v / 1000 * (sim.t1 - sim.t0);
  if (t < sim.t) resetSim(t); else sim.runUntil(t, 400);
  updateHeat();
}
function syncLvSel() {
  if (!scn.levels.some(l => l.id === activeLv)) activeLv = scn.levels[0].id;
  $('lvSel').innerHTML = scn.levels.map(l => `<option value="${esc(l.id)}" ${l.id === activeLv ? 'selected' : ''}>${esc(l.name || l.id)}</option>`).join('');
  $('lvSel').style.display = scn.levels.length > 1 ? '' : 'none';
  applyLevelVis(); buildHeatPlane();
}
$('lvSel').onchange = e => { activeLv = e.target.value; setTimeout(buildLinks, 0); if (sel) { const o = findObj(sel.type, sel.id); if (o && (sel.type === 'connector' ? o.from !== activeLv && o.to !== activeLv : lvOfO(o) !== activeLv)) { sel = null; buildSelection(); } } multi = sel ? [sel] : []; buildSelection(); applyLevelVis(); buildHeatPlane(); renderLayout(); };
$('vPlan').onclick = () => { setView('plan'); fitPlan(); };
$('vOrbit').onclick = () => setView('orbit');
$('vWalk').onclick = () => setView('walk');
$('bRec').onclick = toggleRecord;
$('bFlowMap').onclick = () => setFlowMap(!flowMap);
$('bFmPng').onclick = saveFlowMapPng;
$('bFollow').onclick = () => { if (follow && follow.inspect) { const p = findParty(follow.id); if (p) return startFollow(p); } if (follow) return stopFollow(); followPick = true; if (view === 'walk') return followRandom(); const h = $('help'); h.style.display = 'block'; h.textContent = 'Click a passenger to follow them · F picks a random one · Esc cancels'; canvas.style.cursor = 'crosshair'; };
$('colorBy').onchange = e => { colorBy = e.target.value; colorBeforeWalk = null; $('fSel').hidden = colorBy !== 'oneflight'; lastLegend = ''; legend(); };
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
$('labelsList').addEventListener('change', (e: any) => { const k = e.target.dataset.lbt; if (!k) return; labelOn[k] = e.target.checked; showLabels = LABEL_TYPES.some(([t]) => labelOn[t]); saveLabels(); renderLabelMenu(); sizeLabels(); setToolUI(tool); });
$('labelsList').addEventListener('click', (e: any) => { const b = e.target.closest('[data-lball]'); if (!b) return; for (const [k] of LABEL_TYPES) labelOn[k] = b.dataset.lball === '1'; showLabels = b.dataset.lball === '1'; saveLabels(); renderLabelMenu(); sizeLabels(); setToolUI(tool); });
// one floating menu, opened from the Labels button (Simulate) or the labels button on the tool rail (Design)
function openLabelMenu(btn) {
  const l = $('labelsList'); if (!l.hidden && l._from === btn) { l.hidden = true; return; }
  const r = btn.getBoundingClientRect(); l._from = btn; l.hidden = false;
  const left = r.right + 240 > innerWidth ? Math.max(8, r.right - 240) : (btn.id === 'labelsBtn' ? r.left : r.right + 8);
  l.style.left = left + 'px'; l.style.top = (btn.id === 'labelsBtn' ? r.bottom + 4 : r.top) + 'px';
}
function toggleAllLabels() { const any = LABEL_TYPES.some(([t]) => labelOn[t]); for (const [t] of LABEL_TYPES) labelOn[t] = !any; showLabels = !any; saveLabels(); renderLabelMenu(); sizeLabels(); setToolUI(tool); }
$('labelsBtn').onclick = () => openLabelMenu($('labelsBtn'));
$('layersBtn').onclick = () => openLayerMenu($('layersBtn'));
$('layersList').addEventListener('change', (e: any) => { const k = e.target.dataset.ly; if (!k) return; layerOn[k] = e.target.checked; if (sel && !e.target.checked) { const o = findObj(sel.type, sel.id); if (o && layerOfSel(sel.type, o) === k) setSel(null); } applyLayers(); });
$('layersList').addEventListener('click', (e: any) => { const b = e.target.closest('[data-lyall]'); if (!b) return; for (const [k] of LAYERS) layerOn[k] = b.dataset.lyall === '1'; if (b.dataset.lyall === '0') setSel(null); applyLayers(); });
document.addEventListener('pointerdown', (e: any) => { if (!e.target.closest('#layersList') && !e.target.closest('#layersBtn') && !e.target.closest('[data-tool=layers]')) $('layersList').hidden = true; });
document.addEventListener('pointerdown', (e: any) => { if (!e.target.closest('#labelsList') && !e.target.closest('#labelsBtn') && !e.target.closest('[data-tool=labels]')) $('labelsList').hidden = true; });
$('colorBy').value = colorBy;

$('quality').onchange = e => setQuality(e.target.value);
function setQuality(q) { quality = q; try { localStorage.setItem('checkin-sim-quality', q); } catch (e) { } applyQuality(); buildStatic(); }
$('heat').onchange = e => { heatMode = e.target.value; buildHeatPlane(); };

function legend() {
  let items = [];
  if (colorBy === 'airline') items = scn.airlines.map(a => [a.color, a.name]);
  else if (colorBy === 'flight') { items = flightLegend(); if (!items.length) items = [['#888', 'Flights appear here while their passengers are in the terminal']]; }
  else if (colorBy === 'oneflight') items = [[AREA_COL.landside, oneFlight + ' landside'], [AREA_COL.checks, 'at checks'], [AREA_COL.airside, 'airside'], [AREA_COL.venue, 'shops, lounge'], [AREA_COL.board, 'boarding'], ['#d3d7dc', 'Other flights']];
  else if (colorBy === 'route') items = [[ROUTE_COL.manual, 'Manual check-in'], [ROUTE_COL.kiosk, 'Bag tag kiosk → SBD'], [ROUTE_COL.etag, 'E-tag → SBD'], [ROUTE_COL.none, 'Hand luggage only'], [ROUTE_COL.fallback, 'Sent to manual']];
  else if (colorBy === 'area') items = [[AREA_COL.landside, 'Landside'], [AREA_COL.checks, 'APV, security, passport'], [AREA_COL.airside, 'Waiting airside'], [AREA_COL.venue, 'Shops, food, toilets, lounge'], [AREA_COL.board, 'Boarding'], [AREA_COL.arrivals, 'Arriving']];
  else if (colorBy === 'comfort') items = [['#18794e', 'Comfortable'], ['#f2a600', 'Close'], ['#d32f2f', `Inside ${scn.params.bubble} m bubble`]];
  else if (colorBy === 'natural') items = [];
  else if (colorBy === 'sex') items = [[SEX_COL.f, 'Women'], [SEX_COL.m, 'Men']];
  else if (colorBy === 'priority') items = [[PRI_COL, 'Priority passengers'], ['#c3c8cf', 'Everyone else']];
  else items = [[STATE_COL.walk, 'Walking'], [STATE_COL.queue, 'In queue'], [STATE_COL.overflow, 'Spill-over'], [STATE_COL.service, 'Being served'], [STATE_COL.dwell, 'Waiting / seated']];
  if (colorBy !== 'natural') items.push([ESC_COL, 'Well-wishers, welcomers']);
  $('legend').innerHTML = items.map(i => `<span><i style="background:${esc(i[0])}"></i>${esc(i[1])}</span>`).join('');
}

function flightLegend() {
  if (!sim) return []; const n = {}; for (const p of sim.active) if (!p.escort) n[p.f] = (n[p.f] || 0) + p.size;
  return scn.flights.filter(f => n[f.id]).map(f => [flightCol[f.id] || '#888', `${f.id} ${f.std} · ${n[f.id]}`]).concat(scn.arrivals.filter(f => n[f.id]).map(f => [flightCol[f.id] || '#888', `${f.id} arr. ${f.sta} · ${n[f.id]}`]));
}
let lastLegend = '';
// the selected unit right now: open or closed, staffed positions, its flight, breakdowns
function unitLive() {
  const el = document.getElementById('unitLive'); if (!el || !sim || !sel) return;
  const hh = t => S.fmtT(t).replace(/:\d\d$/, "");
  if (sel.type === 'venue') { const v = sim.venues.find(x => x.o.id === sel.id); if (!v) { el.textContent = 'Closed all day'; return; } const open = sim.venueOpen(v, sim.t); el.innerHTML = v.kind === 'toilet' ? `<b>${open ? 'Open' : 'Closed'}</b> · ladies ${v.inF}/${v.o.capF}, gents ${v.inM}/${v.o.capM} · ${v.queue.length} waiting · ${v.visits} visits so far` : `<b>${open ? 'Open' : 'Closed'}</b> · ${v.inside} inside of ${v.o.capacity} · ${v.visits} visits so far`; return; }
  const r = sim.res[sel.id]; if (!r) { el.textContent = ''; return; }
  const up = r.servers.filter(s => !s.off).length, down = r.servers.filter(s => s.down), busy = r.servers.filter(s => s.party).length;
  const how = r.sched && r.sched.demand ? ' (on demand)' : r.sched && r.sched.spans ? ' (own hours)' : r.alloc ? ' (desk for flights)' : '';
  let t = `<b>${r.openNow ? 'Open' : 'Closed'}</b>${how}`;
  if (r.openNow) t += ` · ${up} of ${r.servers.length} position${r.servers.length > 1 ? 's' : ''} working · ${busy} busy`;
  if (r.curF) t += ` · now for <b>${esc(r.curF)}</b>`;
  if (r.alloc) { const nx = r.alloc.filter(a => a[1] > sim.t).slice(0, 3); if (nx.length) t += `<br>Flights: ${nx.map(a => `${esc(a[2])} ${hh(a[0])}–${hh(a[1])}`).join(', ')}`; }
  if (down.length) t += `<br><span style="color:#c62828;font-weight:700">Out of order</span>: ${down.map(s => `position ${s.i + 1} back about ${hh(s.upAt)}`).join(', ')}`;
  const nb = sim.breaks.filter(b => b.id === r.id).length; if (nb) t += `<br>${nb} breakdown${nb > 1 ? 's' : ''} so far today`;
  t += `<br>${r.pax} passengers so far`;
  el.innerHTML = t;
}
function hud() {
  if (!sim) return;
  if (colorBy === 'flight') { const k = flightLegend().map(i => i[1]).join('|'); if (k !== lastLegend) { lastLegend = k; legend(); } }
  let land = 0, chk = 0, air = 0, ven = 0, spill = 0, maxW = 0, escN = 0, arrN = 0, beltN = 0, gwN = 0;
  for (const p of sim.active) {
    if (p.escort) { escN += p.size; continue; }
    if (p.greeter) { gwN += p.size; continue; }
    if (p.arr) { arrN += p.size; if (p.state === 'claim') beltN += p.size; continue; }
    const a: any = sim.area(p); if (a === 'landside') land += p.size; else if (a === 'checks') chk += p.size; else air += p.size; if (a === 'venue') ven += p.size;
    if (p.state === 'overflow' && p.cur && p.cur.kind !== 'board') spill += p.size;
    if ((p.state === 'queue' || p.state === 'overflow') && p.cur && p.cur.tJoin != null && p.cur.kind !== 'board') maxW = Math.max(maxW, sim.t - p.cur.tJoin);
  }
  let boarded = 0, missed = 0; for (const p of sim.done) { if (p.boarded) boarded += p.size; if (p.missed) missed += p.size; }
  $('hud').innerHTML = `<div><span>Landside</span><b>${land}</b></div><div><span>At checks</span><b>${chk}</b></div><div><span>Airside</span><b>${air}</b></div><div><span>In shops / lounge</span><b>${ven}</b></div><div><span>Well-wishers</span><b>${escN}</b></div><div><span>Arriving</span><b>${arrN}</b></div><div><span>At the belts</span><b>${beltN}</b></div><div><span>Welcomers</span><b>${gwN}</b></div><div><span>Spill-over</span><b style="color:${spill ? 'var(--bad)' : 'inherit'}">${spill}</b></div><div><span>Longest wait now</span><b>${Math.round(maxW / 60)} min</b></div><div><span>Boarded</span><b>${boarded}</b></div><div><span>Missed flight</span><b style="color:${missed ? 'var(--bad)' : 'inherit'}">${missed}</b></div>`;
  { const dn = sim.servers.filter(s => s.down && s.res.openNow).length; $('hud').insertAdjacentHTML('beforeend', `<div><span>Out of order</span><b${dn ? ' style="color:#c62828"' : ''}>${dn}</b></div>`); }
  $('clock').textContent = S.fmtT(sim.t);
  unitLive();
  if (scrubPending == null && document.activeElement !== $('scrub')) $('scrub').value = Math.round(Math.min(1, Math.max(0, (sim.t - sim.t0) / (sim.t1 - sim.t0))) * 1000);
}

// ---------------------------------------------------------------- commit changes
function commit(kind, opt) {
  opt = opt || {}; pruneSel();
  ana = S.analyze(scn); saveLocal(); computeFlightColors();
  const t = sim ? sim.t : 0;
  buildStatic();
  resetSim(mode === 'sim' ? t : 0);
  renderLayout(); if (kind !== 'layout' && kind !== 'ops') { renderFlights(false); }
  legend(); syncLvSel(); buildSelection(); buildLinks();
}
function setSel(s, add?) {
  if (add && s) { if (isSelected(s)) { multi = selList().filter(x => !(x.type === s.type && x.id === s.id)); sel = multi[multi.length - 1] || null; } else { multi = selList().concat([s]); sel = s; } }
  else { sel = s; multi = s ? [s] : []; }
  buildSelection(); buildLinks(); applyLevelVis(); renderSelCard(); renderOutline(); markOpsRow();
  if (sel) showTab(mode === 'design' ? 'insp' : 'unit');
}
function deleteSel() {
  const list = selList(); if (!list.length) return; pushUndo();
  for (const sel of list) {
    const c = coll(sel.type); const i = c.findIndex(o => o.id === sel.id); if (i < 0) continue;
    c.splice(i, 1);
    if (sel.type === 'counter' || sel.type === 'kiosk' || sel.type === 'station') for (const q of scn.queues) q.targets = q.targets.filter(t => t !== sel.id);
    if (sel.type === 'station') scn.flights.forEach(f => { if (f.gate === sel.id) f.gate = ''; });
  }
  sel = null; multi = []; commit('layout', { noUndo: true }); toast((list.length > 1 ? list.length + ' items deleted' : 'Deleted') + ' · Ctrl+Z to undo');
}
function rotateObj(o, deg) {
  if (sel && POLY[sel.type] && o.curve && o.curve.type === 'oval') o.curve.rot = (((o.curve.rot || 0) + deg) % 360 + 360) % 360;
  if (sel && POLY[sel.type]) { const c = o.points.reduce((a, p) => [a[0] + p[0] / o.points.length, a[1] + p[1] / o.points.length], [0, 0]), a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a); o.points = o.points.map(p => [+(c[0] + (p[0] - c[0]) * cs - (p[1] - c[1]) * sn).toFixed(2), +(c[1] + (p[0] - c[0]) * sn + (p[1] - c[1]) * cs).toFixed(2)]); return; }
  o.rot = (((o.rot || 0) + deg) % 360 + 360) % 360;
}
function duplicateSel() {
  if (multi.length > 1) { // copies of everything selected, one metre down and right
    pushUndo(); const made = [];
    for (const s of multi) { const o = findObj(s.type, s.id); if (!o) continue; const c = coll(s.type), n = clone(o); n.id = newId(POLY[s.type] ? { wall: 'W', path: 'P', dim: 'D' }[s.type] : { counter: 'C', kiosk: 'K', queue: 'Q', entrance: 'E', exit: 'X', object: 'O', station: 'S', zone: 'Z', venue: 'V', connector: 'T' }[s.type], c); if (POLY[s.type]) n.points = n.points.map(p => [p[0] + 1, p[1] + 1]); else { n.x = +(n.x + 1).toFixed(2); n.z = +(n.z + 1).toFixed(2); if (n.name) n.name += ' copy'; } c.push(n); made.push({ type: s.type, id: n.id }); }
    multi = made; sel = made[made.length - 1] || null; commit('layout', { noUndo: true }); toast(made.length + ' items duplicated'); return;
  }
  if (!sel) return; const o = findObj(sel.type, sel.id); if (!o) return; pushUndo();
  if (POLY[sel.type]) { const c0 = coll(sel.type), n = clone(o); n.id = newId({ wall: 'W', path: 'P', dim: 'D' }[sel.type], c0); n.points = n.points.map(p => [p[0] + 1, p[1] + 1]); c0.push(n); sel = { type: sel.type, id: n.id }; multi = [sel]; commit('layout', { noUndo: true }); return; }
  const c = coll(sel.type), prefix = { counter: 'C', kiosk: 'K', queue: 'Q', entrance: 'E', exit: 'X', object: 'O', station: 'S', zone: 'Z', venue: 'V', connector: 'T' }[sel.type];
  const n = clone(o); n.id = newId(prefix, c); if (sel.type === 'counter') n.name = String(scn.counters.length + 1); else n.name = (o.name || '') + ' copy';
  const r = objRect(sel.type, o), off = sel.type === 'queue' ? (r.x1 - r.x0) + 1.5 : (r.x1 - r.x0) + 0.4; const p = S.tf(o, off, 0); n.x = +p[0].toFixed(2); n.z = +p[1].toFixed(2);
  c.push(n); sel = { type: sel.type, id: n.id }; multi = [sel]; commit('layout', { noUndo: true });
}

// ---------------------------------------------------------------- side panels
const PANES = { add: 'left', outline: 'left', building: 'left', flights: 'left', pax: 'left', ops: 'left', insp: 'right', unit: 'right', results: 'right', opt: 'right' };
function showTab(t) {
  if (t === 'layout') t = mode === 'design' ? 'add' : 'unit';
  if (!PANES[t]) return;
  const side = $(PANES[t]);
  side.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  for (const n in PANES) if (PANES[n] === PANES[t]) { const pane = $('p-' + (n === 'unit' ? 'insp' : n)); if (pane) pane.hidden = true; }
  $('p-' + (t === 'unit' ? 'insp' : t)).hidden = false;
  if (PANES[t] === 'right') document.body.classList.add('right-on');
  if (t === 'results') renderResults(true);
  if (t === 'flights') renderFlights(true);
  if (t === 'opt') renderOpt();
  if (t === 'ops') renderOps();
  if (t === 'outline') renderOutline();
}
document.querySelectorAll<HTMLElement>('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

const QTEMPLATES = { s4: { name: 'Serpentine 4 × 8 m', lanes: 4, L: 8, w: 1.2 }, s6: { name: 'Serpentine 6 × 10 m', lanes: 6, L: 10, w: 1.2 }, s3: { name: 'Serpentine 3 × 6 m', lanes: 3, L: 6, w: 1.2 }, wide: { name: 'Wide lanes (pairs) 4 × 9 m', lanes: 4, L: 9, w: 1.6 }, single: { name: 'Single lane 10 m', lanes: 1, L: 10, w: 1.2 } };
// ---- design workspace: palette (Add), outline, building
const CAT_COL = { mine: '#0f766e', checkin: '#257de0', queues: '#5b6672', checks: '#f47230', gates: '#6a4ce2', arrivals: '#b5179e', building: '#101418', venues: '#f2a600', props: '#00b894' };
function paletteDef() {
  const st = (k, extra?) => { const t: any = S.STATION_TYPES[k]; return Object.assign({ add: 'station', tpl: k, name: t.name, size: `${t.w} × ${t.d} m` }, extra || {}); };
  const depSt = Object.keys(S.STATION_TYPES).filter(k => S.flowOf({ kind: k }) !== 'arr' && k !== 'gate' && !k.startsWith('tpl:'));
  const KIND_ADD = { service: 'station', venue: 'venue', seat: 'object', prop: 'object' };
  const mine = (scn.templates || []).map(T => ({ add: KIND_ADD[T.kind], tpl: 'tpl:' + T.id, flow: T.kind === 'service' && T.flow === 'arr' ? 'arr' : undefined, name: T.name, size: `${T.w} × ${T.d} m${T.model ? ' · 3D' : ''}` }))
    .concat([{ act: 'templates', name: (scn.templates || []).length ? 'New or edit unit types…' : 'Make your own unit type…', size: 'service, venue, seating, prop' }]);
  return [
    { id: 'mine', name: 'Your unit types', items: mine },
    { id: 'checkin', name: 'Check-in', items: [{ add: 'counter', name: 'Check-in counter', size: '2.4 × 1 m' }, { add: 'sbd', name: 'Self bag drop', size: '2.4 × 1 m' }, { add: 'kiosk', name: 'Bag tag kiosk', size: '0.6 × 0.6 m' }] },
    { id: 'queues', name: 'Queues', items: (<any[]>Object.entries<any>(QTEMPLATES).map(([k, t]) => ({ add: 'queue', tpl: k, name: t.name.replace(/ \d.*$/, ''), size: t.name.replace(/^[^\d]*/, '') }))).concat([{ tool: 'queue', name: 'Draw a queue', size: 'click its corners' }, { tool: 'path', name: 'Draw an exit path', size: 'the way out of desks or units' }]) },
    { id: 'checks', name: 'Departure checks', items: depSt.map(k => st(k)) },
    { id: 'gates', name: 'Gates and waiting', items: [st('gate'), { add: 'zone', tpl: 'schengen', name: 'Waiting area, Schengen', size: '20 × 12 m' }, { add: 'zone', tpl: 'nonschengen', name: 'Waiting area, non-Schengen', size: '20 × 12 m' }, { add: 'object', tpl: 'bench', name: 'Bench', size: '2 × 0.6 m' }] },
    { id: 'arrivals', name: 'Arrivals', items: ['arrdoor', 'carousel', 'customs', 'oneway'].map(k => st(k)).concat([st('passport', { flow: 'arr', name: 'Passport booth, arrivals' }), st('egate', { flow: 'arr', name: 'E-gate, arrivals' }), { add: 'zone', tpl: 'meet', name: 'Welcomers area', size: '20 × 12 m' }, { add: 'exit', tpl: 'arr', name: 'Exit for arrivals', size: '4 m wide' }]) },
    { id: 'building', name: 'Building', items: [{ tool: 'wall', name: 'Draw wall', size: 'solid' }, { tool: 'wall', shape: 'arc', name: 'Curved wall', size: 'start, end, bend' }, { tool: 'wall', shape: 'oval', name: 'Round or oval wall', size: 'centre, size' }, { tool: 'glass', name: 'Draw glass wall', size: 'floor to ceiling' }, { tool: 'window', name: 'Draw window wall', size: 'sill and head' }, { add: 'entrance', name: 'Entrance', size: '6 m wide' }, { add: 'exit', name: 'Exit to gates', size: '4 m wide' }, { add: 'connector', tpl: 'escalator:up', name: 'Escalator up', size: 'between floors' }, { add: 'connector', tpl: 'escalator:down', name: 'Escalator down', size: 'between floors' }, { add: 'connector', tpl: 'stairs', name: 'Stairs', size: 'between floors' }, { add: 'connector', tpl: 'lift', name: 'Lift', size: 'between floors' }] },
    { id: 'venues', name: 'Shops and services', items: Object.entries<any>(S.VENUE_TYPES).filter(([k]) => !k.startsWith('tpl:')).map(([k, t]) => ({ add: 'venue', tpl: k, name: t.name, size: `${t.w} × ${t.d} m` })) },
    { id: 'props', name: 'Props', items: Object.entries<any>(S.OBJ_TYPES).filter(([k]) => k !== 'bench' && !k.startsWith('tpl:')).map(([k, t]) => ({ add: 'object', tpl: k, name: t.name, size: t.round ? `⌀ ${t.w} m` : `${t.w} × ${t.d} m` })) }
  ];
}
let PALETTE_DEF = null;
function renderPalette() {
  PALETTE_DEF = paletteDef(); let n = 0;
  $('p-add').innerHTML = `<div class="pal">${PALETTE_DEF.map(c => `<h4><i style="background:${CAT_COL[c.id]}"></i>${esc(c.name)}</h4><div class="tiles">${c.items.map(it => { it.i = n++; return `<button class="tile ${it.tool ? 'tool' : ''}" data-pal="${it.i}" title="${it.tool ? 'Click to start drawing' : 'Drag onto the plan, or click to add it in the middle of the view'}">${esc(it.name)}<small>${esc(it.size || '')}</small></button>`; }).join('')}</div>`).join('')}
  <p class="note" style="margin-top:14px">Drag a tile onto the plan to place it there, or click it to drop it in the middle of the view. Then drag to move, <b>R</b> rotates, arrows nudge, <b>Shift</b>+click or drag a box to select several.</p></div>`;
}
const palItem = i => { for (const c of PALETTE_DEF) for (const it of c.items) if (it.i === i) return it; return null; };
const TYPE_NAMES = { counter: 'Check-in and bag drop', kiosk: 'Bag tag kiosks', queue: 'Queues', station: 'Units (checks, gates, arrivals)', zone: 'Waiting areas', venue: 'Shops and services', connector: 'Stairs, escalators, lifts', object: 'Props', wall: 'Walls', path: 'Exit paths', dim: 'Dimensions', entrance: 'Entrances', exit: 'Exits' };
function renderOutline() {
  const el = $('p-outline'); if (!el || el.hidden) return;
  const onLv = (t, o) => t === 'connector' ? (o.from === activeLv || o.to === activeLv) : lvOfO(o) === activeLv;
  const open = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.t));
  const html = Object.keys(TYPE_NAMES).map(t => {
    const list = coll(t).filter(o => onLv(t, o)); if (!list.length) return '';
    const desc = o => t === 'station' ? S.STATION_TYPES[o.kind].name : t === 'venue' ? S.VENUE_TYPES[o.kind].name : t === 'object' ? (S.OBJ_TYPES[o.type] || {}).name || '' : t === 'counter' ? (o.mode === 'sbd' ? 'self bag drop' : o.mode) : t === 'wall' ? o.kind : t === 'path' ? (o.units || []).length + ' units' : t === 'dim' ? (o.text || fmtLen(Math.hypot(o.points[1][0] - o.points[0][0], o.points[1][1] - o.points[0][1]))) : t === 'queue' ? (S.KIND_NAMES[o.kind] || o.kind) : t === 'zone' ? o.kind : '';
    const isOpen = open.has(t) || selList().some(s => s.type === t);
    return `<details data-t="${t}" ${isOpen ? 'open' : ''}><summary>${esc(TYPE_NAMES[t])}<span class="note" style="margin:0">${list.length}</span></summary><ul>${list.map(o => `<li data-ot="${t}" data-oid="${esc(o.id)}" class="${isSelected({ type: t, id: o.id }) ? 'on' : ''}">${esc(o.name || o.id)}<span>${esc(desc(o))}</span></li>`).join('')}</ul></details>`;
  }).join('');
  el.innerHTML = `<div class="outline">${html || '<p class="note">Nothing on this floor yet. Add things from the Add tab.</p>'}</div><p class="note">Click a name to select it and bring it into view. Shift+click adds to the selection.</p>`;
}
function renderBuilding() {
  const P = $('p-building');
  P.innerHTML = `
  <h3>Floors</h3>
  ${scn.levels.map((L, i) => `<div class="card" style="padding:9px 10px;margin-bottom:6px"><div style="display:grid;grid-template-columns:minmax(0,1fr) 70px 26px;gap:6px;align-items:end">
    <label class="fld">Name<input class="ti" data-lv="${i}.name" value="${esc(L.name || L.id)}"></label><label class="fld">Height (m)<input type="number" step="0.5" data-lv="${i}.elev" value="${L.elev}"></label>${i ? `<button class="del" data-dellv="${i}" title="Remove floor">×</button>` : '<span></span>'}</div>
    <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:6px">${['x0', 'z0', 'x1', 'z1'].map(k => `<label class="fld">${k === 'x0' ? 'From x' : k === 'z0' ? 'From z' : k === 'x1' ? 'To x' : 'To z'}<input type="number" step="0.5" data-lvb="${i}.${k}" value="${L.bounds ? L.bounds[k] : (k[0] === 'x' ? (k === 'x0' ? 0 : scn.hall.w) : (k === 'z0' ? 0 : scn.hall.d))}"></label>`).join('')}</div></div>`).join('')}
  <div class="row"><button class="btn sm" id="addLv">Add floor</button></div>
  <p class="note">Each floor has its own walkable area. Pick the floor you edit at the top. Stairs, escalators and lifts link floors; people with trolleys or reduced mobility use lifts.</p>
  <h3>Hall</h3>
  <div class="grid2">
    <label class="fld">Width (m)<input type="number" step="0.5" data-k="hall.w" data-t="num" value="${scn.hall.w}"></label>
    <label class="fld">Depth (m)<input type="number" step="0.5" data-k="hall.d" data-t="num" value="${scn.hall.d}"></label>
    <label class="fld">Ceiling height (m)<input type="number" step="0.5" data-k="hall.h" data-t="num" value="${scn.hall.h}"></label>
    <label class="fld">Outer walls<select data-k="hall.facade" data-t="str"><option value="solid" ${(scn.hall.facade || 'solid') === 'solid' ? 'selected' : ''}>Solid</option><option value="glass" ${scn.hall.facade === 'glass' ? 'selected' : ''}>Glass façade</option><option value="window" ${scn.hall.facade === 'window' ? 'selected' : ''}>Windows</option></select></label>
    <label class="fld">Draw outer walls<select data-k="hall.outerWalls" data-t="bool"><option value="true" ${scn.hall.outerWalls !== false ? 'selected' : ''}>Yes</option><option value="false" ${scn.hall.outerWalls === false ? 'selected' : ''}>No, I draw my own</option></select></label>
    <label class="fld">Narrowest aisle allowed (m)<input type="number" step="0.1" data-k="params.minAisle" data-t="num" value="${scn.params.minAisle}"></label>
  </div>
  <h3>Floor plan underlay</h3>
  <div class="row"><button class="btn sm" id="bUnd">Import underlay (.json)…</button><button class="btn sm" id="bFitHall">Fit hall to underlay</button>${scn.underlay ? '<button class="btn sm" id="bClrU">Remove</button>' : ''}</div>
  ${scn.underlay ? `<p class="note"><b>${esc(scn.underlay.name || 'Underlay')}</b>${scn.underlay.source ? ' · ' + esc(scn.underlay.source) : ''}. Walls and obstacles block passengers. Untick a layer to hide it; it still blocks.</p>
  <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">${scn.underlay.layers.map((L, i) => `<label class="row" style="font-size:12.5px;gap:8px"><input type="checkbox" data-ul="${i}" ${L.visible === false ? '' : 'checked'}><i style="width:10px;height:10px;border-radius:2px;background:${esc(/^#[0-9a-fA-F]{6}$/.test(L.color || '') ? L.color : '#9aa6b2')}"></i><span style="flex:1">${esc(L.name)}</span><span class="note" style="margin:0">${esc(L.role)}</span></label>`).join('')}</div>`
  : '<p class="note">Format checkin-sim-underlay/1 (JSON, metres); see the format spec. Convert a DXF with dxf_to_underlay.py, or attach it in a Claude chat and ask for an underlay.</p>'}`;
}
function renderLayout() {
  if (!PALETTE_DEF) renderPalette();
  renderBuilding(); renderOutline(); renderSelCard(); renderWarnings();
  if (mode === 'sim' && !$('p-ops').hidden) renderOps();
}
function renderWarnings() {
  const el = $('warnList'); if (!el) return;
  if (!ana.warnings.length) { el.innerHTML = '<p class="note">No clashes. Every queue is reachable and aisles meet the ' + scn.params.minAisle + ' m minimum.</p>'; return; }
  el.innerHTML = ana.warnings.map((w, i) => `<div class="warn" data-w="${i}"><b class="${w.level === 'error' ? 'e' : 'w'}">${w.level === 'error' ? 'Fix' : 'Check'}</b><span>${esc(w.msg)}</span></div>`).join('');
}
function chipsAirlines(list, key) {
  const all = !list || !list.length || list.includes('*');
  return `<div class="chips" data-chips="${key}"><span class="chip ${all ? 'on' : ''}" data-v="*">All airlines</span>${scn.airlines.map(a => `<span class="chip ${!all && list.includes(a.code) ? 'on' : ''}" data-v="${esc(a.code)}"><i style="width:8px;height:8px;border-radius:2px;background:${esc(a.color)}"></i>${esc(a.code)}</span>`).join('')}</div>`;
}
function fld(label, prop, val, t, extra?) { return `<label class="fld">${label}<input ${t === 'str' ? '' : 'type="number"'} data-p="${prop}" data-t="${t}" value="${esc(val)}" ${extra || ''}></label>`; }
// which fields are operations (set in Simulate) and which are the building (set in Design)
const OPS_P = new Set(['priority', 'mode', 'positions', 'hours', 'tPax', 'tPax2', 'tBag', 'cv', 'failRate', 'tFail', 'tAfter', 'active', 'feedRate', 'maxFlights', 'dwellMin', 'dwellMax', 'spend', 'capacity', 'cycle', 'speed', 'headway', 'dispatch', 'area', 'flow', 'capOverride']);
let renderingCard = false;
function renderSelCard() {
  const el = $('selCard'); if (!el || renderingCard) return;
  // a field being edited loses focus when the card is redrawn; its blur/change must not redraw the card a second time mid-way
  renderingCard = true; try { if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); renderSelCardNow(el); } finally { renderingCard = false; }
}
function renderSelCardNow(el) {
  const lock = mode === 'sim' ? '<div class="lock">The layout is locked while you simulate. Here you set how this unit runs. <a href="#" data-m-go="1">Switch to Design</a> to move or reshape it.</div>' : '';
  if (multi.length > 1) {
    const counts = {}; for (const s of multi) counts[s.type] = (counts[s.type] || 0) + 1;
    el.innerHTML = `<div class="card multi"><h3 style="margin-top:0">${multi.length} selected</h3><p class="note" style="margin:0 0 6px">${Object.entries<any>(counts).map(([t, n]) => n + ' ' + esc((TYPE_NAMES[t] || t).toLowerCase())).join(', ')}</p>
      ${mode === 'design' ? `<div class="note" style="font-weight:700;margin-top:8px">Align</div><div class="row"><button class="btn sm" data-al="left">Left</button><button class="btn sm" data-al="cx">Centre</button><button class="btn sm" data-al="right">Right</button><button class="btn sm" data-al="top">Top</button><button class="btn sm" data-al="cz">Middle</button><button class="btn sm" data-al="bottom">Bottom</button></div>
      <div class="note" style="font-weight:700;margin-top:8px">Distribute evenly</div><div class="row"><button class="btn sm" data-al="dx">Across</button><button class="btn sm" data-al="dz">Down</button><button class="btn sm" data-al="gap">Equal gaps across</button></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-act="dup">Duplicate</button><button class="btn sm" data-act="del">Delete</button></div><p class="note">Drag any of them to move them together. Arrows nudge them all.</p>` : lock}</div>`;
    return;
  }
  if (!sel) { el.innerHTML = `<div class="card"><p class="note" style="margin:0">${mode === 'design' ? 'Select something on the plan to edit it, or drag a new item from the Add tab. Shift+click or drag a box to select several.' : 'Click a counter, kiosk, unit, queue or shop on the plan to see and change how it runs. The Operations tab on the left lists them all.'}</p></div>`; return; }
  const o = findObj(sel.type, sel.id); if (!o) { el.innerHTML = ''; return; }
  const lvOpts = cur => scn.levels.map(l => `<option value="${esc(l.id)}" ${l.id === cur ? 'selected' : ''}>${esc(l.name || l.id)}</option>`).join('');
  const pos = `<div class="grid2" style="margin-top:8px">${fld('x (m)', 'x', o.x, 'num', 'step="0.1"')}${fld('z (m)', 'z', o.z, 'num', 'step="0.1"')}${fld('Rotation (°)', 'rot', o.rot || 0, 'num', 'step="15"')}${sel.type !== 'connector' && scn.levels.length > 1 ? `<label class="fld">Floor<select data-p="level" data-t="str">${lvOpts(lvOfO(o))}</select></label>` : ''}</div>`;
  const acts = `<div class="row" style="margin-top:10px"><button class="btn sm" data-act="rot">Rotate 90°</button><button class="btn sm" data-act="dup">Duplicate</button><button class="btn sm" data-act="del">Delete</button></div>`;
  let body = '';
  if (sel.type === 'counter') {
    body = `<h3 style="margin-top:0">Counter ${esc(o.name)}</h3>
    <div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Mode<select data-p="mode" data-t="str"><option value="manual">Manual (agent)</option><option value="sbd">Self bag drop</option><option value="closed">Closed</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      ${fld('Positions (parallel)', 'positions', o.positions, 'int', 'min="1" max="4"')}
      ${fld('Open hours (auto or 06:00-12:00)', 'hours', o.hours, 'str')}
      ${fld('Time per passenger (s)', 'tPax', o.tPax, 'num')}${fld('Time per bag (s)', 'tBag', o.tBag, 'num')}
      ${fld('Variability (%)', 'cv', Math.round(o.cv * 100), 'pct')}${fld('Rejected → manual (%)', 'failRate', r1(o.failRate * 100), 'pct')}</div>
    <h3>Airlines served</h3>${chipsAirlines(o.airlines, 'airlines')}`;
  } else if (sel.type === 'kiosk') {
    body = `<h3 style="margin-top:0">Bag tag kiosk ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">In use</option><option value="false">Switched off</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      ${fld('Time per passenger (s)', 'tPax', o.tPax, 'num')}${fld('Time per tag (s)', 'tBag', o.tBag, 'num')}
      ${fld('Variability (%)', 'cv', Math.round(o.cv * 100), 'pct')}${fld('Fails → manual (%)', 'failRate', r1(o.failRate * 100), 'pct')}</div>`;
  } else if (sel.type === 'queue') {
    const cap = ana.caps[o.id] || { pax: 0, pathLen: 0, perRow: 1 };
    const rq = sim && sim.qById[o.id];
    const units = o.kind === 'kiosk' ? scn.kiosks : (o.kind === 'manual' || o.kind === 'sbd') ? scn.counters.filter(c => c.mode === o.kind || o.targets.includes(c.id)) : scn.stations.filter(x => (x.kind === 'gate' ? 'board' : x.kind) === o.kind || o.targets.includes(x.id));
    body = `<h3 style="margin-top:0">Queue ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Feeds<select data-p="kind" data-t="str">${liveKinds().map(k => `<option value="${k}">${esc(S.KIND_NAMES[k])}</option>`).join('')}</select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only (fast track)</option></select></label>
      ${S.isCustomQ(o) ? '' : fld('Lanes', 'lanes', o.lanes, 'int', 'min="1" max="20"') + fld('Lane length (m)', 'L', o.L, 'num', 'step="0.5"')}
      ${fld('Lane width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Capacity override (pax, 0 = auto)', 'capOverride', o.capOverride || 0, 'int')}
      ${S.isCustomQ(o) ? '' : '<label class="fld">Entry side<select data-p="flip" data-t="bool"><option value="false">Left (normal)</option><option value="true">Right (mirrored)</option></select></label>'}</div>
    ${S.isCustomQ(o) ? `<p class="note">Drawn queue with ${o.path.length} points. Drag a point to move it (Shift keeps 45°), double-click a lane to add a point, double-click a point to remove it. The large point is where people join.</p>` : ''}
    <div class="card" style="margin:10px 0 0;padding:9px 11px;font-size:12.5px">
      <b>${o.capOverride || cap.pax} passengers</b> fit ${o.capOverride ? '(set by hand)' : '(from geometry)'} · walk path ${r1(cap.pathLen)} m · ${cap.perRow === 2 ? 'pairs side by side' : 'single file'} · footprint ${(() => { const r = S.queueRect(o); return r1(r.x1 - r.x0) + ' × ' + r1(r.z1 - r.z0); })()} m${rq ? ` · now <b>${rq.paxNow || 0}</b> in lanes, ${rq.overNow || 0} spilling` : ''}
    </div>
    <h3>${o.kind === 'kiosk' ? 'Kiosks' : o.kind === 'manual' || o.kind === 'sbd' ? 'Counters' : 'Units'} it feeds</h3>
    <div class="chips" data-chips="targets">${units.map(u => `<span class="chip ${o.targets.includes(u.id) ? 'on' : ''}" data-v="${esc(u.id)}">${esc(u.name || u.id)}</span>`).join('') || '<span class="note">None of that type in the hall yet.</span>'}</div>
    <label class="fld" style="margin-top:6px">Next party goes to<select data-p="dispatch" data-t="str">${Object.entries<any>(S.DISPATCH).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
    <p class="note">One target = individual queue. Several = shared queue. In the plan you can also drag from the yellow node at the queue's exit onto a unit to link or unlink it.</p>
    <h3>Airlines allowed</h3>${chipsAirlines(o.airlines, 'airlines')}`;
  } else if (sel.type === 'station' && (o.kind === 'arrdoor' || o.kind === 'carousel')) {
    const k = o.kind, flights = sim ? scn.arrivals.filter(f => (k === 'arrdoor' ? sim.doorOf : sim.carOf)[f.id] === o.id).map(f => f.id + ' ' + f.sta) : [];
    body = `<h3 style="margin-top:0">${esc(S.STATION_TYPES[k].name)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">In use</option><option value="false">Not in use</option></select></label>
      ${k === 'arrdoor' ? `<label class="fld">Flights from<select data-p="area" data-t="str"><option value="schengen">Schengen</option><option value="nonschengen">Non-Schengen</option><option value="any">Either</option></select></label>
      <label class="fld">Stand<select data-p="mode" data-t="str"><option value="bridge">Air bridge / walk-in</option><option value="bus">Remote, by bus</option></select></label>` :
      fld('Bags onto the belt per minute', 'feedRate', o.feedRate, 'num') + fld('Most flights at once', 'maxFlights', o.maxFlights, 'int', 'min="1" max="4"')}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Length (m)', 'd', o.d, 'num', 'step="0.5"')}</div>
      <p class="note">${k === 'arrdoor' ? 'Arriving passengers step out here (on the arrow side). Flights are given the least busy door on the right side of the border unless their own door is set.' : 'Passengers wait round the belt for their bags. Each flight uses one belt; a belt can take several flights, sharing its feed.'} Today: ${flights.length ? flights.map(esc).join(', ') : 'none'}.</p>`;
  } else if (sel.type === 'station') {
    const k = o.kind, feeders = scn.queues.filter(q => q.targets.includes(o.id)).map(q => q.name || q.id);
    const fl = sim ? scn.flights.filter(f => sim.gateOf[f.id] === o.id).map(f => f.id + ' ' + f.std) : [];
    body = `<h3 style="margin-top:0">${esc(S.STATION_TYPES[k] ? S.STATION_TYPES[k].name : k)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">Open</option><option value="false">Closed</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      ${k === 'gate' ? `<label class="fld">Used for<select data-p="use" data-t="str"><option value="undefined">Departures (boarding)</option><option value="arr">Arrivals (getting off)</option><option value="both">Both (one shared door)</option></select></label>` : ''}
      ${['passport', 'passport-eu', 'egate', 'apv', 'security'].includes(k) ? `<label class="fld">Serves<select data-p="flow" data-t="str"><option value="undefined">Departing passengers</option><option value="arr">Arriving passengers</option></select></label>` : ''}
      ${fld(k === 'gate' ? 'Scanners' : k === 'customs' ? 'Officers' : k === 'oneway' ? 'Lanes' : 'Positions (parallel)', 'positions', o.positions, 'int', 'min="1" max="4"')}${fld('Open hours (auto or 06:00-12:00)', 'hours', o.hours || 'auto', 'str')}
      ${fld(k === 'passport' ? 'Time per EU passenger (s)' : 'Time per passenger (s)', 'tPax', o.tPax, 'num')}${k === 'passport' ? fld('Time per non-EU passenger (s)', 'tPax2', o.tPax2, 'num') : ''}
      ${fld('Variability (%)', 'cv', Math.round(o.cv * 100), 'pct')}${fld(k === 'egate' ? 'Rejected → booth (%)' : k === 'security' ? 'Extra check (%)' : 'Problem rate (%)', 'failRate', r1(o.failRate * 100), 'pct')}
      ${k !== 'egate' && k !== 'gate' ? fld('Extra time on a problem (s)', 'tFail', o.tFail, 'num') : ''}${k === 'security' || k === 'apv' ? fld('Repack time after (s)', 'tAfter', o.tAfter, 'num') : ''}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.1"')}</div>
      <p class="note">People are served on the arrow side and walk through. Fed by: ${feeders.length ? feeders.map(esc).join(', ') : '<b>no queue yet</b>'}.${k === 'gate' ? ' Flights today: ' + (fl.length ? fl.map(esc).join(', ') : 'none') + '.' : ''}${k === 'gate' && o.use === 'both' ? ' Arriving passengers also get off through this door (on the arrow side); an arrival is only sent here when no departure is boarding, and a clash shows under Problems found.' : k === 'gate' && o.use === 'arr' ? ' Arrivals only: arriving passengers get off here (on the arrow side); no boarding.' : ''}</p>`;
  } else if (sel.type === 'zone') {
    body = `<h3 style="margin-top:0">${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">For<select data-p="kind" data-t="str"><option value="schengen">Schengen departures</option><option value="nonschengen">Non-Schengen departures</option><option value="meet">Welcomers (arrivals hall)</option></select></label>
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.5"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.5"')}</div>
      <p class="note">${o.kind === 'meet' ? 'People meeting arriving passengers wait here until their party comes out.' : 'Passengers wait here, seated on benches inside it when they can, until their boarding group is called at the nearest gate.'} Drag it by its dashed edge.</p>`;
  } else if (sel.type === 'wall') {
    let len = 0; for (let k = 1; k < o.points.length; k++) len += Math.hypot(o.points[k][0] - o.points[k - 1][0], o.points[k][1] - o.points[k - 1][1]);
    body = `<h3 style="margin-top:0">${o.kind === 'wall' ? 'Wall' : o.kind === 'glass' ? 'Glass wall' : 'Window wall'} ${esc(o.id)}</h3><div class="grid2">
      <label class="fld">Kind<select data-p="kind" data-t="str"><option value="wall">Solid wall</option><option value="glass">Glass, floor to ceiling</option><option value="window">Windows (sill and head)</option></select></label>
      ${fld('Thickness (m)', 'thickness', o.thickness, 'num', 'step="0.05"')}${fld('Height (m, 0 = to ceiling)', 'height', o.height || 0, 'num', 'step="0.1"')}
      ${scn.levels.length > 1 ? `<label class="fld">Floor<select data-p="level" data-t="str">${lvOpts(lvOfO(o))}</select></label>` : ''}</div>
      ${o.curve && o.curve.type === 'oval' ? `<div class="grid2">${fld('Radius across (m)', 'crx', o.curve.rx, 'num', 'step="0.1"')}${fld('Radius down (m)', 'crz', o.curve.rz, 'num', 'step="0.1"')}</div><p class="note">Round or oval wall, ${r1(len)} m round. Drag it to move it, R turns it. People can't pass through it, so leave a gap (or draw an arc) where they should get in.</p><div class="row"><button class="btn sm" data-wact="straighten">Edit as corners</button></div>`
        : o.curve && o.curve.type === 'arc' ? `<p class="note">Curved wall, radius ${r1(o.curve.r)} m, ${r1(len)} m long. Drag it to move it, R turns it. People can't pass through it.</p><div class="row"><button class="btn sm" data-wact="straighten">Edit as corners</button></div>`
        : `<p class="note">${o.points.length} corners, ${r1(len)} m long. Drag a corner to move it, or anywhere else on the wall to move the whole wall. People can't pass through it.</p>`}`;
  } else if (sel.type === 'path') {
    let len = 0; for (let k = 1; k < o.points.length; k++) len += Math.hypot(o.points[k][0] - o.points[k - 1][0], o.points[k][1] - o.points[k - 1][1]);
    const units = [].concat(scn.counters, scn.kiosks, scn.stations.filter(u => u.kind !== 'gate' && u.kind !== 'arrdoor' && u.kind !== 'carousel')).filter(u => lvOfO(u) === lvOfO(o));
    body = `<h3 style="margin-top:0">Exit path: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Used by people going to<select data-p="next" data-t="str"><option value="">Anywhere</option><option value="checks">Any further check</option><option value="kiosk">Bag tag kiosk</option><option value="sbd">Bag drop</option><option value="manual">Check-in desk</option><option value="apv">APV</option><option value="security">Security</option><option value="passport">Passport control</option><option value="wait">Gates and waiting</option><option value="claim">Baggage reclaim</option><option value="customs">Customs</option><option value="exit">The exit</option></select></label></div>
      <div class="grid2">${fld(`Follow it (%) <span class="note">blank = ${Math.round((scn.params.exitPathFollow ?? 1) * 100)}</span>`, 'follow', o.follow == null ? '' : Math.round(o.follow * 100), 'pctb', 'placeholder="default"')}${fld(`Leave it part-way (% of those) <span class="note">blank = ${Math.round((scn.params.exitPathLeave ?? 0) * 100)}</span>`, 'leave', o.leave == null ? '' : Math.round(o.leave * 100), 'pctb', 'placeholder="default"')}</div>
      ${sim && sim.pathStat && sim.pathStat[o.id] && sim.pathStat[o.id].offered ? (st => `<p class="note">So far: ${st.followed} followed it, ${st.leftEarly} left it part-way, ${st.shortcut} took their own way (of ${st.offered}).</p>`)(sim.pathStat[o.id]) : ''}
      <h3>Units that send people along it</h3>
      <div class="chips" data-chips="units">${units.map(u => `<span class="chip ${(o.units || []).includes(u.id) ? 'on' : ''}" data-v="${esc(u.id)}">${esc(u.name || u.id)}</span>`).join('') || '<span class="note">No desks or units on this floor.</span>'}</div>
      <p class="note">${o.points.length} points, ${r1(len)} m. A preferred route, not a rail: after being served at one of these units, those who follow it walk to its nearest point and along it; some of them cut across after a random point; the rest take their own shortest way. Who does what is fixed per passenger, so changing the path does not change who the passengers are. Drag a point to move it.</p>`;
  } else if (sel.type === 'dim') {
    const len = Math.hypot(o.points[1][0] - o.points[0][0], o.points[1][1] - o.points[0][1]);
    body = `<h3 style="margin-top:0">Dimension ${esc(o.id)}</h3><div class="grid2">${fld('Text (blank = measured length)', 'text', o.text || '', 'str')}${fld('Offset from the line (m)', 'offset', o.offset, 'num', 'step="0.1"')}</div>
      <p class="note">${fmtLen(len)} between its two points. It is shown on the plan and printed on technical drawings. Drag an end to move it; ends snap to corners, posts and wall points.</p>`;
  } else if (sel.type === 'venue') {
    body = `<h3 style="margin-top:0">${esc(S.VENUE_TYPES[o.kind].name)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">Open</option><option value="false">Closed</option></select></label>
      <label class="fld">Who<select data-p="priority" data-t="bool"><option value="false">Everyone</option><option value="true">Priority only</option></select></label>
      <label class="fld">Serves<select data-p="area" data-t="str"><option value="schengen">Schengen side</option><option value="nonschengen">Non-Schengen side</option><option value="any">Everyone airside</option></select></label>
      ${o.kind === 'toilet' ? fld("Ladies' places (cubicles)", 'capF', o.capF, 'int') + fld("Gents' places (cubicles + urinals)", 'capM', o.capM, 'int') : fld('Capacity (people)', 'capacity', o.capacity, 'int')}
      ${o.kind !== 'lounge' ? fld('Stay from (min)', 'dwellMin', o.dwellMin, 'num') + fld('Stay up to (min)', 'dwellMax', o.dwellMax, 'num') : ''}${o.kind === 'shop' || o.kind === 'food' ? fld('Spend per person (€)', 'spend', o.spend, 'num') : ''}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.5"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.5"')}</div>
      <p class="note">${o.kind === 'toilet' ? `Women go to the ladies' side and men to the gents'; each side fills and queues on its own. Women stay ${scn.params.toiletFemaleFactor}× as long (Global parameters).` : o.kind === 'lounge' ? 'Eligible passengers (lounge % per airline) wait here until their call, instead of the waiting area.' : 'When full, people skip it.'} The door is on the arrow side.</p>`;
  } else if (sel.type === 'connector') {
    const lvSel = k => `<select data-p="${k}" data-t="str">${lvOpts(o[k])}</select>`;
    body = `<h3 style="margin-top:0">${esc(S.CONNECTOR_TYPES[o.kind].name)}: ${esc(o.name)}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Status<select data-p="active" data-t="bool"><option value="true">In service</option><option value="false">Out of service</option></select></label>
      <label class="fld">Lower floor${lvSel('from')}</label><label class="fld">Upper floor${lvSel('to')}</label>
      ${o.kind === 'escalator' ? `<label class="fld">Direction<select data-p="dir" data-t="str"><option value="up">Up</option><option value="down">Down</option></select></label>` : ''}
      ${o.kind === 'lift' ? fld('Capacity (people)', 'capacity', o.capacity, 'int') + fld('Round trip (s)', 'cycle', o.cycle, 'num') : fld('Speed along it (m/s)', 'speed', o.speed, 'num', 'step="0.05"') + fld('Gap between people (s)', 'headway', o.headway, 'num', 'step="0.1"')}
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Length (m)', 'len', o.len, 'num', 'step="0.5"')}</div>
      <p class="note">The lower end is on the arrow side, the upper end on the opposite side${o.kind === 'lift' ? ' (a lift opens on the arrow side on both floors)' : ''}. People with trolleys or reduced mobility, and some others, take lifts.</p>`;
  } else if (sel.type === 'object') {
    body = `<h3 style="margin-top:0">${esc(o.name || 'Object')}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}
      <label class="fld">Type<select data-p="type" data-t="str">${Object.entries<any>(S.OBJ_TYPES).map(([k, t]) => `<option value="${k}">${esc(t.name)}</option>`).join('')}</select></label>
      ${fld('Width (m)', 'w', o.w, 'num', 'step="0.1"')}${fld('Depth (m)', 'd', o.d, 'num', 'step="0.1"')}</div>
      <p class="note">Blocks passengers.${o.type === 'bench' ? ` Seats ${S.benchSeats(o).length} well-wishers while they wait.` : ''}</p>`;
  } else {
    body = `<h3 style="margin-top:0">${sel.type === 'entrance' ? 'Entrance' : 'Exit'}</h3><div class="grid2">${fld('Name', 'name', o.name, 'str')}${fld('Width (m)', 'width', o.width, 'num', 'step="0.5"')}
      ${sel.type === 'exit' ? `<label class="fld">Used by<select data-p="flow" data-t="str"><option value="undefined">Everyone</option><option value="arr">Arriving passengers</option><option value="dep">Departures (no gates in the layout)</option></select></label>` : ''}</div>
      ${sel.type === 'exit' ? '<p class="note">Arriving passengers leave the building through the exits marked for them.</p>' : ''}`;
  }
  el.innerHTML = `<div class="card">${lock}${body}${POLY[sel.type] ? '' : `<div class="geo">${pos}</div>`}<div class="geo">${acts}</div>${sel.type === 'queue' ? (S.isCustomQ(o) ? '<div class="row" style="margin-top:6px"><button class="btn sm" data-act="reverse">Reverse direction</button><button class="btn sm" data-act="unshape">Back to standard serpentine</button></div>' : '<div class="row" style="margin-top:6px"><button class="btn sm" data-act="shape">Edit shape freely</button><button class="btn sm" data-act="flip">Mirror entry</button><button class="btn sm" data-act="split">Split into individual queues</button></div>') : ''}</div>`;
  el.querySelectorAll('select[data-p]').forEach(s => { const p = s.dataset.p; if (o[p] == null && p !== 'active' && p !== 'level' && ![...s.options].some(op => op.value === 'undefined')) return; s.value = p === 'active' ? String(o.active !== false) : p === 'level' ? lvOfO(o) : String(o[p]); });
  // tag each field as operations or building, so each workspace shows its own
  el.querySelectorAll('[data-p]').forEach(f => { const w = f.closest('.fld') || f; if (f.dataset.p === 'name') return; w.classList.add(OPS_P.has(f.dataset.p) ? 'ops' : 'geo'); });
  el.querySelectorAll('[data-chips]').forEach(c => { const k = c.dataset.chips === 'airlines' ? 'ops' : 'geo'; c.classList.add(k); const h = c.previousElementSibling; if (h && h.tagName === 'H3') h.classList.add(k); });
  el.querySelectorAll('.card > .row').forEach(r => { if (r.querySelector('[data-act]')) r.classList.add('geo'); });
  const card = el.querySelector('.card');
  if (mode === 'sim' && card && ['counter', 'kiosk', 'station', 'venue'].includes(sel.type)) card.insertAdjacentHTML('afterbegin', '<div id="unitLive" class="live"></div>');
  if (mode === 'sim' && card && !card.querySelector('.ops')) card.insertAdjacentHTML('beforeend', '<p class="note">Nothing to set for operations here. It is part of the building.</p>');
}
function convert(v, t) {
  if (t === 'intb') return v === '' ? '' : (parseInt(v, 10) || 0); if (t === 'numb') return v === '' ? null : (parseFloat(v) || 0); if (t === 'pctb') return v === '' ? null : (parseFloat(v) || 0) / 100;
  if (t === 'num') return parseFloat(v) || 0; if (t === 'int') return parseInt(v, 10) || 0; if (t === 'pct') return (parseFloat(v) || 0) / 100; if (t === 'bool') return v === true || v === 'true'; return String(v); }

$('selCard').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('[data-wact]'); if (!b || !sel || sel.type !== 'wall') return; const o = findObj('wall', sel.id); if (!o) return;
  if (b.dataset.wact === 'straighten') { pushUndo(); delete o.curve; commit('layout', { noUndo: true }); toast('Now an ordinary wall: drag any corner to reshape it'); }
});
function onLayoutChange(ev) {
  const t = ev.target;
  if (t.dataset.lv) { const [i, k] = t.dataset.lv.split('.'); pushUndo(); scn.levels[+i][k] = k === 'elev' ? (+t.value || 0) : t.value; commit('layout', { noUndo: true }); return; }
  if (t.dataset.lvb) { const [i, k] = t.dataset.lvb.split('.'); pushUndo(); const L = scn.levels[+i]; L.bounds = L.bounds || { x0: 0, z0: 0, x1: scn.hall.w, z1: scn.hall.d }; L.bounds[k] = +t.value || 0; commit('layout', { noUndo: true }); return; }
  if (t.dataset.ul != null && scn.underlay) { const L = scn.underlay.layers[+t.dataset.ul]; if (L) { if (t.checked) delete L.visible; else L.visible = false; saveLocal(); buildUnderlay(); } return; }
  if (t.dataset.k) { pushUndo(); setPath(scn, t.dataset.k, convert(t.value, t.dataset.t)); commit('layout', { noUndo: true }); if (t.dataset.k.startsWith('hall')) fitPlan(); return; }
  if (t.dataset.p && sel && sel.type === 'wall' && (t.dataset.p === 'crx' || t.dataset.p === 'crz')) {
    const o = findObj('wall', sel.id); if (!o || !o.curve) return; pushUndo(); const c = ptsCentre(o.points), v = Math.max(0.5, Math.min(200, +t.value || 0.5));
    o.curve[t.dataset.p === 'crx' ? 'rx' : 'rz'] = fx2(v); o.points = ovalPts(c[0], c[1], o.curve.rx, o.curve.rz, o.curve.rot || 0); commit('layout', { noUndo: true }); return;
  }
  if (t.dataset.p && sel) {
    const o = findObj(sel.type, sel.id); if (!o) return; pushUndo();
    let v: any = convert(t.value, t.dataset.t);
    if ((sel.type === 'object' || sel.type === 'station' || sel.type === 'venue' || sel.type === 'connector') && (t.dataset.p === 'w' || t.dataset.p === 'd' || t.dataset.p === 'len')) v = Math.max(0.1, Math.min(200, v));
    if (sel.type === 'wall' && t.dataset.p === 'thickness') v = Math.max(0.05, Math.min(2, v));
    if (t.dataset.p === 'level') { o.level = v; activeLv = v; }
    if (sel.type === 'zone' && (t.dataset.p === 'w' || t.dataset.p === 'd')) v = Math.max(2, Math.min(500, v));
    if (sel.type === 'queue') { if (t.dataset.p === 'lanes') v = Math.max(1, v); if (t.dataset.p === 'w') v = Math.max(0.6, v); if (t.dataset.p === 'L') v = Math.max(1, v); } if (t.dataset.p === 'positions') v = Math.max(1, Math.min(4, v));
    if (v === 'undefined') delete o[t.dataset.p]; else o[t.dataset.p] = v;
    if (sel.type === 'venue' && o.kind === 'toilet' && (t.dataset.p === 'capF' || t.dataset.p === 'capM')) { o.capF = Math.max(0, o.capF | 0); o.capM = Math.max(0, o.capM | 0); o.capacity = Math.max(1, o.capF + o.capM); }
    if (sel.type === 'queue' && t.dataset.p === 'kind') o.targets = [];
    commit('layout', { noUndo: true }); if (mode === 'sim') renderOps();
  }
}
function onLayoutClick(ev) {
  const li = ev.target.closest('li[data-ot]'); if (li) { const s = { type: li.dataset.ot, id: li.dataset.oid }; setSel(s, ev.shiftKey); if (!ev.shiftKey) centreOn(s); return; }
  if (ev.target.closest('[data-m-go]')) { setMode('design'); return; }
  if (ev.target.closest('[data-al]')) { alignSel(ev.target.closest('[data-al]').dataset.al); return; }
  const t = ev.target.closest('button,.chip,.warn'); if (!t) return;
  if (t.dataset.pal != null) return;
  if (t.classList.contains('warn')) { const w = ana.warnings[+t.dataset.w]; if (w && w.ids[0]) { const id = w.ids[0]; const type = ['queue', 'kiosk', 'counter', 'entrance', 'object', 'station', 'zone', 'venue', 'connector', 'exit'].find(t => findObj(t, id)) || 'exit'; if (findObj(type, id)) setSel({ type, id }); } return; }
  if (t.classList.contains('chip') && sel) {
    const o = findObj(sel.type, sel.id), key = t.parentElement.dataset.chips, v = t.dataset.v; pushUndo();
    if (key === 'airlines') { let l = (o.airlines || ['*']).filter(x => x !== '*'); if (v === '*') l = ['*']; else { l = l.includes(v) ? l.filter(x => x !== v) : l.concat(v); if (!l.length) l = ['*']; } o.airlines = l; }
    else if (key === 'targets') { o.targets = o.targets.includes(v) ? o.targets.filter(x => x !== v) : o.targets.concat(v); }
    else if (key === 'units') { const l = o.units || []; o.units = l.includes(v) ? l.filter(x => x !== v) : l.concat(v); }
    commit('layout', { noUndo: true }); return;
  }
  const act = t.dataset.act;
  if (act && sel) {
    const o = findObj(sel.type, sel.id);
    if (act === 'rot') { pushUndo(); rotateObj(o, 90); commit('layout', { noUndo: true }); }
    if (act === 'dup') duplicateSel(); if (act === 'del') deleteSel();
    if (act === 'flip') { pushUndo(); o.flip = !o.flip; commit('layout', { noUndo: true }); }
    if (act === 'split') splitQueue(o);
    if (act === 'shape') { pushUndo(); o.path = S.queueToPath(o); commit('layout', { noUndo: true }); toast('Drag the points to reshape the queue · double-click a lane to add a point'); }
    if (act === 'unshape') { pushUndo(); const r = S.queueRect(o), c = S.tf(o, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); delete o.path; o.x = +c[0].toFixed(2); o.z = +c[1].toFixed(2); o.L = Math.max(2, +(r.x1 - r.x0).toFixed(1)); o.lanes = Math.max(1, Math.round((r.z1 - r.z0) / o.w)); commit('layout', { noUndo: true }); }
    if (act === 'reverse') { pushUndo(); o.path.reverse(); commit('layout', { noUndo: true }); }
    return;
  }
  if (t.id === 'bUnd') pickFile('.json,application/json', importUnderlay, 'text');
  if (t.id === 'addLv') { pushUndo(); const top = scn.levels[scn.levels.length - 1]; let n = scn.levels.length; while (scn.levels.some(l => l.id === 'L' + n)) n++; scn.levels.push({ id: 'L' + n, name: 'Floor ' + n, elev: (+top.elev || 0) + 6 }); activeLv = 'L' + n; commit('layout', { noUndo: true }); toast('Floor added · it is now the floor you edit'); }
  if (t.dataset.dellv != null) {
    const L = scn.levels[+t.dataset.dellv]; const used = ['counters', 'kiosks', 'stations', 'queues', 'zones', 'objects', 'venues', 'entrances', 'exits'].some(k => scn[k].some(o => lvOfO(o) === L.id)) || scn.connectors.some(c => c.from === L.id || c.to === L.id);
    if (used) return toast('Move or delete everything on ' + (L.name || L.id) + ' first');
    pushUndo(); scn.levels.splice(+t.dataset.dellv, 1); commit('layout', { noUndo: true });
  }
  if (t.id === 'bClrU') { pushUndo(); scn.underlay = null; commit('layout', { noUndo: true }); toast('Underlay removed · Ctrl+Z to undo'); }
  if (t.id === 'bFitHall') fitHallToUnderlay();
}
for (const id of ['p-add', 'p-outline', 'p-building', 'p-insp']) { $(id).addEventListener('change', onLayoutChange); $(id).addEventListener('click', onLayoutClick); }
function setPath(obj, path, v) { const k = path.split('.'); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[isNaN(k[i]) ? k[i] : +k[i]]; o[isNaN(k[k.length - 1]) ? k[k.length - 1] : +k[k.length - 1]] = v; }

function viewCenter() { if (view === 'plan') return [plan.cx, plan.cz]; return [scn.hall.w / 2, scn.hall.d / 2]; }
function addObject(kind, opt) {
  opt = opt || {}; pushUndo(); const c = opt.at ? [+opt.at[0].toFixed(1), +opt.at[1].toFixed(1)] : viewCenter(); let o, type;
  const P = scn.params;
  if (kind === 'counter' || kind === 'sbd') {
    type = 'counter'; const sbd = kind === 'sbd';
    o = { id: newId('C', scn.counters), name: String(scn.counters.length + 1), x: c[0], z: Math.min(c[1], 1.5), rot: 0, mode: sbd ? 'sbd' : 'manual', airlines: ['*'], hours: 'auto', positions: 1, tPax: sbd ? 35 : 70, tBag: sbd ? 45 : 22, cv: 0.4, failRate: sbd ? 0.07 : 0 };
    const last = scn.counters[scn.counters.length - 1]; if (last && !opt.at) { const p = S.tf(last, 2.8, 0); o.x = +p[0].toFixed(2); o.z = +p[1].toFixed(2); o.rot = last.rot; } else if (opt.at) o.z = c[1];
    scn.counters.push(o);
  } else if (kind === 'kiosk') {
    type = 'kiosk'; o = { id: newId('K', scn.kiosks), name: 'K' + (scn.kiosks.length + 1), x: c[0], z: c[1], rot: 90, active: true, tPax: 25, tBag: 22, cv: 0.35, failRate: 0.03 };
    const last = scn.kiosks[scn.kiosks.length - 1]; if (last && !opt.at) { const p = S.tf(last, -1.8, 0); o.x = +p[0].toFixed(2); o.z = +p[1].toFixed(2); o.rot = last.rot; }
    scn.kiosks.push(o);
  } else if (kind === 'queue') {
    type = 'queue'; const tp = QTEMPLATES[opt.tpl] || QTEMPLATES.s4;
    o = { id: newId('Q', scn.queues), name: 'Queue ' + (scn.queues.length + 1), kind: 'manual', x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, L: tp.L, lanes: tp.lanes, w: tp.w, flip: false, airlines: ['*'], targets: [], capOverride: 0 };
    scn.queues.push(o);
  } else if (kind === 'station') {
    type = 'station'; const k = opt.tpl || 'apv', t = S.STATION_TYPES[k];
    const n = scn.stations.filter(x => x.kind === k).length + 1;
    o = Object.assign({ id: newId('S', scn.stations), kind: k, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, active: true, hours: 'auto' }, clone(t), { name: k === 'gate' ? 'Gate ' + n : t.name + ' ' + n }); if (opt.flow) o.flow = opt.flow; scn.stations.push(o);
  } else if (kind === 'zone') {
    type = 'zone'; o = { id: newId('Z', scn.zones), name: (opt.tpl === 'meet' ? 'Welcomers area ' : 'Waiting area ') + (scn.zones.length + 1), kind: opt.tpl || 'schengen', x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, w: 20, d: 12 }; scn.zones.push(o);
  } else if (kind === 'object') {
    type = 'object'; const k = opt.tpl || 'planter', t = S.OBJ_TYPES[k];
    o = { id: newId('O', scn.objects), type: k, name: t.name, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, w: t.w, d: t.d }; scn.objects.push(o);
  } else if (kind === 'entrance') { type = 'entrance'; o = { id: newId('E', scn.entrances), name: 'Entrance ' + (scn.entrances.length + 1), x: c[0], z: opt.at ? c[1] : scn.hall.d, rot: 0, width: 6 }; scn.entrances.push(o); }
  else if (kind === 'venue') {
    type = 'venue'; const k = opt.tpl || 'shop', t = S.VENUE_TYPES[k];
    o = Object.assign(clone(t), { id: newId('V', scn.venues), kind: k, name: t.name, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, area: 'schengen', active: true }); scn.venues.push(o);
  } else if (kind === 'connector') {
    const [k, dir] = (opt.tpl || 'escalator:up').split(':'), t = S.CONNECTOR_TYPES[k];
    const i = scn.levels.findIndex(l => l.id === activeLv); if (scn.levels.length < 2) { undoStack.pop(); return toast('Add a second floor first (Building → Floors)'); }
    const from = i < scn.levels.length - 1 ? activeLv : scn.levels[i - 1].id, to = i < scn.levels.length - 1 ? scn.levels[i + 1].id : activeLv;
    type = 'connector'; o = Object.assign(clone(t), { id: newId('T', scn.connectors), kind: k, name: t.name + (k === 'escalator' ? (dir === 'up' ? ' up' : ' down') : ''), from, to, dir: dir || t.dir, x: +c[0].toFixed(1), z: +c[1].toFixed(1), rot: 0, active: true }); scn.connectors.push(o);
  }
  else { type = 'exit'; o = { id: newId('X', scn.exits), name: opt.tpl === 'arr' ? 'Arrivals exit ' + (scn.exits.length + 1) : 'To gates ' + (scn.exits.length + 1), x: opt.at ? c[0] : 0, z: c[1], rot: 90, width: 4 }; if (opt.tpl === 'arr') o.flow = 'arr'; scn.exits.push(o); }
  if (type !== 'connector') o.level = activeLv;
  sel = { type, id: o.id }; multi = [sel]; commit('layout', { noUndo: true }); showTab('insp');
  if (type === 'queue') toast('Queue added · drag from its yellow exit node onto the counters it feeds, or pick them in the Inspector');
  return o;
}
function splitQueue(q) {
  if (S.isCustomQ(q)) return toast('Draw separate queues instead'); const n = q.targets.length; if (n < 2) return toast('A queue needs at least two counters to split');
  pushUndo(); const i0 = scn.queues.indexOf(q); scn.queues.splice(i0, 1);
  const Li = Math.max(2, q.L / n - 0.6), made = [];
  // order targets left-to-right in the queue's frame
  const tg = q.targets.slice().sort((a, b) => { const A = findObj('counter', a) || findObj('kiosk', a), B = findObj('counter', b) || findObj('kiosk', b); return (A ? S.toLocal(q, A.x, A.z)[0] : 0) - (B ? S.toLocal(q, B.x, B.z)[0] : 0); });
  tg.forEach((t, i) => { const p = S.tf(q, -q.L / 2 + (i + 0.5) * q.L / n, 0); const nq = Object.assign(clone(q), { id: newId('Q', scn.queues), name: (q.name || 'Queue') + ' ' + (i + 1), x: +p[0].toFixed(2), z: +p[1].toFixed(2), L: +Li.toFixed(1), targets: [t] }); scn.queues.push(nq); made.push(nq); });
  sel = { type: 'queue', id: made[0].id }; commit('layout', { noUndo: true }); toast(`Split into ${n} individual queues · Ctrl+Z to undo`);
}

// ---------------------------------------------------------------- flights tab
function renderFlights(withChart) {
  const P = scn.params, el = $('p-flights');
  const aOpts = code => scn.airlines.map(a => `<option value="${esc(a.code)}" ${a.code === code ? 'selected' : ''}>${esc(a.code)}</option>`).join('');
  const gates = scn.stations.filter(o => o.kind === 'gate');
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
  ${scn.airlines.map((a, i) => { const ap = (k, l, v, t, st?) => `<label class="fld">${l}<input type="number" ${st ? `step="${st}"` : ''} data-k="airlines.${i}.${k}" data-t="${t}" value="${v}"></label>`; return `<div class="card" style="padding:9px 10px;margin-bottom:6px">
    <div style="display:grid;grid-template-columns:54px minmax(0,1fr) 34px 26px;gap:6px;align-items:center">
      <input class="ti" data-k="airlines.${i}.code" data-t="str" value="${esc(a.code)}" aria-label="Code"><input class="ti" data-k="airlines.${i}.name" data-t="str" value="${esc(a.name)}" aria-label="Name">
      <input type="color" data-k="airlines.${i}.color" data-t="str" value="${esc(a.color)}" style="width:32px;height:30px;padding:0;border:0;background:none" aria-label="Colour"><button class="del" data-delA="${i}" title="Remove airline">×</button></div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Self bag drop<span style="height:32px;display:flex;align-items:center"><input type="checkbox" data-k="airlines.${i}.sbd" data-t="chk" ${a.sbd ? 'checked' : ''}></span></label>
      ${ap('sbdShare', 'SBD %', Math.round(a.sbdShare * 100), 'pct')}${ap('etagShare', 'E-tag %', Math.round(a.etagShare * 100), 'pct')}${ap('bagsPerPax', 'Bags/pax', a.bagsPerPax, 'num', '0.05')}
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
      ${[['arrBagShare', 'With checked bags %', 1], ['arrBagsPerPax', 'Bags per passenger', 0], ['bagFirst', 'First bag (min)', 0], ['unloadRate', 'Unloading (bags/min)', 0], ['deboardRate', 'Deboarding (pax/min)', 0], ['meetShare', 'Met by welcomers %', 1], ['customsShare', 'Customs checks %', 1]].map(([k, l, pc]) => `<label class="fld">${l}<input type="number" step="any" data-k="airlines.${i}.${k}" data-t="${pc ? 'pctb' : 'numb'}" value="${a[k] == null ? '' : pc ? r1(a[k] * 100) : a[k]}" placeholder="${k === 'customsShare' ? 'by Schengen' : pc ? r1(P[k] * 100) : P[k]}"></label>`).join('')}</div></div>`; }).join('')}
  <p class="note">Every flight of an airline uses its settings unless the flight overrides them (⚙ in the departures table). Load factor turns seats into passengers when a flight has no pax figure. Check-in and arrival times left blank use the scenario values above. SBD % = passengers with bags who use self bag drop, when the airline has it. E-tag % = of those, who skip the bag tag kiosk. No bags % = already checked in online; of those, BP at counter % still queue at a counter for a printed boarding pass. Ignore their call % = passengers who go to the gate early; a strict airline sends them back to wait.</p>
  <div class="row" style="margin-top:6px"><button class="btn sm" id="addA">Add airline</button></div>
  <h3>Departures (${scn.flights.length} flights, ${scn.flights.reduce((s, f) => s + S.flightPax(scn, f), 0)} pax)</h3>
  <datalist id="acList">${Object.entries<any>(S.AC_TYPES).map(([k, a]) => `<option value="${k}">${esc(a.name)} · ${a.seats} seats</option>`).join('')}</datalist>
  ${(() => { const i = scn.flights.findIndex(f => f.id === openFlight); return i >= 0 ? flightPanel(scn.flights[i], i) : ''; })()}
  <div class="row" style="margin-bottom:8px"><button class="btn sm" id="addF">Add departure</button><button class="btn sm" id="sortF">Sort by time</button><button class="btn sm" id="impF">Import CSV…</button><button class="btn sm" id="expF">Export CSV</button></div>
  <div class="scroll"><table style="min-width:470px"><thead><tr><th>Flight</th><th>Airline</th><th>Departs</th><th>Aircraft</th><th class="n" title="Blank = seats × load factor">Pax</th><th>Gate</th><th title="Schengen">Sch.</th><th></th><th></th></tr></thead><tbody>
  ${scn.flights.map((f, i) => { const auto = sim && sim.gateOf[f.id] ? (findObj('station', sim.gateOf[f.id]) || {}).name : ''; const nOv = Object.keys(f.over || {}).filter(k => f.over[k] != null && f.over[k] !== '').length; const fpx = S.flightPax(scn, Object.assign({}, f, { pax: '' })); return `<tr${colorBy === 'flight' ? ` style="box-shadow:inset 3px 0 ${flightCol[f.id] || 'transparent'}"` : ''}><td><input data-k="flights.${i}.id" data-t="str" value="${esc(f.id)}"></td><td><select data-k="flights.${i}.airline" data-t="str">${aOpts(f.airline)}</select></td><td><input type="time" data-k="flights.${i}.std" data-t="str" value="${esc(f.std)}"></td><td style="width:62px"><input list="acList" data-k="flights.${i}.acType" data-t="str" value="${esc(f.acType || '')}" placeholder="type"></td><td style="width:58px"><input type="number" data-k="flights.${i}.pax" data-t="intb" value="${f.pax === '' || f.pax == null ? '' : f.pax}" placeholder="${fpx || ''}" title="${fpx ? 'Blank = ' + fpx + ' (seats × load factor)' : 'Set an aircraft type or seats to work it out'}"></td><td style="width:78px"><select data-k="flights.${i}.gate" data-t="str"><option value="">auto${auto ? ' · ' + esc(auto) : ''}</option>${gates.map(g => `<option value="${esc(g.id)}" ${f.gate === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></td><td><input type="checkbox" data-k="flights.${i}.schengen" data-t="chk" ${f.schengen !== false ? 'checked' : ''} style="width:18px"></td><td><button class="del" data-ovf="${esc(f.id)}" title="Flight settings${nOv ? ' (' + nOv + ' overridden)' : ''}" style="${nOv ? 'color:var(--acc);font-weight:700' : ''}">⚙${nOv || ''}</button></td><td><button class="del" data-delF="${i}" title="Remove flight">×</button></td></tr>`; }).join('')}
  </tbody></table></div>
  <h3>Arrivals (${scn.arrivals.length} flights, ${scn.arrivals.reduce((t, f) => t + S.flightPax(scn, f), 0)} pax)</h3>
  <p class="note" style="margin-top:0">Passengers get off at an arrival door, go through the one-way gate (Schengen) or passport control (non-Schengen), wait at one carousel for their bags, may be stopped by customs, and leave by an arrivals exit.</p>
  <div class="card" style="padding:9px 10px;margin:0 0 8px"><b>For all arrivals</b> <span class="note">(a flight's ⚙ overrides these)</span>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
    ${[['arrDoorOpen', 'Doors open after arrival (min)', 'num'], ['deboardRate', 'Deboarding (pax per min)', 'num'], ['bagFirst', 'First bag on belt (min after arrival)', 'num'], ['unloadRate', 'Unloading (bags per min)', 'num'], ['arrBagShare', 'Passengers with checked bags %', 'pct'], ['arrBagsPerPax', 'Bags per passenger with bags', 'num'],
      ['customsSch', 'Customs checks, Schengen %', 'pct1'], ['customsNonSch', 'Customs checks, non-Schengen %', 'pct1'], ['pickupSec', 'Taking a bag off the belt (s)', 'num'], ['busCap', 'Bus capacity (pax)', 'int'], ['busRide', 'Bus ride (min)', 'num'], ['busGap', 'Time between buses (min)', 'num'],
      ['meetShare', 'Parties met by welcomers %', 'pct'], ['meetMax', 'Welcomers per party, up to', 'int'], ['meetEarlyMin', 'Welcomers come early, from (min)', 'num'], ['meetEarlyMax', '… up to (min)', 'num'], ['greetMin', 'Greeting takes, from (min)', 'num'], ['greetMax', '… up to (min)', 'num']]
      .map(([k, l, t]) => `<label class="fld">${l}<input type="number" step="any" data-k="params.${k}" data-t="${t === 'pct1' ? 'pct' : t}" value="${t === 'pct' || t === 'pct1' ? r1(P[k] * 100) : P[k]}"></label>`).join('')}</div></div>
  ${(() => { const i = scn.arrivals.findIndex(f => f.id === openArr); return i >= 0 ? arrPanel(scn.arrivals[i], i) : ''; })()}
  <div class="row" style="margin:6px 0 8px"><button class="btn sm" id="addR">Add arrival</button></div>
  <div class="scroll"><table style="min-width:430px"><thead><tr><th>Flight</th><th>Airline</th><th>Arrives</th><th>Aircraft</th><th class="n">Pax</th><th title="Schengen">Sch.</th><th></th><th></th></tr></thead><tbody>
  ${scn.arrivals.map((f, i) => { const nOv = Object.keys(f.over || {}).filter(k => f.over[k] != null && f.over[k] !== '').length + (f.door ? 1 : 0) + (f.carousel ? 1 : 0); const fpx = S.flightPax(scn, Object.assign({}, f, { pax: '' })); return `<tr${colorBy === 'flight' ? ` style="box-shadow:inset 3px 0 ${flightCol[f.id] || 'transparent'}"` : ''}><td><input data-k="arrivals.${i}.id" data-t="str" value="${esc(f.id)}"></td><td><select data-k="arrivals.${i}.airline" data-t="str">${aOpts(f.airline)}</select></td><td><input type="time" data-k="arrivals.${i}.sta" data-t="str" value="${esc(f.sta)}"></td><td style="width:62px"><input list="acList" data-k="arrivals.${i}.acType" data-t="str" value="${esc(f.acType || '')}" placeholder="type"></td><td style="width:58px"><input type="number" data-k="arrivals.${i}.pax" data-t="intb" value="${f.pax === '' || f.pax == null ? '' : f.pax}" placeholder="${fpx || ''}"></td><td><input type="checkbox" data-k="arrivals.${i}.schengen" data-t="chk" ${f.schengen !== false ? 'checked' : ''} style="width:18px"></td><td><button class="del" data-ova="${esc(f.id)}" title="Flight settings" style="${nOv ? 'color:var(--acc);font-weight:700' : ''}">⚙${nOv || ''}</button></td><td><button class="del" data-delR="${i}" title="Remove flight">×</button></td></tr>`; }).join('')}
  </tbody></table></div>`;
  drawArrivals();
}
// per-flight settings: blank = inherited from the airline (shown greyed as placeholder)
let openFlight = '', openArr = '';
const ARR_FIELDS = [['arrDoorOpen', 'Doors open after arrival (min)', 'num'], ['deboardRate', 'Deboarding (pax/min)', 'num'], ['bagFirst', 'First bag (min after arrival)', 'num'], ['unloadRate', 'Unloading (bags/min)', 'num'], ['arrBagShare', 'With checked bags %', 'pct'], ['arrBagsPerPax', 'Bags per passenger', 'num'], ['customsShare', 'Customs checks %', 'pct'], ['meetShare', 'Met by welcomers %', 'pct'], ['loadFactor', 'Load factor %', 'pct']];
function arrPanel(f, i) {
  const base = S.flightParams(scn, Object.assign({}, f, { over: {} })), ov = f.over || {}, ac = S.acInfo(f.acType);
  const show = (v, t) => v == null || v === '' ? '' : t === 'pct' ? r1(v * 100) : v;
  const doors = scn.stations.filter(o => o.kind === 'arrdoor'), belts = scn.stations.filter(o => o.kind === 'carousel');
  const autoD = sim && sim.doorOf[f.id] ? (findObj('station', sim.doorOf[f.id]) || {}).name : '', autoB = sim && sim.carOf[f.id] ? (findObj('station', sim.carOf[f.id]) || {}).name : '';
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
  ['Bags and documents', [['sbd', 'Self bag drop', 'yn'], ['sbdShare', 'SBD %', 'pct'], ['etagShare', 'E-tag %', 'pct'], ['bagless', 'No bags %', 'pct'], ['bagsPerPax', 'Bags/pax', 'num'], ['bpShare', 'BP at counter %', 'pct'], ['euShare', 'EU passport %', 'pct'], ['loungeShare', 'Lounge %', 'pct']]],
  ['Boarding', [['boardModel', 'Model', 'model'], ['groups', 'Groups / zones', 'int'], ['priorityShare', 'Priority %', 'pct'], ['callInterval', 'Call gap (min)', 'num'], ['boardStart', 'Boarding from (min)', 'num'], ['boardClose', 'Gate closes (min)', 'num'], ['strict', 'Early at gate', 'strict'], ['ignoreShare', 'Ignore call %', 'pct']]]
];
function flightPanel(f, i) {
  const base = S.flightParams(scn, Object.assign({}, f, { over: {} })), ov = f.over || {}, ac = S.acInfo(f.acType);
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
  const fig = $('arrFig'); if (!fig || !sim) return;
  const svg = fig.querySelector('svg'), tip = fig.querySelector('.tip');
  const t0 = sim.t0, t1 = sim.t1, bin = 900, n = Math.ceil((t1 - t0) / bin), counts = new Array(n).fill(0), arrC = new Array(n).fill(0);
  for (const a of sim.arrivals) { if (a.greeter) continue; const k = Math.floor((a.t - t0) / bin); if (k >= 0 && k < n) (a.arr ? arrC : counts)[k] += a.shape.size; }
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
$('p-flights').addEventListener('change', (ev: any) => {
  const t = ev.target;
  if (t.dataset.ova2) { const [i, k] = t.dataset.ova2.split('.'), f = scn.arrivals[+i]; pushUndo(); f.over = f.over || {}; if (t.value === '') delete f.over[k]; else f.over[k] = convert(t.value, t.dataset.t); commit('data', { noUndo: true }); return; }
  if (t.dataset.ov) { const [i, k] = t.dataset.ov.split('.'), f = scn.flights[+i]; pushUndo(); f.over = f.over || {}; if (t.value === '') delete f.over[k]; else f.over[k] = convert(t.value, t.dataset.t); commit('data', { noUndo: true }); return; }
  if (!t.dataset.k) return; pushUndo();
  if (/^airlines\.\d+\.code$/.test(t.dataset.k)) { const i = +t.dataset.k.split('.')[1], old = scn.airlines[i].code, nw = t.value.trim().toUpperCase() || old; renameAirline(old, nw); }
  else setPath(scn, t.dataset.k, t.dataset.t === 'chk' ? t.checked : convert(t.value, t.dataset.t));
  commit('data', { noUndo: true });
});
$('p-flights').addEventListener('click', (ev: any) => {
  const t = ev.target.closest('button'); if (!t) return;
  if (t.dataset.ovf != null) { openFlight = openFlight === t.dataset.ovf ? '' : t.dataset.ovf; renderFlights(false); const c = $('ovCard'); if (c) c.scrollIntoView({ block: 'nearest' }); return; }
  if (t.dataset.ova != null) { openArr = openArr === t.dataset.ova ? '' : t.dataset.ova; renderFlights(false); const c = $('ovCardA'); if (c) c.scrollIntoView({ block: 'nearest' }); return; }
  if (t.dataset.ovaclear != null) { pushUndo(); const f = scn.arrivals[+t.dataset.ovaclear]; f.over = {}; f.door = ''; f.carousel = ''; commit('data', { noUndo: true }); return; }
  if (t.dataset.ovclear != null) { pushUndo(); scn.flights[+t.dataset.ovclear].over = {}; commit('data', { noUndo: true }); return; }
  if (t.dataset.dela != null) { if (scn.airlines.length <= 1) return toast('Keep at least one airline'); pushUndo(); const code = scn.airlines[+t.dataset.dela].code; scn.airlines.splice(+t.dataset.dela, 1); scn.flights = scn.flights.filter(f => f.airline !== code); commit('data', { noUndo: true }); }
  else if (t.dataset.delf != null) { pushUndo(); scn.flights.splice(+t.dataset.delf, 1); commit('data', { noUndo: true }); }
  else if (t.dataset.delr != null) { pushUndo(); scn.arrivals.splice(+t.dataset.delr, 1); commit('data', { noUndo: true }); }
  else if (t.id === 'addR') { pushUndo(); const last = scn.arrivals[scn.arrivals.length - 1]; scn.arrivals.push({ id: 'ARR' + (scn.arrivals.length + 1), airline: last ? last.airline : scn.airlines[0].code, sta: last ? last.sta : '10:00', acType: last ? last.acType || 'A320' : 'A320', pax: '', from: '', schengen: true, door: '', carousel: '', over: {} }); commit('data', { noUndo: true }); }
  else if (t.id === 'addA') { pushUndo(); let code = 'E'; while (scn.airlines.some(a => a.code === code)) code = String.fromCharCode(code.charCodeAt(0) + 1); scn.airlines.push(Object.assign({}, S.AIRLINE_DEFAULTS, { code, name: 'Airline ' + code, color: PAL[scn.airlines.length % PAL.length] })); commit('data', { noUndo: true }); }
  else if (t.id === 'addF') { pushUndo(); const last = scn.flights[scn.flights.length - 1]; scn.flights.push({ id: 'NEW' + (scn.flights.length + 1), airline: last ? last.airline : scn.airlines[0].code, std: last ? last.std : '10:00', acType: last ? last.acType || 'A320' : 'A320', pax: '', gate: '', schengen: true, over: {} }); commit('data', { noUndo: true }); }
  else if (t.id === 'sortF') { pushUndo(); scn.flights.sort((a, b) => S.hm(a.std) - S.hm(b.std)); commit('data', { noUndo: true }); }
  else if (t.id === 'impF') pickFile('.csv,text/csv', importCsv, 'text');
  else if (t.id === 'expF') exportCsv();
});
function renameAirline(old, nw) {
  if (old === nw || scn.airlines.some(a => a.code === nw)) return;
  scn.airlines.forEach(a => { if (a.code === old) a.code = nw; });
  scn.flights.concat(scn.arrivals).forEach(f => { if (f.airline === old) f.airline = nw; });
  scn.counters.concat(scn.queues).forEach(o => { o.airlines = (o.airlines || []).map(c => c === old ? nw : c); });
}

// ---------------------------------------------------------------- passengers tab
// parameters of the modules (e.g. Cost and income), kept in scn.modules[id]
function moduleParamsHtml() {
  if (!kernel) return '';
  return kernel.list().filter(m => m.status !== 'planned' && m.params.length).map(m => {
    const d = (scn.modules && scn.modules[m.id]) || {};
    const groups = [...new Set<any>(m.params.map(q => q.group || ''))];
    return `<h3>${esc(m.name)}${m.status === 'preview' ? ' <span class="tag">preview</span>' : ''}</h3>` + groups.map(g => `${g ? `<p class="note" style="margin:6px 0 2px"><b>${esc(g)}</b></p>` : ''}<div class="grid2">${m.params.filter(q => (q.group || '') === g).map(q => {
      const v: any = d[q.key] != null ? d[q.key] : q.default, shown = q.type === 'pct' ? Math.round(v * 1000) / 10 : v;
      return `<label class="fld" title="${esc(q.help || '')}">${esc(q.label)}${q.unit ? ` (${esc(q.unit)})` : ''}<input type="number" step="any" data-mk="${esc(m.id)}.${esc(q.key)}" data-t="${q.type === 'pct' ? 'pct' : 'num'}" value="${shown}"></label>`;
    }).join('')}</div>`).join('') + `<p class="note">${esc(m.summary)} Shown under Results after a run, and in the HTML report.</p>`;
  }).join('');
}
function setModuleValue(id, key, v) { scn.modules = scn.modules || {}; scn.modules[id] = Object.assign({ v: 1 }, scn.modules[id], { [key]: v }); }
function renderPax() {
  const P = scn.params, el = $('p-pax');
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
  ${f('Reaction delay min (s)', 'reactMin', P.reactMin, 'num', '0.1')}${f('Reaction delay max (s)', 'reactMax', P.reactMax, 'num', '0.1')}
  ${f('Gap kept to party ahead (m)', 'gap', P.gap, 'num', '0.05')}${f('Gap before stepping forward (m)', 'startGap', P.startGap, 'num', '0.05')}</div>
  <p class="note">Snake effect: each party waits until the gap ahead opens past the step-forward gap, then reacts after a random delay, so movement ripples back through the lanes in waves.</p>
  <h3>Comfort and space</h3>
  <div class="grid2">${f('Personal bubble (m, centre to centre)', 'bubble', P.bubble, 'num', '0.05')}${f('Crowding limit (pax/m²)', 'densityLimit', P.densityLimit, 'num', '0.1')}${f('Minimum aisle between queues (m)', 'minAisle', P.minAisle, 'num', '0.1')}</div>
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
$('p-pax').addEventListener('change', (ev: any) => { const t = ev.target; if (t.dataset.mk) { const [id, key] = t.dataset.mk.split('.'); pushUndo(); setModuleValue(id, key, convert(t.value, t.dataset.t)); commit('data', { noUndo: true }); renderResults(true); return; } if (!t.dataset.k) return; pushUndo(); setPath(scn, t.dataset.k, convert(t.value, t.dataset.t)); if (t.dataset.k === 'params.dt') scn.params.dt = Math.min(1, Math.max(0.05, scn.params.dt)); commit('data', { noUndo: true }); renderPax(); });

// ---------------------------------------------------------------- results tab
const KIND_NAME = S.KIND_NAMES;
let qGroup = 'landside';
const QGROUPS = { landside: ['manual', 'sbd', 'kiosk'], checks: ['apv', 'security', 'egate', 'passport-eu', 'passport'], gates: ['board'] };
// ---------------------------------------------------------------- unit templates and 3D models (v5.2)
// queue kinds in use: the built-in ones and this scenario's template service steps
const liveKinds = () => S.QUEUE_KINDS.filter(k => !k.startsWith('tpl:') || tplOf(k));
const tplOf = k => k && k.startsWith('tpl:') ? (scn.templates || []).find(T => 'tpl:' + T.id === k) || null : null;
const TPL_MATS = {};
function tplMat(T) { const c = (T && T.color) || '#5b6b7d'; return TPL_MATS[c] || (TPL_MATS[c] = new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.6 })); }
// models: parsed once per asset, then cloned for every unit that uses it
const MODELS = {}; let gltfLoader = null;
const b64ToBuf = b => { const s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
const bufToB64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
function parseModel(buf): Promise<any> { gltfLoader = gltfLoader || new GLTFLoader(); return new Promise((res, rej) => gltfLoader.parse(buf, '', g => res(g.scene), e => rej(e instanceof Error ? e : new Error(String(e && e.message || e))))); }
function modelOf(id) {
  const a = (scn.assets || []).find(x => x.id === id); if (!a || !a.data) return null;
  const m = MODELS[id]; if (m && m.sha === a.sha256) return m.state === 'ok' ? m : null;
  MODELS[id] = { state: 'loading', sha: a.sha256 };
  parseModel(b64ToBuf(a.data)).then(scene => { scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); MODELS[id] = { state: 'ok', sha: a.sha256, scene, box: new THREE.Box3().setFromObject(scene) }; scheduleRelayout(); })
    .catch(e => { MODELS[id] = { state: 'err', sha: a.sha256 }; toast('Model ' + a.name + ' could not be read: ' + e.message, 5000); });
  return null;
}
let relayoutT = null; function scheduleRelayout() { clearTimeout(relayoutT); relayoutT = setTimeout(() => renderLayout(), 60); }
// a template unit: its model fitted to the unit's footprint and height, or a coloured block
function tplUnit(TG, T, o, off, noBlock?) {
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
const IDB = { db: null, open() { return this.db || (this.db = new Promise((res, rej) => { try { const r = indexedDB.open('tfs-assets', 1); r.onupgradeneeded = () => r.result.createObjectStore('assets'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } })); },
  async put(id, data) { try { const db = await this.open(); await new Promise((res, rej) => { const t = db.transaction('assets', 'readwrite'); t.objectStore('assets').put(data, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) { } },
  async get(id) { try { const db = await this.open(); return await new Promise((res, rej) => { const r = db.transaction('assets').objectStore('assets').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } catch (e) { return null; } } };
async function rehydrateAssets() { let n = 0; for (const a of scn.assets || []) if (!a.data) { const d = await IDB.get(a.sha256); if (d) { a.data = d; n++; } } if (n) scheduleRelayout(); }
async function sha256hex(buf) { try { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return String(buf.byteLength) + '-' + Date.now(); } }
// import a .glb (or a self-contained .gltf) for a template
async function importModel(T, buf, name) {
  if (buf.byteLength > 25 * 1024 * 1024) return toast('That model is ' + Math.round(buf.byteLength / 1048576) + ' MB; the limit is 25 MB. Reduce it (e.g. glTF-Transform or Blender "decimate") and try again.', 7000);
  let scene; try { scene = await parseModel(buf); } catch (e) { return toast('Not a model this app can read (use .glb, or .gltf with everything embedded): ' + e.message, 7000); }
  const box = new THREE.Box3().setFromObject(scene), sz = new THREE.Vector3(); box.getSize(sz);
  // models are usually in metres; a building model in millimetres or centimetres is recognised by its size
  let unit = 1; const mx = Math.max(sz.x, sz.y, sz.z); if (mx > 300) unit = 0.001; else if (mx > 30 && T.kind !== 'venue') unit = 0.01;
  const sha = await sha256hex(buf), id = 'M' + sha.slice(0, 10);
  pushUndo(); T = (scn.templates || []).find(x => x.id === T.id) || T; scn.assets = scn.assets || [];
  if (!scn.assets.some(a => a.id === id)) scn.assets.push({ id, name, mime: 'model/gltf-binary', size: buf.byteLength, sha256: sha, bbox: { w: +(sz.x * unit).toFixed(2), d: +(sz.z * unit).toFixed(2), h: +(sz.y * unit).toFixed(2) }, data: bufToB64(buf) });
  IDB.put(sha, scn.assets.find(a => a.id === id).data);
  const a = scn.assets.find(x => x.id === id); T.model = id;
  if (a.bbox.w > 0.05 && a.bbox.d > 0.05) { T.w = a.bbox.w; T.d = a.bbox.d; T.h = a.bbox.h || T.h; applyTemplate(T); }
  commit('layout', { noUndo: true }); renderPalette(); showTemplates(T.id);
  toast(`Model ${name}: ${a.bbox.w} × ${a.bbox.d} m, ${a.bbox.h} m high${unit !== 1 ? ' (read as ' + (unit === 0.001 ? 'millimetres' : 'centimetres') + ')' : ''}. The unit type now has that size.`, 6000);
}
// a change to a template reaches every unit made from it
function applyTemplate(T) {
  S.registerTemplates(scn);
  const k = 'tpl:' + T.id, copy = (o, keys) => { for (const x of keys) if (T[x] != null) o[x] = T[x]; };
  if (T.kind === 'service') for (const o of scn.stations) if (o.kind === k) copy(o, ['w', 'd', 'tPax', 'tPax2', 'cv', 'positions', 'failRate', 'tFail', 'tAfter']);
  if (T.kind === 'venue') for (const o of scn.venues) if (o.kind === k) copy(o, ['w', 'd', 'capacity', 'dwellMin', 'dwellMax', 'spend', 'seated']);
  if (T.kind === 'seat' || T.kind === 'prop') for (const o of scn.objects) if (o.type === k) copy(o, ['w', 'd']);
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
function showTemplates(openId?) {
  if (openId !== undefined) tplOpen = openId;
  const L = scn.templates || [], cnt = T => { const k = 'tpl:' + T.id; return scn.stations.filter(o => o.kind === k).length + scn.venues.filter(o => o.kind === k).length + scn.objects.filter(o => o.type === k).length; };
  const T = L.find(x => x.id === tplOpen);
  const field = ([key, label, t, opts]: any[]) => {
    const v = T[key];
    if (t === 'sel' || t === 'after') { const os = t === 'after' ? AFTER_OPTS[T.flow || 'dep'] : opts; return `<label class="fld">${label}<select data-tk="${key}" data-t="${t === 'after' ? 'str' : (os[0][0] === 'true' || os[0][0] === 'false' ? 'bool' : 'str')}">${os.map(([val, l]) => `<option value="${val}" ${String(v) === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`; }
    return `<label class="fld">${label}<input ${t === 'str' ? '' : 'type="number" step="any"'} data-tk="${key}" data-t="${t}" value="${esc(t === 'pct' ? Math.round((+v || 0) * 1000) / 10 : v == null ? '' : v)}"></label>`;
  };
  const asset = T && T.model ? (scn.assets || []).find(a => a.id === T.model) : null;
  showHtml('Your unit types', `<p class="note" style="margin-top:0">Make the airport's own kinds of unit from the simulator's building blocks: a <b>service step</b> people are served at (a document check, bag wrapping, a tax refund desk), a <b>venue</b> they may visit while waiting (pharmacy, play area, prayer room), <b>seating</b>, or a <b>prop</b>. Each can carry its own 3D model. Place them from "Your unit types" in the palette; changes here apply to every unit made from the type.</p>
    <div class="lib"><div><div class="row" style="flex-wrap:wrap">${Object.entries<any>(TPL_KIND_NAMES).map(([k, n]) => `<button class="btn sm" data-newtpl="${k}">+ ${n}</button>`).join('')}</div>
    <ul id="tplList">${L.map(x => `<li data-tpl="${esc(x.id)}" class="${x.id === tplOpen ? 'on' : ''}"><b><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(x.color)};margin-right:6px"></i>${esc(x.name)}</b><small>${TPL_KIND_NAMES[x.kind]} · ${cnt(x)} placed${x.model ? ' · 3D model' : ''}</small></li>`).join('') || '<li class="note">None yet</li>'}</ul></div>
    <div>${T ? `<h3 style="margin-top:0">${esc(TPL_KIND_NAMES[T.kind])}: ${esc(T.name)}</h3><div class="grid2">${field(['name', 'Name', 'str'])}<label class="fld">Colour<input type="color" data-tk="color" data-t="str" value="${esc(T.color)}"></label>${field(['w', 'Width (m)', 'num'])}${field(['d', 'Depth (m)', 'num'])}${field(['h', 'Height (m)', 'num'])}${TPL_FIELDS[T.kind].map(field).join('')}</div>
      <h3>3D model</h3><p class="note" style="margin:0 0 6px">${asset ? `${esc(asset.name)}: ${asset.bbox.w} × ${asset.bbox.d} × ${asset.bbox.h} m, ${Math.round(asset.size / 1024)} kB` : 'None: shown as a coloured block. Import a .glb (from SketchUp, Revit, Blender or a supplier) to show the real thing.'}</p>
      <div class="row" style="flex-wrap:wrap"><button class="btn sm" id="tplModel">${asset ? 'Replace model…' : 'Import model (.glb)…'}</button>${asset ? `<button class="btn sm" id="tplNoModel">Remove model</button><button class="btn sm" id="tplFitSize">Use the model's size</button><label class="fld" style="margin:0">Fit<select data-tk="fit" data-t="str"><option value="stretch" ${T.fit !== 'uniform' ? 'selected' : ''}>stretch to the unit's size</option><option value="uniform" ${T.fit === 'uniform' ? 'selected' : ''}>keep proportions</option></select></label>` : ''}</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="tplDel">${cnt(T) ? `Delete type and its ${cnt(T)} unit${cnt(T) > 1 ? 's' : ''}` : 'Delete type'}</button></div>
      <p class="note">${T.kind === 'service' ? 'Each unit gets a queue; who goes there is fixed per passenger, so changing the share does not change who the passengers are. Results list it as its own process.' : T.kind === 'venue' ? 'People decide while waiting airside, like for shops; its spend counts in cost and income as what it behaves like.' : T.kind === 'seat' ? 'Waiting passengers and well-wishers use the seats like benches.' : 'Blocks walking unless set to a floor finish.'}</p>`
    : '<p class="note">Choose a type on the left, or make a new one.</p>'}</div></div>`);
  $('hBody').querySelectorAll('[data-newtpl]').forEach(b => b.onclick = () => {
    const kind = b.dataset.newtpl, n = (scn.templates || []).length + 1; let id = 'T' + n; while ((scn.templates || []).some(x => x.id === id)) id = 'T' + Math.floor(Math.random() * 9000 + 1000);
    pushUndo(); scn.templates = (scn.templates || []).concat([Object.assign({ id, kind, name: { service: 'New service step', venue: 'New venue', seat: 'New seating', prop: 'New prop' }[kind] + ' ' + n, color: ['#0f766e', '#9333ea', '#b45309', '#2563eb', '#be123c'][n % 5] }, JSON.parse(JSON.stringify(S.TPL_DEFAULTS[kind])))]);
    S.registerTemplates(scn); commit('layout', { noUndo: true }); renderPalette(); showTemplates(id);
  });
  const li = $('tplList'); if (li) li.onclick = e => { const x = e.target.closest('li[data-tpl]'); if (x) showTemplates(x.dataset.tpl); };
  if (!T) return;
  const tid = T.id, cur = () => (scn.templates || []).find(x => x.id === tid);
  $('hBody').querySelectorAll('[data-tk]').forEach(inp => inp.onchange = () => {
    const T = cur(); if (!T) return;
    const key = inp.dataset.tk; let v: any = convert(inp.value, inp.dataset.t);
    if (['w', 'd', 'h'].includes(key)) v = Math.max(0.1, Math.min(100, v)); if (key === 'positions' || key === 'capacity' || key === 'seats') v = Math.max(1, v | 0); if (key === 'share') v = Math.max(0, Math.min(1, v));
    pushUndo(); T[key] = v; if (key === 'flow') T.after = T.flow === 'arr' ? 'passport' : 'security';
    if (key === 'flow') for (const o of scn.stations) if (o.kind === 'tpl:' + T.id) { if (v === 'arr') o.flow = 'arr'; else delete o.flow; }
    applyTemplate(T); commit('layout', { noUndo: true }); renderPalette(); if (key === 'flow' || key === 'name') showTemplates(T.id);
  });
  $('tplModel').onclick = () => pickFile('.glb,.gltf,model/gltf-binary,model/gltf+json', (buf, name) => importModel(cur(), buf, name), 'buffer');
  if ($('tplNoModel')) $('tplNoModel').onclick = () => { const T = cur(); pushUndo(); const id = T.model; T.model = ''; if (!(scn.templates || []).some(x => x.model === id)) scn.assets = (scn.assets || []).filter(a => a.id !== id); commit('layout', { noUndo: true }); renderPalette(); showTemplates(T.id); };
  if ($('tplFitSize')) $('tplFitSize').onclick = () => { const T = cur(); const a = (scn.assets || []).find(x => x.id === T.model); if (!a) return; pushUndo(); T.w = a.bbox.w; T.d = a.bbox.d; T.h = a.bbox.h; applyTemplate(T); commit('layout', { noUndo: true }); showTemplates(T.id); };
  let armed = false; $('tplDel').onclick = () => {
    const T = cur(); if (!T) return;
    if (cnt(T) && !armed) { armed = true; $('tplDel').textContent = 'Click again to delete it and its units'; return; }
    pushUndo(); const k: any = 'tpl:' + T.id;
    scn.stations = scn.stations.filter(o => o.kind !== k); scn.venues = scn.venues.filter(o => o.kind !== k); scn.objects = scn.objects.filter(o => o.type !== k);
    scn.queues = scn.queues.filter(q => q.kind !== k); scn.templates = scn.templates.filter(x => x !== T);
    if (T.model && !scn.templates.some(x => x.model === T.model)) scn.assets = (scn.assets || []).filter(a => a.id !== T.model);
    tplOpen = null; sel = null; multi = []; commit('layout', { noUndo: true }); renderPalette(); showTemplates();
  };
}
// ---------------------------------------------------------------- problems found in a run, with a picture of each
const GRADE_COL = { 'over-design': '#2f6fb2', optimum: '#18794e', 'sub-optimum': '#d32f2f' };
const PROB_ICON = { wait: '⏱', spill: '⇶', toilet: 'WC', crowd: '▦', missed: '✈', unreach: '⊘' };
function problemPicture(pr, width) {
  if (!pr.snap) return '';
  try {
    const G = DRW.collect(scn, S, pr.snap.lv);
    return DRW.snapshotSVG(G, pr.snap.box, pr.snap.pts, { x: pr.x, z: pr.z, r: pr.r }, { width: width || 520, caption: S.fmtT(pr.snap.t).slice(0, -3) + ' · ' + ((scn.levels.find(l => l.id === pr.snap.lv) || {}).name || pr.snap.lv) });
  } catch (e) { return ''; }
}
function problemCard(pr, i, width) {
  return `<div class="pcard"><div class="ptxt"><b>${i + 1}. ${PROB_ICON[pr.type] || '!'}</b> ${esc(pr.text)}<div class="note">What to try: ${esc(pr.fix)}</div>${pr.id && pr.type !== 'missed' && pr.type !== 'crowd' ? `<button class="btn sm" data-goto="${esc(pr.type === 'toilet' ? 'venue' : 'queue')}:${esc(pr.id)}">Show on the plan</button>` : ''}</div>${problemPicture(pr, width)}</div>`;
}
function problemsSummaryHtml(R) {
  const L = R.problems || []; if (!L.length) return sim && sim.finished() ? '<p class="note" style="color:var(--good)"><b>No problems found:</b> no queue over its target for 3 minutes or more, no spill-over, no crowding, nobody missed a flight.</p>' : '';
  return `<h3>Problems found (${L.length})</h3>${L.slice(0, 3).map((p, i) => problemCard(p, i, 460)).join('')}${L.length > 3 ? `<button class="btn sm" id="allProbs">All ${L.length} problems with pictures</button>` : ''}`;
}
function showProblems(R) {
  const L = R.problems || [];
  showHtml(L.length ? `What went wrong: ${L.length} problem${L.length > 1 ? 's' : ''} found` : 'No problems found', (L.length ? `<p class="note" style="margin-top:0">Worst first. Each picture shows everyone near the spot at its worst minute (orange = in a queue). Times are when it started and ended.</p>${L.map((p, i) => problemCard(p, i, 640)).join('')}` : '<p>No queue went over its target for 3 minutes or more, nothing spilled over, no crowding, and nobody missed a flight.</p>')
    + `<div class="row"><button class="btn pri sm" id="pRep">Full HTML report</button><button class="btn sm" id="pCsv">Tables (CSV)</button></div>`);
  $('pRep').onclick = () => { $('hModal').classList.remove('on'); htmlReport(baseline); };
  $('pCsv').onclick = () => exportTablesCsv(R);
}
document.addEventListener('click', (e: any) => {
  const b = e.target.closest('[data-goto]'); if (b) { const [type, id] = b.dataset.goto.split(':'); $('hModal').classList.remove('on'); const o = findObj(type, id); if (o) { activeLv = lvOfO(o); syncLvSel(); setView('plan'); setSel({ type, id }); centreOn({ type, id }); renderLayout(); } return; }
  if (e.target.id === 'allProbs' && sim) showProblems(sim.results());
});
// ---------------------------------------------------------------- the KPIs professional tools report
// priority passengers against everyone else
function priorityHtml(R) {
  const P = R.priority; if (!P || !P.pax) return '';
  const vs = d => d >= 0.05 ? d.toFixed(1) + ' less' : d <= -0.05 ? (-d).toFixed(1) + ' more' : 'same';
  const rows = Object.entries<any>(P.stages).filter(([, v]) => v.pri.n && v.other.n).map(([k, v]) => {
    const d = v.other.mean - v.pri.mean;
    return `<tr><td>${esc(v.name)}</td><td class="n">${v.pri.mean.toFixed(1)}</td><td class="n">${v.pri.p95.toFixed(1)}</td><td class="n">${v.other.mean.toFixed(1)}</td><td class="n">${v.other.p95.toFixed(1)}</td><td class="n">${vs(d)}</td></tr>`;
  }).join('');
  const k = P.kerbToGate;
  return `<h3>Priority passengers</h3><p class="note">${P.pax} priority passengers (${Math.round(P.share * 100)} % of departing passengers, from each airline's priority share). ${P.units.length ? 'For them only: ' + P.units.map(u => '★ ' + esc(u.name)).join(', ') + '.' : 'Nothing is marked priority only, so they queue with everyone else (apart from boarding first).'}</p>
  <div class="scroll"><table><thead><tr><th>Waiting (min)</th><th class="n">Priority mean</th><th class="n">Priority 95%</th><th class="n">Others mean</th><th class="n">Others 95%</th><th class="n">Priority vs others</th></tr></thead><tbody>${rows}
  ${k.pri.n && k.other.n ? `<tr><td><b>Kerb to aircraft</b></td><td class="n">${k.pri.mean.toFixed(1)}</td><td class="n">${k.pri.p95.toFixed(1)}</td><td class="n">${k.other.mean.toFixed(1)}</td><td class="n">${k.other.p95.toFixed(1)}</td><td class="n">${vs(k.other.mean - k.pri.mean)}</td></tr>` : ''}</tbody></table></div>
  <p class="note">Kerb to aircraft includes the time people choose to spend airside, so it differs even without priority units. A priority-only unit also takes capacity from everyone else: compare the others' waits with a run without it.</p>`;
}
function proKpisHtml(R) {
  let h = '';
  if ((R.los || []).length) {
    const g = x => x ? `<span style="color:${GRADE_COL[x]};font-weight:700">${x}</span>` : '–';
    h += `<h3>IATA level of service</h3><div class="scroll"><table><thead><tr><th>Facility</th><th class="n">95% wait</th><th class="n">Optimum</th><th>Wait</th><th class="n">m²/person</th><th class="n">Optimum</th><th>Space</th><th>Overall</th></tr></thead><tbody>${R.los.map(l => `<tr><td>${esc(l.name)}${l.seatedShare != null ? ` <span class="note">${l.seatedShare}% seated</span>` : ''}</td><td class="n">${l.waitP95 != null ? l.waitP95.toFixed(1) : '–'}</td><td class="n">${l.waitBand ? l.waitBand.join('–') : ''}</td><td>${g(l.gradeWait)}</td><td class="n">${l.spacePerPax != null ? l.spacePerPax.toFixed(2) : '–'}</td><td class="n">${l.spaceBand ? l.spaceBand.join('–') : ''}</td><td>${g(l.gradeSpace)}</td><td>${g(l.grade)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Bands from the IATA Airport Development Reference Manual (10th edition): <b>optimum</b> = sized right; <b>sub-optimum</b> = waits too long or too little space; <b>over-design</b> = more than needed. Waits graded on the 95th percentile (the maximum is in the table above); space = queue area per person when the queue was at its fullest.</p>`;
  }
  if (R.walking && (R.walking.departures || R.walking.arrivals)) {
    const w = R.walking, row = (l, x) => x ? `<tr><td>${l}</td><td class="n">${x.meanM}</td><td class="n">${x.p95M}</td><td class="n">${x.maxM}</td><td class="n">${x.meanMin}</td></tr>` : '';
    h += `<h3>Walking</h3><div class="scroll"><table><thead><tr><th></th><th class="n">Mean m</th><th class="n">95% m</th><th class="n">Max m</th><th class="n">Mean min on foot</th></tr></thead><tbody>${row('Departures: entrance to aircraft', w.departures)}${row('Arrivals: aircraft to exit', w.arrivals)}</tbody></table></div>`;
  }
  if ((R.facility || []).length) {
    h += `<h3>Throughput and facility requirement</h3><div class="scroll"><table><thead><tr><th>Process</th><th class="n">s/person</th><th class="n">Peak hour</th><th class="n">Demand</th><th>Hours short of positions (open → needed)</th></tr></thead><tbody>${R.facility.map(f => { const sh = f.hours.filter(x => x.short); return `<tr><td>${esc((f.kind.startsWith('arr-') ? 'Arrivals: ' : '') + f.name)}</td><td class="n">${f.secPerPax}</td><td class="n">${f.peakHour || ''}</td><td class="n">${f.peakDemand}</td><td style="${sh.length ? 'color:var(--bad)' : ''}">${sh.length ? sh.map(x => `${x.hour.replace(/:00$/, 'h')} ${x.open} → ${x.need}`).join(' · ') : 'enough every hour'}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="note">Positions needed so that units are at most 85% busy with the demand of that hour (people joining the queue), at the measured time per person. Open = staffed position-hours in that hour.</p>`;
  }
  if ((R.byDay || []).length > 1) h += `<h3>By day</h3><div class="scroll"><table><thead><tr><th>Day</th><th class="n">Movements</th><th class="n">Departing</th><th class="n">Boarded</th><th class="n">Missed</th><th class="n">Arriving</th></tr></thead><tbody>${R.byDay.map(d => `<tr><td>Day ${d.day}</td><td class="n">${d.flights}</td><td class="n">${d.departing}</td><td class="n">${d.boarded}</td><td class="n" style="${d.missed ? 'color:var(--bad)' : ''}">${d.missed}</td><td class="n">${d.arriving}</td></tr>`).join('')}</tbody></table></div>`;
  return h;
}
// every results table as CSV, zipped (for Excel, Power BI …)
function exportTablesCsv(R) {
  const csv = (head, rows) => [head.join(','), ...rows.map(r => r.map(v => v == null ? '' : typeof v === 'number' ? String(v) : '"' + String(v).replace(/"/g, '""') + '"').join(','))].join('\r\n');
  const files = [];
  files.push({ name: 'waits-by-process.csv', data: csv(['process', 'pax', 'mean_min', 'p95_min', 'max_min', 'target_min'], Object.keys(R.stages).map(k => [k, R.stages[k].pax, R.stages[k].meanWait, R.stages[k].p95, R.stages[k].maxWait, R.stages[k].targetMin])) });
  files.push({ name: 'level-of-service.csv', data: csv(['facility', 'wait_p95_min', 'wait_max_min', 'grade_wait', 'space_m2_per_pax', 'grade_space', 'grade'], (R.los || []).map(l => [l.name, l.waitP95, l.waitMax, l.gradeWait, l.spacePerPax, l.gradeSpace, l.grade])) });
  files.push({ name: 'facility-requirement.csv', data: csv(['process', 'hour', 'demand', 'served', 'positions_open', 'positions_needed', 'capacity_per_h', 'short'], (R.facility || []).flatMap(f => f.hours.map(h => [f.kind, h.hour, h.demand, h.served, h.open, h.need, h.capacity, h.short ? 1 : 0]))) });
  files.push({ name: 'problems.csv', data: csv(['type', 'where', 'start', 'end', 'worst_at', 'value', 'unit', 'target', 'text'], (R.problems || []).map(p => [p.type, p.name, S.fmtT(p.t0), S.fmtT(p.t1), S.fmtT(p.peakT), p.value, p.unit, p.target, p.text])) });
  files.push({ name: 'flights.csv', data: csv(['flight', 'airline', 'std', 'pax', 'boarded', 'missed'], R.flights.map(f => [f.id, f.airline, f.std, f.pax, f.boarded, f.missed])) });
  files.push({ name: 'units.csv', data: csv(['unit', 'kind', 'mode', 'positions', 'open_h', 'utilisation_pct', 'parties', 'pax'], R.resources.map(r => [r.id, r.kind, r.mode, r.positions, r.openHours, r.utilization, r.parties, r.pax])) });
  files.push({ name: 'venues.csv', data: csv(['venue', 'kind', 'visitors', 'peak_inside', 'capacity', 'turned_away', 'queue_max_min', 'spend'], (R.venues || []).map(v => [v.name, v.kind, v.visitors, v.peakInside, v.capacity, v.turnedAway, v.queueMaxMin, v.spend])) });
  if ((R.byDay || []).length) files.push({ name: 'by-day.csv', data: csv(['day', 'movements', 'departing', 'boarded', 'missed', 'arriving'], R.byDay.map(d => [d.day, d.flights, d.departing, d.boarded, d.missed, d.arriving])) });
  if (R.walking) files.push({ name: 'walking.csv', data: csv(['flow', 'mean_m', 'p95_m', 'max_m', 'mean_min'], [['departures', ...(R.walking.departures ? [R.walking.departures.meanM, R.walking.departures.p95M, R.walking.departures.maxM, R.walking.departures.meanMin] : [])], ['arrivals', ...(R.walking.arrivals ? [R.walking.arrivals.meanM, R.walking.arrivals.p95M, R.walking.arrivals.maxM, R.walking.arrivals.meanMin] : [])]]) });
  if (R.modules && R.modules.finance) files.push({ name: 'cost-and-income.csv', data: csv(['group', 'item', 'basis', 'amount'], R.modules.finance.lines.map(l => [l.group, l.item, l.basis, Math.round(l.amount)])) });
  lastCsvZip = files;
  saveFile('results-' + slug(scn.name) + '.zip', DRW.zipFiles(files), 'application/zip');
}
let lastCsvZip = null;
// ---------------------------------------------------------------- repeated runs: how sure is each figure?
const T95 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05];
function ciOf(xs) { const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n; if (n < 2) return { mean: m, lo: m, hi: m, n }; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)), h = T95[Math.min(n - 2, T95.length - 1)] * sd / Math.sqrt(n); return { mean: m, lo: m - h, hi: m + h, sd, n, min: Math.min(...xs), max: Math.max(...xs) }; }
let lastReps = null;
function repeatRunsDialog() {
  showHtml('Repeat runs', `<p class="note" style="margin-top:0">Runs the same layout and schedule several times with different random passengers (seeds), in the background, and shows each figure as a mean with its 95% confidence range. Ten runs are usually enough to see whether a difference between two layouts is real.</p>
    <div class="grid2"><label class="fld">Runs<input id="repN" type="number" value="10" min="2" max="30"></label><label class="fld">Detail<select id="repD"><option value="groups">Groups only (about 3× faster)</option><option value="people">Every person</option></select></label></div>
    <div class="row"><button class="btn pri sm" id="repGo">Start</button></div><div class="prog" id="repProg" hidden><i></i></div><div id="repOut">${lastReps ? repsTable(lastReps) : ''}</div>`);
  $('repGo').onclick = async () => {
    const n = Math.max(2, Math.min(30, +$('repN').value || 10)), det = $('repD').value, base = (scn.params.seed | 0) || 1;
    $('repGo').disabled = true; $('repProg').hidden = false; const bar = $('repProg').firstElementChild; let done = 0;
    const one = seed => runFullDay({}, Object.assign(JSON.parse(JSON.stringify(scn)), { params: Object.assign({}, scn.params, { seed, detail: det }) })).then(r => { done++; bar.style.width = (100 * done / n) + '%'; return r; });
    try {
      const pool = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)), out = [], seeds = Array.from({ length: n }, (_, i) => base + i * 101);
      for (let i = 0; i < seeds.length; i += pool) out.push(...await Promise.all(seeds.slice(i, i + pool).map(one)));
      lastReps = repsSummary(out); $('repOut').innerHTML = repsTable(lastReps);
    } catch (e) { toast('Repeat runs failed: ' + e.message, 6000); }
    $('repGo').disabled = false; $('repProg').hidden = true;
  };
}
function repsSummary(list) {
  const rows = [['Missed their flight', r => r.missedFlight, ''], ['Kerb to aircraft, mean', r => r.journeyMin.mean, 'min'], ['Kerb to aircraft, 95%', r => r.journeyMin.p95, 'min'], ['Peak in the hall', r => r.peakInHall, 'people']];
  const kinds = [...new Set<any>(list.flatMap(r => Object.keys(r.stages)))].filter(k => list.every(r => r.stages[k]) && !k.startsWith('arr-') && k !== 'board');
  for (const k of kinds) rows.push([`${KIND_NAME[k] || k}: 95% wait`, r => r.stages[k].p95, 'min']);
  const losKinds = [...new Set<any>(list.flatMap(r => (r.los || []).map(l => l.name)))];
  return { n: list.length, rows: rows.map(([l, f, u]) => Object.assign({ label: l, unit: u }, ciOf(list.map(f)))), los: losKinds.map(name => { const gs = list.map(r => ((r.los || []).find(l => l.name === name) || {}).grade).filter(Boolean); const c = {}; gs.forEach(g => { c[g] = (c[g] || 0) + 1; }); return { name, counts: c, n: gs.length }; }) };
}
function repsTable(S2) {
  const f = v => v == null ? '–' : Math.abs(v) >= 100 ? Math.round(v) : (+v).toFixed(1);
  return `<h3>${S2.n} runs</h3><div class="scroll"><table><thead><tr><th>Figure</th><th class="n">Mean</th><th class="n">95% range of the mean</th><th class="n">Lowest–highest run</th></tr></thead><tbody>${S2.rows.map(r => `<tr><td>${esc(r.label)}</td><td class="n">${f(r.mean)} ${esc(r.unit)}</td><td class="n">${f(r.lo)}–${f(r.hi)}</td><td class="n">${f(r.min)}–${f(r.max)}</td></tr>`).join('')}</tbody></table></div>
  <h3>Level of service across runs</h3><div class="scroll"><table><thead><tr><th>Facility</th><th>Grades</th></tr></thead><tbody>${S2.los.map(l => `<tr><td>${esc(l.name)}</td><td>${Object.entries<any>(l.counts).map(([g, c]) => `<span style="color:${GRADE_COL[g]};font-weight:700">${g}</span> ${c}/${l.n}`).join(' · ')}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">The 95% range says where the true mean over many such days most likely lies; a narrow range means the figure is stable. Two layouts differ for real when their ranges don't overlap.</p>`;
}
function renderResults(force?) {
  const el = $('p-results'); if (el.hidden) return;
  if (!$('resBody')) {
    el.innerHTML = `<div class="row"><button class="btn pri sm" id="runDay">${(scn.params.days | 0) > 1 ? `Run all ${scn.params.days | 0} days now` : 'Run the whole day now'}</button><button class="btn sm" id="repRuns" title="The same layout on several simulated days with different random passengers: shows how sure each figure is">Repeat runs…</button><button class="btn sm" id="csvTabs">Tables (CSV)</button><button class="btn sm" id="htmlRep">HTML report</button><button class="btn sm" id="keepBase">Keep as baseline</button><button class="btn sm" id="cmpFile">Compare with a saved scenario…</button><button class="btn sm" id="expRep">Export run data (JSON)</button><button class="btn sm" id="copySum">Copy summary for Claude</button></div><p class="note" id="baseNote"></p>
    <div class="prog" id="runProg" hidden><i></i></div><p class="note" id="resNote"></p><div id="resBody"></div>`;
    $('runDay').onclick = runDayFast; $('expRep').onclick = exportReport; $('copySum').onclick = copySummary;
    $('repRuns').onclick = () => repeatRunsDialog(); $('csvTabs').onclick = () => { if (!sim) return toast('Run first'); exportTablesCsv(sim.results()); };
    $('htmlRep').onclick = () => htmlReport(baseline); $('keepBase').onclick = keepBaseline; $('cmpFile').onclick = () => pickFile('.json,application/json', (txt, name) => { const j = JSON.parse(txt); if (!j || !Array.isArray(j.counters)) throw new Error('not a scenario file'); delete j.appVersion; htmlReport({ scn: S.normalize(j), label: name }); }, 'text');
    showBaseNote();
  }
  if (!sim) return;
  const R = sim.results(); const P = scn.params;
  $('resNote').textContent = sim.finished() ? `Full day ${R.simStart}–${R.simEnd}.` : `Results so far, up to ${S.fmtT(sim.t).replace(/:\d\d$/, "")}. Play on, or run the whole day (about a minute with every person).`;
  const st = R.stages, kp = (l, v, s, cls?) => `<div class="kpi ${cls || ''}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const spill = R.queues.filter(q => q.kind !== 'board').reduce((s, q) => s + q.overflowPaxMinutes, 0);
  let worst = null; for (const k in st) { const o = st[k].p95 - st[k].targetMin; if (!worst || o > worst.o) worst = { k, o }; }
  const z = R.zones;
  let html = `<div class="kpis" style="margin-top:8px">
    ${kp('Passengers', R.passengers, `${R.boarded} boarded · ${R.stillInHall} still inside`)}
    ${kp('Missed their flight', R.missedFlight, `${R.rejectedAtGate} sent back at the gate for boarding early`, R.missedFlight > 0 ? 'bad' : 'good')}
    ${kp('Kerb to aircraft', R.journeyMin.mean + ' min', `95% within ${R.journeyMin.p95} min · ${R.airsideDwellMin.mean} min waiting airside`)}
    ${worst ? kp('Worst 95% wait', st[worst.k].p95.toFixed(1) + ' min', `${KIND_NAME[worst.k] || worst.k} · target ${st[worst.k].targetMin} min`, worst.o > 0 ? 'bad' : 'good') : ''}
    ${kp('Queue spill-over', Math.round(spill) + ' pax·min', 'outside full lanes, gates excluded', spill > 30 ? 'bad' : '')}
    ${z.length ? kp('Airside seats', z.map(x => x.peakPax + '/' + x.seats).join(' · '), 'peak people waiting / seats, per area', z.some(x => x.peakPax > x.seats) ? 'bad' : '') : ''}
    ${kp('Inside personal bubble', R.comfort.queueShareBelowBubble + '%', `of queue time, bubble ${P.bubble} m`, R.comfort.queueShareBelowBubble > 10 ? 'bad' : '')}
    ${R.operations ? kp('Breakdowns', R.operations.breakdowns.whileOpen + ' in use', `${R.operations.breakdowns.downMin} machine-min down · ${R.operations.breakdowns.passengersHelped} helped by staff${R.operations.breakdowns.sentToDesk ? ' · ' + R.operations.breakdowns.sentToDesk + ' sent to a desk' : ''}`, R.operations.breakdowns.whileOpen ? 'bad' : '') : ''}
    ${R.operations && R.operations.staffing.length ? kp('Lanes on demand', R.operations.staffing.map(x => x.laneHours + ' h').join(' · '), R.operations.staffing.map(x => `${x.id}: up to ${x.maxOpen} of ${x.units} open`).join(' · ')) : ''}
    ${kp('Well-wishers', R.wellWishers.total, `${R.goodbyes || 0} goodbyes before security · peak ${R.wellWishers.peakInHall} at once`)}
    ${(R.venues || []).length ? kp('Shop and food spend', '€' + R.venues.reduce((a, v) => a + v.spend, 0).toLocaleString(), R.venues.filter(v => v.kind === 'toilet').map(v => `${v.name}: queue up to ${v.queueMaxMin} min`).join(' · ') || 'per day') : ''}
  </div>
  ${problemsSummaryHtml(R)}
  <h3>People by area</h3>
  <div class="fig" id="aFig" style="height:170px"><svg></svg><div class="tip"></div></div><div class="legend" id="aLeg"></div>
  <h3>Waiting per queue <select id="qGrp" style="height:28px;border:1px solid var(--line);border-radius:6px;margin-left:6px;font-size:12.5px"><option value="landside">Check-in</option><option value="checks">APV, security, passport</option><option value="gates">Boarding gates</option></select></h3>
  <div class="fig" id="qFig"><svg></svg><div class="tip"></div></div><div class="legend" id="qLeg"></div>
  <h3>Waits by process (minutes)</h3>
  <div class="scroll"><table><thead><tr><th>Process</th><th class="n">Pax</th><th class="n">Mean</th><th class="n">95%</th><th class="n">Max</th><th class="n">Target</th><th class="n">Within</th></tr></thead><tbody>
  ${liveKinds().concat('bp').filter(k => st[k]).map(k => `<tr><td>${esc(KIND_NAME[k] || S.KIND_NAMES[k] || k)}</td><td class="n">${st[k].pax}</td><td class="n">${st[k].meanWait.toFixed(1)}</td><td class="n" style="${st[k].p95 > st[k].targetMin ? 'color:var(--bad);font-weight:700' : ''}">${st[k].p95.toFixed(1)}</td><td class="n">${st[k].maxWait.toFixed(1)}</td><td class="n">${st[k].targetMin}</td><td class="n">${st[k].withinTarget}%</td></tr>`).join('') || '<tr><td colspan="7" class="note">No one served yet.</td></tr>'}
  </tbody></table></div><p class="note">From joining a queue to walking up to a free unit. At gates this includes early queuers waiting for boarding to start.</p>
  ${proKpisHtml(R)}
  ${priorityHtml(R)}
  <h3>Boarding by flight</h3>
  <div class="scroll"><table><thead><tr><th>Flight</th><th>Dep.</th><th>Gate</th><th>Model</th><th class="n">Pax</th><th class="n">Boarded</th><th class="n">Missed</th><th class="n">Sent back</th><th class="n">Boarding</th><th class="n">Done before dep.</th></tr></thead><tbody>
  ${R.flights.map(f => `<tr><td>${esc(f.id)}${f.schengen ? '' : ' <span class="note">non-Sch.</span>'}</td><td>${esc(f.std)}</td><td>${esc(f.gate)}</td><td>${esc(f.model === 'free' ? 'free' : f.model === 'zones' ? 'back-front' : 'groups')}</td><td class="n">${f.pax}</td><td class="n">${f.boarded}</td><td class="n" style="${f.missed ? 'color:var(--bad);font-weight:700' : ''}">${f.missed}</td><td class="n">${f.rejectedAtGate}</td><td class="n">${f.firstScan ? f.firstScan + '–' + f.lastScan : '–'}</td><td class="n">${f.lastScanBeforeStdMin != null ? f.lastScanBeforeStdMin + ' min' : '–'}</td></tr>`).join('')}
  </tbody></table></div>
  ${arrivalsHtml(R, kp)}
  ${(R.personas || []).length ? `<h3>Passengers by kind</h3><div class="scroll"><table><thead><tr><th>Kind</th><th class="n">Pax</th><th class="n">Shop visits</th><th class="n">Food</th><th class="n">Toilets</th><th class="n">Lounge</th><th class="n">Spend / pax €</th></tr></thead><tbody>${R.personas.slice().sort((a, b) => b.pax - a.pax).map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.pax}</td><td class="n">${x.shop}</td><td class="n">${x.food}</td><td class="n">${x.toilet}</td><td class="n">${x.lounge}</td><td class="n">${x.spendPerPax.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${(R.venues || []).length ? `<h3>Shops, food, toilets, lounges</h3><div class="scroll"><table><thead><tr><th>Venue</th><th class="n">Visitors</th><th class="n">Peak inside</th><th class="n">Capacity</th><th class="n">Turned away</th><th class="n">Queue max</th><th class="n">Spend €</th></tr></thead><tbody>${R.venues.map(v => `<tr><td>${esc(v.name)}</td><td class="n">${v.visitors}</td><td class="n" style="${v.peakInside >= v.capacity ? 'color:var(--bad);font-weight:700' : ''}">${v.peakInside}</td><td class="n">${v.capacity}</td><td class="n">${v.turnedAway}</td><td class="n">${v.kind === 'toilet' ? (v.ladies ? `L ${v.ladies.queueMaxMin} / G ${v.gents.queueMaxMin} min` : v.queueMaxMin + ' min') : '–'}</td><td class="n">${v.spend ? v.spend.toLocaleString() : '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${(R.exitPaths || []).some(x => x.offered) ? `<h3>Exit paths</h3><div class="scroll"><table><thead><tr><th>Path</th><th class="n">Followed</th><th class="n">Left part-way</th><th class="n">Own way</th><th class="n">Kept to it</th></tr></thead><tbody>${R.exitPaths.filter(x => x.offered).map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.followed}</td><td class="n">${x.leftEarly}</td><td class="n">${x.shortcut}</td><td class="n">${x.followedPct}%</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${(R.connectors || []).length ? `<h3>Stairs, escalators, lifts</h3><div class="scroll"><table><thead><tr><th>Link</th><th class="n">Up</th><th class="n">Down</th><th class="n">Mean wait</th><th class="n">Max wait</th></tr></thead><tbody>${R.connectors.map(c => `<tr><td>${esc(c.name)}</td><td class="n">${c.ridersUp}</td><td class="n">${c.ridersDown}</td><td class="n">${c.meanWaitS} s</td><td class="n">${c.maxWaitS} s</td></tr>`).join('')}</tbody></table></div>` : ''}
  ${z.length ? `<h3>Waiting areas</h3><div class="scroll"><table><thead><tr><th>Area</th><th class="n">Seats</th><th class="n">Peak waiting</th><th class="n">Peak seated</th></tr></thead><tbody>${z.map(x => `<tr><td>${esc(x.name)}</td><td class="n">${x.seats}</td><td class="n" style="${x.peakPax > x.seats ? 'color:var(--bad);font-weight:700' : ''}">${x.peakPax}</td><td class="n">${x.peakSeated}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <h3>Queues</h3>
  <div class="scroll"><table><thead><tr><th>Queue</th><th class="n">Fits</th><th class="n">Peak</th><th class="n">Peak spill</th><th class="n">Spill min</th></tr></thead><tbody>
  ${R.queues.map(q => `<tr><td>${esc(q.name || q.id)}</td><td class="n">${q.capacityPax}</td><td class="n" style="${q.maxPax >= q.capacityPax ? 'color:var(--bad);font-weight:700' : ''}">${q.maxPax}</td><td class="n">${q.maxOverflowPax}</td><td class="n">${q.minutesOverflowing}</td></tr>`).join('')}
  </tbody></table></div>
  <h3>By airline</h3>
  <div class="scroll"><table><thead><tr><th>Airline</th><th class="n">Pax</th><th class="n">Mean queuing</th><th class="n">95% queuing</th><th class="n">Mean kerb to aircraft</th></tr></thead><tbody>
  ${Object.keys(R.airlines).map(k => `<tr><td>${esc((sim.airline[k] || {}).name || k)}</td><td class="n">${R.airlines[k].pax}</td><td class="n">${R.airlines[k].meanQueueWait}</td><td class="n">${R.airlines[k].p95QueueWait}</td><td class="n">${R.airlines[k].meanTimeInHall}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="opsres">${opsSection(R, scn, { h: 'h3', W: 440, t0: sim.t0, t1: sim.t1 })}</div>
  <h3>How busy each unit is (% of open time)</h3>
  ${R.resources.map(r => `<div style="display:grid;grid-template-columns:86px minmax(0,1fr) 92px;gap:8px;align-items:center;font-size:12.5px;margin:4px 0"><span>${esc(r.kind === 'counter' ? 'Counter ' + r.name : r.name)}</span><div class="bar"><i style="width:${Math.min(100, r.utilization)}%;background:${r.mode === 'closed' ? 'var(--line)' : r.utilization > 85 ? 'var(--bad)' : 'var(--ink)'}"></i></div><span style="text-align:right;font-variant-numeric:tabular-nums">${r.mode === 'closed' ? 'closed' : r.utilization + '% · ' + r.openHours + ' h'}</span></div>`).join('')}`;
  if (kernel) html += kernel.resultsSections(R, scn).map(sc => `<h3>${esc(sc.title)}</h3><div class="modsec" data-mod="${esc(sc.module)}">${sc.html}</div>`).join('');
  $('resBody').innerHTML = html;
  $('qGrp').value = qGroup; $('qGrp').onchange = e => { qGroup = e.target.value; drawQueueChart(); };
  drawAreaChart(); drawQueueChart();
}
function lineChart(fig, T, series, capFn?) {
  if (!fig) return; const svg = fig.querySelector('svg'), tip = fig.querySelector('.tip');
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight; if (W < 50 || H < 50) return; const pl = 34, pr = 8, pb = 18, pt = 8;
    const mx = Math.max(10, ...series.map(s => Math.max(0, ...s.data))), t0 = sim.t0, t1 = Math.max(sim.t1, sim.t);
    const X = t => pl + (W - pl - pr) * (t - t0) / (t1 - t0), Y = v => pt + (H - pt - pb) * (1 - v / mx);
    let s = ''; const mag = Math.pow(10, Math.floor(Math.log10(mx / 4))), step = Math.max(1, Math.ceil(mx / 4 / mag) * mag);
    for (let v = 0; v <= mx; v += step) s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="${pl - 4}" y="${Y(v) + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity=".6">${v}</text>`;
    for (let t = Math.ceil(t0 / 3600) * 3600; t <= t1; t += 3600 * (W < 420 ? 2 : 1)) s += `<text x="${X(t)}" y="${H - 4}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".6">${S.fmtT(t).replace(/:\d\d$/, "")}</text>`;
    series.forEach(d => { if (!d.data.length) return; let p = ''; d.data.forEach((v, j) => { p += (j ? 'L' : 'M') + X(T[j]).toFixed(1) + ',' + Y(v).toFixed(1); }); s += `<path d="${p}" fill="none" stroke="${d.color}" stroke-width="2" stroke-linejoin="round"/>`; });
    s += `<line class="xh" y1="${pt}" y2="${H - pb}" stroke="currentColor" opacity="0" />`;
    svg.innerHTML = s;
    svg.onmousemove = e => {
      if (!T.length) return; const r = svg.getBoundingClientRect(), x = e.clientX - r.left; const t = t0 + (x - pl) / (W - pl - pr) * (t1 - t0);
      let j = 0, bd = Infinity; T.forEach((tt, k) => { const d = Math.abs(tt - t); if (d < bd) { bd = d; j = k; } });
      const l = svg.querySelector('.xh'); l.setAttribute('x1', X(T[j])); l.setAttribute('x2', X(T[j])); l.setAttribute('opacity', '.4');
      tip.style.display = 'block'; tip.innerHTML = `<b>${S.fmtT(T[j]).replace(/:\d\d$/, "")}</b><br>` + series.map((d, i) => `<span style="display:inline-block;width:8px;height:8px;background:${d.color};border-radius:2px"></span> ${esc(d.name)}: ${d.data[j] || 0}${capFn ? ' / ' + capFn(i) : ''}`).join('<br>');
      tip.style.left = Math.min(r.width - 200, x + 10) + 'px'; tip.style.top = '6px';
    };
    svg.onmouseleave = () => { tip.style.display = 'none'; const l = svg.querySelector('.xh'); l && l.setAttribute('opacity', '0'); };
  };
  draw(); if (fig._ro) fig._ro.disconnect(); fig._ro = new ResizeObserver(draw); fig._ro.observe(svg);
}
function drawAreaChart() {
  const S2 = sim.samples, ser = [{ name: 'Landside', color: PAL[0], data: S2.landside }, { name: 'APV, security, passport', color: PAL[1], data: S2.checks }, { name: 'Airside', color: PAL[2], data: S2.airside }, { name: 'Arriving', color: AREA_COL.arrivals, data: S2.arrivals || [] }, { name: 'Well-wishers', color: '#8a939d', data: S2.esc }];
  lineChart($('aFig'), S2.t, ser); $('aLeg').innerHTML = ser.map(d => `<span><i style="background:${d.color}"></i>${esc(d.name)}</span>`).join('');
}
function drawQueueChart() {
  const kinds = QGROUPS[qGroup]; const qs = scn.queues.filter(q => kinds.includes(q.kind)).slice(0, 8);
  const ser = qs.map((q, i) => { const s2 = sim.samples.queues[q.id]; return { name: q.name || q.id, color: PAL[i], data: s2 ? s2.pax.map((v, j) => v + s2.over[j]) : [] }; });
  const caps = qs.map(q => q.capOverride || (ana.caps[q.id] || {}).pax || 0);
  lineChart($('qFig'), sim.samples.t, ser, i => caps[i]);
  $('qLeg').innerHTML = ser.map(d => `<span><i style="background:${d.color}"></i>${esc(d.name)}</span>`).join('') + (scn.queues.filter(q => kinds.includes(q.kind)).length > 8 ? '<span>first 8 queues shown</span>' : '');
}
// keeps going when the window is in the background (animation frames and timers are paused or slowed there)
const tickCh = new MessageChannel(); let tickFn = null; tickCh.port1.onmessage = () => { const f = tickFn; tickFn = null; if (f) f(); };
function nextTick(f) { tickFn = f; tickCh.port2.postMessage(0); }
function runDayFast() {
  if (!sim) return; playing = false; updatePlayBtn();
  const pr = $('runProg'); pr.hidden = false; const bar = pr.firstElementChild;
  const tick = () => {
    const tEnd = sim.t1 + 3 * 3600; sim.runUntil(Math.min(tEnd, sim.t + 3600), 150);
    bar.style.width = Math.min(100, (sim.t - sim.t0) / (sim.t1 - sim.t0) * 100) + '%'; hud();
    if (!sim.finished() && sim.t < tEnd) nextTick(tick); else { pr.hidden = true; updateHeat(); renderResults(true); toast((scn.params.days | 0) > 1 ? 'All days simulated' : 'Whole day simulated'); if (sim.finished()) { const R = sim.results(); if (kernel) kernel.enrichResults(R, scn); keepRun(R); showProblems(R); } }
  };
  tick();
}

// ---------------------------------------------------------------- optimizer
const opt = { knobs: null, weights: { staff: 10, wait: 30, spill: 0.5, comfort: 5, late: 20 }, results: [], running: false };
function defaultKnobs() {
  return scn.queues.map(q => ({ qid: q.id, openOn: q.kind === 'manual', openMin: 1, openMax: q.targets.length, lanesOn: false, custom: S.isCustomQ(q), lanes: [Math.max(1, q.lanes - 1), q.lanes, q.lanes + 1].join(', ') }));
}
function renderOpt() {
  if (!opt.knobs || opt.knobs.length !== scn.queues.length || opt.knobs.some((k, i) => k.qid !== scn.queues[i].id)) opt.knobs = defaultKnobs();
  const W = opt.weights, el = $('p-opt');
  el.innerHTML = `<p class="note" style="margin-top:0">Runs the whole day for every combination you tick, on all processor cores, and ranks them. Same seed for every run, so differences come from the layout and staffing only.</p>
  <h3>What to vary</h3>
  ${scn.queues.map((q, i) => { const k = opt.knobs[i]; return `<div class="card" style="padding:10px">
    <b>${esc(q.name || q.id)}</b> <span class="note">· ${q.targets.length} ${q.kind === 'kiosk' ? 'kiosks' : 'counters'}</span>
    <label class="row" style="margin-top:6px;font-size:13px"><input type="checkbox" data-o="${i}.openOn" ${k.openOn ? 'checked' : ''}> Open units from <input type="number" data-o="${i}.openMin" value="${k.openMin}" style="width:52px;height:28px"> to <input type="number" data-o="${i}.openMax" value="${k.openMax}" style="width:52px;height:28px"></label>
    ${S.isCustomQ(q) ? '<p class="note" style="margin:6px 0 0">Drawn queue: lane count is set by its shape.</p>' : `<label class="row" style="margin-top:6px;font-size:13px"><input type="checkbox" data-o="${i}.lanesOn" ${k.lanesOn ? 'checked' : ''}> Lanes: <input data-o="${i}.lanes" value="${esc(k.lanes)}" style="width:110px;height:28px"></label>`}</div>`; }).join('')}
  <h3>Scoring (lower is better)</h3>
  <div class="grid2">
    <label class="fld">Cost per staffed counter-hour<input type="number" data-w="staff" value="${W.staff}"></label>
    <label class="fld">Penalty per min the 95% wait is over target<input type="number" data-w="wait" value="${W.wait}"></label>
    <label class="fld">Penalty per spill-over pax·min<input type="number" step="0.1" data-w="spill" value="${W.spill}"></label>
    <label class="fld">Penalty per % inside bubble<input type="number" data-w="comfort" value="${W.comfort}"></label>
    <label class="fld">Penalty per passenger late or missing the flight<input type="number" data-w="late" value="${W.late}"></label>
  </div>
  <div class="row" style="margin-top:10px"><button class="btn pri sm" id="optRun">Run optimization</button><span class="note" id="optCount"></span></div>
  <div class="prog" id="optProg" hidden><i></i></div>
  <div id="optRes"></div>`;
  $('optCount').textContent = variants().length + ' variants';
  $('optRun').onclick = runOpt;
  renderOptResults();
}
$('p-opt').addEventListener('change', (ev: any) => {
  const t = ev.target;
  if (t.dataset.o) { const [i, k] = t.dataset.o.split('.'); opt.knobs[+i][k] = t.type === 'checkbox' ? t.checked : (k === 'lanes' ? t.value : +t.value); $('optCount').textContent = variants().length + ' variants'; }
  if (t.dataset.w) { opt.weights[t.dataset.w] = +t.value || 0; opt.results.forEach(r => r.score = score(r.res)); renderOptResults(); }
});
function variants() {
  let combos = [{ desc: [], ops: [] }];
  opt.knobs.forEach((k, i) => {
    const q = scn.queues[i]; if (!q) return;
    if (k.openOn && q.targets.length) {
      const lo = Math.max(0, Math.min(k.openMin, k.openMax)), hi = Math.min(q.targets.length, Math.max(k.openMin, k.openMax)), nx = [];
      for (const c of combos) for (let v = lo; v <= hi; v++) nx.push({ desc: c.desc.concat(`${q.name || q.id}: ${v} open`), ops: c.ops.concat({ t: 'open', qid: q.id, v }) });
      combos = nx;
    }
    if (k.lanesOn && !S.isCustomQ(scn.queues.find(q => q.id === k.qid) || {})) {
      const vals = String(k.lanes).split(/[ ,;]+/).map(Number).filter(v => v >= 1 && v <= 30); const nx = [];
      for (const c of combos) for (const v of vals) nx.push({ desc: c.desc.concat(`${q.name || q.id}: ${v} lanes`), ops: c.ops.concat({ t: 'lanes', qid: q.id, v }) });
      if (vals.length) combos = nx;
    }
  });
  return combos.slice(0, 600);
}
function applyOps(base, ops) {
  const s = clone(base); s.params.dt = Math.max(s.params.dt || 0.25, 0.5); // coarser step for sweeps
  for (const op of ops) {
    const q: any = s.queues.find(x => x.id === op.qid); if (!q) continue;
    if (op.t === 'open') {
      const g = S.queueGeometry(q); const units = q.targets.map(id => s.counters.find(c => c.id === id) || s.kiosks.find(k => k.id === id) || s.stations.find(k => k.id === id)).filter(Boolean);
      units.sort((a, b) => Math.hypot(a.x - g.exit[0], a.z - g.exit[1]) - Math.hypot(b.x - g.exit[0], b.z - g.exit[1]));
      units.forEach((u, i) => { if (u.mode === undefined) u.active = i < op.v; else if (i >= op.v) u.mode = 'closed'; else if (u.mode === 'closed') u.mode = q.kind; });
    } else if (op.t === 'lanes' && !S.isCustomQ(q)) {
      const dz = (op.v - q.lanes) * q.w / 2; const p = S.tf(q, 0, dz); q.lanes = op.v; q.x = +p[0].toFixed(2); q.z = +p[1].toFixed(2);
    }
  }
  return s;
}
function score(R) {
  const W = opt.weights, P = scn.params; let over = 0;
  for (const k in R.stages) if (k !== 'board') over += Math.max(0, R.stages[k].p95 - (P.targets[k] || 15));
  const spill = R.queues.filter(q => q.kind !== 'board').reduce((s, q) => s + q.overflowPaxMinutes, 0);
  return W.staff * R.staffedCounterHours + W.wait * over + W.spill * spill + W.comfort * R.comfort.queueShareBelowBubble + W.late * (R.lateAfterCutoff + (R.missedFlight || 0));
}
function runOpt() {
  if (opt.running) return; const vs = variants(); if (!vs.length) return;
  opt.running = true; opt.results = []; const base = clone(scn); const pr = $('optProg'); pr.hidden = false; const bar = pr.firstElementChild; $('optRun').disabled = true;
  let next = 0, doneN = 0; const t0 = performance.now();
  const finish = () => { opt.running = false; pr.hidden = true; const b = $('optRun'); if (b) b.disabled = false; renderOptResults(); toast(`${vs.length} variants in ${Math.round((performance.now() - t0) / 1000)} s`); };
  const record = (i, res) => { opt.results.push({ i, desc: vs[i].desc, ops: vs[i].ops, res, score: score(res) }); doneN++; bar.style.width = (doneN / vs.length * 100) + '%'; if (doneN % 4 === 0) renderOptResults(); if (doneN === vs.length) finish(); };
  let workers = [];
  try { const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)); for (let i = 0; i < n; i++) workers.push(new Worker('worker.js')); } catch (e) { workers = []; }
  if (workers.length) {
    let failed = false;
    const feed = w => { if (next >= vs.length) { w.terminate(); return; } const i = next++; w.postMessage({ id: i, scenario: applyOps(base, vs[i].ops) }); };
    workers.forEach(w => { w.onmessage = e => { if (e.data.ok) record(e.data.id, e.data.results); else { doneN++; } feed(w); }; w.onerror = () => { if (!failed) { failed = true; workers.forEach(x => x.terminate()); next = 0; doneN = 0; opt.results = []; mainThread(); } }; feed(w); });
  } else mainThread();
  function mainThread() { const step = () => { if (next >= vs.length) return; const i = next++; const s = S.create(applyOps(base, vs[i].ops), { batch: true }); s.runToEnd(); record(i, s.results()); setTimeout(step, 0); }; step(); }
}
function renderOptResults() {
  const el = $('optRes'); if (!el) return; if (!opt.results.length) { el.innerHTML = ''; return; }
  const P = scn.params; const rs = opt.results.slice().sort((a, b) => a.score - b.score).slice(0, 20);
  el.innerHTML = `<h3>Best variants (${opt.results.length} run)</h3><div class="scroll"><table><thead><tr><th>#</th><th>Changes</th><th class="n">Staff h</th><th class="n">Worst 95% wait</th><th class="n">Spill pax·min</th><th class="n">Bubble %</th><th class="n">Late</th><th class="n">Score</th><th></th></tr></thead><tbody>
  ${rs.map((r, n) => { const R = r.res; let worst = 0, wk = ''; for (const k in R.stages) { const o = R.stages[k].p95 - (P.targets[k] || 15); if (k && (wk === '' || o > worst)) { worst = o; wk = k; } } const w = R.stages[wk];
    return `<tr><td class="n">${n + 1}</td><td style="min-width:150px;font-size:12px">${r.desc.map(esc).join('<br>') || 'Current layout'}</td><td class="n">${R.staffedCounterHours}</td><td class="n" style="${worst > 0 ? 'color:var(--bad)' : ''}">${w ? w.p95.toFixed(1) + ' min' : '–'}<br><span class="note">${esc(KIND_NAME[wk] || '')}</span></td><td class="n">${Math.round(R.queues.filter(q => q.kind !== 'board').reduce((s, q) => s + q.overflowPaxMinutes, 0))}</td><td class="n">${R.comfort.queueShareBelowBubble}</td><td class="n">${R.lateAfterCutoff}</td><td class="n"><b>${Math.round(r.score)}</b></td><td><button class="btn sm" data-apply="${r.i}">Apply</button></td></tr>`; }).join('')}
  </tbody></table></div>`;
}
$('p-opt').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('button[data-apply]'); if (!b) return;
  const r = opt.results.find(x => x.i === +b.dataset.apply); if (!r) return; pushUndo();
  scn = S.normalize(applyOps(scn, r.ops)); commit('layout', { noUndo: true }); toast('Variant applied to the layout · Ctrl+Z to undo');
});

// ---------------------------------------------------------------- files
let downloads = null;
(async () => { try { if ((window as any).claude && (window as any).claude.use) downloads = await (window as any).claude.use('downloads'); } catch (e) { downloads = null; } })();
async function offerFile(filename, text, title?) {
  if (downloads) { try { await downloads.save({ filename, data: text }); toast('Saved ' + filename); return; } catch (e) { if (e && e.code === 'declined') return; } }
  $('mTitle').textContent = title || filename; $('mNote').textContent = 'Copy this and save it as ' + filename + '. It loads back through the File menu.';
  $('mText').value = text; $('mSave').hidden = true; $('modal').classList.add('on');
}
$('mClose').onclick = () => $('modal').classList.remove('on');
$('mCopy').onclick = async () => { try { await navigator.clipboard.writeText($('mText').value); toast('Copied'); } catch (e) { $('mText').select(); toast('Select all and copy with Ctrl+C'); } };
function pickFile(accept, cb, as) {
  const inp = $('fileIn'); inp.value = ''; inp.accept = accept;
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { try { cb(rd.result, f.name); } catch (e) { toast('Could not read ' + f.name + ': ' + e.message, 5000); } }; if (as === 'url') rd.readAsDataURL(f); else if (as === 'buffer') rd.readAsArrayBuffer(f); else rd.readAsText(f); };
  inp.click();
}
const menu = $('fileMenu');
$('bFile').onclick = e => { e.stopPropagation(); $('editMenu').classList.remove('open'); menu.classList.toggle('open'); };
document.addEventListener('click', () => menu.classList.remove('open'));
menu.querySelector('div').addEventListener('click', (e: any) => {
  const a = e.target.dataset.act; if (!a) return; menu.classList.remove('open');
  if (a === 'new') { pushUndo(); scn = S.defaultScenario(); sel = null; multi = []; commit('layout', { noUndo: true }); fitPlan(); renderPax(); toast('Mock layout loaded · Ctrl+Z to undo'); }
  if (a === 'openScn') pickFile('.json,application/json', txt => { const j = JSON.parse(txt); if (!j.counters && j.scenario) { loadScenario(j.scenario); } else loadScenario(j); }, 'text');
  if (a === 'saveScn') offerFile(slug(scn.name) + '.json', JSON.stringify(Object.assign({}, scn, { appVersion: APP_VERSION }), null, 2), 'Scenario');
  if (a === 'impQ') pickFile('.json,application/json', importQueues, 'text');
  if (a === 'expQ') offerFile('queue-definitions.json', JSON.stringify({ schema: 'checkin-sim-queues/1', hall: scn.hall, queues: scn.queues }, null, 2), 'Queue definitions');
  if (a === 'impCsv') pickFile('.csv,text/csv', importCsv, 'text');
  if (a === 'expCsv') exportCsv();
  if (a === 'report') exportReport();
  if (a === 'impUnd') pickFile('.json,application/json', importUnderlay, 'text');
  if (a === 'drawing') openDrawing();
  if (a === 'impPar') pickFile('.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (buf, name) => importParams(buf, name).catch(e => toast('Could not read ' + name + ': ' + e.message, 6000)), 'buffer');
  if (a === 'html') { if (mode !== 'sim') setMode('sim'); showTab('results'); htmlReport(baseline); }
  if (a === 'summary') copySummary();
});
const slug = s => String(s || 'scenario').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario';
function loadScenario(j) { if (!j || !Array.isArray(j.counters)) throw new Error('not a scenario file'); pushUndo(); const from = j.appVersion; delete j.appVersion; scn = S.normalize(j); if (from && from !== APP_VERSION) setTimeout(() => toast('Scenario saved with v' + from + ', opened in v' + APP_VERSION, 4000), 2700); sel = null; commit('layout', { noUndo: true }); fitPlan(); renderPax(); toast('Scenario loaded: ' + (scn.name || '')); }
function importQueues(txt) {
  const j = JSON.parse(txt); const qs = Array.isArray(j) ? j : j.queues; if (!Array.isArray(qs)) throw new Error('no "queues" list in file');
  pushUndo();
  const ok = qs.filter(q => q && typeof q.x === 'number' && typeof q.L === 'number').map(q => Object.assign({ kind: 'manual', rot: 0, lanes: 4, w: 1.2, flip: false, airlines: ['*'], targets: [], capOverride: 0 }, q));
  ok.forEach(q => { if (!q.id || scn.queues.some(x => x.id === q.id) && !ok.includes(q)) q.id = newId('Q', scn.queues); q.targets = (q.targets || []).filter(t => findObj('counter', t) || findObj('kiosk', t)); });
  scn.queues = ok; sel = null; commit('layout', { noUndo: true }); toast(`${ok.length} queues imported (replacing the old ones) · Ctrl+Z to undo`, 4000);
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
    else { const gn = c(r, 'gate'), gt = scn.stations.find(x => x.kind === 'gate' && (x.id === gn || x.name === gn || x.name === 'Gate ' + gn)); dep.push(Object.assign(f, { std: time, to: ap, gate: gt ? gt.id : '', over: {} })); }
  }
  // the same flight number twice on one day (e.g. two rotations): keep both, make ids unique
  const seen = {}; for (const f of dep.concat(arr)) { if (seen[f.id]) f.id = f.id + '/' + (++seen[f.id]); else seen[f.id] = 1; }
  return { dep, arr, skipped };
}
function importCsv(txt) {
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
      <table style="margin-top:10px"><thead><tr><th>Flight</th><th>Airline</th><th>Time</th><th>Aircraft</th><th class="n">Pax</th><th>Gate</th><th>Sch.</th></tr></thead><tbody>${r.dep.slice(0, 6).map(f => `<tr><td>${esc(f.id)}</td><td>${esc(f.airline)}</td><td>${f.std}</td><td>${esc(f.acType || '')}</td><td class="n">${f.pax === '' ? '<span class="note">' + (S.flightPax(scn, f) || '?') + '</span>' : f.pax}</td><td>${esc(f.gate || '')}</td><td>${f.schengen ? 'Y' : 'N'}</td></tr>`).join('')}</tbody></table>`;
    $('mapCount').textContent = `${r.dep.length} departures, ${r.arr.length} arrivals${r.skipped.date ? ` · ${r.skipped.date} rows on other days left out` : ''}${r.skipped.bad ? ` · ${r.skipped.bad} rows without a time or airline skipped` : ''}`;
    $('mapNote').textContent = 'Check which column holds what. Grey pax = worked out from seats × load factor. Destinations given as 4-letter ICAO codes set Schengen automatically. The mapping is remembered for files with the same columns.';
  };
  $('mapBody').onchange = e => { const t = e.target; if (t.dataset.map) map[t.dataset.map] = +t.value; if (t.id === 'mapDate') opt.date = t.value; if (t.id === 'mapSch') opt.schDefault = t.value === 'true'; if (t.id === 'mapDir') opt.allArr = t.value === 'a'; render(); };
  $('mapClose').onclick = () => $('mapModal').classList.remove('on');
  $('mapOk').onclick = () => {
    const r = csvRows(body, map, opt); if (!r.dep.length && !r.arr.length) return toast('Nothing to import with these columns');
    saved[sig] = map; try { localStorage.setItem('checkin-sim-csvmap', JSON.stringify(saved)); } catch (e) { }
    pushUndo();
    for (const f of r.dep.concat(r.arr)) if (!scn.airlines.some(a => a.code === f.airline)) scn.airlines.push(Object.assign({}, S.AIRLINE_DEFAULTS, { code: f.airline, name: 'Airline ' + f.airline, color: PAL[scn.airlines.length % PAL.length] }));
    if (r.dep.length) scn.flights = r.dep; if (r.arr.length) scn.arrivals = r.arr;
    $('mapModal').classList.remove('on'); commit('data', { noUndo: true }); renderFlights(true);
    toast(`${r.dep.length} departures and ${r.arr.length} arrivals imported${opt.date ? ' for ' + opt.date : ''} · Ctrl+Z to undo`, 4500);
  };
  render(); $('mapModal').classList.add('on');
}
function exportCsv() {
  const g = id => (findObj('station', id) || {}).name || '', q = v => /[,"]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v;
  const rows = scn.flights.map(f => ['D', f.id, f.airline, f.std, f.pax === '' || f.pax == null ? '' : f.pax, f.seats || '', f.acType || '', g(f.gate), f.schengen !== false ? 'Y' : 'N', f.to || ''].map(q).join(','))
    .concat(scn.arrivals.map(f => ['A', f.id, f.airline, f.sta, f.pax, f.seats || '', f.acType || '', '', f.schengen !== false ? 'Y' : 'N', f.from || ''].map(q).join(',')));
  offerFile('flight-schedule.csv', 'type,flight,airline,time,pax,seats,ac_type,gate,schengen,from_to\n' + rows.join('\n') + '\n', 'Flight schedule');
}
// whole-day run off the main thread (falls back to the page if workers are blocked)
function runFullDay(opts, other?) {
  const scnRun = other || scn;
  return new Promise((resolve, reject) => {
    let w; try { w = new Worker('worker.js'); } catch (e) { w = null; }
    const local = () => { try { const s = S.create(scnRun, { batch: true }); s.runToEnd(); resolve(s.results(opts)); } catch (e) { reject(e); } };
    if (!w) return setTimeout(local, 30);
    w.onmessage = e => { w.terminate(); e.data.ok ? resolve(e.data.results) : reject(new Error(e.data.error)); };
    w.onerror = () => { w.terminate(); local(); };
    w.postMessage({ id: 0, scenario: stripAssets(scnRun), opts });
  });
}
async function buildReport() {
  const R = await runFullDay({ series: true, grids: true });
  const caps = {}; for (const k in ana.caps) caps[k] = ana.caps[k];
  return { schema: 'checkin-sim-report/2', app: 'terminal-flow-simulator ' + APP_VERSION + ' (engine ' + S.VERSION + ')', generated: new Date().toLocaleString(), scenario: scn, analysis: { warnings: ana.warnings, capacities: caps }, results: R, summaryMarkdown: summaryMd(R) };
}
function arrivalsHtml(R, kp) {
  const A = R.arrivals; if (!A || !A.passengers) return '';
  const st = R.stages, ak = Object.keys(st).filter(k => k.startsWith('arr-'));
  return `<h3>Arrivals</h3><div class="kpis">
    ${kp('Arriving passengers', A.passengers, `${A.exited} out · ${A.stillInside} still inside`)}
    ${kp('Door to exit', A.doorToExitMin.mean + ' min', `95% within ${A.doorToExitMin.p95} min`)}
    ${kp('Waiting at the belt', A.waitForBagsMin.mean + ' min', `95% within ${A.waitForBagsMin.p95} min, for those with bags`, A.waitForBagsMin.p95 > 15 ? 'bad' : '')}
    ${kp('Customs checks', A.customsChecked, 'passengers stopped')}
    ${A.welcomers ? kp('Welcomers', A.welcomers.total, `peak ${A.welcomers.peakWaiting} waiting · mean wait ${A.welcomers.meanWaitMin} min`) : ''}</div>
  <div class="scroll"><table><thead><tr><th>Check</th><th class="n">Pax</th><th class="n">Mean</th><th class="n">95%</th><th class="n">Max</th></tr></thead><tbody>${ak.map(k => `<tr><td>${esc(KIND_NAME[k.slice(4)] || k.slice(4))}</td><td class="n">${st[k].pax}</td><td class="n">${st[k].meanWait.toFixed(1)}</td><td class="n" style="${st[k].p95 > st[k].targetMin ? 'color:var(--bad);font-weight:700' : ''}">${st[k].p95.toFixed(1)}</td><td class="n">${st[k].maxWait.toFixed(1)}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">Minutes waiting. For baggage claim: from reaching the belt until the last bag of the party is on it.</p>
  <div class="scroll"><table><thead><tr><th>Flight</th><th>Arr.</th><th>Door</th><th>Belt</th><th class="n">Pax</th><th class="n">Bags</th><th class="n">First / last bag</th><th class="n">First / last out</th><th class="n">Door→exit</th><th class="n">Belt wait</th></tr></thead><tbody>
  ${A.flights.map(f => `<tr><td>${esc(f.id)}${f.schengen ? '' : ' <span class="note">non-Sch.</span>'}</td><td>${esc(f.sta)}</td><td>${esc(f.door)}</td><td>${esc(f.carousel)}</td><td class="n">${f.pax}</td><td class="n">${f.bags}</td><td class="n">${f.firstBag}–${f.lastBag}</td><td class="n">${f.firstOut}–${f.lastOut}</td><td class="n">${f.meanDoorToExitMin}</td><td class="n">${f.meanWaitForBagsMin}</td></tr>`).join('')}</tbody></table></div>
  <div class="scroll"><table><thead><tr><th>Belt</th><th class="n">Flights</th><th class="n">Bags</th><th class="n">Most at once</th><th class="n">Peak people</th><th class="n">Mean wait</th><th class="n">95% wait</th></tr></thead><tbody>
  ${A.carousels.map(c => `<tr><td>${esc(c.name)}</td><td class="n">${c.flights}</td><td class="n">${c.bags}</td><td class="n">${c.mostFlightsAtOnce}</td><td class="n">${c.peakPeople}</td><td class="n">${c.meanWaitForBagsMin}</td><td class="n">${c.p95WaitForBagsMin}</td></tr>`).join('')}</tbody></table></div>`;
}
function summaryMd(R) {
  const P = scn.params, L = [];
  L.push(`# Terminal flow simulation: ${scn.name}`, '', `Report schema checkin-sim-report/2. Floors: ${scn.levels.map(l => (l.name || l.id) + ' at ' + l.elev + ' m').join(', ')}. Building ${scn.hall.w} × ${scn.hall.d} m. Day ${R.simStart}–${R.simEnd}, ${scn.flights.length} departures (${scn.flights.filter(f => f.schengen === false).length} non-Schengen), ${R.passengers} passengers, seed ${P.seed}.`, '');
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
      `- Settings: doors open ${P.arrDoorOpen} min after arrival, deboarding ${P.deboardRate} pax/min, first bag ${P.bagFirst} min, unloading ${P.unloadRate} bags/min, ${Math.round(P.arrBagShare * 100)}% with checked bags (${P.arrBagsPerPax} each), customs ${r1(P.customsSch * 100)}% Schengen / ${r1(P.customsNonSch * 100)}% non-Schengen`,
      '| Flight | Arr. | Schengen | Door | Belt | Pax | Bags | First–last bag | First–last out | Door→exit mean (min) | Belt wait mean (min) |', '|---|---|---|---|---|---:|---:|---|---|---:|---:|');
    A.flights.forEach(f => L.push(`| ${f.id} | ${f.sta} | ${f.schengen ? 'yes' : 'no'} | ${f.door} | ${f.carousel} | ${f.pax} | ${f.bags} | ${f.firstBag}–${f.lastBag} | ${f.firstOut}–${f.lastOut} | ${f.meanDoorToExitMin} | ${f.meanWaitForBagsMin} |`));
    L.push('', '| Belt | Flights | Bags | Most flights at once | Peak people | Mean wait | 95% wait |', '|---|---:|---:|---:|---:|---:|---:|');
    A.carousels.forEach(c => L.push(`| ${c.name} | ${c.flights} | ${c.bags} | ${c.mostFlightsAtOnce} | ${c.peakPeople} | ${c.meanWaitForBagsMin} | ${c.p95WaitForBagsMin} |`));
    if (A.welcomers) L.push('', `- Welcomers: ${A.welcomers.total} came to meet ${A.welcomers.metPassengers} passengers; peak ${A.welcomers.peakWaiting} waiting at once; waited mean ${A.welcomers.meanWaitMin} min, 95% ${A.welcomers.p95WaitMin} min`);
  }
  if ((R.personas || []).length) { L.push('', '## Passengers by kind', '| Kind | Pax | Shop visits | Food | Toilets | Lounge | Spend per pax € |', '|---|---:|---:|---:|---:|---:|---:|'); R.personas.forEach(x => L.push(`| ${x.name} | ${x.pax} | ${x.shop} | ${x.food} | ${x.toilet} | ${x.lounge} | ${x.spendPerPax} |`)); }
  L.push('', '## Queues', '| Queue | Feeds | Lanes × length × width | Fits (pax) | Peak (pax) | Peak spill-over | Spill-over pax·min |', '|---|---|---|---:|---:|---:|---:|');
  for (const q of R.queues) { const o = scn.queues.find(x => x.id === q.id) || {}; L.push(`| ${q.name || q.id} | ${q.kind}: ${(o.targets || []).join(', ')} | ${q.lanes} × ${q.laneLength} m × ${q.laneWidth} m | ${q.capacityPax} | ${q.maxPax} | ${q.maxOverflowPax} | ${q.overflowPaxMinutes} |`); }
  L.push('', '## Units', '| Unit | Mode | Airlines | Open h | Busy % | Parties |', '|---|---|---|---:|---:|---:|');
  for (const r of R.resources) { const o = scn.counters.find(c => c.id === r.id) || scn.kiosks.find(k => k.id === r.id) || {}; L.push(`| ${r.kind === 'counter' ? 'Counter ' : ''}${r.name} | ${r.mode} | ${(o.airlines || ['*']).join('+')} | ${r.openHours} | ${r.utilization} | ${r.parties} |`); }
  L.push('', '## Airlines', '| Airline | Boarding | Groups | Early at gate | Ignore call % | EU % | SBD | SBD % | E-tag % | Hand luggage only % | Pax | 95% queue wait |', '|---|---|---:|---|---:|---:|---|---:|---:|---:|---:|---:|');
  for (const a of scn.airlines) { const r = R.airlines[a.code] || {}; L.push(`| ${a.name} (${a.code}) | ${a.boardModel} | ${a.groups} | ${a.strict ? 'sent back' : 'boarded'} | ${Math.round(a.ignoreShare * 100)} | ${Math.round(a.euShare * 100)} | ${a.sbd ? 'yes' : 'no'} | ${Math.round(a.sbdShare * 100)} | ${Math.round(a.etagShare * 100)} | ${Math.round(a.bagless * 100)} | ${r.pax || 0} | ${r.p95QueueWait || 0} |`); }
  if (scn.objects.length) L.push('', '## Objects in the hall', scn.objects.map(o => `${o.name} (${o.type}) ${o.w} × ${o.d} m at x ${o.x}, z ${o.z}`).join('; '));
  if (scn.underlay) L.push('', `Underlay: ${scn.underlay.name || 'unnamed'} (${scn.underlay.layers.length} layers; ${scn.underlay.layers.filter(l => l.role !== 'reference').map(l => l.name + ' = ' + l.role).join(', ') || 'no solid layers'}).`);
  if (ana.warnings.length) { L.push('', '## Spatial check'); ana.warnings.forEach(w => L.push(`- ${w.level === 'error' ? 'FIX' : 'CHECK'}: ${w.msg}`)); }
  const hints = [];
  for (const k in R.stages) if (R.stages[k].p95 > R.stages[k].targetMin) hints.push(`${KIND_NAME[k]} 95% wait ${R.stages[k].p95} min is over the ${R.stages[k].targetMin} min target.`);
  for (const q of R.queues) if (q.overflowPaxMinutes > 10) hints.push(`Queue "${q.name}" spills outside its lanes for ${q.minutesOverflowing} min (peak ${q.maxOverflowPax} pax beyond ${q.capacityPax} capacity).`);
  for (const r of R.resources) if (r.mode !== 'closed' && r.openHours > 1 && r.utilization < 25 && r.kind !== 'station') hints.push(`${r.kind === 'kiosk' ? 'Kiosk' : 'Counter'} ${r.name} is busy only ${r.utilization}% of its open time.`);
  for (const r of R.resources) if (r.utilization > 85) hints.push(`${r.kind === 'counter' ? 'Counter ' : ''}${r.name} is busy ${r.utilization}% of its open time.`);
  for (const f of R.flights) if (f.missed > 0) hints.push(`${f.missed} passengers missed ${f.id} (${f.std}, gate ${f.gate}).`);
  for (const z of R.zones) if (z.peakPax > z.seats) hints.push(`${z.name}: up to ${z.peakPax} people waiting for ${z.seats} seats.`);
  if (hints.length) { L.push('', '## Observed pressure points'); hints.forEach(h => L.push('- ' + h)); }
  L.push('', '## Request', 'Suggest changes to counter modes and staffing, security lanes, APV and passport units, queue sharing (individual vs shared), lane counts and sizes, seating, gate allocation and boarding rules that cut the 95% waits, spill-over and missed flights without adding staff hours, while keeping aisles and the personal bubble. Return the changed queues as JSON in the checkin-sim-queues/1 format so they can be imported.');
  return L.join('\n');
}
// ---- HTML report, with an optional baseline to compare against
let baseline = null;
function showBaseNote() { const n = $('baseNote'); if (n) n.textContent = baseline ? `Baseline kept: "${baseline.scn.name}" (${baseline.label}). The HTML report compares the current layout with it.` : 'Tip: keep the current layout as a baseline, change things, then make the HTML report to see the difference.'; }
function keepBaseline() { baseline = { scn: clone(scn), label: 'kept at ' + new Date().toLocaleTimeString().slice(0, 5) }; showBaseNote(); toast('Baseline kept. Change the layout or settings, then make the HTML report.', 4000); }
// one flow map picture per floor where people were: footfall over the run (black, white outlines, no people)
function flowMapSection() {
  if (!sim || !sim.occ) return null; const parts = [];
  for (const L of scn.levels) {
    const li = scn.levels.indexOf(L), src = sim.occ.subarray(li * sim.dlv, (li + 1) * sim.dlv); let any = false; for (let i = 0; i < src.length; i++) if (src[i] > 0) { any = true; break; }
    if (!any) continue; const cv = flowMapImage(L.id, 'occ', 1400); if (cv) parts.push(`<figure style="margin:0 0 14px;break-inside:avoid"><img src="${cv.toDataURL('image/jpeg', 0.88)}" style="width:100%;border-radius:6px" alt="Flow map ${esc(L.name || L.id)}"></figure>`);
  }
  return parts.length ? { title: 'Flow map', html: '<p class="note">Where people walked and stood over the run: brighter means more footfall. Walls in white, units outlined, entrances and exits in teal.</p>' + parts.join('') } : null;
}
async function htmlReport(base) {
  try {
    toast(base ? 'Simulating both days for the comparison…' : 'Simulating the whole day for the report…', 15000);
    const R: any = await runFullDay({ series: true, grids: true });
    const B = base ? { scn: base.scn, label: base.label, R: await runFullDay({ series: true }, base.scn) } : null;
    const images = planImages(R);
    const extra = [{ top: true, title: 'Problems found', html: (R.problems || []).length ? (R.problems.map((p, i) => `<div style="margin:0 0 18px;break-inside:avoid"><p><b>${i + 1}.</b> ${esc(p.text)}<br><span class="note">What to try: ${esc(p.fix)}</span></p>${problemPicture(p, 720)}</div>`).join('')) : '<p>None: no queue over its target for 3 minutes or more, no spill-over, no crowding, nobody missed a flight.</p>' },
      { top: true, title: 'Level of service, walking, throughput', html: proKpisHtml(R) + (lastReps ? repsTable(lastReps) : '') }, R.priority && R.priority.pax ? { title: 'Priority passengers', html: priorityHtml(R).replace('<h3>Priority passengers</h3>', '') } : null, flowMapSection()].filter(Boolean).concat(kernel ? kernel.resultsSections(R, scn) : []);
    const html = buildHtmlReport({ scn, R, base: B, images, version: APP_VERSION, generated: new Date().toLocaleString(), extra });
    lastReportHtml = html;
    await saveFile('report-' + slug(scn.name) + (B ? '-vs-baseline' : '') + '.html', html, 'text/html'); toast('Report ready', 3000);
  } catch (e) { toast('Report failed: ' + e.message, 6000); }
}
let lastReportHtml = '';
// a picture of each floor's plan with the day's footfall over it
function planImages(R) {
  const out = [], keep = { view, lv: activeLv, cx: plan.cx, cz: plan.cz, zoom: plan.zoom, sel, heat: heatMode };
  const dyn = Object.values<any>(D).concat(Object.values<any>(HUM).map(h => h.mesh));
  try {
    sel = null; heatMode = 'off'; if (view !== 'plan') setView('plan');
    dyn.forEach(m => { m.visible = false; }); linkGroup.visible = false; followMark.visible = false;
    const g = R.grids, cw = canvas.width, ch = canvas.height, k = cw / (canvas.getBoundingClientRect().width || cw);
    for (const L of scn.levels) {
      // frame just this floor, then crop the picture to it
      const B = L.bounds || { x0: 0, z0: 0, x1: scn.hall.w, z1: scn.hall.d }, bw = B.x1 - B.x0 + 4, bd = B.z1 - B.z0 + 4, cssW = cw / k, cssH = ch / k;
      activeLv = L.id; plan.zoom = Math.min(cssW / bw, cssH / bd); plan.cx = (B.x0 + B.x1) / 2; plan.cz = (B.z0 + B.z1) / 2; updatePlanCam(); sizeLabels(); buildStatic(); applyLevelVis(); renderer.render(scene, camPlan);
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
    activeLv = keep.lv; plan.cx = keep.cx; plan.cz = keep.cz; plan.zoom = keep.zoom; sel = keep.sel; heatMode = keep.heat;
    if (keep.view !== 'plan') setView(keep.view); else { updatePlanCam(); buildStatic(); } syncLvSel(); applyLevelVis();
  }
  return out;
}
async function saveFile(filename, data, mime?) {
  if (DESKTOP) { const d = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data; try { await DESKTOP.saveFile(filename, d); } catch (e) { toast('Could not save: ' + e.message, 5000); } return; }
  if (downloads) { try { await downloads.save({ filename, data }); return; } catch (e) { if (e && e.code === 'declined') return; } }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
// ---- screen recording of the 3D view, for presentations
let rec = null;
function toggleRecord() {
  const b: any = $('bRec');
  if (rec) { rec.r.stop(); return; }
  if (!canvas.captureStream || !window.MediaRecorder) return toast('This browser cannot record video', 4000);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  const r = new MediaRecorder(canvas.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 8e6 } : undefined), chunks = [], t0 = Date.now();
  r.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  r.onstop = () => { clearInterval(rec.tick); rec = null; b.textContent = '● Record'; b.classList.remove('rec'); recorded = new Blob(chunks, { type: 'video/webm' }); saveFile('terminal-' + slug(scn.name) + '-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.webm', recorded); };
  r.start(1000); rec = { r, tick: setInterval(() => { const s2 = Math.round((Date.now() - t0) / 1000); b.textContent = `■ Stop ${Math.floor(s2 / 60)}:${String(s2 % 60).padStart(2, '0')}`; }, 500) };
  b.classList.add('rec'); b.textContent = '■ Stop 0:00'; toast('Recording the view. Play, walk or follow someone, then press Stop.', 4000);
}
let recorded = null;
function exportReport() { toast('Simulating the whole day for the report…', 8000); buildReport().then(r => offerFile('run-report-' + slug(scn.name) + '.json', JSON.stringify(r, null, 1), 'Run report')).catch(e => toast('Report failed: ' + e.message, 5000)); }
function copySummary() {
  toast('Simulating the whole day…', 8000);
  runFullDay({}).then(R => {
    const md = summaryMd(R);
    $('mTitle').textContent = 'Summary for Claude'; $('mNote').textContent = 'Paste this into a Claude chat. For the full data, export the run report (.json) and attach it.';
    $('mText').value = md; $('mSave').hidden = !downloads; $('mSave').onclick = () => offerFile('summary-' + slug(scn.name) + '.md', md); $('modal').classList.add('on');
    navigator.clipboard.writeText(md).then(() => toast('Summary copied'), () => { });
  }).catch(e => toast('Summary failed: ' + e.message, 5000));
}

// ---------------------------------------------------------------- underlay (checkin-sim-underlay/1)
const underKeys = new WeakMap(); let underBuilt = null, underImg = { data: null, tex: null };
function underKey() { const U = scn.underlay; if (!U) return 'none' + scn.levels.map(l => l.id + l.elev).join(); if (!underKeys.has(U)) underKeys.set(U, Math.random().toString(36).slice(2)); return underKeys.get(U) + view + (U.layers || []).map(l => l.visible === false ? 0 : 1).join('') + scn.levels.map(l => l.id + l.elev).join(); }
function buildUnderlay() {
  const key = underKey(); if (key === underBuilt) return; underBuilt = key;
  underGroup.traverse(o => { if (o.geometry && o.geometry !== G.box) o.geometry.dispose(); if (o.material && o.material.userData.own) o.material.dispose(); }); underGroup.clear();
  for (const k in underGroups) delete underGroups[k];
  for (const L of scn.levels) { const g = new THREE.Group(); g.position.y = +L.elev || 0; underGroups[L.id] = g; underGroup.add(g); }
  const UG = lv => underGroups[lv || 'L0'] || underGroup;
  const U = scn.underlay; if (!U) { applyLevelVis(); return; }
  const h = view === 'walk' ? scn.hall.h : view === 'orbit' ? 2.6 : 0.4;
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
    const lvH = view === 'walk' ? Math.max(3, (() => { const lv = scn.levels.find(x => x.id === (L.level || 'L0')); const nx = scn.levels.filter(x => +x.elev > +(lv ? lv.elev : 0)).map(x => +x.elev).sort((a, b) => a - b)[0]; return nx != null ? nx - (lv ? +lv.elev : 0) : scn.hall.h - (lv ? +lv.elev : 0); })()) : h;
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
function importUnderlay(txt, name) {
  let u; try { u = JSON.parse(txt); } catch (e) { throw new Error('not valid JSON'); }
  const v = S.validateUnderlay(u);
  pushUndo(); scn.underlay = u; commit('layout', { noUndo: true });
  const e = underExtent(u);
  toast(`${u.name || name}: ${u.layers.length} layers, ${v.points.toLocaleString()} points, ${r1(e.x1 - e.x0)} × ${r1(e.z1 - e.z0)} m.${v.warnings.length ? ' ' + v.warnings[0] : ' Use "Fit hall to underlay" if the hall size differs.'}`, 6500);
}
function fitHallToUnderlay() {
  const U = scn.underlay; if (!U) return toast('Import an underlay first');
  const e = underExtent(U); let w = U.hall && U.hall.w || e.x1, d = U.hall && U.hall.d || e.z1;
  if (!(w > 5 && d > 5 && w < 3000 && d < 3000)) return toast(`Underlay is ${r1(w)} × ${r1(d)} m, which looks wrong. Check the converter's units.`);
  pushUndo(); scn.hall.w = +(+w).toFixed(1); scn.hall.d = +(+d).toFixed(1); if (U.hall && U.hall.h) scn.hall.h = U.hall.h;
  commit('layout', { noUndo: true }); fitPlan(); toast(`Hall set to ${scn.hall.w} × ${scn.hall.d} m`);
}


// ---------------------------------------------------------------- technical drawing of the layout
const drV = () => ({ area: $('drArea').value, paper: $('drPaper').value, scale: +$('drScale').value, title: $('drTitle').value, number: $('drNo').value, author: $('drBy').value, datum: [+$('drDx').value || 0, +$('drDy').value || 0], dims: $('drDims').checked, unitDims: $('drUnitDims').checked, postNumbers: $('drPostNo').checked });
let drCache = null;
function drBuild() {
  const v = drV(), G = DRW.collect(scn, S, activeLv);
  let area;
  if (v.area === 'sel' && selList().length) area = DRW.areaOf(G, selList(), 2.5);
  else if (v.area === 'view' && view === 'plan') { const r = canvas.getBoundingClientRect(); area = { x0: plan.cx - r.width / 2 / plan.zoom, x1: plan.cx + r.width / 2 / plan.zoom, z0: plan.cz - r.height / 2 / plan.zoom, z1: plan.cz + r.height / 2 / plan.zoom }; }
  else area = DRW.areaOf(G, null);
  const opts = Object.assign({}, v, { project: scn.name || 'Terminal', date: new Date().toLocaleDateString('en-GB'), generator: 'Terminal flow simulator v' + APP_VERSION });
  const Lw = DRW.layoutSheet(area, opts);
  drCache = { G, area, opts, Lw };
  return drCache;
}
function drPreview() {
  const { G, area, opts, Lw } = drBuild(), { svg, posts } = DRW.drawingSVG(G, area, opts, Lw);
  $('drPrev').innerHTML = svg;
  const nq = G.queues.filter(q => q.posts.some(p => p[0] >= area.x0 && p[0] <= area.x1 && p[1] >= area.z0 && p[1] <= area.z1)).length;
  $('drNote').textContent = `Scale 1:${Lw.scale} on ${opts.paper}. ${nq} queue${nq === 1 ? '' : 's'} in the area. Datum: plan point (${opts.datum[0]}; ${opts.datum[1]}) m.`;
}
function openDrawing() {
  if (view !== 'plan') setView('plan');
  $('drArea').value = selList().length ? 'sel' : 'floor';
  if (!$('drTitle').dataset.touched) $('drTitle').value = (selList().length === 1 ? (findObj(sel.type, sel.id) || {}).name || 'Queue layout' : 'Queue layout') + ' · ' + ((scn.levels.find(l => l.id === activeLv) || {}).name || '');
  $('drawModal').classList.add('on'); drPreview();
}
$('drClose').onclick = () => $('drawModal').classList.remove('open', 'on');
$('drawModal').addEventListener('change', (e: any) => { if (e.target.id === 'drTitle') e.target.dataset.touched = '1'; drPreview(); });
$('drawModal').addEventListener('input', (e: any) => { if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { clearTimeout((drPreview as any).t); (drPreview as any).t = setTimeout(drPreview, 300); } });
$('drDatumArea').onclick = () => { const a = drBuild().area; $('drDx').value = a.x0.toFixed(2); $('drDy').value = a.z1.toFixed(2); drPreview(); };
$('drDatumSel').onclick = () => { if (!sel) return toast('Select something on the plan first'); const o = findObj(sel.type, sel.id); const p = o.points ? o.points[0] : [o.x, o.z]; $('drDx').value = (+p[0]).toFixed(2); $('drDy').value = (+p[1]).toFixed(2); drPreview(); };
const drName = ext => slug((drCache ? drCache.opts.title : 'layout') || 'layout') + '.' + ext;
$('drHtml').onclick = () => { const c = drBuild(); saveFile(drName('html'), DRW.drawingHTML(c.G, c.area, c.opts), 'text/html'); toast('Open the file and print it at 100 % (actual size), or save it as PDF', 5000); };
$('drSvg').onclick = () => { const c = drBuild(); saveFile(drName('svg'), DRW.drawingSVG(c.G, c.area, c.opts, c.Lw).svg, 'image/svg+xml'); };
$('drDxf').onclick = () => { const c = drBuild(); saveFile(drName('zip'), DRW.zipFiles([{ name: drName('dxf'), data: DRW.drawingDXF(c.G, c.area, c.opts) }, { name: drName('csv').replace(/\.csv$/, '-posts.csv'), data: DRW.postsCSV(c.G, c.area, c.opts.datum) }]), 'application/zip'); };
$('drCsv').onclick = () => { const c = drBuild(); saveFile(drName('csv'), DRW.postsCSV(c.G, c.area, c.opts.datum), 'text/csv'); };

// ---------------------------------------------------------------- parameters back from the experts' spreadsheet
const XLSX_URL = DESKTOP ? './vendor/xlsx.mjs' : 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs';
async function importParams(buf, name) {
  const XLSX = await import(XLSX_URL), wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
  const rows = n => wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) : [];
  const yes = v => typeof v === 'boolean' ? v : /^(y|yes|true|1|da)$/i.test(String(v).trim());
  const P = scn.params, out = [], skip = [], fmt = v => typeof v === 'number' ? +v.toFixed(4) : v;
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
    else if (k[0] === 'venue') { const vs = scn.venues.filter(o => o.kind === k[1]); setUnits(vs, k[2], +v, `${k[1]} ${k[2]}`); if (k[1] === 'toilet' && (k[2] === 'capF' || k[2] === 'capM')) vs.forEach(o => { o.capacity = Math.max(1, (o.capF | 0) + (o.capM | 0)); }); }
    else if (k[0] === 'unit') {
      const prop = k[k.length - 1], kind = k.slice(1, -1).join('.');
      const list = kind === 'counter.manual' ? scn.counters.filter(o => o.mode === 'manual') : kind === 'counter.sbd' ? scn.counters.filter(o => o.mode === 'sbd') : kind === 'kiosk' ? scn.kiosks : scn.stations.filter(o => o.kind === kind);
      setUnits(list, prop, +v, `${kind} ${prop}`);
    }
    else if (key in P) { P[key] = typeof P[key] === 'boolean' ? yes(v) : typeof P[key] === 'number' ? +v : v; out.push(`${key} = ${fmt(P[key])}`); }
    else skip.push(key);
  }
  const AL = rows('Airlines');
  if (AL.length > 2) {
    const codes = AL[1].slice(4, 10);
    codes.forEach((code, j) => {
      if (code == null || code === '') return; const a = scn.airlines.find(x => String(x.code).toUpperCase() === String(code).trim().toUpperCase()); if (!a) { skip.push('airline ' + code + ' (not in the schedule)'); return; }
      for (const r of AL.slice(2)) { const key = r[0], v = r[4 + j]; if (typeof key !== 'string' || v == null || v === '') continue; a[key] = key === 'sbd' || key === 'strict' ? yes(v) : typeof v === 'number' ? v : String(v).trim().toLowerCase(); out.push(`Airline ${a.code}: ${key} = ${fmt(a[key])}`); }
    });
  }
  if (!out.length) { undoStack.pop(); toast('No values filled in in ' + name + ' (the yellow "Our value" cells are empty)', 6000); return; }
  commit('data', { noUndo: true }); renderPax(); renderSimPanels();
  $('mTitle').textContent = `Imported ${out.length} value${out.length > 1 ? 's' : ''} from ${name}`; $('mNote').textContent = 'Ctrl+Z undoes the whole import.' + (skip.length ? ' Not used: ' + skip.join(', ') + '.' : '');
  $('mText').value = out.join('\n'); $('mSave').hidden = true; $('modal').classList.add('on');
}

// ---------------------------------------------------------------- workspaces: Design and Simulate
let heatSaved = 'off';
function setMode(m) {
  if (m === mode) return; mode = m;
  document.body.classList.toggle('m-design', m === 'design'); document.body.classList.toggle('m-sim', m === 'sim');
  $('mDesign').setAttribute('aria-pressed', String(m === 'design')); $('mSim').setAttribute('aria-pressed', String(m === 'sim'));
  document.querySelectorAll<HTMLElement>('.tabs button[data-m]').forEach(b => { b.hidden = b.dataset.m !== m; });
  if (m === 'design') {
    playing = false; updatePlayBtn(); if (follow || followPick) stopFollow();
    heatSaved = heatMode; if (heatMode !== 'off') { heatMode = 'off'; buildHeatPlane(); buildLiveHeat(); }
    showTab('add'); showTab('insp');
  } else {
    if (drawMode) cancelDraw(); measure = null; marquee = null; setTool('select');
    if (multi.length > 1) { multi = sel ? [sel] : []; buildSelection(); }
    if (heatSaved !== 'off') { heatMode = heatSaved; $('heat').value = heatMode; buildHeatPlane(); buildLiveHeat(); }
    resetSim(); showTab('flights'); showTab(sel ? 'unit' : 'results');
  }
  renderSelCard(); buildLinks(); setTimeout(() => { resize(); if (view === 'plan') fitPlan(); }, 0);
  try { localStorage.setItem('checkin-sim-mode', m); } catch (e) { }
}
$('mDesign').onclick = () => setMode('design');
$('mSim').onclick = () => setMode('sim');
$('bRight').onclick = () => document.body.classList.toggle('right-on');
$('legToggle').onclick = () => { const l = document.querySelector<HTMLElement>('.lay'); l.classList.toggle('noleg'); try { localStorage.setItem('checkin-sim-key', l.classList.contains('noleg') ? 'off' : 'on'); } catch (e) { } };
try { if (localStorage.getItem('checkin-sim-key') === 'off') document.querySelector<HTMLElement>('.lay').classList.add('noleg'); } catch (e) { }
function renderSimPanels() { if (mode !== 'sim') return; if (!$('p-ops').hidden) renderOps(); if (!$('p-flights').hidden) renderFlights(false); }
function centreOn(s) {
  const o = findObj(s.type, s.id); if (!o) return; let c;
  if (POLY[s.type]) c = o.points.reduce((a, p) => [a[0] + p[0] / o.points.length, a[1] + p[1] / o.points.length], [0, 0]);
  else c = [o.x, o.z];
  if (view === 'plan') { plan.cx = c[0]; plan.cz = c[1]; updatePlanCam(); sizeLabels(); } else if (view === 'orbit') { orbit.tx = c[0]; orbit.tz = c[1]; }
}

// ---- aligning and distributing several items
function boxOf(s) {
  const o = findObj(s.type, s.id); if (!o) return null;
  const pts = POLY[s.type] ? o.points : S.rectCorners(o, objRect(s.type, o));
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  return { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
}
function moveBy(s, dx, dz) {
  const o = findObj(s.type, s.id); if (!o) return;
  if (POLY[s.type]) o.points = o.points.map(p => [+(p[0] + dx).toFixed(2), +(p[1] + dz).toFixed(2)]);
  else { o.x = +(o.x + dx).toFixed(2); o.z = +(o.z + dz).toFixed(2); }
}
function alignSel(how) {
  const L = selList().map(s => ({ s, b: boxOf(s) })).filter(x => x.b); if (L.length < 2) return toast('Select two or more things first');
  pushUndo();
  const min = k => Math.min(...L.map(x => x.b[k])), max = k => Math.max(...L.map(x => x.b[k]));
  if (how === 'left') { const v = min('x0'); L.forEach(x => moveBy(x.s, v - x.b.x0, 0)); }
  else if (how === 'right') { const v = max('x1'); L.forEach(x => moveBy(x.s, v - x.b.x1, 0)); }
  else if (how === 'cx') { const v = (min('x0') + max('x1')) / 2; L.forEach(x => moveBy(x.s, v - x.b.cx, 0)); }
  else if (how === 'top') { const v = min('z0'); L.forEach(x => moveBy(x.s, 0, v - x.b.z0)); }
  else if (how === 'bottom') { const v = max('z1'); L.forEach(x => moveBy(x.s, 0, v - x.b.z1)); }
  else if (how === 'cz') { const v = (min('z0') + max('z1')) / 2; L.forEach(x => moveBy(x.s, 0, v - x.b.cz)); }
  else if (how === 'dx' || how === 'dz') {
    const k = how === 'dx' ? 'cx' : 'cz'; L.sort((a, b) => a.b[k] - b.b[k]); const a = L[0].b[k], b = L[L.length - 1].b[k], st = (b - a) / (L.length - 1);
    L.forEach((x, i) => moveBy(x.s, k === 'cx' ? a + i * st - x.b.cx : 0, k === 'cz' ? a + i * st - x.b.cz : 0));
  } else if (how === 'gap') {
    L.sort((a, b) => a.b.x0 - b.b.x0); const tot = L.reduce((t, x) => t + x.b.x1 - x.b.x0, 0), span = L[L.length - 1].b.x1 - L[0].b.x0, gap = (span - tot) / (L.length - 1);
    let at = L[0].b.x0; L.forEach(x => { moveBy(x.s, at - x.b.x0, 0); at += x.b.x1 - x.b.x0 + gap; });
  }
  commit('layout', { noUndo: true });
}
function selectAllOnFloor() {
  const out = []; for (const t of Object.keys(TYPE_NAMES)) for (const o of coll(t)) if (t === 'connector' ? (o.from === activeLv || o.to === activeLv) : lvOfO(o) === activeLv) out.push({ type: t, id: o.id });
  multi = out; sel = out[out.length - 1] || null; buildSelection(); buildLinks(); renderSelCard(); renderOutline(); toast(out.length + ' selected');
}

// ---- palette: drag a tile onto the plan, or click it
let palDrag = null;
$('p-add').addEventListener('pointerdown', (ev: any) => {
  const t = ev.target.closest('.tile'); if (!t || mode !== 'design') return; const it = palItem(+t.dataset.pal); if (!it) return;
  ev.preventDefault(); palDrag = { it, x: ev.clientX, y: ev.clientY, moved: false, ghost: null, id: ev.pointerId };
});
document.addEventListener('pointermove', (ev: any) => {
  if (!palDrag) return;
  if (!palDrag.moved && Math.hypot(ev.clientX - palDrag.x, ev.clientY - palDrag.y) > 6 && !palDrag.it.tool && !palDrag.it.act) { palDrag.moved = true; const g = document.createElement('div'); g.className = 'ghost'; g.textContent = palDrag.it.name + (palDrag.it.size ? ' · ' + palDrag.it.size : ''); document.body.appendChild(g); palDrag.ghost = g; }
  if (palDrag.ghost) { palDrag.ghost.style.left = ev.clientX + 'px'; palDrag.ghost.style.top = ev.clientY + 'px'; const r = canvas.getBoundingClientRect(), over = ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom; palDrag.ghost.style.opacity = over ? 1 : 0.6; if (over) cursorW = screenToWorld(ev); }
});
document.addEventListener('pointerup', (ev: any) => {
  if (!palDrag) return; const d = palDrag; palDrag = null; if (d.ghost) d.ghost.remove();
  const it = d.it;
  if (it.act === 'templates') { showTemplates(); return; }
  if (it.tool) { startDraw(it.tool, it.shape); return; }
  let at = null;
  if (d.moved) { const r = canvas.getBoundingClientRect(); if (!(ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom)) return; const w = screenToWorld(ev); if (!w) return; at = snap ? [Math.round(w[0] / snap) * snap, Math.round(w[1] / snap) * snap] : w; }
  addObject(it.add, { tpl: it.tpl, flow: it.flow, at });
  // a template service unit gets a short queue in front of it, already linked
  if (it.add === 'station' && it.tpl && it.tpl.startsWith('tpl:') && sel && sel.type === 'station') {
    const o = findObj('station', sel.id), q: any = { id: newId('Q', scn.queues), name: 'Queue ' + (scn.queues.length + 1), kind: it.tpl, level: o.level, x: 0, z: 0, rot: o.rot || 0, L: 6, lanes: 3, w: 1.2, flip: false, airlines: ['*'], targets: [o.id] };
    const c = S.tf(o, 0, o.d / 2 + 2 + q.L / 2); q.x = +c[0].toFixed(1); q.z = +c[1].toFixed(1); if (it.flow) q.flow = it.flow;
    scn.queues.push(q); commit('layout', { noUndo: true }); toast('Placed with a short queue in front, linked to it: move or reshape the queue as needed', 4500);
  }
});

// ---- canvas tools
function setToolUI(t) { document.querySelectorAll<HTMLElement>('.tools button[data-tool]').forEach(b => { const k = b.dataset.tool; if (k === 'snap') b.setAttribute('aria-pressed', String(!!snap)); else if (k === 'grid') b.setAttribute('aria-pressed', String(showGrid)); else if (k === 'labels') b.setAttribute('aria-pressed', String(showLabels)); else if (k !== 'fit') b.setAttribute('aria-pressed', String(k === t)); }); canvas.style.cursor = t === 'pan' ? 'grab' : t === 'measure' || t === 'dimension' || t === 'wall' || t === 'queue' || t === 'path' ? 'crosshair' : ''; }
function setTool(t) {
  if (t === 'wall' || t === 'queue' || t === 'path') { if (mode !== 'design') return; startDraw(t); return; }
  if (drawMode) cancelDraw();
  tool = t; if (t !== 'measure') measure = null; setToolUI(t);
}
let lastSnap = 0.1;
$('tools').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('button[data-tool]'); if (!b) return; const k = b.dataset.tool;
  if (k === 'snap') { if (snap) { lastSnap = snap; snap = 0; } else snap = lastSnap || 0.1; $('snapSel').value = String(snap); setToolUI(tool); return; }
  if (k === 'grid') { showGrid = !showGrid; setToolUI(tool); return; }
  if (k === 'labels') { openLabelMenu(b); return; }
  if (k === 'layers') { openLayerMenu(b); return; }
  if (k === 'fit') { if (view !== 'plan') setView('plan'); fitPlan(); return; }
  setTool(k);
});
$('snapSel').onchange = e => { snap = +e.target.value; if (snap) lastSnap = snap; setToolUI(tool); };
$('units').onchange = e => { units = e.target.value; try { localStorage.setItem('checkin-sim-units', units); } catch (er) { } };
try { const u = localStorage.getItem('checkin-sim-units'); if (u === 'ft') { units = 'ft'; $('units').value = 'ft'; } } catch (e) { }

// ---- overlay: grid, rulers, scale bar, dimensions, measuring, box select
const ovl = $('ovl'), og = ovl.getContext('2d');
const UF = () => units === 'ft' ? 0.3048 : 1;
function fmtLen(m) { const v = m / UF(); return (Math.abs(v) < 10 ? v.toFixed(2) : Math.abs(v) < 100 ? v.toFixed(1) : Math.round(v)) + ' ' + units; }
function w2s(x, z, W, H) { return [W / 2 + (x - plan.cx) * plan.zoom, H / 2 + (z - plan.cz) * plan.zoom]; }
function pill(x, y, text, bg, fg?) {
  og.font = '600 11px Manrope, system-ui, sans-serif'; const w = og.measureText(text).width + 10;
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
  for (const t of ['counter', 'kiosk', 'station', 'venue', 'object', 'zone', 'queue', 'connector']) for (const o of coll(t)) { if (t === 'connector' ? (o.from !== activeLv && o.to !== activeLv) : lvOfO(o) !== activeLv) continue; if (t === 'queue' && S.isCustomQ(o)) continue; S.rectCorners(o, objRect(t, o)).forEach(test); }
  for (const q of scn.queues) if (lvOfO(q) === activeLv && ana.geo[q.id]) ana.geo[q.id].posts.forEach(test);
  for (const c of [scn.walls, scn.paths, scn.dims]) for (const o of c) if (o !== skip && lvOfO(o) === activeLv) o.points.forEach(test);
  return best;
}
function drawOverlay() {
  const r = ovl.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1), W = r.width, H = r.height;
  if (ovl.width !== Math.round(W * dpr) || ovl.height !== Math.round(H * dpr)) { ovl.width = Math.round(W * dpr); ovl.height = Math.round(H * dpr); }
  og.setTransform(dpr, 0, 0, dpr, 0, 0); og.clearRect(0, 0, W, H);
  document.body.classList.toggle('v-plan', view === 'plan');
  if (view !== 'plan') return;
  const z = plan.zoom, uf = UF();
  // scale bar and cursor position (both workspaces)
  const nice = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500]; let L = nice[nice.length - 1]; for (const n of nice) if (n * uf * z >= 60) { L = n; break; }
  const sb = $('sbar'); sb.firstChild.style.width = Math.round(L * uf * z) + 'px'; sb.lastChild.textContent = L + ' ' + units;
  $('cxz').textContent = cursorW ? `x ${fmtLen(cursorW[0])} · z ${fmtLen(cursorW[1])}` : '';
  if (mode !== 'design') return;
  const lv = scn.levels.find(l => l.id === activeLv), B = (lv && lv.bounds) || { x0: 0, z0: 0, x1: scn.hall.w, z1: scn.hall.d };
  const ladder = [[0.1, 1], [0.5, 2.5], [1, 5], [5, 25], [10, 50], [50, 250]]; let st = ladder[ladder.length - 1]; for (const s of ladder) if (s[0] * uf * z >= 7) { st = s; break; }
  const mi = st[0] * uf, ma = st[1] * uf;
  if (showGrid) {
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
  for (const d of scn.dims) {
    if (lvOfO(d) !== activeLv || layerOn.dims === false) continue;
    const a = w2s(d.points[0][0], d.points[0][1], W, H), b = w2s(d.points[1][0], d.points[1][1], W, H);
    const len = Math.hypot(d.points[1][0] - d.points[0][0], d.points[1][1] - d.points[0][1]);
    dimLine(a, b, -(d.offset || 0) * z || -0.001, d.text || fmtLen(len));
    if (isSelected({ type: 'dim', id: d.id })) for (const P of [a, b]) { og.beginPath(); og.arc(P[0], P[1], 4, 0, 7); og.fillStyle = '#e8b400'; og.fill(); }
  }
  // measuring
  if (measure) {
    const a = w2s(measure.a[0], measure.a[1], W, H), b = w2s(measure.b[0], measure.b[1], W, H), d = Math.hypot(measure.b[0] - measure.a[0], measure.b[1] - measure.a[1]);
    og.strokeStyle = measure.dim ? '#b08900' : '#d32f2f'; og.lineWidth = 2; og.beginPath(); og.moveTo(a[0], a[1]); og.lineTo(b[0], b[1]); og.stroke();
    for (const P of [a, b]) { og.beginPath(); og.arc(P[0], P[1], 3.5, 0, 7); og.fillStyle = '#d32f2f'; og.fill(); }
    pill((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 14, `${fmtLen(d)}  (Δx ${fmtLen(Math.abs(measure.b[0] - measure.a[0]))}, Δz ${fmtLen(Math.abs(measure.b[1] - measure.a[1]))})`, '#d32f2f');
  }
  if (marquee) { const a = w2s(marquee.a[0], marquee.a[1], W, H), b = w2s(marquee.b[0], marquee.b[1], W, H); og.fillStyle = 'rgba(29,78,216,.08)'; og.strokeStyle = 'rgba(29,78,216,.8)'; og.setLineDash([4, 3]); og.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); og.strokeRect(a[0] + 0.5, a[1] + 0.5, b[0] - a[0], b[1] - a[1]); og.setLineDash([]); }
  // rulers
  if (showGrid) {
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

// ---- operations table (Simulate): every unit's opening, staffing and timings in one place
function opsIn(o, type, p, t, v, cls?, extra?) { return `<input ${t === 'str' ? '' : 'type="number"'} class="${cls || ''}" data-o="${type}|${esc(o.id)}|${p}|${t}" value="${esc(v)}" ${extra || ''}>`; }
function opsChk(o, type, p) { return `<input type="checkbox" data-o="${type}|${esc(o.id)}|${p}|bool" ${o[p] !== false ? 'checked' : ''}>`; }
const HOURS_TIP = 'auto = follows the flights · demand = opened and closed by queue length · closed · or times like 04:30-09:00@3, 09:00-13:00@1 (@ = how many positions or lanes are staffed)';
function hoursIn(o, type) { const v = o.hours == null ? 'auto' : o.hours, P = S.parseHours(v); return `<input class="h${P && P.bad ? ' bad' : ''}" data-o="${type}|${esc(o.id)}|hours|str" value="${esc(v)}" title="${esc(HOURS_TIP)}" list="hoursList">`; }
function relIn(o, type, on) { return on ? [opsIn(o, type, 'mtbf', 'num', o.mtbf || 0, '', 'min="0" step="1" title="Mean hours of running between breakdowns (0 = never breaks)"'), opsIn(o, type, 'mttr', 'num', o.mttr || 0, '', 'min="0" step="1" title="Mean minutes to repair"')] : ['—', '—']; }
function renderOps() {
  const el = $('p-ops'); if (!el) return;
  const row = (type, o, cells) => `<tr data-ot="${type}" data-oid="${esc(o.id)}"><td><a href="#" data-loc="1">${esc(o.name || o.id)}</a></td>${cells.map(c => `<td${c.n ? ' class="n"' : ''}>${c.h != null ? c.h : c}</td>`).join('')}</tr>`;
  const grp = (title, key, head, rows, bulk?) => rows.length ? `<div class="grp"><h3>${esc(title)} <span class="note" style="font-weight:500">${rows.length}</span></h3>${bulk ? `<span class="row"><button class="btn sm" data-bulk="${key}|on">Open all</button><button class="btn sm" data-bulk="${key}|off">Close all</button></span>` : ''}</div><div class="scroll"><table><thead><tr><th>Name</th>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '';
  const pct = v => Math.round((v || 0) * 100), P = scn.params;
  let html = `<p class="note" style="margin-top:0">How each unit runs today. <b>Hours</b>: auto follows the flights; <b>demand</b> lets a supervisor open and close lanes as the queue grows and shrinks; or times like <b>05:00-09:00@3, 09:00-13:00@1</b> (@ = staffed positions or lanes). Times in seconds. <b>MTBF</b>: hours between breakdowns (0 = never), <b>Fix</b>: minutes to repair. Click a name to find it on the plan.</p>
  <datalist id="hoursList"><option value="auto"><option value="demand"><option value="closed"><option value="04:30-12:00"><option value="04:30-09:00@3, 09:00-13:00@1"></datalist>
  <div class="card" style="padding:9px 10px"><b>Rules for the day</b>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:6px;align-items:end">
      <label class="fld">Equipment breakdowns<select data-pk="breakdowns" data-t="bool"><option value="true" ${P.breakdowns !== false ? 'selected' : ''}>Happen</option><option value="false" ${P.breakdowns === false ? 'selected' : ''}>Never</option></select></label>
      <label class="fld">Staff finish a passenger caught by a breakdown (s)<input type="number" data-pk="helpPax" data-t="num" value="${P.helpPax}"></label>
      <label class="fld">Bag drop all down: send to a desk after (min)<input type="number" data-pk="sbdGiveUp" data-t="num" value="${P.sbdGiveUp}"></label>
      <label class="fld">On demand: staff arrive after (min)<input type="number" data-pk="staffDelay" data-t="num" value="${P.staffDelay}"></label>
      <label class="fld">On demand: close a lane after quiet (min)<input type="number" data-pk="staffClose" data-t="num" value="${P.staffClose}"></label>
    </div><p class="note" style="margin-bottom:0">On demand opens another lane when the expected wait passes 70% of the target in Passengers → Service targets, and closes one when it stays under a quarter of it. Desks given to each flight are set per airline (Schedule → Airlines) or per flight (⚙).</p></div>`;
  html += grp('Check-in desks and self bag drops', 'counter', ['Mode', 'Pos.', 'Hours', 's/pax', 's/bag', 'Fail %', 'MTBF h', 'Fix min'], scn.counters.map(o => row('counter', o, [`<select data-o="counter|${esc(o.id)}|mode|str"><option value="manual" ${o.mode === 'manual' ? 'selected' : ''}>Agent</option><option value="sbd" ${o.mode === 'sbd' ? 'selected' : ''}>SBD</option><option value="closed" ${o.mode === 'closed' ? 'selected' : ''}>Closed</option></select>`, opsIn(o, 'counter', 'positions', 'int', o.positions, '', 'min="1" max="4"'), hoursIn(o, 'counter'), opsIn(o, 'counter', 'tPax', 'num', o.tPax), opsIn(o, 'counter', 'tBag', 'num', o.tBag), opsIn(o, 'counter', 'failRate', 'pct', pct(o.failRate))].concat(relIn(o, 'counter', o.mode === 'sbd')))));
  html += grp('Bag tag kiosks', 'kiosk', ['On', 'Hours', 's/pax', 's/tag', 'Fail %', 'MTBF h', 'Fix min'], scn.kiosks.map(o => row('kiosk', o, [opsChk(o, 'kiosk', 'active'), hoursIn(o, 'kiosk'), opsIn(o, 'kiosk', 'tPax', 'num', o.tPax), opsIn(o, 'kiosk', 'tBag', 'num', o.tBag), opsIn(o, 'kiosk', 'failRate', 'pct', pct(o.failRate))].concat(relIn(o, 'kiosk', true)))), true);
  const kinds = [...new Set<any>(scn.stations.map(o => o.kind + (o.flow === 'arr' ? ':arr' : '')))];
  for (const k of kinds) {
    const [kind, fl] = k.split(':'), list = scn.stations.filter(o => o.kind === kind && ((o.flow === 'arr') === (fl === 'arr'))), T = S.STATION_TYPES[kind];
    const hasT = kind !== 'arrdoor' && kind !== 'carousel', isGate = kind === 'gate', rel = !!S.RELIAB[kind];
    const head = hasT ? ['On', isGate ? 'Scanners' : 'Pos.', 'Hours', 's/pax', 'Problem %'].concat(rel ? ['MTBF h', 'Fix min'] : []) : ['On', kind === 'carousel' ? 'Bags/min' : 'Stand'];
    html += grp(T.name + (fl === 'arr' ? ' (arrivals)' : list.length > 1 ? 's' : ''), 'station:' + k, head, list.map(o => row('station', o, hasT ? [opsChk(o, 'station', 'active'), opsIn(o, 'station', 'positions', 'int', o.positions, '', 'min="1" max="4"'), isGate ? '<span class="note" title="Gates open for their flights">flights</span>' : hoursIn(o, 'station'), opsIn(o, 'station', 'tPax', 'num', o.tPax), opsIn(o, 'station', 'failRate', 'pct', pct(o.failRate))].concat(rel ? relIn(o, 'station', true) : []) : [opsChk(o, 'station', 'active'), kind === 'carousel' ? opsIn(o, 'station', 'feedRate', 'num', o.feedRate) : `<select data-o="station|${esc(o.id)}|mode|str"><option value="bridge" ${o.mode !== 'bus' ? 'selected' : ''}>Bridge</option><option value="bus" ${o.mode === 'bus' ? 'selected' : ''}>Bus</option></select>`])), true);
  }
  html += grp('Queues', 'queue', ['Next party goes to', 'Cap. override'], scn.queues.map(o => row('queue', o, [`<select data-o="queue|${esc(o.id)}|dispatch|str">${Object.entries<any>(S.DISPATCH).map(([k, l]) => `<option value="${k}" ${(o.dispatch || 'free') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`, opsIn(o, 'queue', 'capOverride', 'int', o.capOverride || 0)])));
  html += grp('Shops, food, toilets, lounges', 'venue', ['Open', 'Hours', 'Capacity', 'Spend €'], scn.venues.map(o => row('venue', o, [opsChk(o, 'venue', 'active'), hoursIn(o, 'venue'), o.kind === 'toilet' ? `L ${opsIn(o, 'venue', 'capF', 'int', o.capF, 'xs', 'title="Ladies\' places"')} G ${opsIn(o, 'venue', 'capM', 'int', o.capM, 'xs', 'title="Gents\' places"')}` : opsIn(o, 'venue', 'capacity', 'int', o.capacity), o.kind === 'shop' || o.kind === 'food' ? opsIn(o, 'venue', 'spend', 'num', o.spend) : ''])), true);
  html += grp('Stairs, escalators, lifts', 'connector', ['In service'], scn.connectors.map(o => row('connector', o, [opsChk(o, 'connector', 'active')])), true);
  el.innerHTML = `<div class="ops">${html}</div>`; markOpsRow();
}
function markOpsRow() { const el = $('p-ops'); if (!el || el.hidden) return; el.querySelectorAll('tr[data-oid]').forEach(tr => tr.classList.toggle('sel', isSelected({ type: tr.dataset.ot, id: tr.dataset.oid }))); }
$('p-ops').addEventListener('change', (ev: any) => {
  const t = ev.target;
  if (t.dataset.pk) { pushUndo(); scn.params[t.dataset.pk] = convert(t.value, t.dataset.t); commit('ops', { noUndo: true }); return; }
  if (!t.dataset.o) return; const [type, id, p, ty] = t.dataset.o.split('|'), o = findObj(type, id); if (!o) return;
  pushUndo(); let v = ty === 'bool' ? t.checked : convert(t.value, ty); if (p === 'positions') v = Math.max(1, Math.min(4, v)); o[p] = v;
  if (type === 'venue' && (p === 'capF' || p === 'capM')) { o.capF = Math.max(0, o.capF | 0); o.capM = Math.max(0, o.capM | 0); o.capacity = Math.max(1, o.capF + o.capM); }
  if (p === 'hours') { const P = S.parseHours(v); t.classList.toggle('bad', !!(P && P.bad)); if (P && P.bad) toast('Hours not understood: use auto, demand, closed or 05:00-09:00@2, 09:00-12:00'); }
  commit('ops', { noUndo: true });
});
$('p-ops').addEventListener('click', (ev: any) => {
  const b = ev.target.closest('[data-bulk]');
  if (b) { const [key, on] = b.dataset.bulk.split('|'), [type, k] = key.split(':'); const list = type === 'station' ? scn.stations.filter(o => o.kind + (o.flow === 'arr' ? ':arr' : '') === key.slice(8)) : coll(type); pushUndo(); list.forEach(o => { o.active = on === 'on'; }); commit('ops', { noUndo: true }); renderOps(); return; }
  const a = ev.target.closest('a[data-loc]'); if (a) { ev.preventDefault(); const tr = a.closest('tr'), s = { type: tr.dataset.ot, id: tr.dataset.oid }; const o = findObj(s.type, s.id); if (o && s.type !== 'connector') { activeLv = lvOfO(o); syncLvSel(); } setSel(s); centreOn(s); }
});

// ---- Edit menu and shortcuts
const editMenu = $('editMenu');
$('bEdit').onclick = e => { e.stopPropagation(); $('fileMenu').classList.remove('open'); editMenu.classList.toggle('open'); editMenu.querySelectorAll('button[data-act]').forEach(b => { const a = b.dataset.act; b.disabled = (a === 'undo' && !undoStack.length) || (a === 'redo' && !redoStack.length) || (['dup', 'del', 'rot', 'all'].includes(a) && mode !== 'design') || (['dup', 'del', 'rot', 'none'].includes(a) && !selList().length); }); };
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
function showHtml(title, html) { $('hTitle').textContent = title; $('hBody').innerHTML = html; $('hModal').classList.add('on'); }
$('hClose').onclick = () => $('hModal').classList.remove('on');
$('hModal').addEventListener('click', (e: any) => { if (e.target === $('hModal')) $('hModal').classList.remove('on'); });
function showModules() {
  if (!kernel) return toast('Modules are still loading');
  const L = kernel.list(), name = { ready: 'ready', preview: 'preview', planned: 'planned' };
  showHtml('Modules', `<p class="note" style="margin-top:0">The simulator is built from modules that share one scenario file, one event bus and one results panel. New ones plug in the same way (see docs/MODULE-SDK.md).</p>
    <table><thead><tr><th>Module</th><th>Status</th><th>What it does</th></tr></thead><tbody>${L.map(m => `<tr><td><b>${esc(m.name)}</b><br><small>${esc(m.id)} ${esc(m.version)}</small></td><td><span class="st ${m.status}">${name[m.status]}</span>${m.error ? `<br><small style="color:var(--bad)">${esc(m.error)}</small>` : ''}</td><td>${esc(m.summary)}</td></tr>`).join('')}</tbody></table>
    <p class="note"><b>Ready</b>: in use. <b>Preview</b>: works; check its figures before relying on them. <b>Planned</b>: specified, interfaces fixed, not built yet.</p>`);
}
// ---- project library (desktop): projects → versions of the scenario → runs with their results
let libProject = null, libVersion = null;
async function showLibrary() {
  if (!DESKTOP) return toast('The project library is in the desktop app');
  const L = DESKTOP.library, projects = await L.listProjects();
  if (!libProject && projects[0]) libProject = projects[0].id;
  const versions = libProject ? await L.listVersions(libProject) : [], runs = libProject ? await L.listRuns(libProject) : [];
  const when = t => new Date(t).toLocaleString();
  showHtml('Project library', `<div class="lib"><div><div class="row"><input id="libNew" placeholder="New project name" style="flex:1"><button class="btn sm" id="libAdd">Add</button></div>
    <ul id="libP">${projects.map(p => `<li data-p="${esc(p.id)}" class="${p.id === libProject ? 'on' : ''}"><b>${esc(p.name)}</b><small>changed ${esc(when(p.updatedAt))}</small></li>`).join('') || '<li class="note">No projects yet</li>'}</ul></div>
    <div><div class="row"><input id="libLabel" placeholder="Label for a new version, e.g. 12 desks, winter peak" style="flex:1" ${libProject ? '' : 'disabled'}><button class="btn pri sm" id="libSave" ${libProject ? '' : 'disabled'}>Save current layout</button></div>
    <h3>Versions</h3><table><tbody>${versions.map(v => `<tr><td><b>${esc(v.label)}</b><br><small>${esc(when(v.createdAt))}${v.author ? ' · ' + esc(v.author) : ''} · v${esc(v.appVersion)}</small></td><td style="text-align:right"><button class="btn sm" data-open="${esc(v.id)}">Open</button></td></tr>`).join('') || '<tr><td class="note">No versions saved yet</td></tr>'}</tbody></table>
    <h3>Runs</h3><table><tbody>${runs.map(r => { const v = versions.find(x => x.id === r.versionId); return `<tr><td>${esc(v ? v.label : '?')}<br><small>${esc(when(r.createdAt))} · ${esc(r.where)}</small></td><td class="n">${r.summary ? `${r.summary.passengers} pax · ${r.summary.missedFlight} missed${r.summary.securityP95 != null ? ` · security p95 ${r.summary.securityP95} min` : ''}` : esc(r.status)}</td></tr>`; }).join('') || '<tr><td class="note">Results are saved here when you run the whole day after opening or saving a version.</td></tr>'}</tbody></table></div></div>
    <p class="note">Kept on this computer${(await DESKTOP.sync.status()).url ? ' and synced with the server' : ''}. Versions are never overwritten: each save is a new version.</p>`);
  $('libAdd').onclick = async () => { const n = $('libNew').value.trim(); if (!n) return; const p = await L.createProject(n); libProject = p.id; showLibrary(); };
  $('libP').onclick = e => { const li = e.target.closest('li[data-p]'); if (li) { libProject = li.dataset.p; showLibrary(); } };
  $('libSave').onclick = async () => { const v = await L.saveVersion(libProject, JSON.parse(JSON.stringify(scn)), $('libLabel').value.trim() || scn.name || 'Untitled', '', libVersion || undefined); libVersion = v.id; toast('Saved as a new version'); showLibrary(); };
  $('hBody').querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { const v = await L.getVersion(b.dataset.open); if (!v) return; loadScenario(v.scenario); libVersion = v.id; $('hModal').classList.remove('on'); toast('Opened "' + v.label + '"'); });
}
async function saveVersionPrompt() {
  if (!DESKTOP) return;
  if (!libProject) return showLibrary();
  const v = await DESKTOP.library.saveVersion(libProject, JSON.parse(JSON.stringify(scn)), scn.name || 'Untitled', '', libVersion || undefined); libVersion = v.id; toast('Saved a new version to the library');
}
// a whole-day run on the desktop is kept with the version it was made from
async function keepRun(R) { if (DESKTOP && libProject && libVersion) { try { await DESKTOP.library.saveRun(libProject, libVersion, R, scn.params.seed); } catch (e) { console.warn(e); } } }
async function showServer() {
  if (!DESKTOP) return;
  const st = await DESKTOP.sync.status();
  showHtml('Server connection', `<p class="note" style="margin-top:0">Optional. The app works on its own; with a server, projects, versions and results are shared with colleagues and kept centrally. Ask the administrator for the address and your token.</p>
    <div class="grid2"><label class="fld">Server address<input id="svUrl" placeholder="https://sim.example.si" value="${esc(st.url || '')}"></label><label class="fld">Your token<input id="svTok" type="password" placeholder="from the administrator"></label>
    <label class="fld">Sync every (s, 0 = by hand)<input id="svEvery" type="number" value="120"></label></div>
    <div class="row"><button class="btn pri sm" id="svSave">Save</button><button class="btn sm" id="svNow">Sync now</button><button class="btn sm" id="svOff">Disconnect</button></div>
    <p class="note" id="svState">${st.lastOk ? 'Last synced ' + esc(new Date(st.lastOk).toLocaleString()) : 'Not synced yet'}${st.lastError ? ' · last problem: ' + esc(st.lastError) : ''}</p>`);
  $('svSave').onclick = async () => { await DESKTOP.sync.configure($('svUrl').value.trim(), $('svTok').value.trim(), +$('svEvery').value || 0); toast('Server saved'); };
  $('svOff').onclick = async () => { await DESKTOP.sync.configure('', '', 0); toast('Disconnected: working on this computer only'); showServer(); };
  $('svNow').onclick = async () => { $('svState').textContent = 'Syncing…'; const r = await DESKTOP.sync.now(); $('svState').textContent = r.ok ? `Done: sent ${r.pushed}, received ${r.pulled}` : 'Could not sync: ' + r.error; };
}
if (DESKTOP) {
  document.querySelectorAll<HTMLElement>('.desk-only').forEach(b => { b.hidden = false; });
  DESKTOP.onMenu(a => { if (a === 'library') showLibrary(); if (a === 'saveVersion') saveVersionPrompt(); if (a === 'server') showServer(); });
}
function rotateSel(deg) { const L = selList(); if (!L.length || mode !== 'design') return; pushUndo(); for (const s of L) { const o = findObj(s.type, s.id); if (o) { const keep = sel; sel = s; rotateObj(o, deg); sel = keep; } } commit('layout', { noUndo: true }); }
function showKeys() {
  $('mTitle').textContent = 'Keyboard shortcuts'; $('mNote').textContent = ''; $('mSave').hidden = true;
  $('mText').value = ['Workspaces    D  Design      S  Simulate (not in Walk view)', 'Views         1  Plan        2  3D        3  Walk        0  Fit floor', '', 'Design tools  V  Select      H  Pan (or hold Space, or right-drag)', '              M  Measure     D  Dimension (prints on drawings)', '              W  Draw wall   Q  Draw queue     E  Draw exit path', '              G  Snap to grid on/off', '', 'Selection     Shift+click  add or remove     drag on empty space  box select', '              Ctrl+A  everything on this floor     Esc  clear', '              Arrows  nudge 0.1 m (Shift: 1 m)     R  rotate 15° (Shift: back)', '              Ctrl+D  duplicate     Delete  remove', '', 'Edit          Ctrl+Z  undo     Ctrl+Shift+Z or Ctrl+Y  redo', '', 'Simulate      Space  play/pause     Home  restart the day     F  follow a random passenger', 'Walk view     W A S D  move     Shift  run     Esc  release the mouse'].join('\n');
  $('modal').classList.add('on');
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), lastHud = 0, lastRes = 0, lastHeat = 0;
function frame(now) {
  const dtR = Math.min(0.1, (now - last) / 1000); last = now;
  doScrub();
  if (playing && sim && mode === 'sim') {
    sim.runUntil(sim.t + dtR * speed, 30);
    if (sim.finished()) { playing = false; updatePlayBtn(); toast('Day finished · see Results'); renderResults(true); }
  }
  if (follow) followStep(dtR);
  if (view === 'walk') { if (!follow) walkStep(dtR); updateWalkCam(); } else if (view === 'orbit') updateOrbitCam();
  updateDynamic();
  drawOverlay();
  if (flowMap && view === 'plan') renderFlowMap(); else if (isCine() && composer) { aoCam.copy(camPersp); aoCam.layers.set(0); composer.render(); } else renderer.render(scene, view === 'plan' ? camPlan : camPersp); frames++;
  if (now - lastHud > 200) { hud(); lastHud = now; if (follow) renderFollow(); }
  if (now - lastRes > 1500) { lastRes = now; if (mode === 'sim' && !$('p-results').hidden) renderResults(); if (sel && sel.type === 'queue' && playing) { const c = $('selCard'); if (c && !c.contains(document.activeElement)) renderSelCard(); } }
  if (heatMode !== 'off' && now - lastHeat > (heatMode === 'now' || heatMode === 'flow' ? 250 : 1000)) { lastHeat = now; if (heatMode === 'now' || heatMode === 'flow') updateLiveHeat(); else updateHeat(); }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- init
new ResizeObserver(resize).observe($('stage'));
resize(); fitPlan();
buildStatic(); resetSim();
applyQuality(); buildStatic(); computeFlightColors();
renderLayout(); renderFlights(false); renderPax(); legend(); syncLvSel();
{ let m0 = 'design'; try { m0 = localStorage.getItem('checkin-sim-mode') || 'design'; } catch (e) { } mode = ''; setMode(m0 === 'sim' ? 'sim' : 'design'); setToolUI('select'); }
requestAnimationFrame(frame);
(window as any).__app = { screenOf: (x, y, z) => { const r = canvas.getBoundingClientRect(); _pv.set(x, y, z).project(view === 'plan' ? camPlan : camPersp); return [r.left + (_pv.x + 1) / 2 * r.width, r.top + (1 - _pv.y) / 2 * r.height]; }, get followState() { return follow && { id: follow.id, m: follow.m, inspect: !!follow.inspect }; }, get planPos() { return [plan.cx, plan.cz, plan.zoom]; }, lookAt: (x, z, zoom) => { plan.cx = x; plan.cz = z; if (zoom) plan.zoom = zoom; updatePlanCam(); }, get flowMap() { return flowMap; }, setFlowMap, flowMapImage, resetSim: () => resetSim(0), get kernel() { return kernel; }, showModules, showLibrary, showTemplates, showProblems, repeatRunsDialog, exportTablesCsv, get lastCsvZip() { return lastCsvZip; }, get lastReps() { return lastReps; }, modelState(id) { return (MODELS[id] || {}).state || 'none'; }, findObj, renderPalette, get frames() { return frames; }, htmlReport, keepBaseline, get lastReport() { return lastReportHtml; }, get recorded() { return recorded; }, toggleRecord, liveHeatCells() { if (!LIVE.mesh) return -1; let n = 0; const d = LIVE.tex.image.data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; }, get geo() { return ana.geo; }, get composer() { return composer; }, get follow() { return follow; }, startFollow, followRandom, stopFollow, findParty, setQuality, drawPath(points) { startDraw('path'); for (const p of points) drawClick(p, false); finishDraw(); return sel && sel.id; }, drawQueue(points) { startDraw('queue'); for (const p of points) drawClick(p, false); finishDraw(); return sel && sel.id; }, get flightCol() { return flightCol; }, get ana() { return ana; }, select(type, id) { setSel({ type, id }); }, drawWall(points, kind) { pushUndo(); const w = { id: newId('W', scn.walls), kind: kind || 'wall', level: activeLv, points, thickness: 0.2 }; scn.walls.push(w); commit('layout', { noUndo: true }); return w.id; }, version: APP_VERSION, setLv(l) { activeLv = l; syncLvSel(); renderLayout(); }, get sim() { return sim; }, get scn() { return scn; }, updatePlanCam, sizeLabels, setSel, setView, togglePlay, fitPlan, plan, orbit, walk, runDayFast, renderResults, showTab, setMode, openDrawing, importParams, DRW, get mode() { return mode; }, addObject, get multi() { return multi; }, get selList() { return selList(); }, setTool, get tool() { return tool; }, alignSel, selectAllOnFloor, undo, redo, get measure() { return measure; }, renderOps, get units() { return units; } };
