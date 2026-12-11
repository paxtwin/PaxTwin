// Graphics helpers for the realistic look: people with jointed limbs, luggage, procedural textures.
// Kept apart from app.js so the look can be improved without touching the editor or the simulation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- geometry helpers
// paint every vertex of a geometry one colour (multiplied with the per-instance colour in the shader)
function tint(g, r, gg, b) {
  g = g.index ? g : g; const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}
const clean = g => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g.index ? g : g; };
const merge = parts => { const gs = parts.map(p => { let g = p.index ? p : p; if (!g.index) g = g; return clean(g); }); const idx = gs.every(g => g.index); return mergeGeometries(idx ? gs : gs.map(g => g.index ? g.toNonIndexed() : g)); };
const W = (g) => tint(g, 1, 1, 1);

// ---------------------------------------------------------------- people
// Body parts are separate instanced meshes so legs and arms can swing. Every part's origin is its joint.
// Sizes are for a 1.75 m adult; children are the same figure scaled down.
export const BODY = { hip: 0.9, hipW: 0.095, shoulderY: 0.47, shoulderW: 0.205, thigh: 0.46, shin: 0.44, arm: 0.6 };
export function humanGeometries() {
  // torso: a lathe profile (hips → waist → chest → shoulders → neck), squashed front-to-back
  const prof = [[0.0, 0.0], [0.155, 0.0], [0.168, 0.07], [0.158, 0.17], [0.148, 0.26], [0.172, 0.37], [0.19, 0.44], [0.175, 0.49], [0.11, 0.535], [0.055, 0.56], [0.0, 0.565]].map(p => new THREE.Vector2(p[0], p[1]));
  const torso = new THREE.LatheGeometry(prof, 18); torso.scale(1.08, 1, 0.66); W(torso);
  // collar/coat hem detail: a slightly wider ring at the hips so jackets read as clothing
  const hem = new THREE.CylinderGeometry(0.172, 0.178, 0.05, 18, 1, true).translate(0, 0.03, 0); hem.scale(1.08, 1, 0.68); tint(hem, 0.82, 0.82, 0.82);
  const torsoG = merge([torso, hem]);
  // head and neck: skin coloured by the instance colour
  const skull = new THREE.SphereGeometry(0.098, 18, 14); skull.scale(0.9, 1.14, 1.0); skull.translate(0, 0.715, 0.008);
  const neck = new THREE.CylinderGeometry(0.048, 0.055, 0.12, 12).translate(0, 0.6, 0);
  const ears = [-1, 1].map(sd => W(new THREE.SphereGeometry(0.022, 8, 6).scale(0.45, 1, 0.8).translate(sd * 0.088, 0.712, 0.0)));
  const headG = merge([W(skull), W(neck), ...ears]);
  // hair: a cap over the top and back of the head, a little larger than the skull so it never cuts into it
  const cap = new THREE.SphereGeometry(0.1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56); cap.scale(0.97, 1.2, 1.1); cap.rotateX(-0.55); cap.translate(0, 0.722, 0.0);
  const hairG = W(cap);
  // longer hair (shoulder length): the cap plus a fall down the back of the head and neck
  const cap2 = new THREE.SphereGeometry(0.104, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6); cap2.scale(0.98, 1.2, 1.12); cap2.rotateX(-0.5); cap2.translate(0, 0.724, 0.0);
  const fall = new THREE.CylinderGeometry(0.094, 0.11, 0.2, 16, 1, true, Math.PI * 0.5, Math.PI); fall.scale(1, 1, 0.9); fall.translate(0, 0.62, -0.012);
  const hairLG = merge([W(cap2), W(fall)]);
  // legs: thigh from the hip joint, shin from the knee joint with the shoe on it
  const thighG = W(new THREE.CylinderGeometry(0.083, 0.064, BODY.thigh, 12).translate(0, -BODY.thigh / 2, 0));
  const shin = W(new THREE.CylinderGeometry(0.062, 0.048, BODY.shin - 0.05, 12).translate(0, -(BODY.shin - 0.05) / 2, 0));
  const shoe = tint(new RoundedBoxGeometry(0.1, 0.075, 0.27, 2, 0.03).translate(0, -BODY.shin + 0.037, 0.055), 0.16, 0.15, 0.15);
  const shinG = merge([shin, shoe]);
  // arm: sleeve from the shoulder, with a hand in the same colour family (darkened so it reads as a hand or glove)
  const sleeve = W(new THREE.CylinderGeometry(0.056, 0.046, BODY.arm - 0.08, 10).translate(0, -(BODY.arm - 0.08) / 2, 0));
  const hand = tint(new THREE.SphereGeometry(0.044, 10, 8).scale(0.8, 1.3, 0.6).translate(0, -BODY.arm + 0.03, 0), 0.95, 0.95, 0.95);
  const armG = merge([sleeve, hand]);
  return { torso: torsoG, head: headG, hair: hairG, hairL: hairLG, thigh: thighG, shin: shinG, arm: armG };
}
// natural clothing and hair colours (winter in Central Europe: mostly dark coats, some light ones)
const hex = a => a.map(c => new THREE.Color(c));
export const PALETTE = {
  coat: hex(['#23262b', '#2f3a48', '#4a3b30', '#6e5f4e', '#1d2633', '#7d8086', '#5a2b2c', '#2e4436', '#bdb4a5', '#43536e', '#5e3a46', '#d6cfc2', '#8a5a3a', '#30343a', '#a3a7ad']),
  trousers: hex(['#1b2029', '#283241', '#3b4b63', '#4a3f36', '#5f646b', '#1f2125', '#584e40', '#2e3a52']),
  hair: hex(['#17120e', '#2c2018', '#4a3426', '#6e5038', '#a88458', '#8f8f8f', '#cfc6b6', '#241a14', '#3a2a20']),
  skin: hex(['#f1c9a8', '#e0b08c', '#c48b64', '#8d5b3e', '#5e3a28', '#eec1a0']),
  luggage: hex(['#1f2226', '#24324a', '#5b6068', '#9aa0a6', '#5a2328', '#3d4a35', '#c9b48c', '#2b2b2b', '#6a2f5a', '#1d4d6a'])
};
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const pick = (arr, a, b) => arr[Math.floor(hash(a, b) * arr.length) % arr.length];
export { hash };

