// Flow map: the plan as white outlines on black with only the heat map on it, no people drawn.
// A presentation of the same run (the simulation underneath still moves every person); used live in the
// plan view, as a PNG, and in the HTML report.
import * as THREE from 'three';

// dark-background colour scale (perceptually even, like "inferno"): value 0…1 → RGBA
export const FM_STOPS: [number, number[]][] = [[0, [24, 10, 70, 0]], [0.06, [44, 14, 112, 120]], [0.2, [106, 23, 132, 185]], [0.38, [178, 42, 108, 215]], [0.56, [229, 84, 56, 232]], [0.74, [250, 148, 30, 242]], [0.9, [251, 214, 70, 250]], [1, [255, 252, 210, 255]]];
export function fmColor(v: number, out: Uint8Array | Uint8ClampedArray, o: number) {
  if (!(v > 0.015)) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; return; }
  v = Math.min(1, v); let i = 0; while (i < FM_STOPS.length - 2 && v > FM_STOPS[i + 1][0]) i++;
  const a = FM_STOPS[i], b = FM_STOPS[i + 1], f = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
  for (let k = 0; k < 4; k++) out[o + k] = a[1][k] + (b[1][k] - a[1][k]) * f;
}
export const fmCss = (v: number) => { const c = new Uint8Array(4); fmColor(Math.max(0.02, v), c, 0); return `rgb(${c[0]},${c[1]},${c[2]})`; };
// key under the view / on the picture
export function fmLegendHtml(mode: string) {
  const bar = `<span class="fmbar" style="display:inline-block;width:140px;height:10px;border-radius:3px;vertical-align:middle;background:linear-gradient(90deg,${[0.05, 0.2, 0.38, 0.56, 0.74, 0.9, 1].map(fmCss).join(',')})"></span>`;
  if (mode === 'now') return `<span>0.1</span>${bar}<span>2.2+</span><span class="note">people per m² now</span>`;
  if (mode === 'flow') return `<span>few</span>${bar}<span>many</span><span class="note">people who walked here, last 10 min</span>`;
  if (mode === 'over') return `<span>rarely</span>${bar}<span>often</span><span class="note">time crowded, whole run</span>`;
  return `<span>few</span>${bar}<span>many</span><span class="note">footfall, whole run</span>`;
}

const WHITE = 0xffffff;
const seg = (pts: number[][], closed: boolean, out: number[], y: number) => {
  for (let i = 0; i + 1 < pts.length; i++) out.push(pts[i][0], y, pts[i][1], pts[i + 1][0], y, pts[i + 1][1]);
  if (closed && pts.length > 2) out.push(pts[pts.length - 1][0], y, pts[pts.length - 1][1], pts[0][0], y, pts[0][1]);
};
const lines = (arr: number[], color: number, opacity: number, order: number) => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false, depthWrite: false, toneMapped: false }));
  m.renderOrder = order; m.frustumCulled = false; return m;
};
// walls as solid white strips of their thickness (at least 0.25 m, so they read at any zoom)
function wallMesh(walls: any[], y: number) {
  const pos: number[] = [];
  for (const w of walls) {
    const t = Math.max(0.25, +w.t || 0.25) / 2;
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const [ax, az] = w.pts[i], [bx, bz] = w.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1e-6) continue;
      const nx = -(bz - az) / L * t, nz = (bx - ax) / L * t, ex = (bx - ax) / L * t, ez = (bz - az) / L * t; // extend by half the thickness so corners close
      const p = [[ax - ex + nx, az - ez + nz], [bx + ex + nx, bz + ez + nz], [bx + ex - nx, bz + ez - nz], [ax - ex - nx, az - ez - nz]];
      pos.push(p[0][0], y, p[0][1], p[2][0], y, p[2][1], p[1][0], y, p[1][1], p[0][0], y, p[0][1], p[3][0], y, p[3][1], p[2][0], y, p[2][1]);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: WHITE, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
  m.renderOrder = 7; m.frustumCulled = false; return m;
}
function fills(rects: any[], y: number) {
  const pos: number[] = [];
  for (const r of rects) { const c = r.c; if (c.length < 3) continue; for (let i = 1; i + 1 < c.length; i++) pos.push(c[0][0], y, c[0][1], c[i + 1][0], y, c[i + 1][1], c[i][0], y, c[i][1]); } // a fan: rectangles and round columns alike
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1b1d22, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
  m.renderOrder = 1; m.frustumCulled = false; return m;
}
// the outline layer for one floor (G from drawing.collect); y = the floor's height
export function buildFlowMapObjects(G: any, y: number) {
  const grp = new THREE.Group(), units: number[] = [], soft: number[] = [], belts: number[] = [], doors: number[] = [];
  for (const r of G.rects) seg(r.c, true, units, y + 0.12);
  for (const z of G.zones) seg(z.c, true, soft, y + 0.11);
  for (const q of G.queues) for (const b of q.belts) belts.push(b[0], y + 0.11, b[1], b[2], y + 0.11, b[3]);
  for (const d of G.doors) seg(d.c, true, doors, y + 0.13);
  grp.add(fills(G.rects, y + 0.02));
  if (soft.length) grp.add(lines(soft, WHITE, 0.22, 5));
  if (belts.length) grp.add(lines(belts, WHITE, 0.3, 5));
  if (units.length) grp.add(lines(units, WHITE, 0.9, 6));
  if (doors.length) grp.add(lines(doors, 0x5eead4, 1, 8));
  grp.add(wallMesh(G.walls, y + 0.12));
  return grp;
}

