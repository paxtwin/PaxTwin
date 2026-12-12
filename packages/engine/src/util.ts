// Terminal flow engine — small helpers: time of day, random numbers, statistics, transforms.
export const VERSION = '5.7';
export const DEG = Math.PI / 180;

// ---------- small helpers ----------
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// 'HH:MM', optionally '+N' for N days later (overnight and multi-day schedules): '00:40+1' = 00:40 the next day
export function hm(s) { if (typeof s === 'number') return s; const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:\+\s*(\d+))?/.exec(String(s || '').trim()); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (m[3] ? +m[3] * 86400 : 0) : 0; }
// a span of the day (opening hours) applies every day; spans past midnight (22:00-02:00) too
export function inDaySpan(t, a, b) { const tt = ((t % 86400) + 86400) % 86400; return (tt >= a && tt <= b) || (tt + 86400 >= a && tt + 86400 <= b); }
export function fmtT(t) { t = Math.round(t); if (t < 0) return 'D0 ' + fmtT(t + 86400 * Math.ceil(-t / 86400)); if (t >= 86400) return 'D' + (Math.floor(t / 86400) + 1) + ' ' + fmtT(t % 86400); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); }
export function fmtHM(t) { const d = Math.floor(t / 86400), r = t - d * 86400; return String(Math.floor(r / 3600)).padStart(2, '0') + ':' + String(Math.floor(r % 3600 / 60)).padStart(2, '0') + (d ? '+' + d : ''); }
export function tf(o, lx, lz) { const a = (o.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a); return [o.x + lx * c - lz * s, o.z + lx * s + lz * c]; }
export function toLocal(o, x, z) { const a = (o.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a), dx = x - o.x, dz = z - o.z; return [dx * c + dz * s, -dx * s + dz * c]; }
export function pct(arr, p) { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); const i = Math.min(a.length - 1, Math.max(0, Math.ceil(p / 100 * a.length) - 1)); return a[i]; }
export function mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; }
export function clone(o) { return JSON.parse(JSON.stringify(o)); }
export function acceptsAirline(list, code) { return !list || !list.length || list.indexOf('*') >= 0 || list.indexOf(code) >= 0; }

export function mix32(h) { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }
export function hashStr(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function segDist(p, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); }
export function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
export function polyDist(A, B) {
  if (inPoly(A[0], B) || inPoly(B[0], A)) return 0;
  let d = Infinity;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
    d = Math.min(d, segDist(A[i], B[j], B[(j + 1) % B.length]), segDist(B[j], A[i], A[(i + 1) % A.length]));
  }
  // edge intersection check
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segX(A[i], A[(i + 1) % 4], B[j], B[(j + 1) % 4])) return 0;
  return d;
}
export function segX(a, b, c, d) { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); }
export function lognorm(rnd, m, cv) {
  if (!(cv > 0)) return m; const s2 = Math.log(1 + cv * cv), mu = Math.log(m) - s2 / 2;
  const u = Math.max(1e-9, rnd()), v = rnd(); const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.exp(mu + Math.sqrt(s2) * z);
}
export function gauss(rnd) { const u = Math.max(1e-9, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
