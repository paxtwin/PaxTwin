// Technical drawings of a layout: a scaled, dimensioned plan with a title block, a post coordinate table and a
// bill of materials, as a printable HTML page (print to PDF at 100%), an SVG, a DXF for CAD (zipped) and a CSV.
// World coordinates are metres; x to the right, z down the plan. On paper 1 unit = 1 mm.

const PAPER = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
const SCALES = [20, 25, 50, 100, 200, 250, 500, 1000, 2000];
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f2 = v => (Math.round(v * 100) / 100).toFixed(2);
const INK = '#1b2330', MUTE = '#5b6672', BELT = '#c0392b', DIM = '#1f5fbf';

// ---------------------------------------------------------------- what is on the floor, as plain geometry
export function collect(scn, S, lv, opts: any = {}) {
  const A = S.analyze(scn), on = o => S.lvOf(o) === lv, out: any = { walls: [], rects: [], zones: [], queues: [], doors: [], under: [], grid: [], paths: [], dims: [] };
  const L = (scn.levels || []).find(l => l.id === lv) || scn.levels[0];
  const B = L && L.bounds ? L.bounds : { x0: 0, z0: 0, x1: scn.hall.w, z1: scn.hall.d };
  out.bounds = B; out.levelName = L ? (L.name || L.id) : '';
  if (scn.hall.outerWalls !== false) out.walls.push({ pts: [[B.x0, B.z0], [B.x1, B.z0], [B.x1, B.z1], [B.x0, B.z1], [B.x0, B.z0]], t: 0.3, kind: scn.hall.facade || 'solid', outer: true });
  for (const w of scn.walls || []) if (on(w)) out.walls.push({ pts: w.points, t: w.thickness || 0.25, kind: w.kind || 'wall', name: w.name || w.id });
  for (const w of scn.paths || []) if (on(w)) out.paths.push({ id: w.id, pts: w.points, label: w.name || w.id });
  for (const d of scn.dims || []) if (on(d)) out.dims.push({ id: d.id, a: d.points[0], b: d.points[1], offset: d.offset != null ? +d.offset : 0.6, text: d.text || '' });
  if (scn.underlay) for (const ly of scn.underlay.layers || []) { if (ly.level && ly.level !== lv) continue; for (const pl of ly.polylines || []) (ly.role === 'reference' ? out.grid : out.under).push({ pts: pl, role: ly.role, name: ly.name }); }
  const KN = { manual: 'Check-in desk', sbd: 'Self bag drop', closed: 'Desk (closed)', kiosk: 'Bag tag kiosk' };
  const kindName = (type, k) => KN[k] || (type === 'station' ? (S.STATION_TYPES[k] || {}).name : type === 'venue' ? (S.VENUE_TYPES[k] || {}).name : type === 'object' ? (S.OBJ_TYPES[k] || {}).name : type === 'connector' ? (S.CONNECTOR_TYPES[k] || {}).name : '') || k;
  // a round column is drawn as a circle (or oval): a 36-sided outline
  const roundC = (o, r) => { const a = (r.x1 - r.x0) / 2, b = (r.z1 - r.z0) / 2, pts = []; for (let i = 0; i < 36; i++) { const t = i / 36 * Math.PI * 2; pts.push(S.tf(o, Math.cos(t) * a, Math.sin(t) * b)); } return pts; };
  const rect = (type, o, r, label, kind) => out.rects.push({ type, id: o.id, kind: kindName(type, kind) + (o.priority ? ' (priority only)' : ''), label: (o.priority ? '★ ' : '') + label, c: type === 'object' && (S.OBJ_TYPES[kind] || {}).round ? roundC(o, r) : S.rectCorners(o, r), round: type === 'object' && !!(S.OBJ_TYPES[kind] || {}).round, w: r.x1 - r.x0, d: r.z1 - r.z0, x: o.x, z: o.z, rot: o.rot || 0 });
  for (const c of scn.counters || []) if (on(c)) rect('counter', c, S.counterRect(c), (c.mode === 'sbd' ? 'SBD ' : 'Desk ') + (c.name || c.id), c.mode);
  for (const k of scn.kiosks || []) if (on(k)) rect('kiosk', k, S.kioskRect(k), k.name || k.id, 'kiosk');
  for (const s of scn.stations || []) if (on(s)) rect('station', s, S.stationRect(s), s.name || s.id, s.kind);
  for (const v of scn.venues || []) if (on(v)) rect('venue', v, S.venueRect(v), v.name || v.id, v.kind);
  for (const o of scn.objects || []) if (on(o)) rect('object', o, S.objectRect(o), (S.OBJ_TYPES[o.type] || {}).name || o.type, o.type);
  for (const c of scn.connectors || []) if (c.from === lv || c.to === lv) rect('connector', c, S.connectorRect(c), c.name || c.kind, c.kind);
  for (const z of scn.zones || []) if (on(z)) out.zones.push({ id: z.id, label: z.name || z.id, c: S.rectCorners(z, S.zoneRect(z)) });
  for (const e of scn.entrances || []) if (on(e)) out.doors.push({ id: e.id, label: e.name || 'Entrance', c: S.rectCorners(e, { x0: -e.width / 2, x1: e.width / 2, z0: -0.3, z1: 0.3 }), w: e.width });
  for (const e of scn.exits || []) if (on(e)) out.doors.push({ id: e.id, label: e.name || 'Exit', c: S.rectCorners(e, { x0: -e.width / 2, x1: e.width / 2, z0: -0.3, z1: 0.3 }), w: e.width });
  for (const q of scn.queues || []) {
    if (!on(q)) continue; const g = A.geo[q.id]; if (!g) continue;
    const custom = S.isCustomQ(q);
    const r = custom ? null : S.queueRect(q);
    const beltLen = g.belts.reduce((a, b) => a + Math.hypot(b[2] - b[0], b[3] - b[1]), 0);
    out.queues.push({ id: q.id, label: (q.priority ? '★ ' : '') + (q.name || q.id), kind: q.kind, custom, lanes: q.lanes, L: q.L, w: q.w, c: r ? S.rectCorners(q, r) : null, rw: r ? r.x1 - r.x0 : null, rd: r ? r.z1 - r.z0 : null,
      posts: g.posts.map(p => [p[0], p[1]]), belts: g.belts, path: g.path, entry: g.entry, exit: g.exit, len: g.len, beltLen, cap: (A.caps[q.id] || {}).pax || 0 });
  }
  return out;
}