// a picture of the flow map (2D canvas): field = values on a grid (cell metres), normalised here
export function flowMapCanvas(G: any, field: { data: ArrayLike<number>, cols: number, rows: number, cell: number }, opts: any = {}) {
  const B = G.bounds, W = B.x1 - B.x0, D = B.z1 - B.z0, px = opts.width || 1400, sc = px / W, ph = Math.round(D * sc) + 40;
  const cv = document.createElement('canvas'); cv.width = px; cv.height = ph; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, px, ph);
  const X = (x: number) => (x - B.x0) * sc, Z = (z: number) => (z - B.z0) * sc;
  const poly = (pts: number[][], close: boolean) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(X(p[0]), Z(p[1])) : c.moveTo(X(p[0]), Z(p[1]))); if (close) c.closePath(); };
  c.fillStyle = '#1b1d22'; for (const r of G.rects) { poly(r.c, true); c.fill(); }
  // heat: square root of the share of the maximum (as on screen), drawn smooth
  let mx = 0; for (let i = 0; i < field.data.length; i++) if (field.data[i] > mx) mx = field.data[i];
  if (mx > 0) {
    const hc = document.createElement('canvas'); hc.width = field.cols; hc.height = field.rows; const hx = hc.getContext('2d'), img = hx.createImageData(field.cols, field.rows);
    for (let i = 0; i < field.cols * field.rows; i++) fmColor(Math.sqrt((field.data[i] || 0) / mx), img.data, i * 4);
    hx.putImageData(img, 0, 0); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(hc, X(0), Z(0), field.cols * field.cell * sc, field.rows * field.cell * sc);
  }
  c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.22)'; for (const z of G.zones) { poly(z.c, true); c.stroke(); }
  c.strokeStyle = 'rgba(255,255,255,.3)'; for (const q of G.queues) for (const b of q.belts) { c.beginPath(); c.moveTo(X(b[0]), Z(b[1])); c.lineTo(X(b[2]), Z(b[3])); c.stroke(); }
  c.lineWidth = 1.2; c.strokeStyle = 'rgba(255,255,255,.9)'; for (const r of G.rects) { poly(r.c, true); c.stroke(); }
  c.lineWidth = 2; c.strokeStyle = '#5eead4'; for (const d of G.doors) { poly(d.c, true); c.stroke(); }
  c.strokeStyle = '#fff'; c.lineCap = 'square'; for (const w of G.walls) { c.lineWidth = Math.max(2, (+w.t || 0.25) * sc); poly(w.pts, false); c.stroke(); }
  // caption, scale bar and key along the bottom
  const yb = ph - 16; c.fillStyle = '#fff'; c.font = '600 14px Arial, sans-serif'; c.textAlign = 'left'; c.fillText(opts.caption || '', 12, yb + 5);
  // key at the right, scale bar to its left (never overlapping)
  c.font = '12px Arial, sans-serif'; const lo = opts.low || 'few', hi = opts.high || 'many', gw = 120;
  const hiW = c.measureText(hi).width, loW = c.measureText(lo).width, gx = px - 12 - hiW - 6 - gw;
  const gr = c.createLinearGradient(gx, 0, gx + gw, 0); [0.05, 0.2, 0.38, 0.56, 0.74, 0.9, 1].forEach((v, i, a) => gr.addColorStop(i / (a.length - 1), fmCss(v)));
  c.fillStyle = gr; c.fillRect(gx, yb - 5, gw, 10); c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText(lo, gx - 6, yb + 5); c.textAlign = 'left'; c.fillText(hi, gx + gw + 6, yb + 5);
  let bar = W > 80 ? 20 : 10; while (bar > 1 && bar * sc > 160) bar /= 2;
  const bx = gx - 6 - loW - 40 - bar * sc - 40; c.fillRect(bx, yb - 1, bar * sc, 3); c.fillRect(bx, yb - 5, 2, 10); c.fillRect(bx + bar * sc - 2, yb - 5, 2, 10); c.fillText(bar + ' m', bx + bar * sc + 6, yb + 5);
  return cv;
}
