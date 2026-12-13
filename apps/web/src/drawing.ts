// Technical drawings of a layout: a scaled, dimensioned plan with a title block, a post coordinate table and a
// bill of materials, as a printable HTML page (print to PDF at 100%), an SVG, a DXF for CAD (zipped) and a CSV.
// They follow the design system's Technical drawings (PaxTwin design system, drawing rules): ISO 5457 sheet,
// ISO 7200 title block, ISO 5455 scales, ISO 128 lines, ISO 3098 lettering in osifont, ISO 129-1 dimensions,
// black on white, DXF layers after ISO 13567. World coordinates are metres; x to the right, z down the plan.
// On paper 1 unit = 1 mm.
import OSIFONT from '../assets/fonts/osifont-lgpl3fe.woff';

const PAPER = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
const SCALES = [20, 50, 100, 200, 500, 1000, 2000]; // ISO 5455 only
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f2 = v => (Math.round(v * 100) / 100).toFixed(2);
const INK = '#1b2330', MUTE = '#5b6672', BELT = '#c0392b'; // for the snapshot pictures in the app, not the drawings

// true north as set in Design (Hall), degrees clockwise from the top of the plan; 0 when not set
export const northOf = scn => { const v = +((scn && scn.hall && scn.hall.north) || 0); return isFinite(v) ? ((v % 360) + 360) % 360 : 0; };
// ---------------------------------------------------------------- what is on the floor, as plain geometry
export function collect(scn, S, lv, opts: any = {}) {
  const A = S.analyze(scn), on = o => S.lvOf(o) === lv, out: any = { walls: [], rects: [], zones: [], queues: [], doors: [], under: [], grid: [], paths: [], dims: [] };
  const L = (scn.levels || []).find(l => l.id === lv) || scn.levels[0];
  const B = L && L.bounds ? L.bounds : { x0: 0, z0: 0, x1: scn.hall.w, z1: scn.hall.d };
  out.bounds = B; out.levelName = L ? (L.name || L.id) : '';
  out.north = northOf(scn); // true north, degrees clockwise from the top of the plan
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
      posts: g.posts.map(p => [p[0], p[1]]), belts: g.belts, path: g.path, entry: g.entry, exit: g.end || g.exit, len: g.fullLen || g.len, beltLen, cap: (A.caps[q.id] || {}).pax || 0 });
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

// ---------------------------------------------------------------- the sheet (ISO 5457), lines (ISO 128), lettering (ISO 3098)
// Line widths come only from the ISO series; wide is twice narrow. Text heights only 2.5, 3.5, 5 and 7 mm, in osifont.
const LW = paper => paper === 'A2' || paper === 'A1' ? { wide: 0.7, narrow: 0.35 } : { wide: 0.5, narrow: 0.25 };
const H = { note: 2.5, label: 3.5, area: 5, title: 7 };
const FONT = 'osifont, "ISOCPEUR", "Isocpeur", sans-serif';
const textW = (t, h) => String(t).length * h * 0.68; // osifont: about 0.68 h per character with spacing
/** ISO 128 line types, scaled to the line width d: dashed, long-dash dotted, long-dash double-dotted. */
const dash = (type, d) => type === 'dashed' ? `${12 * d} ${3 * d}` : type === 'chain' ? `${24 * d} ${3 * d} ${0.5 * d} ${3 * d}` : type === 'chain2' ? `${24 * d} ${3 * d} ${0.5 * d} ${3 * d} ${0.5 * d} ${3 * d}` : '';
const STATUS = 'Planning drawing from a simulation model. Not for construction. Check dimensions on site.';
const TB_W = 180, TB_H = 52, REV_ROW = 5;
/** Identification number: PTW-<airport code>-<floor>-<nnn>, at most 16 characters. */
export const drawingId = (code, floor, n = 1) => `PTW-${String(code || 'XXX').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'XXX'}-${String(floor || 'L0').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3)}-${String(n).padStart(3, '0')}`.slice(0, 16);

export function layoutSheet(area, opts) {
  const [PW, PH] = PAPER[opts.paper] || PAPER.A3;
  // borders: 20 mm on the left for filing, 10 mm on the other sides
  const frame = { x: 20, y: 10, w: PW - 30, h: PH - 20 };
  const revs = (opts.revisions || []).length || 1, revH = REV_ROW * (revs + 1);
  const band = TB_H + revH + 4; // title block and revision table at the bottom right; legend and scale bar to their left
  const draw = { x: frame.x + 9, y: frame.y + 8, w: frame.w - 14, h: frame.h - band - 12 };
  const aw = area.x1 - area.x0, ad = area.z1 - area.z0;
  let scale = SCALES.includes(+opts.scale) ? +opts.scale : 0;
  if (!scale) { scale = SCALES[SCALES.length - 1]; for (const s of SCALES) if (aw * 1000 / s <= draw.w && ad * 1000 / s <= draw.h) { scale = s; break; } }
  const k = 1000 / scale; // mm on paper per metre
  const ox = draw.x + (draw.w - aw * k) / 2, oy = draw.y + (draw.h - ad * k) / 2;
  return { PW, PH, frame, draw, band, revH, tbH: TB_H, scale, k, lw: LW(opts.paper), X: x => ox + (x - area.x0) * k, Y: z => oy + (z - area.z0) * k, area };
}

