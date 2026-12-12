// Compare two engine builds on the sample: node tools/compare_engines.js OLD/engine.js NEW/engine.js
// Prints IDENTICAL or the first difference, for a full day (groups) and 4 hours (every person). Priority stats are ignored.
const A = require(process.argv[2]), B = require(process.argv[3]);
for (const det of ['groups', 'people']) {
  const sa = A.defaultScenario(); sa.params.detail = det; const sb = JSON.parse(JSON.stringify(sa));
  if (JSON.stringify(sa) !== JSON.stringify(sb)) { console.log('default scenarios differ'); process.exit(1); }
  const a = A.create(sa, {}), b = B.create(sb, {}); const end = det === 'groups' ? 1e9 : a.t0 + 4 * 3600;
  if (det === 'groups') { a.runToEnd(); b.runToEnd(); } else { a.runUntil(end, 1e9); b.runUntil(end, 1e9); }
  const xa = a.results({ series: true }), xb = b.results({ series: true }); delete xa.priority; delete xb.priority; const ra = JSON.stringify(xa), rb = JSON.stringify(xb);
  console.log(det, ra === rb ? 'IDENTICAL' : 'DIFFERENT', ra.length);
  if (ra !== rb) { for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) { console.log(ra.slice(i - 200, i + 100)); console.log(rb.slice(i - 200, i + 100)); break; } process.exit(1); }
}