// box of everything selected (or of the floor), with a margin
export function areaOf(G, sel, margin = 2) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const add = p => { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); };
  if (sel && sel.length) {
    const ids = new Set(sel.map(s => s.id));
    for (const r of G.rects) if (ids.has(r.id)) r.c.forEach(add);
    for (const q of G.queues) if (ids.has(q.id)) { (q.c || []).forEach(add); q.posts.forEach(add); q.path.forEach(add); }
    for (const z of G.zones) if (ids.has(z.id)) z.c.forEach(add);
    for (const d of G.doors) if (ids.has(d.id)) d.c.forEach(add);
    for (const w of G.paths) if (ids.has(w.id)) w.pts.forEach(add);
    for (const d of G.dims) if (ids.has(d.id)) { add(d.a); add(d.b); }
  }
  if (!isFinite(x0)) return { x0: G.bounds.x0, z0: G.bounds.z0, x1: G.bounds.x1, z1: G.bounds.z1 };
  return { x0: x0 - margin, z0: z0 - margin, x1: x1 + margin, z1: z1 + margin };
}

// ---------------------------------------------------------------- the sheet
export function layoutSheet(area, opts) {
  const [PW, PH] = PAPER[opts.paper] || PAPER.A3, m = 10, tbH = 42;
  const frame = { x: m, y: m, w: PW - 2 * m, h: PH - 2 * m };
  const draw = { x: frame.x + 12, y: frame.y + 12, w: frame.w - 24, h: frame.h - tbH - 20 };
  const aw = area.x1 - area.x0, ad = area.z1 - area.z0;
  let scale = +opts.scale || 0;
  if (!scale) { scale = SCALES[SCALES.length - 1]; for (const s of SCALES) if (aw * 1000 / s <= draw.w && ad * 1000 / s <= draw.h) { scale = s; break; } }
  const k = 1000 / scale; // mm on paper per metre
  const ox = draw.x + (draw.w - aw * k) / 2, oy = draw.y + (draw.h - ad * k) / 2;
  return { PW, PH, frame, draw, tbH, scale, k, X: x => ox + (x - area.x0) * k, Y: z => oy + (z - area.z0) * k, area };
}