// write one 4×4 instance matrix: translate(x,y,z) · rotateY(yaw as sn/cs) · rotateX(pitch) · scale(s)
export function setM(a, o, x, y, z, sn, cs, pitch, s) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  a[o] = cs * s; a[o + 1] = 0; a[o + 2] = -sn * s; a[o + 3] = 0;
  a[o + 4] = sn * sp * s; a[o + 5] = cp * s; a[o + 6] = cs * sp * s; a[o + 7] = 0;
  a[o + 8] = sn * cp * s; a[o + 9] = -sp * s; a[o + 10] = cs * cp * s; a[o + 11] = 0;
  a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
}
// pose one person. out: the instanced meshes' matrix arrays and their next free slot (n).
// pose: 'stand' | 'walk' | 'sit' | 'push'; phase in radians; amp = stride size (0…0.5)
export function poseHuman(out, x, y, z, sn, cs, s, pose, phase, amp, longHair?) {
  const B = BODY, sit = pose === 'sit';
  const hipY = y + (sit ? 0.47 : B.hip * s + (pose === 'walk' ? Math.abs(Math.cos(phase)) * 0.018 * amp * 4 * s : 0));
  const rx = cs, rz = -sn; // body's right-hand direction
  const lean = pose === 'walk' ? -0.04 - amp * 0.06 : pose === 'push' ? -0.16 : sit ? 0.05 : 0;
  const put = (k, px, py, pz, pitch) => { const m = out[k]; if (m.n >= m.cap) return; setM(m.a, m.n * 16, px, py, pz, sn, cs, pitch, s); m.n++; };
  put('torso', x, hipY, z, lean); put('head', x, hipY, z, lean); put(longHair && out.hairL ? 'hairL' : 'hair', x, hipY, z, lean);
  for (const side of [-1, 1]) {
    // legs
    let th, fl;
    if (sit) { th = -1.45; fl = -1.4; }
    else if (pose === 'walk' || pose === 'push') { const w = phase + (side > 0 ? Math.PI : 0); th = -amp * Math.sin(w); fl = Math.max(0, Math.sin(w - 1.1)) * amp * 1.6; }
    else { th = side * 0.02; fl = 0; }
    const hx = x + rx * B.hipW * side * s, hz = z + rz * B.hipW * side * s;
    put('thigh', hx, hipY, hz, th);
    const st = Math.sin(th), ct = Math.cos(th), L = B.thigh * s;
    const kx = hx - L * sn * st, ky = hipY - L * ct, kz = hz - L * cs * st;
    put('shin', kx, ky, kz, sit ? 0 : th + fl);
    // arms
    let ar;
    if (sit) ar = -0.55; else if (pose === 'push') ar = -1.05; else if (pose === 'walk') ar = amp * 0.9 * Math.sin(phase + (side > 0 ? Math.PI : 0)); else ar = 0.04;
    const sy = hipY + Math.cos(lean) * B.shoulderY * s, sx = x + rx * B.shoulderW * side * s + sn * Math.sin(-lean) * 0.1, sz = z + rz * B.shoulderW * side * s + cs * Math.sin(-lean) * 0.1;
    put('arm', sx, sy, sz, ar);
  }
}

