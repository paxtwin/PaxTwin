// Terminal flow engine — footprints, service points, queue geometry, group formation.
import { COUNTER_W, OBJ_TYPES } from './catalogue';
import { segDist, tf, toLocal } from './util';

export function connectorPts(c) { // [bottom point on c.from, top point on c.to]
  if (c.kind === 'lift') { const d = tf(c, 0, c.len / 2 + 0.7); return [d, d]; }
  return [tf(c, 0, c.len / 2 + 0.7), tf(c, 0, -c.len / 2 - 0.7)];
}
export function connectorRect(c) { return { x0: -c.w / 2, x1: c.w / 2, z0: -c.len / 2, z1: c.len / 2 }; }
export function venueRect(v) { return { x0: -v.w / 2, x1: v.w / 2, z0: -v.d / 2, z1: v.d / 2 }; }
export function venueDoor(v) { return tf(v, 0, v.d / 2 + 0.7); }
export function stationRect(o) { return { x0: -o.w / 2, x1: o.w / 2, z0: -o.d / 2, z1: o.d / 2 }; }
export function stationPoints(o) {
  const n = Math.max(1, o.positions | 0), pts = [];
  for (let i = 0; i < n; i++) { const lx = n === 1 ? 0 : (i - (n - 1) / 2) * (o.w / n); pts.push({ svc: tf(o, lx, o.d / 2 + 0.6), thr: tf(o, lx, -o.d / 2 - (o.kind === 'gate' ? 0.35 : 0.9)) }); }
  return pts;
}
export function zoneRect(z) { return { x0: -z.w / 2, x1: z.w / 2, z0: -z.d / 2, z1: z.d / 2 }; }
export function rectDist(o, r, x, z) { const l = toLocal(o, x, z); const dx = Math.max(r.x0 - l[0], 0, l[0] - r.x1), dz = Math.max(r.z0 - l[1], 0, l[1] - r.z1); return Math.hypot(dx, dz); }
export function nearestZone(zones, x, z, kind?) { let best = null, bd = 15; for (const zn of zones) { if (kind && zn.kind !== kind) continue; const d = rectDist(zn, zoneRect(zn), x, z); if (d < bd) { bd = d; best = zn; } } if (!best && kind) return nearestZone(zones, x, z); return best; }
export function inRect(o, r, x, z) { const l = toLocal(o, x, z); return l[0] >= r.x0 && l[0] <= r.x1 && l[1] >= r.z0 && l[1] <= r.z1; }
export function objectRect(o) { return { x0: -o.w / 2, x1: o.w / 2, z0: -o.d / 2, z1: o.d / 2 }; }
export function benchSeats(o) {
  const t = OBJ_TYPES[o.type], n = t && t.seats ? t.seats : Math.max(1, Math.floor(o.w / 0.65)), pts = [];
  for (let i = 0; i < n; i++) pts.push(tf(o, (i - (n - 1) / 2) * (o.w / n), 0));
  return pts;
}
export function counterRect(c) { const w = c.width || COUNTER_W; return { x0: -w / 2, x1: w / 2, z0: -1.3, z1: 0.5 }; }
export function kioskRect(_k?: any) { return { x0: -0.4, x1: 0.4, z0: -0.35, z1: 0.35 }; }
export function queueRect(q) {
  if (Array.isArray(q.path) && q.path.length >= 2) { // footprint of the two belt lines
    const h = Math.max(0.6, q.w) / 2; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of offsetLine(q.path, h).concat(offsetLine(q.path, -h))) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    return { x0, x1, z0, z1 };
  }
  const hw = q.L / 2, hd = q.lanes * q.w / 2; return { x0: -hw, x1: hw, z0: -hd, z1: hd };
}
export function counterServicePoints(c) {
  const n = Math.max(1, c.positions | 0), w = c.width || COUNTER_W, pts = [];
  for (let i = 0; i < n; i++) { const lx = n === 1 ? 0 : (i - (n - 1) / 2) * (w / n); pts.push(tf(c, lx, 1.35)); }
  return pts;
}
export function kioskServicePoint(k) { return tf(k, 0, 0.95); }
export function rectCorners(o, r) { return [tf(o, r.x0, r.z0), tf(o, r.x1, r.z0), tf(o, r.x1, r.z1), tf(o, r.x0, r.z1)]; }