export function drawingSVG(G, area, opts, Lw) {
  const { PW, PH, frame, draw, tbH, scale, k, X, Y } = Lw;
  const D = opts.datum || [0, 0], dimOn = opts.dims !== false, postNo = opts.postNumbers !== false && k >= 4;
  const ts = Math.max(1.8, Math.min(3, k * 0.35)), small = Math.max(1.4, ts * 0.72);
  const P = p => `${X(p[0]).toFixed(2)},${Y(p[1]).toFixed(2)}`;
  const poly = (pts, close?) => pts.map((p, i) => (i ? 'L' : 'M') + P(p)).join('') + (close ? 'Z' : '');
  let s = '';
  // frame, drawing clip
  s += `<rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" fill="none" stroke="${INK}" stroke-width="0.7"/>`;
  s += `<defs><clipPath id="dc"><rect x="${draw.x}" y="${draw.y}" width="${draw.w}" height="${draw.h}"/></clipPath>
    <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${INK}"/></marker></defs>`;
  // coordinate ticks along the drawing area edges (metres from the datum)
  const step = [1, 2, 5, 10, 20, 50, 100].find(st => st * k >= 14) || 100;
  let tk = '';
  for (let x = Math.ceil((area.x0 - D[0]) / step) * step + D[0]; x <= area.x1 + 1e-6; x += step) { const sx = X(x); if (sx < draw.x || sx > draw.x + draw.w) continue; tk += `<line x1="${sx}" y1="${draw.y - 3}" x2="${sx}" y2="${draw.y}" stroke="${MUTE}" stroke-width="0.25"/><text x="${sx}" y="${draw.y - 4}" font-size="${small}" text-anchor="middle" fill="${MUTE}">${f2(x - D[0]).replace(/\.00$/, '')}</text>`; }
  for (let z = Math.ceil((area.z0 - D[1]) / step) * step + D[1]; z <= area.z1 + 1e-6; z += step) { const sy = Y(z); if (sy < draw.y || sy > draw.y + draw.h) continue; tk += `<line x1="${draw.x - 3}" y1="${sy}" x2="${draw.x}" y2="${sy}" stroke="${MUTE}" stroke-width="0.25"/><text x="${draw.x - 4}" y="${sy + small * 0.35}" font-size="${small}" text-anchor="end" fill="${MUTE}">${f2(z - D[1]).replace(/\.00$/, '')}</text>`; }
  s += tk + `<rect x="${draw.x}" y="${draw.y}" width="${draw.w}" height="${draw.h}" fill="none" stroke="${MUTE}" stroke-width="0.2"/>`;
  let g = '';
  // reference grid and underlay
  for (const l of G.grid) g += `<path d="${poly(l.pts)}" fill="none" stroke="#9aa6b2" stroke-width="0.18" stroke-dasharray="6 1.5 1 1.5"/>`;
  for (const l of G.under) g += `<path d="${poly(l.pts)}" fill="none" stroke="#6b7480" stroke-width="${l.role === 'wall' ? 0.5 : 0.25}"/>`;
  // zones
  for (const z of G.zones) g += `<path d="${poly(z.c, true)}" fill="none" stroke="#7b8794" stroke-width="0.25" stroke-dasharray="3 1.5"/><text x="${X(z.c[0][0]) + 1.5}" y="${Y(z.c[0][1]) + ts + 1}" font-size="${small}" fill="${MUTE}" font-style="italic">${esc(z.label)}</text>`;
  // walls at true thickness
  for (const w of G.walls) {
    const sw = Math.max(0.35, w.t * k), col = w.kind === 'glass' ? '#4a90c2' : w.kind === 'window' ? '#5e6b78' : '#2b333d';
    g += `<path d="${poly(w.pts)}" fill="none" stroke="${col}" stroke-width="${sw.toFixed(2)}" stroke-linejoin="miter"/>`;
    if (w.kind === 'glass' || w.kind === 'window') g += `<path d="${poly(w.pts)}" fill="none" stroke="#fff" stroke-width="${Math.max(0.12, sw - 0.5).toFixed(2)}"/>`;
  }
  // doors
  for (const d of G.doors) g += `<path d="${poly(d.c, true)}" fill="#fff" stroke="${INK}" stroke-width="0.3"/><text x="${X((d.c[0][0] + d.c[2][0]) / 2)}" y="${Y((d.c[0][1] + d.c[2][1]) / 2) - 1.2}" font-size="${small}" text-anchor="middle" fill="${INK}">${esc(d.label)}</text>`;
  // units, furniture
  const FILL = { counter: '#eef1f4', kiosk: '#eef1f4', station: '#f3eee6', venue: '#fbf6e8', object: '#f1f3f5', connector: '#eceff5' };
  for (const r of G.rects) {
    g += `<path d="${poly(r.c, true)}" fill="${FILL[r.type] || '#f1f3f5'}" stroke="${INK}" stroke-width="0.3"/>`;
    const cx = (r.c[0][0] + r.c[2][0]) / 2, cz = (r.c[0][1] + r.c[2][1]) / 2;
    if (Math.min(r.w, r.d) * k > 4 || r.type !== 'object') g += `<text x="${X(cx)}" y="${Y(cz) + small * 0.35}" font-size="${r.type === 'venue' ? ts : small}" text-anchor="middle" fill="${INK}">${esc(r.label)}</text>`;
  }
  // exit paths
  for (const w of G.paths) {
    g += `<path d="${poly(w.pts)}" fill="none" stroke="#1a9e5a" stroke-width="0.45" stroke-dasharray="3 1.5"/>`;
    for (let k = 1; k < w.pts.length; k++) { const a = w.pts[k - 1], b = w.pts[k], mx = X((a[0] + b[0]) / 2), my = Y((a[1] + b[1]) / 2), ang = Math.atan2(Y(b[1]) - Y(a[1]), X(b[0]) - X(a[0])) * 180 / Math.PI; if (Math.hypot(X(b[0]) - X(a[0]), Y(b[1]) - Y(a[1])) > 8) g += `<path d="M-1.6,-1.2L1.6,0L-1.6,1.2Z" fill="#1a9e5a" transform="translate(${mx} ${my}) rotate(${ang})"/>`; }
    g += `<text x="${X(w.pts[0][0]) + 1}" y="${Y(w.pts[0][1]) - 1}" font-size="${small}" fill="#1a7a47">${esc(w.label)}</text>`;
  }
  // queues: lane centre line, belts, posts, entry and exit
  let pn = 0; const postIx = [];
  for (const q of G.queues) {
    g += `<path d="${poly(q.path)}" fill="none" stroke="#9aa6b2" stroke-width="0.2" stroke-dasharray="2 1.2"/>`;
    for (const b of q.belts) g += `<line x1="${X(b[0]).toFixed(2)}" y1="${Y(b[1]).toFixed(2)}" x2="${X(b[2]).toFixed(2)}" y2="${Y(b[3]).toFixed(2)}" stroke="${BELT}" stroke-width="0.45"/>`;
    const pr = Math.max(0.5, 0.15 * k);
    q.posts.forEach((p, i) => { pn++; postIx.push({ n: pn, q, i, p }); g += `<circle cx="${X(p[0]).toFixed(2)}" cy="${Y(p[1]).toFixed(2)}" r="${pr.toFixed(2)}" fill="#fff" stroke="${INK}" stroke-width="0.3"/>`; if (postNo) g += `<text x="${(X(p[0]) + pr + 0.4).toFixed(2)}" y="${(Y(p[1]) - pr - 0.3).toFixed(2)}" font-size="${Math.max(1.3, small * 0.8)}" fill="${MUTE}">${pn}</text>`; });
    const arrow = (p, dir, txt) => { const a = q.path[dir > 0 ? 0 : q.path.length - 1], b = q.path[dir > 0 ? 1 : q.path.length - 2]; const dx = (dir > 0 ? b[0] - a[0] : a[0] - b[0]), dz = (dir > 0 ? b[1] - a[1] : a[1] - b[1]), l = Math.hypot(dx, dz) || 1; const s0 = [p[0] - dx / l * 1.6, p[1] - dz / l * 1.6]; return `<line x1="${X(s0[0])}" y1="${Y(s0[1])}" x2="${X(p[0])}" y2="${Y(p[1])}" stroke="${INK}" stroke-width="0.35" marker-end="url(#ar)"/><text x="${X(s0[0])}" y="${Y(s0[1]) - 1}" font-size="${small}" text-anchor="middle" font-weight="bold" fill="${INK}">${txt}</text>`; };
    g += arrow(q.path[0], 1, 'IN') + arrow(q.path[q.path.length - 1], -1, 'OUT');
    const lab = q.c ? [(q.c[0][0] + q.c[2][0]) / 2, Math.min(q.c[0][1], q.c[1][1], q.c[2][1], q.c[3][1])] : q.path[0];
    g += `<text x="${X(lab[0])}" y="${Y(lab[1]) - (dimOn ? 9 : 1.5)}" font-size="${ts}" text-anchor="middle" font-weight="bold" fill="${INK}">${esc(q.label)}</text>`;
  }
  // dimensions
  if (dimOn) {
    const dim = (a, b, off, text) => { // a, b in metres; off in mm, to the left of a→b on paper
      const ax = X(a[0]), ay = Y(a[1]), bx = X(b[0]), by = Y(b[1]), dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 4) return '';
      const nx = -dy / l, ny = dx / l, A2 = [ax + nx * off, ay + ny * off], B2 = [bx + nx * off, by + ny * off], sg = Math.sign(off) || 1;
      let ang = Math.atan2(dy, dx) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      const tick = P2 => `<line x1="${P2[0] - 1}" y1="${P2[1] + 1}" x2="${P2[0] + 1}" y2="${P2[1] - 1}" stroke="${DIM}" stroke-width="0.35" transform="rotate(${ang} ${P2[0]} ${P2[1]})"/>`;
      const mx = (A2[0] + B2[0]) / 2, my = (A2[1] + B2[1]) / 2;
      return `<g><line x1="${ax + nx * sg * 1}" y1="${ay + ny * sg * 1}" x2="${A2[0] + nx * sg * 1.5}" y2="${A2[1] + ny * sg * 1.5}" stroke="${DIM}" stroke-width="0.18"/><line x1="${bx + nx * sg * 1}" y1="${by + ny * sg * 1}" x2="${B2[0] + nx * sg * 1.5}" y2="${B2[1] + ny * sg * 1.5}" stroke="${DIM}" stroke-width="0.18"/>
        <line x1="${A2[0]}" y1="${A2[1]}" x2="${B2[0]}" y2="${B2[1]}" stroke="${DIM}" stroke-width="0.18"/>${tick(A2)}${tick(B2)}
        <text x="${mx}" y="${my}" dy="-0.8" font-size="${small}" text-anchor="middle" fill="${DIM}" transform="rotate(${ang} ${mx} ${my})">${text}</text></g>`;
    };
    for (const q of G.queues) {
      if (q.c) {
        // overall size on two sides, lane width on the third
        const c = q.c, cen = [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2];
        const out = (a, b) => { const mx = (a[0] + b[0]) / 2 - cen[0], mz = (a[1] + b[1]) / 2 - cen[1], dx = b[0] - a[0], dz = b[1] - a[1]; return (-dz * mx + dx * mz) > 0 ? 5 : -5; };
        g += dim(c[0], c[1], out(c[0], c[1]), f2(Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1])));
        g += dim(c[1], c[2], out(c[1], c[2]), f2(Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1])));
        // lane spacing: first two posts across the lanes
        const across = q.posts.filter(p => Math.abs((p[0] - q.posts[0][0]) * (c[1][0] - c[0][0]) + (p[1] - q.posts[0][1]) * (c[1][1] - c[0][1])) < 0.05 * Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + 0.05);
        if (across.length >= 2) { across.sort((a, b) => Math.hypot(a[0] - q.posts[0][0], a[1] - q.posts[0][1]) - Math.hypot(b[0] - q.posts[0][0], b[1] - q.posts[0][1])); g += dim(across[0], across[1], out(c[3], c[0]) * 1.8, f2(Math.hypot(across[1][0] - across[0][0], across[1][1] - across[0][1]))); }
        g += `<text x="${X(cen[0])}" y="${Y(Math.max(c[0][1], c[1][1], c[2][1], c[3][1])) + 9}" font-size="${small}" text-anchor="middle" fill="${DIM}">${q.lanes} lanes × ${f2(q.L)} m, lane ${f2(q.w)} m · belt ${f2(q.beltLen)} m · ${q.posts.length} posts · ${q.cap} pax</text>`;
      } else {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of q.posts.concat(q.path)) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
        g += dim([x0, z0], [x1, z0], 5, f2(x1 - x0)) + dim([x1, z0], [x1, z1], 5, f2(z1 - z0));
        g += `<text x="${X((x0 + x1) / 2)}" y="${Y(z1) + 6}" font-size="${small}" text-anchor="middle" fill="${DIM}">drawn line ${f2(q.len)} m, width ${f2(q.w)} m · belt ${f2(q.beltLen)} m · ${q.posts.length} posts · ${q.cap} pax</text>`;
      }
      // where the queue sits: from the datum to its first post
      const p0 = q.posts[0]; if (p0) g += `<text x="${X(p0[0]) - 1}" y="${Y(p0[1]) + small + 1}" font-size="${Math.max(1.3, small * 0.85)}" text-anchor="end" fill="${DIM}">P${postIx.find(e => e.q === q).n} (${f2(p0[0] - D[0])}; ${f2(p0[1] - D[1])})</text>`;
    }
    // units in the drawn area: width × depth
    if (opts.unitDims) for (const r of G.rects) if (r.type !== 'object' && r.type !== 'venue') { const cx = (r.c[0][0] + r.c[2][0]) / 2, cz = (r.c[0][1] + r.c[2][1]) / 2; g += `<text x="${X(cx)}" y="${Y(cz) + small * 1.5}" font-size="${Math.max(1.2, small * 0.75)}" text-anchor="middle" fill="${DIM}">${f2(r.w)}×${f2(r.d)}</text>`; }
  }
  // dimensions placed on the plan by the user (always printed)
  if (G.dims.length) {
    const udim = (a, b, off, text) => { const ax = X(a[0]), ay = Y(a[1]), bx = X(b[0]), by = Y(b[1]), dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 2) return '';
      const nx = -dy / l, ny = dx / l, A2 = [ax + nx * off, ay + ny * off], B2 = [bx + nx * off, by + ny * off], sg = Math.sign(off) || 1; let ang = Math.atan2(dy, dx) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      const tick = P2 => `<line x1="${P2[0] - 1.1}" y1="${P2[1] + 1.1}" x2="${P2[0] + 1.1}" y2="${P2[1] - 1.1}" stroke="${INK}" stroke-width="0.4" transform="rotate(${ang} ${P2[0]} ${P2[1]})"/>`, mx = (A2[0] + B2[0]) / 2, my = (A2[1] + B2[1]) / 2;
      return `<g><line x1="${ax}" y1="${ay}" x2="${A2[0] + nx * sg * 1.5}" y2="${A2[1] + ny * sg * 1.5}" stroke="${INK}" stroke-width="0.18"/><line x1="${bx}" y1="${by}" x2="${B2[0] + nx * sg * 1.5}" y2="${B2[1] + ny * sg * 1.5}" stroke="${INK}" stroke-width="0.18"/><line x1="${A2[0]}" y1="${A2[1]}" x2="${B2[0]}" y2="${B2[1]}" stroke="${INK}" stroke-width="0.25"/>${tick(A2)}${tick(B2)}<text x="${mx}" y="${my}" dy="-0.9" font-size="${ts}" font-weight="bold" text-anchor="middle" fill="${INK}" transform="rotate(${ang} ${mx} ${my})">${esc(text)}</text></g>`; };
    for (const d of G.dims) g += udim(d.a, d.b, -d.offset * k || -0.01, d.text || f2(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1])));
  }
  // datum
  if (D[0] >= area.x0 && D[0] <= area.x1 && D[1] >= area.z0 && D[1] <= area.z1) {
    const dx = X(D[0]), dy = Y(D[1]);
    g += `<circle cx="${dx}" cy="${dy}" r="2" fill="none" stroke="${INK}" stroke-width="0.35"/><path d="M${dx - 2},${dy}A2,2 0 0 1 ${dx},${dy - 2}L${dx},${dy}Z M${dx + 2},${dy}A2,2 0 0 1 ${dx},${dy + 2}L${dx},${dy}Z" fill="${INK}"/><text x="${dx + 3}" y="${dy - 2.5}" font-size="${small}" font-weight="bold" fill="${INK}">DATUM 0,0</text>`;
  }
  s += `<g clip-path="url(#dc)">${g}</g>`;
  // plan north, scale bar
  const nx = draw.x + draw.w - 8, ny = draw.y + 10;
  s += `<g><circle cx="${nx}" cy="${ny}" r="5" fill="none" stroke="${INK}" stroke-width="0.3"/><path d="M${nx},${ny - 6}L${nx + 2.2},${ny + 3}L${nx},${ny + 1.5}L${nx - 2.2},${ny + 3}Z" fill="${INK}"/><text x="${nx}" y="${ny + 9}" font-size="2" text-anchor="middle" fill="${INK}">plan up</text></g>`;
  const sbLen = [1, 2, 5, 10, 20, 50, 100].find(v => v * k >= 30) || 100, sbx = draw.x + 4, sby = draw.y + draw.h - 5;
  let sb = ''; for (let i = 0; i < 5; i++) sb += `<rect x="${sbx + i * sbLen * k / 5}" y="${sby}" width="${sbLen * k / 5}" height="1.6" fill="${i % 2 ? '#fff' : INK}" stroke="${INK}" stroke-width="0.2"/>`;
  s += `<g>${sb}<text x="${sbx}" y="${sby - 1}" font-size="2" fill="${INK}">0</text><text x="${sbx + sbLen * k}" y="${sby - 1}" font-size="2" text-anchor="middle" fill="${INK}">${sbLen} m</text></g>`;
  // legend
  const lx = draw.x + 4, ly = draw.y + 4;
  s += `<g font-size="2" fill="${INK}"><rect x="${lx - 1.5}" y="${ly - 2.5}" width="46" height="14" fill="#fff" stroke="${MUTE}" stroke-width="0.2"/>
    <line x1="${lx}" y1="${ly}" x2="${lx + 8}" y2="${ly}" stroke="${BELT}" stroke-width="0.45"/><text x="${lx + 10}" y="${ly + 0.7}">Retractable belt</text>
    <circle cx="${lx + 4}" cy="${ly + 4}" r="0.9" fill="#fff" stroke="${INK}" stroke-width="0.3"/><text x="${lx + 10}" y="${ly + 4.7}">Belt post (number, coordinates)</text>
    <line x1="${lx}" y1="${ly + 8}" x2="${lx + 8}" y2="${ly + 8}" stroke="${DIM}" stroke-width="0.25"/><text x="${lx + 10}" y="${ly + 8.7}">Dimension (m)</text></g>`;
  // title block
  const tb = { x: frame.x + frame.w - 190, y: frame.y + frame.h - tbH, w: 190, h: tbH };
  const cell = (x, y, w, h, label, value, big?) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="${INK}" stroke-width="0.3"/><text x="${x + 1.5}" y="${y + 2.8}" font-size="1.8" fill="${MUTE}">${esc(label)}</text><text x="${x + 1.5}" y="${y + h - 2.2}" font-size="${big ? 4 : 2.8}" font-weight="${big ? 'bold' : 'normal'}" fill="${INK}">${esc(value)}</text>`;
  s += cell(tb.x, tb.y, 190, 12, 'Drawing', opts.title || 'Queue layout', true);
  s += cell(tb.x, tb.y + 12, 120, 10, 'Project', opts.project || '') + cell(tb.x + 120, tb.y + 12, 70, 10, 'Floor', G.levelName);
  s += cell(tb.x, tb.y + 22, 40, 10, 'Scale', `1:${scale} (${opts.paper || 'A3'})`) + cell(tb.x + 40, tb.y + 22, 40, 10, 'Date', opts.date || '') + cell(tb.x + 80, tb.y + 22, 55, 10, 'Drawn by', opts.author || '') + cell(tb.x + 135, tb.y + 22, 55, 10, 'Drawing no.', opts.number || '');
  s += `<rect x="${tb.x}" y="${tb.y + 32}" width="190" height="${tbH - 32}" fill="#fff" stroke="${INK}" stroke-width="0.3"/><text x="${tb.x + 1.5}" y="${tb.y + 36}" font-size="1.9" fill="${INK}">Dimensions in metres. Coordinates of posts from the datum (x right, y down the plan). Print at 100 % (actual size). Check on site before installing.</text><text x="${tb.x + 1.5}" y="${tb.y + 39}" font-size="1.7" fill="${MUTE}">${esc(opts.generator || 'Terminal flow simulator')}</text>`;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}mm" height="${PH}mm" viewBox="0 0 ${PW} ${PH}" font-family="Arial, Helvetica, sans-serif">${s}</svg>`, posts: postIx };
}