/** The frame, centring marks and grid reference of ISO 5457. */
function sheetFrame(PW, PH, frame, lw) {
  let s = `<rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" fill="none" stroke="#000" stroke-width="0.7"/>`;
  const cx = frame.x + frame.w / 2, cy = frame.y + frame.h / 2;
  // centring marks: 0.7 mm, from the paper edge across the border and 5 mm over the frame
  s += `<g stroke="#000" stroke-width="0.7"><line x1="${cx}" y1="0" x2="${cx}" y2="${frame.y + 5}"/><line x1="${cx}" y1="${PH}" x2="${cx}" y2="${frame.y + frame.h - 5}"/><line x1="0" y1="${cy}" x2="${frame.x + 5}" y2="${cy}"/><line x1="${PW}" y1="${cy}" x2="${frame.x + frame.w - 5}" y2="${cy}"/></g>`;
  // grid reference: 50 mm fields measured from the centring marks; numbers along top and bottom, letters down the sides
  const cuts = (a, b, c) => { const out = []; for (let v = c + 50; v < b - 1; v += 50) out.push(v); for (let v = c - 50; v > a + 1; v -= 50) out.push(v); return out.concat([c]).sort((x, y) => x - y); };
  const xs = cuts(frame.x, frame.x + frame.w, cx), ys = cuts(frame.y, frame.y + frame.h, cy);
  const LET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // without I and O
  let g = '';
  for (const x of xs) if (x !== cx) g += `<line x1="${x}" y1="${frame.y}" x2="${x}" y2="${frame.y - 5}"/><line x1="${x}" y1="${frame.y + frame.h}" x2="${x}" y2="${frame.y + frame.h + 5}"/>`;
  for (const y of ys) if (y !== cy) g += `<line x1="${frame.x}" y1="${y}" x2="${frame.x - 5}" y2="${y}"/><line x1="${frame.x + frame.w}" y1="${y}" x2="${frame.x + frame.w + 5}" y2="${y}"/>`;
  let t = '';
  const xb = [frame.x, ...xs, frame.x + frame.w], yb = [frame.y, ...ys, frame.y + frame.h];
  for (let i = 0; i + 1 < xb.length; i++) { const m = (xb[i] + xb[i + 1]) / 2; t += `<text x="${m}" y="${frame.y - 3.2}" text-anchor="middle">${i + 1}</text><text x="${m}" y="${frame.y + frame.h + 6.7}" text-anchor="middle">${i + 1}</text>`; }
  for (let i = 0; i + 1 < yb.length; i++) { const m = (yb[i] + yb[i + 1]) / 2 + H.label * 0.36; t += `<text x="${frame.x - 10}" y="${m}" text-anchor="middle">${LET[i] || ''}</text><text x="${frame.x + frame.w + 5}" y="${m}" text-anchor="middle">${LET[i] || ''}</text>`; }
  return s + `<g stroke="#000" stroke-width="${lw.narrow}">${g}</g><g font-size="${H.label}" fill="#000">${t}</g>`;
}

/** The title block of ISO 7200 (180 mm wide) with the revision table above it. */
function titleBlock(frame, G, opts, scale, revH) {
  const x0 = frame.x + frame.w - TB_W, y0 = frame.y + frame.h - TB_H, W = TB_W;
  const L = 0.35, cell = (x, y, w, h, label, value, size = H.label) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#000" stroke-width="${L}"/><text x="${x + 1.2}" y="${y + 3.1}" font-size="${H.note}" fill="#000">${esc(label)}</text>`
    + (value !== '' ? `<text x="${x + 1.2}" y="${y + h - 1.6}" font-size="${size}" fill="#000"${size === H.title ? ' font-weight="bold"' : ''}>${esc(value)}</text>` : '');
  const revs = opts.revisions && opts.revisions.length ? opts.revisions : [{ index: opts.revision || 'A', date: opts.date || '', description: 'First issue', by: opts.author || '' }];
  let s = '';
  // revision table: index, date, description, by (newest on top)
  const ry = y0 - revH; const rc: [number, number, string][] = [[0, 15, 'Rev.'], [15, 28, 'Date'], [43, 107, 'Description'], [150, 30, 'By']];
  s += `<rect x="${x0}" y="${ry}" width="${W}" height="${revH}" fill="#fff" stroke="#000" stroke-width="${L}"/>`;
  rc.forEach(([dx, w, h]) => { s += `<rect x="${x0 + dx}" y="${ry + revH - REV_ROW}" width="${w}" height="${REV_ROW}" fill="none" stroke="#000" stroke-width="${L}"/><text x="${x0 + dx + 1.2}" y="${ry + revH - 1.4}" font-size="${H.note}">${h}</text>`; });
  revs.slice().reverse().forEach((r, i) => { const y = ry + i * REV_ROW; rc.forEach(([dx, w], j) => { s += `<rect x="${x0 + dx}" y="${y}" width="${w}" height="${REV_ROW}" fill="none" stroke="#000" stroke-width="${L}"/><text x="${x0 + dx + 1.2}" y="${y + REV_ROW - 1.4}" font-size="${H.note}">${esc([r.index, r.date, r.description, r.by][j] || '')}</text>`; }); });
  // the fields
  let y = y0;
  s += cell(x0, y, 120, 13, 'Title', opts.title || 'Layout plan', H.title) + cell(x0 + 120, y, 60, 13, 'Identification number', opts.number || ''); y += 13;
  s += cell(x0, y, 120, 9, 'Supplementary title', opts.supplementary || G.levelName) + cell(x0 + 120, y, 20, 9, 'Rev.', opts.revision || revs[revs.length - 1].index) + cell(x0 + 140, y, 40, 9, 'Sheet', `${opts.sheet || 1} / ${opts.sheets || 1}`); y += 9;
  s += cell(x0, y, 70, 9, 'Legal owner', opts.owner || '') + cell(x0 + 70, y, 50, 9, 'Document type', opts.docType || 'Layout plan') + cell(x0 + 120, y, 36, 9, 'Date of issue', opts.date || '') + cell(x0 + 156, y, 24, 9, 'Language', opts.lang || 'en'); y += 9;
  s += cell(x0, y, 45, 9, 'Created by', opts.author || '') + cell(x0 + 45, y, 45, 9, 'Approved by', opts.approved || '') + cell(x0 + 90, y, 45, 9, 'Scale', `1:${scale} (${opts.paper || 'A3'})`) + cell(x0 + 135, y, 45, 9, 'Units', opts.units === 'mm' ? 'Dimensions in millimetres' : 'Dimensions in metres', H.note); y += 9;
  s += `<rect x="${x0}" y="${y}" width="${W}" height="${y0 + TB_H - y}" fill="#fff" stroke="#000" stroke-width="${L}"/><text x="${x0 + 1.2}" y="${y + 3.6}" font-size="${H.note}">${STATUS}</text><text x="${x0 + 1.2}" y="${y + 7.6}" font-size="${H.note}">${esc(opts.generator || 'PaxTwin')}</text>`;
  return s;
}