// a drawn queue: q.path is its centre line in the queue's own coordinates (around q.x, q.z, turned by q.rot)
export function isCustomQ(q) { return Array.isArray(q.path) && q.path.length >= 2; }
export function offsetLine(pts, d) { // polyline shifted sideways by d (left of travel when d > 0), mitred corners
  const n = pts.length, out = [];
  const nrm = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
  for (let i = 0; i < n; i++) {
    if (i === 0 || i === n - 1) { const m = i === 0 ? nrm(pts[0], pts[1]) : nrm(pts[n - 2], pts[n - 1]); out.push([pts[i][0] + m[0] * d, pts[i][1] + m[1] * d]); continue; }
    const m1 = nrm(pts[i - 1], pts[i]), m2 = nrm(pts[i], pts[i + 1]); let mx = m1[0] + m2[0], mz = m1[1] + m2[1]; const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { out.push([pts[i][0] + m1[0] * d, pts[i][1] + m1[1] * d]); continue; }
    mx /= ml; mz /= ml; const cos = mx * m1[0] + mz * m1[1], k = d / Math.max(0.35, cos);
    out.push([pts[i][0] + mx * k, pts[i][1] + mz * k]);
  }
  return out;
}
// Belt lines of a drawn queue: where two lanes run side by side (a snake), their belts lie on top of each other or a
// hand's width apart. Lines that are parallel, closer than tol and overlap become one line half-way between them over
// the overlap; the parts that do not overlap stay as they were. Display only: the simulation does not use belts.
export function mergeBelts(edges, tol) {
  const L = edges.map(e => [e[0].slice(), e[1].slice()]);
  const len = e => Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]);
  for (let guard = 0; guard < 400; guard++) {
    let done = true;
    search: for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const A = L[i], B = L[j], la = len(A); if (la < 0.1 || len(B) < 0.1) continue;
      const ux = (A[1][0] - A[0][0]) / la, uz = (A[1][1] - A[0][1]) / la, bx = B[1][0] - B[0][0], bz = B[1][1] - B[0][1];
      if (Math.abs(ux * bz - uz * bx) / len(B) > 0.035) continue; // not parallel (about 2°)
      const at = p => (p[0] - A[0][0]) * ux + (p[1] - A[0][1]) * uz, side = p => -(p[0] - A[0][0]) * uz + (p[1] - A[0][1]) * ux;
      const d0 = side(B[0]), d1 = side(B[1]); if (Math.abs(d0) > tol || Math.abs(d1) > tol) continue;
      const t0 = Math.min(at(B[0]), at(B[1])), t1 = Math.max(at(B[0]), at(B[1])), o0 = Math.max(0, t0), o1 = Math.min(la, t1);
      if (o1 - o0 < 0.2) continue;
      const off = (d0 + d1) / 4, P = (t, d) => [A[0][0] + ux * t - uz * d, A[0][1] + uz * t + ux * d];
      const keep = [[P(o0, off), P(o1, off)]];
      if (o0 > 0.05) keep.push([A[0], P(o0, 0)]); if (o1 < la - 0.05) keep.push([P(o1, 0), A[1]]);
      const bAt = t => { const k = (t - at(B[0])) / ((at(B[1]) - at(B[0])) || 1); return [B[0][0] + bx * k, B[0][1] + bz * k]; };
      if (t0 < o0 - 0.05) keep.push([bAt(t0), bAt(o0)]); if (t1 > o1 + 0.05) keep.push([bAt(o1), bAt(t1)]);
      L.splice(j, 1); L.splice(i, 1); L.push(...keep); done = false; break search;
    }
    if (done) break;
  }
  return L.filter(e => len(e) >= 0.1);
}
export function customGeometry(q) {
  const w = Math.max(0.6, q.w), lp = q.path;
  const path = lp.map(p => tf(q, p[0], p[1]));
  const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const len = cum[cum.length - 1];
  const u0 = (() => { const dx = lp[1][0] - lp[0][0], dz = lp[1][1] - lp[0][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; })();
  const n = lp.length, u1 = (() => { const dx = lp[n - 1][0] - lp[n - 2][0], dz = lp[n - 1][1] - lp[n - 2][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; })();
  const entry = tf(q, lp[0][0] - u0[0] * 0.7, lp[0][1] - u0[1] * 0.7), e2 = tf(q, lp[0][0] - u0[0] * 1.7, lp[0][1] - u0[1] * 1.7);
  const exit = tf(q, lp[n - 1][0] + u1[0] * 0.5, lp[n - 1][1] + u1[1] * 0.5);
  const belts = [], posts = [], seen = new Set();
  const addPost = (x, z) => { const key = Math.round(x * 20) + ',' + Math.round(z * 20); if (!seen.has(key)) { seen.add(key); posts.push([x, z]); } };
  // the belt lines on both sides of every stretch, then one shared belt where two lanes run side by side
  // q.open lists sides with no belt, e.g. 'L2' = left of stretch 2 (counted from where people join), along kiosks or a wall.
  // Left and right as seen on the plan walking the way people go (the plan's z runs down the screen, so the offset
  // that offsetLine calls left is on the right there)
  // q.gaps are openings in a belt, e.g. in front of each desk along the last stretch: { s: metres along the centre line
  // from where people join, side: 'L' or 'R', w: width (default 1 m) }. The party at the head leaves through the opening
  // nearest its desk (see dispatch in sim/queues.ts). With openings the waiting line ends at the first one: len is
  // then the waiting length, fullLen the whole centre line, exit the head's place and end the far end; the stretch
  // past the first opening is a walkway to the other openings (a feeder lane along the desks).
  const edges = [], open = new Set(Array.isArray(q.open) ? q.open : []), gaps = Array.isArray(q.gaps) ? q.gaps : [];
  const lcum = [0]; for (let i = 1; i < n; i++) lcum.push(lcum[i - 1] + Math.hypot(lp[i][0] - lp[i - 1][0], lp[i][1] - lp[i - 1][1]));
  for (const side of [1, -1]) {
    const sk = side > 0 ? 'R' : 'L', off = offsetLine(lp, side * w / 2).map(p => tf(q, p[0], p[1]));
    for (let i = 1; i < off.length; i++) {
      if (open.has(sk + i) || Math.hypot(off[i][0] - off[i - 1][0], off[i][1] - off[i - 1][1]) < 0.1) continue;
      const s0 = lcum[i - 1], s1 = lcum[i], sl = s1 - s0 || 1, cuts: number[][] = [];
      for (const g of gaps) if (g.side === sk) { const a = Math.max(s0, g.s - (g.w || 1) / 2), b = Math.min(s1, g.s + (g.w || 1) / 2); if (b > a) cuts.push([(a - s0) / sl, (b - s0) / sl]); }
      cuts.sort((x, y) => x[0] - y[0]);
      const at = t => [off[i - 1][0] + (off[i][0] - off[i - 1][0]) * t, off[i - 1][1] + (off[i][1] - off[i - 1][1]) * t];
      let t = 0; for (const [a, b] of cuts) { if (a > t) edges.push([at(t), at(a)]); t = Math.max(t, b); } if (t < 1) edges.push([at(t), at(1)]);
    }
  }
  for (const [a, b] of mergeBelts(edges, Math.min(0.45, w * 0.4))) {
    const sl = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(sl / 2.4)); let prev = a; addPost(a[0], a[1]);
    for (let j = 1; j <= m; j++) { const p = [a[0] + (b[0] - a[0]) * j / m, a[1] + (b[1] - a[1]) * j / m]; belts.push([prev[0], prev[1], p[0], p[1]]); addPost(p[0], p[1]); prev = p; }
  }
  // where each opening is: on the centre line (c) and in the belt line (x, z), in plan coordinates
  const gapAt = gaps.map(g => {
    let i = 1; while (i < n - 1 && lcum[i] < g.s) i++;
    const s0 = lcum[i - 1], sl = (lcum[i] - s0) || 1, t = Math.max(0, Math.min(1, (g.s - s0) / sl));
    const dx = lp[i][0] - lp[i - 1][0], dz = lp[i][1] - lp[i - 1][1], l = Math.hypot(dx, dz) || 1, d = (g.side === 'R' ? 1 : -1) * w / 2;
    const cx = lp[i - 1][0] + dx * t, cz = lp[i - 1][1] + dz * t, c = tf(q, cx, cz), b = tf(q, cx - dz / l * d, cz + dx / l * d);
    return { s: Math.max(0, Math.min(len, g.s)), side: g.side, c, x: b[0], z: b[1] };
  });
  const G = { path, cum, len, entry, entryOut: [e2[0] - entry[0], e2[1] - entry[1]], exit, belts, posts, perRow: w >= 1.5 ? 2 : 1, corners: rectCorners(q, queueRect(q)), custom: true, gaps: gapAt } as any;
  if (gapAt.length) {
    const head = Math.min(len, Math.max(1.2, Math.min(...gapAt.map(g => g.s)))), h = pathAt(G, head);
    G.fullLen = len; G.end = exit; G.len = head; G.exit = [h[0], h[1]];
  }
  return G;
}
// distance from a point to a queue's floor area (0 inside)
export function queueDist(q, x, z) {
  if (!isCustomQ(q)) return rectDist(q, queueRect(q), x, z);
  const l = toLocal(q, x, z); let d = Infinity; for (let i = 1; i < q.path.length; i++) d = Math.min(d, segDist(l, q.path[i - 1], q.path[i]));
  return Math.max(0, d - Math.max(0.6, q.w) / 2);
}
// a prebuilt serpentine as an editable centre line (corner points only)
export function queueToPath(q) {
  const L = Math.max(1, q.L), n = Math.max(1, q.lanes | 0), w = Math.max(0.6, q.w), flip = q.flip ? -1 : 1;
  const laneZ = k => n * w / 2 - w / 2 - k * w, dirOf = k => (k % 2 === 0 ? 1 : -1) * flip;
  const pts = [[-dirOf(0) * L / 2, laneZ(0)]];
  for (let k = 0; k < n; k++) { const d = dirOf(k), x = k === n - 1 ? d * L / 2 : d * (L / 2 - w / 2); pts.push([x, laneZ(k)]); if (k < n - 1) pts.push([x, laneZ(k + 1)]); }
  return pts.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]);
}