// ---------------------------------------------------------------- luggage
export function luggageGeometries() {
  // wheeled suitcase standing upright: shell, telescopic handle, grip, four wheels
  const shell = W(new RoundedBoxGeometry(0.4, 0.58, 0.24, 3, 0.05).translate(0, 0.34, 0));
  const ribs = tint(new THREE.BoxGeometry(0.405, 0.012, 0.245).translate(0, 0.25, 0), 0.82, 0.82, 0.82);
  const ribs2 = tint(new THREE.BoxGeometry(0.405, 0.012, 0.245).translate(0, 0.43, 0), 0.82, 0.82, 0.82);
  const rodL = tint(new THREE.CylinderGeometry(0.009, 0.009, 0.42, 6).translate(-0.07, 0.83, -0.1), 0.25, 0.25, 0.25);
  const rodR = tint(new THREE.CylinderGeometry(0.009, 0.009, 0.42, 6).translate(0.07, 0.83, -0.1), 0.25, 0.25, 0.25);
  const grip = tint(new RoundedBoxGeometry(0.17, 0.03, 0.035, 2, 0.012).translate(0, 1.04, -0.1), 0.12, 0.12, 0.12);
  const wheels = [[-0.15, -0.08], [0.15, -0.08], [-0.15, 0.08], [0.15, 0.08]].map(([wx, wz]) => tint(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 10).rotateZ(Math.PI / 2).translate(wx, 0.028, wz), 0.08, 0.08, 0.08));
  const suitcase = merge([shell, ribs, ribs2, rodL, rodR, grip, ...wheels]);
  // cabin trolley bag, smaller and softer
  const cabin = merge([W(new RoundedBoxGeometry(0.34, 0.48, 0.21, 3, 0.06).translate(0, 0.29, 0)), tint(new RoundedBoxGeometry(0.2, 0.06, 0.03, 2, 0.012).translate(0, 0.33, 0.115), 0.75, 0.75, 0.75),
    ...[[-0.12, -0.07], [0.12, -0.07]].map(([wx, wz]) => tint(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 10).rotateZ(Math.PI / 2).translate(wx, 0.024, wz), 0.08, 0.08, 0.08))]);
  // backpack worn high on the back (the item point is behind the person)
  const pack = merge([W(new RoundedBoxGeometry(0.3, 0.42, 0.16, 3, 0.06).translate(0, 1.13, 0)), tint(new RoundedBoxGeometry(0.24, 0.16, 0.06, 2, 0.025).translate(0, 1.02, -0.09), 0.85, 0.85, 0.85)]);
  // bag lying on a trolley
  const flat = W(new RoundedBoxGeometry(0.44, 0.24, 0.6, 3, 0.05));
  // airport baggage trolley: steel frame, basket, handle bar, wheels
  const steel = (g) => tint(g, 1, 1, 1);
  const trolley = merge([
    steel(new THREE.BoxGeometry(0.56, 0.03, 0.95).translate(0, 0.2, 0)),
    steel(new THREE.BoxGeometry(0.03, 0.75, 0.03).translate(-0.27, 0.55, -0.45)), steel(new THREE.BoxGeometry(0.03, 0.75, 0.03).translate(0.27, 0.55, -0.45)),
    tint(new THREE.CylinderGeometry(0.022, 0.022, 0.6, 10).rotateZ(Math.PI / 2).translate(0, 0.95, -0.5), 0.25, 0.25, 0.28),
    steel(new THREE.BoxGeometry(0.56, 0.35, 0.02).translate(0, 0.38, 0.47)),
    ...[[-0.24, -0.4], [0.24, -0.4], [-0.24, 0.4], [0.24, 0.4]].map(([wx, wz]) => tint(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 12).rotateZ(Math.PI / 2).translate(wx, 0.07, wz), 0.1, 0.1, 0.1))
  ]);
  return { suitcase, cabin, pack, flat, trolley };
}