// ---------------------------------------------------------------- tables: posts and bill of materials
function postRows(G, D, area) {
  const rows = []; let n = 0;
  for (const q of G.queues) q.posts.forEach((p, i) => { n++; if (p[0] < area.x0 || p[0] > area.x1 || p[1] < area.z0 || p[1] > area.z1) return; rows.push({ n, queue: q.label, i: i + 1, x: p[0] - D[0], y: p[1] - D[1] }); });
  return rows;
}
function inArea(G, area) {
  const inside = pts => pts.some(p => p[0] >= area.x0 && p[0] <= area.x1 && p[1] >= area.z0 && p[1] <= area.z1);
  return { queues: G.queues.filter(q => inside(q.posts.concat(q.path))), rects: G.rects.filter(r => inside(r.c)) };
}
export function postsCSV(G, area, D) {
  const lines = ['post;queue;post in queue;x_m;y_m'];
  for (const r of postRows(G, D, area)) lines.push([r.n, '"' + String(r.queue).replace(/"/g, '""') + '"', r.i, f2(r.x), f2(r.y)].join(';'));
  return lines.join('\r\n') + '\r\n';
}
export function drawingHTML(G, area, opts) {
  const Lw = layoutSheet(area, opts), D = opts.datum || [0, 0], { svg } = drawingSVG(G, area, opts, Lw);
  const rows = postRows(G, D, area), IA = inArea(G, area);
  const bom = IA.queues.map(q => `<tr><td>${esc(q.label)}</td><td>${q.custom ? 'drawn line' : `${q.lanes} × ${f2(q.L)} m`}</td><td class="n">${f2(q.w)}</td><td class="n">${f2(q.beltLen)}</td><td class="n">${q.posts.length}</td><td class="n">${q.cap}</td></tr>`).join('');
  const tot = IA.queues.reduce((a, q) => [a[0] + q.beltLen, a[1] + q.posts.length], [0, 0]);
  const units = IA.rects.filter(r => r.type !== 'object').map(r => `<tr><td>${esc(r.label)}</td><td>${esc(r.kind || r.type)}</td><td class="n">${f2(r.x - D[0])}</td><td class="n">${f2(r.z - D[1])}</td><td class="n">${f2(r.w)} × ${f2(r.d)}</td><td class="n">${Math.round(((r.rot % 360) + 360) % 360)}°</td></tr>`).join('');
  const half = Math.ceil(rows.length / 2), col = rs => `<table><thead><tr><th>Post</th><th>Queue</th><th>No.</th><th class="n">x (m)</th><th class="n">y (m)</th></tr></thead><tbody>${rs.map(r => `<tr><td>${r.n}</td><td>${esc(r.queue)}</td><td>${r.i}</td><td class="n">${f2(r.x)}</td><td class="n">${f2(r.y)}</td></tr>`).join('')}</tbody></table>`;
  const [PW, PH] = [Lw.PW, Lw.PH];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(opts.title || 'Queue layout')}</title><style>
@page{size:${PW}mm ${PH}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#1b2330;background:#e9ecef}
.sheet{width:${PW}mm;height:${PH}mm;background:#fff;margin:8mm auto;box-shadow:0 2px 10px rgba(0,0,0,.15);position:relative;overflow:hidden;page-break-after:always}
.sheet svg{display:block}.pg{padding:14mm 16mm;font-size:9pt}.pg h2{font-size:13pt;margin:0 0 3mm}.pg h3{font-size:10.5pt;margin:6mm 0 2mm}
table{border-collapse:collapse;width:100%;font-size:8pt}th,td{border:0.2mm solid #b8c0ca;padding:0.8mm 1.6mm;text-align:left}th{background:#f1f3f5}.n{text-align:right;font-variant-numeric:tabular-nums}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:6mm}.hint{max-width:${PW}mm;margin:6mm auto 0;font-size:10pt;color:#5b6672}
@media print{body{background:#fff}.sheet{margin:0;box-shadow:none}.hint{display:none}}
</style></head><body>
<p class="hint">Print or save as PDF at <b>100 % / actual size</b>, paper ${esc(opts.paper || 'A3')} landscape, no margins, so the scale 1:${Lw.scale} is true.</p>
<div class="sheet">${svg}</div>
<div class="sheet"><div class="pg"><h2>${esc(opts.title || 'Queue layout')} · schedules</h2>
<p>${esc(opts.project || '')} · ${esc(G.levelName)} · datum at plan coordinates (${f2(D[0])}; ${f2(D[1])}) m · x to the right, y down the plan · ${esc(opts.date || '')}</p>
<h3>Bill of materials: queue barriers</h3><table><thead><tr><th>Queue</th><th>Lanes</th><th class="n">Lane width (m)</th><th class="n">Belt (m)</th><th class="n">Posts</th><th class="n">Holds (pax)</th></tr></thead><tbody>${bom}<tr><th colspan="3">Total</th><th class="n">${f2(tot[0])}</th><th class="n">${tot[1]}</th><th></th></tr></tbody></table>
<p style="font-size:8pt;color:#5b6672">Belt length is the sum of the belt spans between posts. Add 5–10 % for spare belts and posts.</p>
${units ? `<h3>Units and fittings</h3><table><thead><tr><th>Name</th><th>Kind</th><th class="n">Centre x (m)</th><th class="n">Centre y (m)</th><th class="n">Size w × d (m)</th><th class="n">Rotation</th></tr></thead><tbody>${units}</tbody></table>` : ''}
</div></div>
${rows.length ? `<div class="sheet"><div class="pg"><h2>Belt post coordinates</h2><p>From the datum, in metres. Set out the first post of each queue, then check the diagonals.</p><div class="cols">${col(rows.slice(0, half))}${col(rows.slice(half))}</div></div></div>` : ''}
</body></html>`;
}

// ---------------------------------------------------------------- DXF (AutoCAD R12 ASCII; 1 unit = 1 m; y up)
export function drawingDXF(G, area, opts) {
  const D = opts.datum || [0, 0], X = x => +(x - D[0]).toFixed(4), Y = z => +(D[1] - z).toFixed(4);
  const L = [], put = (...a) => { for (const v of a) L.push(String(v)); };
  const LAYERS = [['WALLS', 7], ['UNDERLAY', 8], ['GRID', 9], ['ZONES', 8], ['UNITS', 5], ['QUEUE_BELTS', 1], ['QUEUE_POSTS', 7], ['QUEUE_PATH', 8], ['DIMS', 5], ['TEXT', 7], ['DOORS', 3], ['EXIT_PATHS', 3]];
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 6, 9, '$EXTMIN', 10, X(area.x0), 20, Y(area.z1), 9, '$EXTMAX', 10, X(area.x1), 20, Y(area.z0), 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, LAYERS.length);
  for (const [n, c] of LAYERS) put(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS');
  put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const line = (ly, a, b) => put(0, 'LINE', 8, ly, 10, X(a[0]), 20, Y(a[1]), 30, 0, 11, X(b[0]), 21, Y(b[1]), 31, 0);
  const pl = (ly, pts, close) => { put(0, 'POLYLINE', 8, ly, 66, 1, 70, close ? 1 : 0); for (const p of pts) put(0, 'VERTEX', 8, ly, 10, X(p[0]), 20, Y(p[1]), 30, 0); put(0, 'SEQEND', 8, ly); };
  const text = (ly, p, h, t, align?) => { const s = String(t).replace(/[\r\n]/g, ' '); if (align) put(0, 'TEXT', 8, ly, 10, X(p[0]), 20, Y(p[1]), 30, 0, 40, h, 1, s, 72, 1, 11, X(p[0]), 21, Y(p[1]), 31, 0); else put(0, 'TEXT', 8, ly, 10, X(p[0]), 20, Y(p[1]), 30, 0, 40, h, 1, s); };
  for (const w of G.walls) pl('WALLS', w.pts, false);
  for (const u of G.under) pl('UNDERLAY', u.pts, false);
  for (const g of G.grid) pl('GRID', g.pts, false);
  for (const z of G.zones) { pl('ZONES', z.c, true); text('TEXT', z.c[0], 0.4, z.label); }
  for (const d of G.doors) { pl('DOORS', d.c, true); text('TEXT', [(d.c[0][0] + d.c[2][0]) / 2, (d.c[0][1] + d.c[2][1]) / 2], 0.3, d.label, true); }
  for (const r of G.rects) { pl('UNITS', r.c, true); text('TEXT', [(r.c[0][0] + r.c[2][0]) / 2, (r.c[0][1] + r.c[2][1]) / 2], 0.25, r.label, true); }
  for (const w of G.paths) { pl('EXIT_PATHS', w.pts, false); text('TEXT', w.pts[0], 0.3, w.label); }
  for (const d of G.dims) { // as lines and text, so any CAD program shows them the same
    const dx = d.b[0] - d.a[0], dz = d.b[1] - d.a[1], l = Math.hypot(dx, dz) || 1, nx = dz / l * d.offset, nz = -dx / l * d.offset, A2 = [d.a[0] + nx, d.a[1] + nz], B2 = [d.b[0] + nx, d.b[1] + nz];
    line('DIMS', d.a, A2); line('DIMS', d.b, B2); line('DIMS', A2, B2); text('DIMS', [(A2[0] + B2[0]) / 2, (A2[1] + B2[1]) / 2], 0.25, d.text || f2(l), true);
  }
  let n = 0;
  for (const q of G.queues) {
    pl('QUEUE_PATH', q.path, false);
    for (const b of q.belts) line('QUEUE_BELTS', [b[0], b[1]], [b[2], b[3]]);
    for (const p of q.posts) { n++; put(0, 'CIRCLE', 8, 'QUEUE_POSTS', 10, X(p[0]), 20, Y(p[1]), 30, 0, 40, 0.15); text('TEXT', [p[0] + 0.2, p[1] - 0.2], 0.12, 'P' + n); }
    text('TEXT', q.path[0], 0.35, q.label + ' IN'); text('TEXT', q.path[q.path.length - 1], 0.35, 'OUT');
    if (q.c) text('DIMS', [(q.c[2][0] + q.c[3][0]) / 2, (q.c[2][1] + q.c[3][1]) / 2 + 0.6], 0.25, `${q.lanes} lanes x ${f2(q.L)} m, lane ${f2(q.w)} m, belt ${f2(q.beltLen)} m, ${q.posts.length} posts`, true);
  }
  text('TEXT', D, 0.3, 'DATUM 0,0');
  put(0, 'ENDSEC', 0, 'EOF');
  return L.join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- a minimal ZIP (stored, no compression)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
export function zipFiles(files) { // [{name, data: string|Uint8Array}]
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, name = enc.encode(f.name), crc = crc32(data);
    const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
    parts.push(new Uint8Array(head), name, data);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(csize), ...u32(off), 0, 0]);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

export const DRAWING_SCALES = SCALES, DRAWING_PAPER = Object.keys(PAPER);

// ---------------------------------------------------------------- a picture of one moment: plan crop + people + the problem ringed
// box = [x0, z0, x1, z1] in metres; pts = flat [x, z, kind, …] (kind 0 = moving/standing, 1 = in a queue, 2 = well-wisher/welcomer)
export function snapshotSVG(G, box, pts, mark, opts: any = {}) {
  const [x0, z0, x1, z1] = box, W = x1 - x0, H = z1 - z0, px = opts.width || 560, sc = px / W, ph = Math.round(H * sc);
  const P = p => `${((p[0] - x0) * sc).toFixed(1)},${((p[1] - z0) * sc).toFixed(1)}`;
  const inBox = cs => cs.some(c => c[0] >= x0 - 5 && c[0] <= x1 + 5 && c[1] >= z0 - 5 && c[1] <= z1 + 5);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${ph}" width="100%" style="max-width:${px}px;background:#fbfaf7;border:1px solid #d9dde2;border-radius:8px" font-family="Arial, sans-serif">`;
  for (const z of G.zones) if (inBox(z.c)) s += `<polygon points="${z.c.map(P).join(' ')}" fill="#eef3ea" stroke="#c9d6c2" stroke-width="1"/>`;
  for (const r of G.rects) if (inBox(r.c)) s += `<polygon points="${r.c.map(P).join(' ')}" fill="${r.type === 'venue' ? '#efe7f6' : r.type === 'object' ? '#ece9e2' : '#dfe5ec'}" stroke="#8b96a3" stroke-width="1"/>`;
  for (const q of G.queues) if (inBox(q.path.length ? q.path : q.posts)) for (const b of q.belts) s += `<line x1="${((b[0] - x0) * sc).toFixed(1)}" y1="${((b[1] - z0) * sc).toFixed(1)}" x2="${((b[2] - x0) * sc).toFixed(1)}" y2="${((b[3] - z0) * sc).toFixed(1)}" stroke="${BELT}" stroke-width="1.2" opacity=".7"/>`;
  for (const w of G.walls) if (inBox(w.pts)) s += `<polyline points="${w.pts.map(P).join(' ')}" fill="none" stroke="${w.kind === 'glass' ? '#7fb3d5' : INK}" stroke-width="${Math.max(1.5, w.t * sc).toFixed(1)}"/>`;
  for (const r of G.rects) if (inBox(r.c) && r.w * sc > 26) s += `<text x="${((r.x - x0) * sc).toFixed(1)}" y="${((r.z - z0) * sc + 3).toFixed(1)}" font-size="9" text-anchor="middle" fill="${MUTE}">${esc(r.label)}</text>`;
  const col = ['#1f6fb2', '#e07b00', '#8a8f96'];
  for (let i = 0; i + 2 < pts.length; i += 3) { const x = pts[i], z = pts[i + 1]; if (x < x0 || x > x1 || z < z0 || z > z1) continue; s += `<circle cx="${((x - x0) * sc).toFixed(1)}" cy="${((z - z0) * sc).toFixed(1)}" r="${Math.max(1.6, 0.25 * sc).toFixed(1)}" fill="${col[pts[i + 2]] || col[0]}"/>`; }
  if (mark) { const cx = (mark.x - x0) * sc, cy = (mark.z - z0) * sc, rr = Math.max(14, (mark.r || 6) * sc * 0.6); s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rr.toFixed(1)}" fill="none" stroke="#d32f2f" stroke-width="3" stroke-dasharray="7 4"/>`; }
  // scale bar and legend
  const bar = W > 60 ? 10 : 5; s += `<g transform="translate(10,${ph - 12})"><line x1="0" y1="0" x2="${(bar * sc).toFixed(1)}" y2="0" stroke="${INK}" stroke-width="2"/><text x="${(bar * sc + 5).toFixed(1)}" y="4" font-size="10" fill="${INK}">${bar} m</text></g>`;
  if (opts.caption) s += `<text x="${px - 8}" y="14" font-size="11" text-anchor="end" fill="${INK}" font-weight="700">${esc(opts.caption)}</text>`;
  s += `<g transform="translate(${px - 250},${ph - 12})" font-size="10" fill="${MUTE}"><circle cx="0" cy="-3" r="3" fill="${col[1]}"/><text x="6" y="0">in a queue</text><circle cx="80" cy="-3" r="3" fill="${col[0]}"/><text x="86" y="0">others</text><circle cx="140" cy="-3" r="3" fill="${col[2]}"/><text x="146" y="0">well-wishers</text></g>`;
  return s + '</svg>';
}