export function queueGeometry(q) {
  if (isCustomQ(q)) return customGeometry(q);
  const L = Math.max(1, q.L), n = Math.max(1, q.lanes | 0), w = Math.max(0.6, q.w), r = w / 2;
  const flip = q.flip ? -1 : 1;
  const pts = [];
  const laneZ = k => n * w / 2 - w / 2 - k * w;
  const dirOf = k => (k % 2 === 0 ? 1 : -1) * flip;
  const inner = L / 2 - r; // turn centre x magnitude
  const d0 = dirOf(0);
  pts.push([-d0 * L / 2, laneZ(0)]);
  for (let k = 0; k < n; k++) {
    const d = dirOf(k), z = laneZ(k);
    if (k === n - 1) { pts.push([d * L / 2, z]); break; }
    // straight to turn start, then semicircle to next lane
    const cx = d * inner, cz = z - r;
    pts.push([cx, z]);
    for (let i = 1; i <= 6; i++) { const a = Math.PI / 2 - i * Math.PI / 6; pts.push([cx + d * r * Math.cos(a), cz + r * Math.sin(a)]); }
  }
  const path = pts.map(p => tf(q, p[0], p[1]));
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const len = cum[cum.length - 1];
  const dl = dirOf(n - 1);
  const entry = tf(q, -d0 * (L / 2 + 0.7), laneZ(0));
  const entryOut = (() => { const a = tf(q, -d0 * (L / 2 + 1.7), laneZ(0)); return [a[0] - entry[0], a[1] - entry[1]]; })();
  const exit = tf(q, dl * (L / 2 + 0.5), laneZ(n - 1));
  // belts + posts (local segments)
  const segs = [];
  const top = n * w / 2, bot = -n * w / 2;
  segs.push([-L / 2, top, L / 2, top]);
  segs.push([-L / 2, bot, L / 2, bot]);
  for (let k = 0; k < n - 1; k++) { // separator between lane k and k+1, open at lane k's end side
    const d = dirOf(k), zs = laneZ(k) - w / 2;
    segs.push([-d * L / 2, zs, d * (L / 2 - w), zs]);
  }
  for (let k = 0; k < n; k++) {
    const z0 = laneZ(k) - w / 2, z1 = laneZ(k) + w / 2;
    for (const side of [-1, 1]) {
      const isEntry = k === 0 && side === -d0, isExit = k === n - 1 && side === dl;
      if (!isEntry && !isExit) segs.push([side * L / 2, z0, side * L / 2, z1]);
    }
  }
  const belts = [], posts = [], seen = new Set();
  const addPost = (x, z) => { const key = Math.round(x * 50) + ',' + Math.round(z * 50); if (!seen.has(key)) { seen.add(key); posts.push([x, z]); } };
  for (const s of segs) {
    const a = tf(q, s[0], s[1]), b = tf(q, s[2], s[3]);
    const sl = Math.hypot(b[0] - a[0], b[1] - a[1]); if (sl < 0.05) continue;
    const m = Math.max(1, Math.ceil(sl / 2.4));
    let prev = a; addPost(a[0], a[1]);
    for (let i = 1; i <= m; i++) { const p = [a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m]; belts.push([prev[0], prev[1], p[0], p[1]]); addPost(p[0], p[1]); prev = p; }
  }
  return { path, cum, len, entry, entryOut, exit, belts, posts, perRow: w >= 1.5 ? 2 : 1, corners: rectCorners(q, queueRect(q)) };
}
export function pathAt(g, s) {
  const cum = g.cum, p = g.path; if (s <= 0) { const dx = p[1][0] - p[0][0], dz = p[1][1] - p[0][1], l = Math.hypot(dx, dz) || 1; return [p[0][0] + dx / l * s, p[0][1] + dz / l * s, dx / l, dz / l]; }
  if (s >= (g.fullLen || g.len)) { const n = p.length - 1, dx = p[n][0] - p[n - 1][0], dz = p[n][1] - p[n - 1][1], l = Math.hypot(dx, dz) || 1; return [p[n][0], p[n][1], dx / l, dz / l]; }
  let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const seg = cum[hi] - cum[lo] || 1, f = (s - cum[lo]) / seg; const dx = p[hi][0] - p[lo][0], dz = p[hi][1] - p[lo][1], l = Math.hypot(dx, dz) || 1;
  return [p[lo][0] + dx * f, p[lo][1] + dz * f, dx / l, dz / l];
}