// ---------------------------------------------------------------- procedural textures
function canvasTex(w, h, draw, srgb = true, rep = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function noise(g, w, h, n, alpha, light, rnd) { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${light ? '255,255,255' : '0,0,0'},${alpha * rnd()})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } }
export function textures(mulberry) {
  const r = mulberry(11);
  return {
    // painted plaster: off-white with very faint mottling
    plaster: canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#ece8e1'; g.fillRect(0, 0, w, h); noise(g, w, h, 14000, 0.05, false, r); noise(g, w, h, 8000, 0.06, true, r); }),
    // brushed stainless steel: fine horizontal streaks
    brushed: canvasTex(512, 64, (g, w, h) => { g.fillStyle = '#b8bcc0'; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { const y = r() * h, l = 40 + r() * 300; g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '40,44,48'},${0.05 + r() * 0.12})`; g.fillRect(r() * w, y, l, 1); } }),
    // warm wood laminate for counter fronts
    wood: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#9a7048'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 220; i++) { const y = r() * h; g.strokeStyle = `rgba(${r() < 0.5 ? '60,38,20' : '190,150,110'},${0.08 + r() * 0.18})`; g.lineWidth = 0.5 + r() * 2.5; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 3 + (r() - 0.5) * 2); g.stroke(); }
      g.fillStyle = 'rgba(30,20,10,.25)'; for (let i = 1; i < 4; i++) g.fillRect(0, i * h / 4, w, 2);
    }),
    // light grey solid-surface counter top
    stone: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#d9d7d2'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.12, false, r); noise(g, w, h, 3000, 0.15, true, r); }),
    // dark rubber conveyor belt with ribs
    rubber: canvasTex(64, 256, (g, w, h) => { g.fillStyle = '#25272a'; g.fillRect(0, 0, w, h); g.fillStyle = '#1a1b1d'; for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 6); }),
    // acoustic ceiling tiles
    ceiling: canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#f2f1ee'; g.fillRect(0, 0, w, h); noise(g, w, h, 9000, 0.06, false, r); g.strokeStyle = 'rgba(150,150,150,.45)'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke(); } }),
    // asphalt outside the building
    asphalt: canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#4c4f53'; g.fillRect(0, 0, w, h); noise(g, w, h, 30000, 0.25, false, r); noise(g, w, h, 18000, 0.18, true, r); }),
    // belt fabric for queue barriers
    webbing: canvasTex(128, 16, (g, w, h) => { g.fillStyle = '#1c2742'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.08)'; for (let x = 0; x < w; x += 3) g.fillRect(x, 0, 1, h); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 1, w, 1); g.fillRect(0, h - 2, w, 1); })
  };
}
// a flight information screen showing the scenario's own departures
export function fidsTexture(flights, title) {
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#0a1a3a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd84a'; g.font = '700 44px system-ui, sans-serif'; g.fillText(title || 'Departures', 28, 58);
    g.font = '600 30px ui-monospace, Menlo, monospace';
    const rows = flights.slice(0, 9);
    rows.forEach((f, i) => { const y = 112 + i * 44; g.fillStyle = i % 2 ? 'rgba(255,255,255,.04)' : 'rgba(255,255,255,.09)'; g.fillRect(16, y - 32, w - 32, 42); g.fillStyle = '#ffffff'; g.fillText(f.std || '', 28, y); g.fillText(String(f.id || '').slice(0, 8), 150, y); g.fillText(String(f.to || (f.schengen === false ? 'Non-Schengen' : 'Schengen')).slice(0, 14), 330, y); g.fillStyle = '#7fd1ff'; g.fillText(f.gateName || '', 680, y); g.fillStyle = '#9be37a'; g.fillText('On time', 800, y); });
  }, true, false);
}
// a small backlit sign with text (counter headers, gate numbers, venue names)
export function signTexture(text, bg, fg) {
  return canvasTex(512, 128, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = '700 74px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(String(text).slice(0, 14), w / 2, h / 2 + 4); }, true, false);
}
// kiosk screen
export function kioskTexture() {
  return canvasTex(256, 320, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0f4c81'); gr.addColorStop(1, '#0a2f52'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '700 30px system-ui'; g.fillText('Bag tag', 22, 60); g.font = '400 18px system-ui'; g.fillText('Scan your boarding pass', 22, 96); g.fillStyle = '#ffd84a'; g.fillRect(22, 220, w - 44, 54); g.fillStyle = '#0a2f52'; g.font = '700 22px system-ui'; g.fillText('Start', w / 2 - 26, 255); }, true, false);
}
// a neutral advertising poster (no brands)
export function posterTexture(i) {
  const sets = [['#0f3d3e', '#e3c770', 'Fly further'], ['#3b1f4a', '#f2a6c8', 'Duty free'], ['#1d3557', '#a8dadc', 'Explore Slovenia'], ['#5a2a1d', '#f4d6a0', 'Coffee to go']];
  const [bg, fg, txt] = sets[i % sets.length];
  return canvasTex(256, 512, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, bg); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.beginPath(); g.arc(w * 0.62, h * 0.34, w * 0.36, 0, 7); g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1; g.font = '800 38px system-ui'; g.fillText(txt, 20, h - 70); g.font = '400 18px system-ui'; g.fillStyle = '#fff'; g.fillText('Terminal shops', 20, h - 36); }, true, false);
}
