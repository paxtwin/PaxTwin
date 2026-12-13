// Terminal flow engine — walkable grid per floor, flow fields, A* paths.
import { OBJ_TYPES, lvOf } from './catalogue';
import { connectorRect, counterRect, isCustomQ, kioskRect, objectRect, queueDist, queueRect, rectCorners, stationRect, venueRect } from './geometry';
import { inPoly, segDist, toLocal } from './util';

// ---------- grid / flow fields ----------
export const CELL = 0.5;
export function Grid(scn, opts) {
  opts = opts || {};
  const LV = opts.level || 'L0', on = o => lvOf(o) === LV;
  const W = scn.hall.w, D = scn.hall.d;
  const cols = Math.ceil(W / CELL), rows = Math.ceil(D / CELL), n = cols * rows;
  const blocked = new Uint8Array(n), hard = new Uint8Array(n), cost = new Float32Array(n).fill(1);
  const lvl = (scn.levels || []).find(l => l.id === LV), B = lvl && lvl.bounds;
  if (B) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) { blocked[j * cols + i] = 1; hard[j * cols + i] = 1; } }
  function cells(o, r, infl, fn) {
    const cs = rectCorners(o, { x0: r.x0 - infl, x1: r.x1 + infl, z0: r.z0 - infl, z1: r.z1 + infl });
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (const c of cs) { minx = Math.min(minx, c[0]); maxx = Math.max(maxx, c[0]); minz = Math.min(minz, c[1]); maxz = Math.max(maxz, c[1]); }
    const i0 = Math.max(0, Math.floor(minx / CELL)), i1 = Math.min(cols - 1, Math.floor(maxx / CELL));
    const j0 = Math.max(0, Math.floor(minz / CELL)), j1 = Math.min(rows - 1, Math.floor(maxz / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l = toLocal(o, (i + 0.5) * CELL, (j + 0.5) * CELL);
      if (l[0] >= r.x0 - infl && l[0] <= r.x1 + infl && l[1] >= r.z0 - infl && l[1] <= r.z1 + infl) fn(j * cols + i);
    }
  }
  const mark = (o, r, infl, both) => cells(o, r, infl, k => { blocked[k] = 1; if (both) hard[k] = 1; });
  for (const c of scn.counters) if (on(c)) mark(c, counterRect(c), 0.15, true);
  for (const k of scn.kiosks) if (on(k)) mark(k, kioskRect(k), 0.15, true);
  for (const q of scn.queues) if (on(q)) { if (isCustomQ(q)) cells(q, queueRect(q), 0.1, k => { if (queueDist(q, (k % cols + 0.5) * CELL, (Math.floor(k / cols) + 0.5) * CELL) <= 0.1) blocked[k] = 1; }); else mark(q, queueRect(q), 0.1, false); }
  for (const o of scn.objects || []) if (on(o)) { const t = OBJ_TYPES[o.type] || {}; if (t.guide) cells(o, objectRect(o), 0.35, k => { cost[k] = Math.min(cost[k], scn.params.guideCost || 0.75); }); else if (t.round) cells(o, objectRect(o), 0.15, k => { const l = toLocal(o, (k % cols + 0.5) * CELL, (Math.floor(k / cols) + 0.5) * CELL), a = o.w / 2 + 0.15, b = o.d / 2 + 0.15; if ((l[0] / a) ** 2 + (l[1] / b) ** 2 <= 1) { blocked[k] = 1; hard[k] = 1; } }); // round: only the cells inside the circle (or oval)
  else if (!t.walkable) mark(o, objectRect(o), 0.15, true); }
  if (!opts.passStations) for (const o of scn.stations || []) if (on(o) && o.kind !== 'arrdoor') mark(o, stationRect(o), 0.1, true);
  for (const v of scn.venues || []) if (on(v)) mark(v, venueRect(v), 0.1, true);
  for (const c of scn.connectors || []) if (c.from === LV || c.to === LV) mark(c, connectorRect(c), 0.1, true);
  const markSeg = (a, b, half) => {
    const minx = Math.min(a[0], b[0]) - half, maxx = Math.max(a[0], b[0]) + half, minz = Math.min(a[1], b[1]) - half, maxz = Math.max(a[1], b[1]) + half;
    const i0 = Math.max(0, Math.floor(minx / CELL)), i1 = Math.min(cols - 1, Math.floor(maxx / CELL)), j0 = Math.max(0, Math.floor(minz / CELL)), j1 = Math.min(rows - 1, Math.floor(maxz / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segDist([(i + 0.5) * CELL, (j + 0.5) * CELL], a, b) <= half) { blocked[j * cols + i] = 1; hard[j * cols + i] = 1; }
  };
  for (const w of scn.walls || []) { if (!on(w)) continue; const half = Math.max(0.38, (w.thickness || 0.25) / 2 + 0.2); /* never thinner than a cell's half-diagonal, so nobody slips through */ for (let k = 1; k < w.points.length; k++) markSeg(w.points[k - 1], w.points[k], half); }
  const U = scn.underlay;
  if (U && Array.isArray(U.layers)) for (const L of U.layers) {
    if (L.role !== 'wall' && L.role !== 'obstacle' && L.role !== 'glass' && L.role !== 'window') continue;
    if ((L.level || 'L0') !== LV) continue;
    const half = Math.max(0.38, (L.thickness || 0.2) / 2 + 0.2);
    for (const g of L.polylines || []) for (let k = 1; k < g.length; k++) markSeg(g[k - 1], g[k], half);
    for (const g of L.polygons || []) {
      for (let k = 0; k < g.length; k++) markSeg(g[k], g[(k + 1) % g.length], half);
      if (L.role === 'obstacle') {
        let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (const p of g) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); minz = Math.min(minz, p[1]); maxz = Math.max(maxz, p[1]); }
        const i0 = Math.max(0, Math.floor(minx / CELL)), i1 = Math.min(cols - 1, Math.floor(maxx / CELL)), j0 = Math.max(0, Math.floor(minz / CELL)), j1 = Math.min(rows - 1, Math.floor(maxz / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inPoly([(i + 0.5) * CELL, (j + 0.5) * CELL], g)) { blocked[j * cols + i] = 1; hard[j * cols + i] = 1; }
      }
    }
  }
  this.level = LV; this.cols = cols; this.rows = rows; this.blocked = blocked; this.hard = hard; this.cost = cost; this.W = W; this.D = D;
}
Grid.prototype.idx = function (x, z) { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return -1; return j * this.cols + i; };
Grid.prototype.isBlocked = function (x, z) { const k = this.idx(x, z); return k < 0 || this.blocked[k] === 1; };
// distance from each free cell to the nearest wall, obstacle, unit or queue belt (in metres), for choosing where people like to stand
Grid.prototype.edgeDist = function (x, z) {
  if (!this.edge) {
    const n = this.cols * this.rows, e = new Uint8Array(n).fill(255), q = new Int32Array(n); let h = 0, t = 0;
    for (let k = 0; k < n; k++) if (this.blocked[k]) { e[k] = 0; q[t++] = k; }
    while (h < t) { const k = q[h++], i = k % this.cols, j = (k / this.cols) | 0, d = e[k] + 1; if (d > 60) continue;
      if (i > 0 && e[k - 1] > d) { e[k - 1] = d; q[t++] = k - 1; } if (i < this.cols - 1 && e[k + 1] > d) { e[k + 1] = d; q[t++] = k + 1; }
      if (j > 0 && e[k - this.cols] > d) { e[k - this.cols] = d; q[t++] = k - this.cols; } if (j < this.rows - 1 && e[k + this.cols] > d) { e[k + this.cols] = d; q[t++] = k + this.cols; } }
    this.edge = e;
  }
  const k = this.idx(x, z); return k < 0 ? 0 : this.edge[k] * CELL;
};
// share of the floor in the 120° cone ahead (1.8 m) that people can stand on, for 8 headings; worked out once per grid.
// Used to turn "people ahead" into people per m² of real floor, so a crowd along a wall or in a corridor is not taken
// for a thinner one (RiMEA test 4).
const CONE_R = 1.8;
Grid.prototype.coneOpen = function (x, z, dx, dz) {
  const k = this.idx(x, z); if (k < 0) return 1;
  if (!this.cone) {
    const cols = this.cols, rows = this.rows, n = cols * rows, bl = this.blocked, out = new Float32Array(n * 8), R = Math.ceil(CONE_R / CELL);
    const offs = []; // per heading: the cell offsets inside its cone
    for (let h = 0; h < 8; h++) {
      const c = Math.cos(h * Math.PI / 4), sn = Math.sin(h * Math.PI / 4), list = [];
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const d = Math.hypot(di, dj) * CELL; if (d === 0 || d > CONE_R) continue; if ((di * c + dj * sn) * CELL > 0.5 * d) list.push(di, dj); }
      offs.push(list);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const kk = j * cols + i; if (bl[kk]) continue;
      for (let h = 0; h < 8; h++) { const L = offs[h]; let free = 0; for (let m = 0; m < L.length; m += 2) { const ii = i + L[m], jj = j + L[m + 1]; if (ii >= 0 && jj >= 0 && ii < cols && jj < rows && !bl[jj * cols + ii]) free++; } out[kk * 8 + h] = free / (L.length / 2); }
    }
    this.cone = out;
  }
  const h = ((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  return this.cone[k * 8 + h] || 1;
};
Grid.prototype.isHard = function (x, z) { const k = this.idx(x, z); return k < 0 || this.hard[k] === 1; };
Grid.prototype.nearestFree = function (x, z) {
  let k = this.idx(Math.min(this.W - 0.01, Math.max(0.01, x)), Math.min(this.D - 0.01, Math.max(0.01, z)));
  if (k >= 0 && !this.blocked[k]) return k;
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
  for (let r = 1; r < 40; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) continue;
    const kk = j * this.cols + i; if (!this.blocked[kk]) return kk;
  }
  return -1;
};
// short-range A* on the walk grid (used for the last stretch to a seat or a waiting spot)
Grid.prototype.lineFree = function (a, b) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(d / 0.25);
  for (let i = 1; i < n; i++) if (this.isBlocked(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false;
  return true;
};
Grid.prototype.astar = function (sx, sz, tx, tz, maxNodes) {
  const cols = this.cols, rows = this.rows, bl = this.blocked, N = cols * rows;
  const s0 = this.nearestFree(sx, sz), g0 = this.nearestFree(tx, tz); if (s0 < 0 || g0 < 0) return null;
  const gi = g0 % cols, gj = (g0 / cols) | 0;
  const H = k => { const dx = Math.abs(k % cols - gi), dz = Math.abs(((k / cols) | 0) - gj); return (dx + dz) + (1.4142 - 2) * Math.min(dx, dz); };
  // working arrays kept on the grid and reused: a cell's cost and "closed" mark count only when stamped with this search
  let A = this.as;
  if (!A || A.N !== N) A = this.as = { N, gen: 0, g: new Float64Array(N), gGen: new Int32Array(N), cGen: new Int32Array(N), came: new Int32Array(N), hk: new Float64Array(1024), hv: new Int32Array(1024) };
  const gen = ++A.gen, g = A.g, gGen = A.gGen, cGen = A.cGen, came = A.came;
  let hk = A.hk, hv = A.hv, hn = 0;
  // the same binary heap as before (same comparisons and swaps), so ties break the same way and routes are unchanged
  const push = (f, k) => {
    if (hn >= hk.length) { const k2 = new Float64Array(hk.length * 2), v2 = new Int32Array(hk.length * 2); k2.set(hk); v2.set(hv); hk = A.hk = k2; hv = A.hv = v2; }
    let i = hn++; hk[i] = f; hv[i] = k;
    while (i > 0) { const q = (i - 1) >> 1; if (hk[q] <= hk[i]) break; const tk = hk[q], tv = hv[q]; hk[q] = hk[i]; hv[q] = hv[i]; hk[i] = tk; hv[i] = tv; i = q; }
  };
  const pop = () => {
    const top = hv[0]; hn--;
    if (hn) { hk[0] = hk[hn]; hv[0] = hv[hn]; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hn && hk[l] < hk[m]) m = l; if (r < hn && hk[r] < hk[m]) m = r; if (m === i) break; const tk = hk[m], tv = hv[m]; hk[m] = hk[i]; hv[m] = hv[i]; hk[i] = tk; hv[i] = tv; i = m; } }
    return top;
  };
  g[s0] = 0; gGen[s0] = gen; came[s0] = -1; push(H(s0), s0);
  let found = false, n = 0;
  while (hn && n++ < (maxNodes || 5000)) {
    const k = pop(); if (cGen[k] === gen) continue; cGen[k] = gen;
    if (k === g0) { found = true; break; }
    const i = k % cols, j = (k / cols) | 0, gk = g[k];
    for (const nb of NB) {
      const ii = i + nb[0], jj = j + nb[1]; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
      const kk = jj * cols + ii; if (bl[kk] || cGen[kk] === gen) continue; if (nb[2] > 1 && (bl[j * cols + ii] || bl[jj * cols + i])) continue;
      const ng = gk + nb[2]; if (ng < (gGen[kk] === gen ? g[kk] : Infinity)) { g[kk] = ng; gGen[kk] = gen; came[kk] = k; push(ng + H(kk), kk); }
    }
  }
  if (!found) return null;
  const cells = []; for (let k = g0; k !== -1; k = came[k]) cells.push([(k % cols + 0.5) * CELL, (((k / cols) | 0) + 0.5) * CELL]);
  cells.reverse();
  const out = []; let a = [sx, sz], i = 0;
  while (i < cells.length - 1) { let j = cells.length - 1; while (j > i + 1 && !this.lineFree(a, cells[j])) j--; out.push(cells[j]); a = cells[j]; i = j; }
  return out;
};
export const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
// binary heap on typed arrays (keys = distances, vals = cell index)
export function Heap(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
Heap.prototype.push = function (key, val) {
  if (this.n >= this.k.length) { const k = new Float64Array(this.k.length * 2), v = new Int32Array(this.k.length * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v; }
  let i = this.n++; const K = this.k, V = this.v;
  while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
  K[i] = key; V[i] = val;
};
Heap.prototype.pop = function () { // returns val; key in this.top
  const K = this.k, V = this.v, rv = V[0]; this.top = K[0];
  const n = --this.n; if (n > 0) {
    const key = K[n], val = V[n]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= key) break; K[i] = K[c]; V[i] = V[c]; i = c; }
    K[i] = key; V[i] = val;
  }
  return rv;
};
Grid.prototype.field = function (targets) { // targets: [x, z, initialCost?]
  const cols = this.cols, rows = this.rows, n = cols * rows, bl = this.blocked, cost = this.cost;
  const dist = new Float32Array(n).fill(Infinity);
  const h = new Heap(4096);
  for (const t of targets) { const k = this.nearestFree(t[0], t[1]), d0 = t[2] || 0; if (k >= 0 && d0 < dist[k]) { dist[k] = d0; h.push(d0, k); } }
  while (h.n) {
    const k = h.pop(), d = h.top; if (d > dist[k] + 1e-4) continue;
    const i = k % cols, j = (k / cols) | 0;
    for (let q = 0; q < 8; q++) {
      const nb = NB[q], ii = i + nb[0], jj = j + nb[1]; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
      const kk = jj * cols + ii; if (bl[kk]) continue;
      if (q > 3 && (bl[j * cols + ii] || bl[jj * cols + i])) continue;
      const nd = d + nb[2] * cost[kk]; if (nd < dist[kk] - 1e-4) { dist[kk] = nd; h.push(nd, kk); }
    }
  }
  // direction per cell
  const dir = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) {
    if (bl[k] || dist[k] === Infinity) continue;
    const i = k % cols, j = (k / cols) | 0; let best = dist[k], bx = 0, bz = 0;
    for (let q = 0; q < 8; q++) {
      const nb = NB[q], ii = i + nb[0], jj = j + nb[1]; if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
      const kk = jj * cols + ii; if (bl[kk]) continue; if (q > 3 && (bl[j * cols + ii] || bl[jj * cols + i])) continue;
      if (dist[kk] < best) { best = dist[kk]; bx = nb[0]; bz = nb[1]; }
    }
    const l = Math.hypot(bx, bz) || 1; dir[2 * k] = bx / l; dir[2 * k + 1] = bz / l;
  }
  return { dist, dir };
};