// ---------- party formation ----------
// items: {ds (distance behind front), lat (lateral), t: 0 person 1 suitcase 2 trolley 3 backpack 4 bag-on-trolley}
export function formation(p, perRow) {
  const items = []; let cur = 0;
  if (p.trolley) {
    items.push({ ds: 0.55, lat: 0, t: 2, o: 0 });
    for (let b = 0; b < Math.min(p.bags, 4); b++) items.push({ ds: 0.35 + (b % 2) * 0.4, lat: (b < 2 ? 0 : 0.02), t: 4, h: 0.45 + Math.floor(b / 2) * 0.3, o: 0 });
    cur = 1.1;
  }
  const rows = Math.ceil(p.size / perRow);
  let m = 0;
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(perRow, p.size - m);
    const dsRow = cur + 0.25;
    let hasCase = false;
    for (let c = 0; c < inRow; c++, m++) {
      const lat = inRow === 2 ? (c - 0.5) * 0.56 : 0;
      items.push({ ds: dsRow, lat, t: 0, m });
      if (p.mem[m].bp) items.push({ ds: dsRow + 0.2, lat, t: 3, o: m });
      if (p.mem[m].cabin && !p.mem[m].bags) items.push({ ds: dsRow + 0.32, lat: lat + (inRow === 2 ? (c ? 0.12 : -0.12) : 0.2), t: 5, o: m });
      if (!p.trolley && p.mem[m].bags > 0) hasCase = true;
    }
    cur = dsRow + 0.25;
    if (hasCase) {
      let mm = m - inRow;
      for (let c = 0; c < inRow; c++, mm++) {
        const nb = p.trolley ? 0 : p.mem[mm].bags;
        for (let b = 0; b < nb; b++) items.push({ ds: cur + 0.2, lat: (inRow === 2 ? (c - 0.5) * 0.56 : 0) + (nb === 2 ? (b - 0.5) * 0.3 : 0), t: 1, o: mm });
      }
      cur += 0.45;
    }
  }
  return { items, len: cur };
}

export function entrancePoint(e, scn, f) { const p = tf(e, (f - 0.5) * (e.width || 6), 0); return [Math.min(scn.hall.w - 0.6, Math.max(0.6, p[0])), Math.min(scn.hall.d - 0.6, Math.max(0.6, p[1]))]; }
export function exitPoint(x, scn) { const p = tf(x, 0, 0); return [Math.min(scn.hall.w - 0.4, Math.max(0.4, p[0])), Math.min(scn.hall.d - 0.4, Math.max(0.4, p[1]))]; }

// ---------------------------------------------------------------- arrivals
// a point on the edge of a w×d rectangle, t metres along it clockwise from the back-left corner; with its outward normal
export function rectPerim(hw, hd, t) {
  const a = 2 * hw, b = 2 * hd; t = ((t % (2 * (a + b))) + 2 * (a + b)) % (2 * (a + b));
  if (t < a) return [-hw + t, -hd, 0, -1]; t -= a;
  if (t < b) return [hw, -hd + t, 1, 0]; t -= b;
  if (t < a) return [hw - t, hd, 0, 1]; t -= a;
  return [-hw, hd - t, -1, 0];
}