export function drawingSVG(G, area, opts, Lw) {
  const { PW, PH, frame, draw, scale, k, X, Y, lw, revH } = Lw;
  const D = opts.datum || [0, 0], dimOn = opts.dims !== false, postNo = opts.postNumbers !== false && k >= 4, col = !!opts.colour;
  const N = lw.narrow, Wd = lw.wide, INKc = '#000', BELTc = col ? '#c0392b' : INKc, PATHc = col ? '#1a7f4b' : INKc, ZONEc = col ? '#1f5fbf' : INKc;
  const used = new Set<string>();
  const P = p => `${X(p[0]).toFixed(2)},${Y(p[1]).toFixed(2)}`;
  const poly = (pts, close?) => pts.map((p, i) => (i ? 'L' : 'M') + P(p)).join('') + (close ? 'Z' : '');
  // a label in the largest ISO height that fits the space, or nothing (the schedules list everything by name)
  const fitH = (txt, wmm, sizes = [H.label, H.note]) => sizes.find(h => textW(txt, h) <= wmm) || 0;
  let s = `<style>@font-face{font-family:osifont;src:url("${OSIFONT}") format("woff")}text{font-family:${FONT}}</style>`;
  s += `<rect width="${PW}" height="${PH}" fill="#fff"/>` + sheetFrame(PW, PH, frame, lw);
  s += `<defs><clipPath id="dc"><rect x="${draw.x}" y="${draw.y}" width="${draw.w}" height="${draw.h}"/></clipPath>
    <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,1L10,5L0,9z" fill="${INKc}"/></marker></defs>`;
  // coordinate axes from the datum along the edges of the drawing space (metres)
  const step = [1, 2, 5, 10, 20, 50, 100].find(st => st * k >= 16) || 100;
  let tk = '';
  for (let x = Math.ceil((area.x0 - D[0]) / step) * step + D[0]; x <= area.x1 + 1e-6; x += step) { const sx = X(x); if (sx < draw.x || sx > draw.x + draw.w) continue; tk += `<line x1="${sx}" y1="${draw.y - 2}" x2="${sx}" y2="${draw.y}" stroke="#000" stroke-width="${N}"/><text x="${sx}" y="${draw.y - 2.8}" font-size="${H.note}" text-anchor="middle">${f2(x - D[0]).replace(/\.00$/, '')}</text>`; }
  for (let z = Math.ceil((area.z0 - D[1]) / step) * step + D[1]; z <= area.z1 + 1e-6; z += step) { const sy = Y(z); if (sy < draw.y || sy > draw.y + draw.h) continue; tk += `<line x1="${draw.x - 2}" y1="${sy}" x2="${draw.x}" y2="${sy}" stroke="#000" stroke-width="${N}"/><text x="${draw.x - 2.8}" y="${sy + H.note * 0.36}" font-size="${H.note}" text-anchor="end">${f2(z - D[1]).replace(/\.00$/, '')}</text>`; }
  s += tk;
  let g = '';
  // floor-plan underlay: 50 % grey, narrow lines only
  for (const l of G.under) { g += `<path d="${poly(l.pts)}" fill="none" stroke="#808080" stroke-width="${N}"/>`; used.add('under'); }
  // structural grid lines and axes: long-dash dotted narrow, with grid bubbles
  G.grid.forEach((l, i) => { const a = l.pts[0]; g += `<path d="${poly(l.pts)}" fill="none" stroke="#000" stroke-width="${N}" stroke-dasharray="${dash('chain', N)}"/><circle cx="${X(a[0])}" cy="${Y(a[1])}" r="4" fill="#fff" stroke="#000" stroke-width="${N}"/><text x="${X(a[0])}" y="${Y(a[1]) + H.label * 0.36}" font-size="${H.label}" text-anchor="middle">${esc(String(l.name || i + 1).slice(0, 3))}</text>`; used.add('grid'); });
  // zones and restricted-area lines: long-dash double-dotted narrow; area names 5 mm
  for (const z of G.zones) { const w = Math.abs(X(z.c[1][0]) - X(z.c[0][0])) || 40, h = fitH(z.label, w - 3, [H.area, H.label, H.note]); g += `<path d="${poly(z.c, true)}" fill="none" stroke="${ZONEc}" stroke-width="${N}" stroke-dasharray="${dash('chain2', N)}"/>` + (h ? `<text x="${X(z.c[0][0]) + 1.5}" y="${Y(z.c[0][1]) + h + 1.5}" font-size="${h}">${esc(z.label)}</text>` : ''); used.add('zone'); }
  // walls that are cut: continuous wide (true thickness where it is wider); glazing: two narrow lines
  for (const w of G.walls) {
    if (w.kind === 'glass' || w.kind === 'window') { const sw = Math.max(Wd + 2 * N, w.t * k); g += `<path d="${poly(w.pts)}" fill="none" stroke="#000" stroke-width="${sw.toFixed(2)}" stroke-linejoin="miter"/><path d="${poly(w.pts)}" fill="none" stroke="#fff" stroke-width="${(sw - 2 * N).toFixed(2)}" stroke-linejoin="miter"/>`; used.add('glass'); }
    else { g += `<path d="${poly(w.pts)}" fill="none" stroke="#000" stroke-width="${Math.max(Wd, w.t * k).toFixed(2)}" stroke-linejoin="miter"/>`; used.add('wall'); }
  }
  // doors: narrow outline, clear width dimensioned
  for (const d of G.doors) { const cx = (d.c[0][0] + d.c[2][0]) / 2, cz = (d.c[0][1] + d.c[2][1]) / 2, h = fitH(d.label, Math.max(d.w * k, 30)); g += `<path d="${poly(d.c, true)}" fill="#fff" stroke="#000" stroke-width="${N}"/>` + (h ? `<text x="${X(cx)}" y="${Y(cz) - 2}" font-size="${h}" text-anchor="middle">${esc(d.label)}</text>` : ''); used.add('door'); }
  // fixed units, desks, furniture: continuous narrow; venue and room names 5 mm where they fit
  for (const r of G.rects) {
    g += `<path d="${poly(r.c, true)}" fill="#fff" stroke="#000" stroke-width="${N}"/>`; used.add('unit');
    const cx = (r.c[0][0] + r.c[2][0]) / 2, cz = (r.c[0][1] + r.c[2][1]) / 2, wmm = Math.max(r.w, r.d) * k - 1.5;
    const h = r.type === 'venue' ? fitH(r.label, wmm, [H.area, H.label, H.note]) : r.type === 'object' ? 0 : fitH(r.label, wmm);
    if (h && Math.min(r.w, r.d) * k >= h * 1.2) { const rot = r.d > r.w * 1.3 && textW(r.label, h) > r.w * k ? ` transform="rotate(-90 ${X(cx)} ${Y(cz)})"` : ''; g += `<text x="${X(cx)}" y="${Y(cz) + h * 0.36}" font-size="${h}" text-anchor="middle"${rot}>${esc(r.label)}</text>`; }
  }
  // walking paths: continuous narrow with arrows (colour optional)
  for (const w of G.paths) {
    g += `<path d="${poly(w.pts)}" fill="none" stroke="${PATHc}" stroke-width="${N}"/>`; used.add('path');
    for (let i = 1; i < w.pts.length; i++) { const a = w.pts[i - 1], b = w.pts[i], mx = X((a[0] + b[0]) / 2), my = Y((a[1] + b[1]) / 2), ang = Math.atan2(Y(b[1]) - Y(a[1]), X(b[0]) - X(a[0])) * 180 / Math.PI; if (Math.hypot(X(b[0]) - X(a[0]), Y(b[1]) - Y(a[1])) > 10) g += `<path d="M-2,-1.2L2,0L-2,1.2Z" fill="${PATHc}" transform="translate(${mx} ${my}) rotate(${ang})"/>`; }
    if (textW(w.label, H.note) < 60) g += `<text x="${X(w.pts[0][0]) + 1}" y="${Y(w.pts[0][1]) - 1.2}" font-size="${H.note}">${esc(w.label)}</text>`;
  }
  // queues: centre line (long-dash dotted narrow), belts and posts (continuous narrow), in and out
  let pn = 0; const postIx = [];
  for (const q of G.queues) {
    g += `<path d="${poly(q.path)}" fill="none" stroke="#000" stroke-width="${N}" stroke-dasharray="${dash('chain', N)}"/>`; used.add('axis');
    for (const b of q.belts) g += `<line x1="${X(b[0]).toFixed(2)}" y1="${Y(b[1]).toFixed(2)}" x2="${X(b[2]).toFixed(2)}" y2="${Y(b[3]).toFixed(2)}" stroke="${BELTc}" stroke-width="${N}"/>`;
    if (q.belts.length) used.add('belt');
    const pr = Math.max(0.6, 0.15 * k);
    q.posts.forEach((p, i) => { pn++; postIx.push({ n: pn, q, i, p }); used.add('post'); g += `<circle cx="${X(p[0]).toFixed(2)}" cy="${Y(p[1]).toFixed(2)}" r="${pr.toFixed(2)}" fill="#fff" stroke="#000" stroke-width="${N}"/>`; if (postNo) g += `<text x="${(X(p[0]) + pr + 0.4).toFixed(2)}" y="${(Y(p[1]) - pr - 0.3).toFixed(2)}" font-size="${H.note}">${pn}</text>`; });
    const arrow = (p, dir, txt) => { const a = q.path[dir > 0 ? 0 : q.path.length - 1], b = q.path[dir > 0 ? 1 : q.path.length - 2]; const dx = (dir > 0 ? b[0] - a[0] : a[0] - b[0]), dz = (dir > 0 ? b[1] - a[1] : a[1] - b[1]), l = Math.hypot(dx, dz) || 1; const s0 = [p[0] - dx / l * 1.6, p[1] - dz / l * 1.6]; return `<line x1="${X(s0[0])}" y1="${Y(s0[1])}" x2="${X(p[0])}" y2="${Y(p[1])}" stroke="#000" stroke-width="${N}" marker-end="url(#ar)"/><text x="${X(s0[0])}" y="${Y(s0[1]) - 1}" font-size="${H.note}" text-anchor="middle">${txt}</text>`; };
    g += arrow(q.path[0], 1, 'In') + arrow(q.path[q.path.length - 1], -1, 'Out');
    const lab = q.c ? [(q.c[0][0] + q.c[2][0]) / 2, Math.min(q.c[0][1], q.c[1][1], q.c[2][1], q.c[3][1])] : q.path[0];
    g += `<text x="${X(lab[0])}" y="${Y(lab[1]) - (dimOn ? 9.5 : 1.5)}" font-size="${H.label}" text-anchor="middle">${esc(q.label)}</text>`;
  }
  // dimensions (ISO 129-1): narrow lines, oblique strokes, the value above the line, readable from the bottom or the right
  const dim = (a, b, off, text) => { // a, b in metres; off in mm, to the left of a→b on paper
    const ax = X(a[0]), ay = Y(a[1]), bx = X(b[0]), by = Y(b[1]), dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 4) return '';
    const nx = -dy / l, ny = dx / l, A2 = [ax + nx * off, ay + ny * off], B2 = [bx + nx * off, by + ny * off], sg = Math.sign(off) || 1;
    let ang = Math.atan2(dy, dx) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
    const tick = P2 => `<line x1="${P2[0] - 1.25}" y1="${P2[1] + 1.25}" x2="${P2[0] + 1.25}" y2="${P2[1] - 1.25}" stroke="#000" stroke-width="${N}" transform="rotate(${ang} ${P2[0]} ${P2[1]})"/>`;
    const mx = (A2[0] + B2[0]) / 2, my = (A2[1] + B2[1]) / 2; used.add('dim');
    return `<g><line x1="${ax + nx * sg * 1}" y1="${ay + ny * sg * 1}" x2="${A2[0] + nx * sg * 2}" y2="${A2[1] + ny * sg * 2}" stroke="#000" stroke-width="${N}"/><line x1="${bx + nx * sg * 1}" y1="${by + ny * sg * 1}" x2="${B2[0] + nx * sg * 2}" y2="${B2[1] + ny * sg * 2}" stroke="#000" stroke-width="${N}"/>
      <line x1="${A2[0]}" y1="${A2[1]}" x2="${B2[0]}" y2="${B2[1]}" stroke="#000" stroke-width="${N}"/>${tick(A2)}${tick(B2)}
      <text x="${mx}" y="${my}" dy="-1" font-size="${H.note}" text-anchor="middle" transform="rotate(${ang} ${mx} ${my})">${esc(text)}</text></g>`;
  };
  if (dimOn) {
    for (const q of G.queues) {
      if (q.c) {
        // overall size on two sides, the clear lane width on the third
        const c = q.c, cen = [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2];
        const out = (a, b) => { const mx = (a[0] + b[0]) / 2 - cen[0], mz = (a[1] + b[1]) / 2 - cen[1], dx = b[0] - a[0], dz = b[1] - a[1]; return (-dz * mx + dx * mz) > 0 ? 6 : -6; };
        g += dim(c[0], c[1], out(c[0], c[1]), f2(Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1])));
        g += dim(c[1], c[2], out(c[1], c[2]), f2(Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1])));
        const across = q.posts.filter(p => Math.abs((p[0] - q.posts[0][0]) * (c[1][0] - c[0][0]) + (p[1] - q.posts[0][1]) * (c[1][1] - c[0][1])) < 0.05 * Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + 0.05);
        if (across.length >= 2) { across.sort((a, b) => Math.hypot(a[0] - q.posts[0][0], a[1] - q.posts[0][1]) - Math.hypot(b[0] - q.posts[0][0], b[1] - q.posts[0][1])); g += dim(across[0], across[1], out(c[3], c[0]) * 1.8, f2(Math.hypot(across[1][0] - across[0][0], across[1][1] - across[0][1]))); }
        const note = `${q.lanes} lanes × ${f2(q.L)} m, lane ${f2(q.w)} m · belt ${f2(q.beltLen)} m · ${q.posts.length} posts · holds ${q.cap}`;
        if (textW(note, H.note) < draw.w) g += `<text x="${X(cen[0])}" y="${Y(Math.max(c[0][1], c[1][1], c[2][1], c[3][1])) + 10.5}" font-size="${H.note}" text-anchor="middle">${note}</text>`;
      } else {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of q.posts.concat(q.path)) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
        g += dim([x0, z0], [x1, z0], 6, f2(x1 - x0)) + dim([x1, z0], [x1, z1], 6, f2(z1 - z0));
        g += `<text x="${X((x0 + x1) / 2)}" y="${Y(z1) + 6}" font-size="${H.note}" text-anchor="middle">drawn line ${f2(q.len)} m, width ${f2(q.w)} m · belt ${f2(q.beltLen)} m · ${q.posts.length} posts · holds ${q.cap}</text>`;
      }
      const p0 = q.posts[0]; if (p0) g += `<text x="${X(p0[0]) - 1}" y="${Y(p0[1]) + H.note + 1.2}" font-size="${H.note}" text-anchor="end">P${postIx.find(e => e.q === q).n} (${f2(p0[0] - D[0])}; ${f2(p0[1] - D[1])})</text>`;
    }
    // doors: clear width
    for (const d of G.doors) g += dim(d.c[3], d.c[2], -4, f2(d.w));
    if (opts.unitDims) for (const r of G.rects) if (r.type !== 'object' && r.type !== 'venue' && Math.min(r.w, r.d) * k >= 9) { const cx = (r.c[0][0] + r.c[2][0]) / 2, cz = (r.c[0][1] + r.c[2][1]) / 2; g += `<text x="${X(cx)}" y="${Y(cz) + H.note * 1.9}" font-size="${H.note}" text-anchor="middle">${f2(r.w)}×${f2(r.d)}</text>`; }
  }
  // dimensions placed on the plan by the user (always printed)
  for (const d of G.dims) g += dim(d.a, d.b, -d.offset * k || -0.01, d.text || f2(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1])));
  // datum and the coordinate axes for post coordinates
  if (D[0] >= area.x0 && D[0] <= area.x1 && D[1] >= area.z0 && D[1] <= area.z1) {
    const dx = X(D[0]), dy = Y(D[1]);
    g += `<circle cx="${dx}" cy="${dy}" r="2" fill="#fff" stroke="#000" stroke-width="${N}"/><path d="M${dx - 2},${dy}A2,2 0 0 1 ${dx},${dy - 2}L${dx},${dy}Z M${dx + 2},${dy}A2,2 0 0 1 ${dx},${dy + 2}L${dx},${dy}Z" fill="#000"/>`
      + `<line x1="${dx + 2}" y1="${dy}" x2="${dx + 12}" y2="${dy}" stroke="#000" stroke-width="${N}" marker-end="url(#ar)"/><text x="${dx + 13}" y="${dy + 0.9}" font-size="${H.note}">x</text>`
      + `<line x1="${dx}" y1="${dy + 2}" x2="${dx}" y2="${dy + 12}" stroke="#000" stroke-width="${N}" marker-end="url(#ar)"/><text x="${dx + 1}" y="${dy + 15}" font-size="${H.note}">y</text>`
      + `<text x="${dx + 3}" y="${dy - 2.8}" font-size="${H.note}">Datum 0,0</text>`;
    used.add('datum');
  }
  s += `<g clip-path="url(#dc)" fill="#000">${g}</g>`;
  // plan furniture in the band left of the title block: north arrow, scale bar, legend
  const bx = frame.x + 6, by = frame.y + frame.h - Lw.band + 4, bw = frame.w - TB_W - 12;
  const nx = bx + 6, ny = by + 8;
  s += `<g><circle cx="${nx}" cy="${ny}" r="5" fill="none" stroke="#000" stroke-width="${N}"/><path d="M${nx},${ny - 6}L${nx + 2.2},${ny + 3}L${nx},${ny + 1.5}L${nx - 2.2},${ny + 3}Z" fill="#000"/><text x="${nx}" y="${ny + 9.5}" font-size="${H.note}" text-anchor="middle">Plan north</text></g>`;
  // true north, where it differs from plan north (drawings.md): an open arrow turned by the angle set in Design
  const tn = G.north || 0, tx = nx + 17;
  if (tn) s += `<g><circle cx="${tx}" cy="${ny}" r="5" fill="none" stroke="#000" stroke-width="${N}"/><path transform="rotate(${+tn.toFixed(1)} ${tx} ${ny})" d="M${tx},${ny - 6}L${tx + 2.2},${ny + 3}L${tx},${ny + 1.5}L${tx - 2.2},${ny + 3}Z" fill="#fff" stroke="#000" stroke-width="${N}"/><text x="${tx}" y="${ny + 9.5}" font-size="${H.note}" text-anchor="middle">True north ${Math.round(tn)}°</text></g>`;
  const sbLen = [1, 2, 5, 10, 20, 50, 100].find(v => v * k >= 30) || 100, sbx = bx + (tn ? 38 : 18), sby = by + 6;
  let sb = ''; for (let i = 0; i < 5; i++) sb += `<rect x="${sbx + i * sbLen * k / 5}" y="${sby}" width="${sbLen * k / 5}" height="1.5" fill="${i % 2 ? '#fff' : '#000'}" stroke="#000" stroke-width="${N}"/>`;
  s += `<g>${sb}<text x="${sbx}" y="${sby - 1.2}" font-size="${H.note}" text-anchor="middle">0</text><text x="${sbx + sbLen * k}" y="${sby - 1.2}" font-size="${H.note}" text-anchor="middle">${sbLen} m</text><text x="${sbx}" y="${sby + 5.5}" font-size="${H.note}">Scale 1:${scale} on ${esc(opts.paper || 'A3')}. Print at 100 %.</text></g>`;
  // legend: every symbol and line type on the sheet
  const LEG = [
    ['wall', 'Wall, cut', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="#000" stroke-width="${Wd}"/>`],
    ['glass', 'Glazing', x => `<line x1="${x}" y1="-0.6" x2="${x + 8}" y2="-0.6" stroke="#000" stroke-width="${N}"/><line x1="${x}" y1="0.6" x2="${x + 8}" y2="0.6" stroke="#000" stroke-width="${N}"/>`],
    ['unit', 'Fixed unit, desk, furniture', x => `<rect x="${x}" y="-1.5" width="8" height="3" fill="#fff" stroke="#000" stroke-width="${N}"/>`],
    ['door', 'Entrance or exit', x => `<rect x="${x}" y="-0.6" width="8" height="1.2" fill="#fff" stroke="#000" stroke-width="${N}"/>`],
    ['belt', 'Retractable belt', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="${BELTc}" stroke-width="${N}"/>`],
    ['post', 'Belt post (number, coordinates)', x => `<circle cx="${x + 4}" cy="0" r="0.9" fill="#fff" stroke="#000" stroke-width="${N}"/>`],
    ['axis', 'Queue centre line', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="#000" stroke-width="${N}" stroke-dasharray="${dash('chain', N)}"/>`],
    ['path', 'Walking path', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="${PATHc}" stroke-width="${N}" marker-end="url(#ar)"/>`],
    ['zone', 'Zone or restricted-area line', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="${ZONEc}" stroke-width="${N}" stroke-dasharray="${dash('chain2', N)}"/>`],
    ['grid', 'Structural grid line', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="#000" stroke-width="${N}" stroke-dasharray="${dash('chain', N)}"/>`],
    ['under', 'Floor-plan underlay', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="#808080" stroke-width="${N}"/>`],
    ['dim', 'Dimension (metres)', x => `<line x1="${x}" y1="0" x2="${x + 8}" y2="0" stroke="#000" stroke-width="${N}"/><line x1="${x - 0.9}" y1="0.9" x2="${x + 0.9}" y2="-0.9" stroke="#000" stroke-width="${N}"/><line x1="${x + 7.1}" y1="0.9" x2="${x + 8.9}" y2="-0.9" stroke="#000" stroke-width="${N}"/>`],
  ].filter(e => used.has(e[0] as string));
  const ly0 = by + 28, rows = Math.max(1, Math.floor((frame.y + frame.h - 3 - ly0) / 4.6)), colW = 62, cols = Math.max(1, Math.floor(bw / colW));
  let lg = `<text x="${bx}" y="${ly0 - 5}" font-size="${H.label}">Legend</text>`;
  LEG.slice(0, rows * cols).forEach((e: any, i) => { const cx2 = bx + Math.floor(i / rows) * colW, cy2 = ly0 + (i % rows) * 4.6; lg += `<g transform="translate(0 ${cy2})">${e[2](cx2)}<text x="${cx2 + 11}" y="0.9" font-size="${H.note}">${e[1]}</text></g>`; });
  s += `<g fill="#000">${lg}</g>`;
  s += titleBlock(frame, G, Object.assign({}, opts), scale, revH);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}mm" height="${PH}mm" viewBox="0 0 ${PW} ${PH}" font-family="${FONT.replace(/"/g, "'")}">${s}</svg>`, posts: postIx };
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
/** The printable drawing: the plan sheet, then schedule sheets (bill of materials, units, post coordinates), each framed and numbered. */
export function drawingHTML(G, area, opts) {
  const D = opts.datum || [0, 0], rows = postRows(G, D, area), IA = inArea(G, area);
  const sheets = 1 + 1 + (rows.length ? 1 : 0), o = Object.assign({}, opts, { sheets });
  const Lw = layoutSheet(area, o), { svg } = drawingSVG(G, area, Object.assign({}, o, { sheet: 1 }), Lw);
  const bom = IA.queues.map(q => `<tr><td>${esc(q.label)}</td><td>${q.custom ? 'drawn line' : `${q.lanes} × ${f2(q.L)}`}</td><td class="n">${f2(q.w)}</td><td class="n">${f2(q.beltLen)}</td><td class="n">${q.posts.length}</td><td class="n">${q.cap}</td></tr>`).join('');
  const tot = IA.queues.reduce((a, q) => [a[0] + q.beltLen, a[1] + q.posts.length], [0, 0]);
  const units = IA.rects.filter(r => r.type !== 'object').map(r => `<tr><td>${esc(r.label)}</td><td>${esc(r.kind || r.type)}</td><td class="n">${f2(r.x - D[0])}</td><td class="n">${f2(r.z - D[1])}</td><td class="n">${f2(r.w)} × ${f2(r.d)}</td><td class="n">${Math.round(((r.rot % 360) + 360) % 360)}°</td></tr>`).join('');
  const half = Math.ceil(rows.length / 2), col = rs => `<table><thead><tr><th>Post</th><th>Queue</th><th>No.</th><th class="n">x</th><th class="n">y</th></tr></thead><tbody>${rs.map(r => `<tr><td>${r.n}</td><td>${esc(r.queue)}</td><td>${r.i}</td><td class="n">${f2(r.x)}</td><td class="n">${f2(r.y)}</td></tr>`).join('')}</tbody></table>`;
  const { PW, PH } = Lw, F = Lw.frame, lw = Lw.lw;
  // a schedule sheet: the same frame and borders, a title strip with the identification number and sheet n / m
  const strip = n => `<div class="strip"><span>${esc(o.number || '')}</span><span>${esc(o.title || 'Layout plan')} · schedules</span><span>Rev. ${esc(o.revision || 'A')}</span><span>Sheet ${n} / ${sheets}</span><span class="st">${STATUS}</span></div>`;
  const sheet = (n, body) => `<div class="sheet"><div class="frame"><div class="pg">${body}</div>${strip(n)}</div></div>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(o.title || 'Layout plan')}</title><style>
/* osifont (ISO 3098 lettering), LGPL-3 with the GPL font exception: see osifont-LICENCE.txt shipped with PaxTwin */
@font-face{font-family:osifont;src:url("${OSIFONT}") format("woff")}
@page{size:${PW}mm ${PH}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:${FONT};color:#000;background:#e9ecef}
.sheet{width:${PW}mm;height:${PH}mm;background:#fff;margin:8mm auto;box-shadow:0 2px 10px rgba(0,0,0,.15);position:relative;overflow:hidden;page-break-after:always}
.sheet svg{display:block}.frame{position:absolute;left:${F.x}mm;top:${F.y}mm;width:${F.w}mm;height:${F.h}mm;border:0.7mm solid #000;display:flex;flex-direction:column}
.pg{flex:1;padding:6mm 8mm;font-size:2.5mm;line-height:1.35;overflow:hidden}.pg h2{font-size:5mm;font-weight:normal;margin:0 0 3mm}.pg h3{font-size:3.5mm;font-weight:normal;margin:5mm 0 2mm}.pg p{margin:0 0 2mm}
table{border-collapse:collapse;width:100%;font-size:2.5mm}th,td{border:${lw.narrow}mm solid #000;padding:0.6mm 1.2mm;text-align:left;font-weight:normal}.n{text-align:right;font-variant-numeric:tabular-nums}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:6mm}.hint{max-width:${PW}mm;margin:6mm auto 0;font:14px/1.4 system-ui,sans-serif;color:#5b6672}
.strip{display:flex;border-top:${lw.narrow}mm solid #000;font-size:2.5mm}.strip span{padding:1.2mm 2mm;border-right:${lw.narrow}mm solid #000;white-space:nowrap}.strip .st{border-right:0;flex:1;white-space:normal}
@media print{body{background:#fff}.sheet{margin:0;box-shadow:none}.hint{display:none}}
</style></head><body>
<p class="hint">Print or save as PDF at <b>100 % (actual size)</b>, paper ${esc(o.paper || 'A3')} landscape, no margins, so the scale 1:${Lw.scale} is true.</p>
<div class="sheet">${svg}</div>
${sheet(2, `<h2>${esc(o.title || 'Layout plan')}: schedules</h2>
<p>${esc(o.project || '')} · ${esc(G.levelName)} · datum at plan coordinates (${f2(D[0])}; ${f2(D[1])}) · x to the right, y down the plan · dimensions in metres · ${esc(o.date || '')}</p>
<h3>Bill of materials: queue barriers</h3><table><thead><tr><th>Queue</th><th>Lanes × length</th><th class="n">Lane width</th><th class="n">Belt</th><th class="n">Posts</th><th class="n">Holds (passengers)</th></tr></thead><tbody>${bom}<tr><td colspan="3">Total</td><td class="n">${f2(tot[0])}</td><td class="n">${tot[1]}</td><td></td></tr></tbody></table>
<p>Belt length is the sum of the belt spans between posts. Add 5–10 % for spare belts and posts.</p>
${units ? `<h3>Units and fittings</h3><table><thead><tr><th>Name</th><th>Kind</th><th class="n">Centre x</th><th class="n">Centre y</th><th class="n">Size w × d</th><th class="n">Rotation</th></tr></thead><tbody>${units}</tbody></table>` : ''}`)}
${rows.length ? sheet(3, `<h2>Belt post coordinates</h2><p>From the datum, in metres. Set out the first post of each queue, then check the diagonals.</p><div class="cols">${col(rows.slice(0, half))}${col(rows.slice(half))}</div>`) : ''}
</body></html>`;
}

// ---------------------------------------------------------------- DXF (AutoCAD R12 ASCII; 1 unit = 1 m at 1:1 in model space; y up)
/** Layers in the spirit of ISO 13567: name, colour, line type, width in mm (the width is also the colour's pen in the plot style). */
export const DXF_LAYERS: [string, number, string, number, string][] = [
  ['A-WALL-CUT', 7, 'CONTINUOUS', 0.5, 'Walls and building parts that are cut'],
  ['A-WALL-GLAZ', 4, 'CONTINUOUS', 0.25, 'Glazing'],
  ['A-DOOR', 3, 'CONTINUOUS', 0.25, 'Entrances and exits'],
  ['A-FIXD-DESK', 5, 'CONTINUOUS', 0.25, 'Desks, kiosks, bag drops'],
  ['A-FIXD-UNIT', 5, 'CONTINUOUS', 0.25, 'Other fixed units: security, passport, gates'],
  ['A-FIXD-FURN', 5, 'CONTINUOUS', 0.25, 'Furniture and fittings'],
  ['A-AREA-ROOM', 5, 'CONTINUOUS', 0.25, 'Shops, food, toilets, lounges'],
  ['A-VERT-CONN', 5, 'CONTINUOUS', 0.25, 'Stairs, escalators, lifts'],
  ['A-QUEU-BELT', 1, 'CONTINUOUS', 0.25, 'Retractable belts'],
  ['A-QUEU-POST', 7, 'CONTINUOUS', 0.25, 'Belt posts'],
  ['A-QUEU-AXIS', 8, 'CENTER', 0.25, 'Queue centre lines'],
  ['A-CIRC-EXIT', 3, 'CONTINUOUS', 0.25, 'Walking paths (exit paths)'],
  ['A-ZONE', 8, 'PHANTOM', 0.25, 'Zones, restricted-area lines'],
  ['A-GRID', 8, 'CENTER', 0.25, 'Structural grid lines'],
  ['A-UNDR', 8, 'CONTINUOUS', 0.25, 'Floor-plan underlay'],
  ['A-ANNO-DIMS', 7, 'CONTINUOUS', 0.25, 'Dimensions'],
  ['A-ANNO-TEXT', 7, 'CONTINUOUS', 0.25, 'Text'],
];
const LAYER_OF = { counter: 'A-FIXD-DESK', kiosk: 'A-FIXD-DESK', station: 'A-FIXD-UNIT', object: 'A-FIXD-FURN', venue: 'A-AREA-ROOM', connector: 'A-VERT-CONN' };
/** What the layers mean, for the zip: line type and width per layer, and the font. */
export function dxfLayerNotes(scale) {
  return ['PaxTwin DXF: layers, line types and widths', '', 'Drawn at 1:1 in metres ($INSUNITS 6). Text heights are for plotting at 1:' + scale + ' (2.5 mm text = ' + (2.5 * scale / 1000) + ' m).',
    'Text style ISO3098 uses osifont (shipped with PaxTwin; or use your CAD program\'s ISO 3098 font, e.g. isocp.shx).', 'Widths are ISO 128 for A3/A4 sheets (wide 0.5, narrow 0.25); on A2/A1 use 0.7 and 0.35. Plot by layer, or map the colours in a plot style.', '',
    ...DXF_LAYERS.map(([n, c, lt, w, d]) => `${n.padEnd(13)} colour ${String(c).padStart(2)}  ${lt.padEnd(10)} ${w.toFixed(2)} mm  ${d}`)].join('\r\n') + '\r\n';
}
export function drawingDXF(G, area, opts) {
  const D = opts.datum || [0, 0], X = x => +(x - D[0]).toFixed(4), Y = z => +(D[1] - z).toFixed(4);
  const sc = layoutSheet(area, opts).scale, th = mm => +(mm * sc / 1000).toFixed(4); // text height in model metres for a plotted size in mm
  const L = [], put = (...a) => { for (const v of a) L.push(String(v)); };
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 6, 9, '$MEASUREMENT', 70, 1, 9, '$LTSCALE', 40, +(sc / 1000).toFixed(4), 9, '$EXTMIN', 10, X(area.x0), 20, Y(area.z1), 9, '$EXTMAX', 10, X(area.x1), 20, Y(area.z0), 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES');
  // line types (ISO 128 patterns in paper millimetres; $LTSCALE brings them to the plotting scale)
  const LT = [['CONTINUOUS', 'Solid line', []], ['DASHED', 'Dashed __ __ __', [3, -0.75]], ['CENTER', 'Long-dash dotted ____ . ____', [6, -0.75, 0.125, -0.75]], ['PHANTOM', 'Long-dash double-dotted ____ . . ____', [6, -0.75, 0.125, -0.75, 0.125, -0.75]]] as any[];
  put(0, 'TABLE', 2, 'LTYPE', 70, LT.length);
  for (const [n, d, p] of LT) { put(0, 'LTYPE', 2, n, 70, 0, 3, d, 72, 65, 73, p.length, 40, +p.reduce((a, v) => a + Math.abs(v), 0).toFixed(4)); for (const v of p) put(49, v); }
  put(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, DXF_LAYERS.length);
  for (const [n, c, lt] of DXF_LAYERS) put(0, 'LAYER', 2, n, 70, 0, 62, c, 6, lt);
  put(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, 1, 0, 'STYLE', 2, 'ISO3098', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, th(2.5), 3, 'osifont.ttf', 4, '', 0, 'ENDTAB', 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'ENTITIES');
  const line = (ly, a, b) => put(0, 'LINE', 8, ly, 10, X(a[0]), 20, Y(a[1]), 30, 0, 11, X(b[0]), 21, Y(b[1]), 31, 0);
  const pl = (ly, pts, close) => { put(0, 'POLYLINE', 8, ly, 66, 1, 70, close ? 1 : 0); for (const p of pts) put(0, 'VERTEX', 8, ly, 10, X(p[0]), 20, Y(p[1]), 30, 0); put(0, 'SEQEND', 8, ly); };
  const text = (ly, p, h, t, align?, rot = 0) => { const s = String(t).replace(/[\r\n]/g, ' '); if (align) put(0, 'TEXT', 8, ly, 10, X(p[0]), 20, Y(p[1]), 30, 0, 40, h, 1, s, 50, rot, 7, 'ISO3098', 72, 1, 11, X(p[0]), 21, Y(p[1]), 31, 0); else put(0, 'TEXT', 8, ly, 10, X(p[0]), 20, Y(p[1]), 30, 0, 40, h, 1, s, 50, rot, 7, 'ISO3098'); };
  for (const w of G.walls) pl(w.kind === 'glass' || w.kind === 'window' ? 'A-WALL-GLAZ' : 'A-WALL-CUT', w.pts, false);
  for (const u of G.under) pl('A-UNDR', u.pts, false);
  for (const g of G.grid) pl('A-GRID', g.pts, false);
  for (const z of G.zones) { pl('A-ZONE', z.c, true); text('A-ANNO-TEXT', z.c[0], th(5), z.label); }
  for (const d of G.doors) { pl('A-DOOR', d.c, true); text('A-ANNO-TEXT', [(d.c[0][0] + d.c[2][0]) / 2, (d.c[0][1] + d.c[2][1]) / 2], th(2.5), d.label, true); }
  for (const r of G.rects) { pl(LAYER_OF[r.type] || 'A-FIXD-FURN', r.c, true); text('A-ANNO-TEXT', [(r.c[0][0] + r.c[2][0]) / 2, (r.c[0][1] + r.c[2][1]) / 2], th(r.type === 'venue' ? 5 : 2.5), r.label, true); }
  for (const w of G.paths) { pl('A-CIRC-EXIT', w.pts, false); text('A-ANNO-TEXT', w.pts[0], th(2.5), w.label); }
  // dimensions as lines, oblique strokes and text, so any CAD program shows them the same
  const dimLines = (a, b, off, t) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = dz / l * off, nz = -dx / l * off, A2 = [a[0] + nx, a[1] + nz], B2 = [b[0] + nx, b[1] + nz], s = th(1.25);
    line('A-ANNO-DIMS', a, A2); line('A-ANNO-DIMS', b, B2); line('A-ANNO-DIMS', A2, B2);
    for (const P of [A2, B2]) line('A-ANNO-DIMS', [P[0] - (dx + dz) / l * s, P[1] - (dz - dx) / l * s], [P[0] + (dx + dz) / l * s, P[1] + (dz - dx) / l * s]);
    let ang = Math.atan2(-dz, dx) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
    text('A-ANNO-DIMS', [(A2[0] + B2[0]) / 2, (A2[1] + B2[1]) / 2], th(2.5), t, true, +ang.toFixed(2));
  };
  for (const d of G.dims) dimLines(d.a, d.b, d.offset, d.text || f2(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1])));
  let n = 0;
  for (const q of G.queues) {
    pl('A-QUEU-AXIS', q.path, false);
    for (const b of q.belts) line('A-QUEU-BELT', [b[0], b[1]], [b[2], b[3]]);
    for (const p of q.posts) { n++; put(0, 'CIRCLE', 8, 'A-QUEU-POST', 10, X(p[0]), 20, Y(p[1]), 30, 0, 40, 0.15); text('A-ANNO-TEXT', [p[0] + 0.2, p[1] - 0.2], th(2.5), 'P' + n); }
    text('A-ANNO-TEXT', q.path[0], th(3.5), q.label + ' in'); text('A-ANNO-TEXT', q.path[q.path.length - 1], th(3.5), 'out');
    if (q.c) text('A-ANNO-DIMS', [(q.c[2][0] + q.c[3][0]) / 2, (q.c[2][1] + q.c[3][1]) / 2 + 0.6], th(2.5), `${q.lanes} lanes x ${f2(q.L)} m, lane ${f2(q.w)} m, belt ${f2(q.beltLen)} m, ${q.posts.length} posts`, true);
  }
  text('A-ANNO-TEXT', D, th(2.5), 'Datum 0,0');
  if (G.north) { // true north: a line from the datum, turned clockwise from plan north (up the plan), with its angle
    const r = th(10), a = G.north * Math.PI / 180, e = [D[0] + r * Math.sin(a), D[1] - r * Math.cos(a)];
    put(0, 'LINE', 8, 'A-ANNO-TEXT', 10, X(D[0]), 20, Y(D[1]), 30, 0, 11, X(e[0]), 21, Y(e[1]), 31, 0); text('A-ANNO-TEXT', e, th(2.5), `True north ${Math.round(G.north)}°`);
  }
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
