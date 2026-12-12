// One-off tool used for build 5.9.0 to split apps/web/src/app.ts into a state store and panel files without
// changing what the code does. Kept for reference (like split_engine.py). Needs the TypeScript 5 compiler API:
//   npm i --no-save typescript@5.9 --prefix /tmp/ts5 && TS=/tmp/ts5/node_modules/typescript node tools/split_app.cjs
//
// Rules:
//  - a top-level `let` used from more than one file becomes a field of the store (`store.x`, in state.ts); its
//    declaration becomes an assignment at the same place in app.ts, so it is set at the same moment as before;
//  - function declarations move to their section's file; consts and lets move only if their initial value needs
//    nothing from app.ts (so moving them earlier cannot change anything); everything else stays in app.ts in order;
//  - names used across files are exported and imported; references are resolved by the compiler, never by text.
const ts = require(process.env.TS || 'typescript');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../apps/web/src');
const FILE = path.join(SRC, 'app.ts');
const STORE = 'store';
// section start line → file (relative to apps/web/src, without .ts); 'app' stays in app.ts
// (each section starts at the first line that begins with its marker)
const MARKS = [
  ['const S: any =', 'util'], ['let quality =', 'app'],
  ['// ---------------------------------------------------------------- flow map', 'flowmap-view'], ['// ---------------------------------------------------------------- cameras', 'app'],
  ['// ---- design workspace', 'panels/design'], ['// ---------------------------------------------------------------- flights tab', 'panels/schedule'],
  ['// ---------------------------------------------------------------- passengers tab', 'panels/passengers'], ['// ---------------------------------------------------------------- results tab', 'panels/results'],
  ['// ---------------------------------------------------------------- unit templates', 'panels/templates'], ['// ---------------------------------------------------------------- problems found', 'panels/problems'],
  ['// ---------------------------------------------------------------- the KPIs', 'panels/results'], ['// ---------------------------------------------------------------- optimizer', 'panels/optimizer'],
  ['// ---------------------------------------------------------------- files', 'files'], ['// ---- schedule import', 'panels/schedule'], ['// ---- HTML report', 'files'],
  ['// ---------------------------------------------------------------- workspaces', 'app'], ['// ---- aligning and distributing', 'panels/design'], ['// ---- overlay', 'app'],
  ['// ---- operations table', 'panels/operations'], ['// ---- Edit menu', 'app'], ['// ---- project library', 'panels/library'], ['function rotateSel(', 'app'], ['// ---------------------------------------------------------------- main loop', 'app'],
];
const HEADERS = {
  util: 'Small helpers every part of the interface uses: the engine, element lookup, escaping, the colour list.',
  'flowmap-view': 'Flow map view: the plan in white on black with only the heat map (presentation only; the run is unchanged).',
  'panels/design': 'Design workspace: palette (Add), outline, building panel, inspector cards, aligning, palette drag and canvas tools.',
  'panels/schedule': 'Schedule panel: departures and arrivals tables, and importing a schedule from any CSV (our format or an AODB export).',
  'panels/passengers': 'Passengers panel: passenger types, shares and behaviour.',
  'panels/results': 'Results panel: results tables and charts, KPIs, priority passengers, repeated runs.',
  'panels/templates': 'Unit templates and 3D models.',
  'panels/problems': 'Problems found in a run, each with a picture of the moment.',
  'panels/optimizer': 'Optimizer: tries staffing and layout variants and scores them.',
  'panels/operations': 'Operations table (Simulate): every unit\'s opening, staffing and timings in one place.',
  'panels/library': 'Project library (desktop): projects, versions of the scenario and runs with their results.',
  files: 'Files: saving and opening scenarios, the HTML report, video recording, underlays, technical drawings, the experts\' workbook.',
};
// what each shared field holds (state.ts)
const MEANING = {
  drawMode: 'what is being drawn by hand (wall, queue, exit path), or null', scn: 'the scenario being edited: floors, walls, units, queues, flights and settings',
  kernel: 'the module kernel (cost and income, planned modules), once loaded', ana: 'layout check of the scenario: warnings, queue capacities, walkable geometry',
  sim: 'the simulation of the day (engine Sim), or null', playing: 'whether the day is playing', view: "'plan', 'orbit' (3D) or 'walk'",
  sel: 'the selected item { type, id }, or null', multi: 'everything selected (Shift+click, box select); sel is one of them', snap: 'grid snap in metres (0 = none)',
  mode: "workspace: 'design' or 'sim'", tool: 'canvas tool: select, pan, measure, dimension, wall, queue, path', showGrid: 'grid and rulers shown',
  measure: 'the measuring line being dragged, or null', colorBy: 'what passengers are coloured by (area, flight, sex, …)', heatMode: "heat map: 'off', 'now', 'flow', …",
  renderer: 'the three.js renderer', activeLv: 'the floor shown and edited', showLabels: 'labels shown on the plan', flightCol: 'colour of each flight',
  heatMesh: 'the heat map drawn over the floor', flowMap: 'flow map on', fmDirty: 'the flow map needs drawing again', fmLv: 'the floor the flow map was drawn for',
  openFlight: 'departure opened for editing in the schedule', openArr: 'arrival opened for editing in the schedule', lastCsvZip: 'the last results tables as CSV (zip)',
  lastReps: 'the last repeated runs and their spread', tickFn: 'next step of a whole-day run done in slices', downloads: 'the Claude artifact downloads helper, when there is one',
  baseline: 'results kept to compare the HTML report against', lastReportHtml: 'the last HTML report', recorded: 'the last video recording',
  palDrag: 'the palette tile being dragged onto the plan', lastSnap: 'grid snap used before it was switched off',
};
const text = fs.readFileSync(FILE, 'utf8');
const SECTIONS = [[1, 'app']];
{ const L = text.split('\n'); for (const [m, f] of MARKS) { const i = L.findIndex(l => l.startsWith(m)); if (i < 0) throw new Error('marker not found: ' + m); SECTIONS.push([i + 1, f]); } SECTIONS.sort((a, b) => a[0] - b[0]); }
const program = ts.createProgram([FILE], { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: false, noEmit: true, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], skipLibCheck: true });
const checker = program.getTypeChecker();
const sf = program.getSourceFile(FILE);
const lineOf = pos => sf.getLineAndCharacterOfPosition(pos).line + 1;
const sectionOf = line => { let f = 'app'; for (const [l, n] of SECTIONS) if (line >= l) f = n; return f; };
if (new RegExp(`\\b${STORE}\\b`).test(text)) throw new Error(`the name ${STORE} is already used`);

// ---- top-level declarations: symbol → { name, kind, stmt }
const decls = new Map(); // symbol → info
const stmts = sf.statements.map((s, i) => ({ node: s, i, file: sectionOf(lineOf(s.getStart())), names: [], move: false }));
for (const st of stmts) {
  const s = st.node;
  const add = (nameNode, kind) => { const sym = checker.getSymbolAtLocation(nameNode); decls.set(sym, { name: nameNode.text, kind, st, sym }); st.names.push(sym); };
  if (ts.isFunctionDeclaration(s) && s.name) add(s.name, 'function');
  else if (ts.isClassDeclaration(s) && s.name) add(s.name, 'class');
  else if (ts.isVariableStatement(s)) {
    const kind = s.declarationList.flags & ts.NodeFlags.Const ? 'const' : 'let';
    for (const d of s.declarationList.declarations) {
      if (ts.isIdentifier(d.name)) add(d.name, kind);
      else d.name.elements.forEach(e => add(e.name, kind));
    }
  } else if (ts.isImportDeclaration(s) && s.importClause) {
    const c = s.importClause;
    if (c.name) add(c.name, 'import');
    if (c.namedBindings) {
      if (ts.isNamespaceImport(c.namedBindings)) add(c.namedBindings.name, 'import');
      else c.namedBindings.elements.forEach(e => add(e.name, 'import'));
    }
  }
}

// ---- every identifier that refers to a top-level declaration
const refs = []; // { node, sym, st (the top-level statement it is in), deferred (inside a nested function) }
function topSym(id) {
  let sym;
  if (ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id) sym = checker.getShorthandAssignmentValueSymbol(id.parent);
  else sym = checker.getSymbolAtLocation(id);
  return sym && decls.has(sym) ? sym : null;
}
for (const st of stmts) {
  const visit = (n, fnDepth) => {
    if (ts.isIdentifier(n)) {
      const sym = topSym(n);
      // skip the declaring name itself
      if (sym && !isDeclName(n)) refs.push({ node: n, sym, st, deferred: fnDepth > 0 });
    }
    const fn = ts.isFunctionLike(n) && n !== st.node ? 1 : 0;
    ts.forEachChild(n, c => visit(c, fnDepth + fn));
  };
  visit(st.node, 0);
}
function isDeclName(n) {
  const p = n.parent;
  return (ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isClassDeclaration(p) || ts.isBindingElement(p) || ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p)) && p.name === n;
}

// ---- which statements move: functions always; consts/lets if their initial values need nothing top-level from app.ts
const fileOfSym = sym => { const d = decls.get(sym); return d.kind === 'import' ? null : d.st.file; };
for (const st of stmts) {
  if (st.file === 'app') continue;
  const s = st.node;
  if (ts.isFunctionDeclaration(s)) { st.move = true; continue; }
  if (ts.isVariableStatement(s)) {
    const eager = refs.filter(r => r.st === st && !r.deferred && decls.get(r.sym).kind !== 'import');
    // allowed eagerly: decls in util (a leaf module, loaded first) and decls in the same statement
    st.move = eager.every(r => { const d = decls.get(r.sym); return d.st === st || (d.st.file === 'util' && d.kind === 'const'); });
  }
}
// util must be a true leaf
for (const st of stmts) if (st.file === 'util' && !st.move) throw new Error('util statement cannot move: line ' + lineOf(st.node.getStart()));
const homeOf = sym => { const d = decls.get(sym); return d.kind === 'import' ? 'import' : d.st.move ? d.st.file : 'app'; };

// ---- lets used from more than one file go to the store
const usedIn = new Map(); // sym → Set of files
for (const r of refs) { const f = r.st.move ? r.st.file : 'app'; if (!usedIn.has(r.sym)) usedIn.set(r.sym, new Set()); usedIn.get(r.sym).add(f); }
const stored = new Set();
for (const [sym, d] of decls) if (d.kind === 'let') { const u = usedIn.get(sym) || new Set(); const home = homeOf(sym); if ([...u].some(f => f !== home)) stored.add(sym); }
// a moving let statement with a stored variable stays in app.ts (as an assignment), so it runs at the same moment
for (const st of stmts) if (st.move && st.names.some(s => stored.has(s))) st.move = false;
// recompute homes after that change; re-check: a statement that stays may make other lets shared
for (let pass = 0; pass < 5; pass++) {
  usedIn.clear();
  for (const r of refs) { const f = r.st.move ? r.st.file : 'app'; if (!usedIn.has(r.sym)) usedIn.set(r.sym, new Set()); usedIn.get(r.sym).add(f); }
  let changed = false;
  for (const [sym, d] of decls) if (d.kind === 'let' && !stored.has(sym)) { const u = usedIn.get(sym) || new Set(); const home = homeOf(sym); if ([...u].some(f => f !== home)) { stored.add(sym); changed = true; } }
  for (const st of stmts) if (st.move && st.names.some(s => stored.has(s))) { st.move = false; changed = true; }
  // a moved const whose initializer now refers to something that stayed in app.ts must stay too
  for (const st of stmts) if (st.move && ts.isVariableStatement(st.node)) {
    const eager = refs.filter(r => r.st === st && !r.deferred && decls.get(r.sym).kind !== 'import');
    if (!eager.every(r => { const d = decls.get(r.sym); return d.st === st || (d.st.file === 'util' && d.kind === 'const' && d.st.move); })) { st.move = false; changed = true; }
  }
  if (!changed) break;
}

// ---- text edits on the original source
const edits = []; // { start, end, text }
for (const r of refs) {
  if (!stored.has(r.sym)) continue;
  if (isDeclName(r.node)) continue;
  const name = decls.get(r.sym).name;
  if (ts.isShorthandPropertyAssignment(r.node.parent)) edits.push({ start: r.node.getStart(), end: r.node.getEnd(), text: `${name}: ${STORE}.${name}` });
  else edits.push({ start: r.node.getStart(), end: r.node.getEnd(), text: `${STORE}.${name}` });
}
// let declarations of stored variables become assignments (unstored ones in the same statement stay lets)
for (const st of stmts) {
  const s = st.node;
  if (!ts.isVariableStatement(s) || !st.names.some(x => stored.has(x))) continue;
  const parts = [];
  for (const d of s.declarationList.declarations) {
    if (!ts.isIdentifier(d.name)) throw new Error('destructured stored let at line ' + lineOf(d.getStart()));
    const sym = checker.getSymbolAtLocation(d.name);
    const init = d.initializer ? applyEdits(d.initializer.getStart(), d.initializer.getEnd()) : 'undefined';
    parts.push(stored.has(sym) ? { stored: true, t: `${STORE}.${d.name.text} = ${init}` } : { stored: false, t: `${d.name.text}${d.initializer ? ' = ' + init : ''}` });
  }
  const lets = parts.filter(p => !p.stored).map(p => p.t), sets = parts.filter(p => p.stored).map(p => p.t);
  const repl = (lets.length ? `let ${lets.join(', ')}; ` : '') + sets.join('; ') + ';';
  // drop inner edits and replace the whole statement (keep leading comments: start at getStart)
  for (let i = edits.length - 1; i >= 0; i--) if (edits[i].start >= s.getStart() && edits[i].end <= s.getEnd()) edits.splice(i, 1);
  edits.push({ start: s.getStart(), end: s.getEnd(), text: repl });
}
function applyEdits(a, b) {
  const es = edits.filter(e => e.start >= a && e.end <= b).sort((x, y) => y.start - x.start);
  let t = text.slice(a, b);
  for (const e of es) t = t.slice(0, e.start - a) + e.text + t.slice(e.end - a);
  return t;
}

// ---- which names each file needs from others; exports
const files = {}; // file → { stmts: [], imports: Map(fromFile → Set(names)), importDecls: Map(importStmt → Set(names)) }
const fileFor = st => (st.move ? st.file : 'app');
for (const st of stmts) { const f = fileFor(st); (files[f] ||= { stmts: [], need: new Map(), imp: new Map(), store: false }).stmts.push(st); }
const exported = new Set();
for (const r of refs) {
  const f = fileFor(r.st), d = decls.get(r.sym);
  if (isDeclName(r.node)) continue;
  if (stored.has(r.sym)) { files[f].store = true; continue; }
  if (d.kind === 'import') { const imp = d.st.node; if (!files[f].imp.has(imp)) files[f].imp.set(imp, new Set()); files[f].imp.get(imp).add(d.name); continue; }
  const home = homeOf(r.sym);
  if (home !== f) { if (!files[f].need.has(home)) files[f].need.set(home, new Set()); files[f].need.get(home).add(d.name); exported.add(r.sym); }
}
for (const sym of exported) {
  const d = decls.get(sym), s = d.st.node;
  if (s.modifiers && s.modifiers.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
  const k = `export ${s.getStart()}`;
  if (!edits.some(e => e.key === k)) edits.push({ key: k, start: s.getStart(), end: s.getStart(), text: 'export ' });
}

// ---- write the files
const rel = (from, to) => { let p = path.relative(path.dirname(path.join(SRC, from)), path.join(SRC, to)); if (!p.startsWith('.')) p = './' + p; return p; };
const out = {};
for (const [f, F] of Object.entries(files)) {
  const head = [];
  if (f !== 'app') head.push(`// ${HEADERS[f] || f}\n// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.`);
  // imports of the original file (only what this file uses), app.ts keeps its own in place
  if (f !== 'app') for (const [imp, names] of F.imp) {
    const c = imp.importClause, spec = imp.moduleSpecifier.text, s2 = spec.startsWith('.') ? rel(f, spec.replace(/^\.\//, '')) : spec;
    if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) head.push(`import * as ${c.namedBindings.name.text} from '${s2}';`);
    else head.push(`import { ${[...names].map(n => { const e = c.namedBindings.elements.find(x => x.name.text === n); return e.propertyName ? `${e.propertyName.text} as ${n}` : n; }).join(', ')} } from '${s2}';`);
  }
  if (F.store) head.push(`import { ${STORE} } from '${rel(f, 'state')}';`);
  for (const [from, names] of [...F.need].sort()) head.push(`import { ${[...names].sort().join(', ')} } from '${rel(f, from)}';`);
  let body = '';
  for (const st of F.stmts) {
    if (f === 'app') continue;
    body += applyEdits(st.node.getFullStart(), st.node.getEnd()).replace(/^\n+/, '\n') ;
  }
  out[f] = { head, body };
}
// app.ts: the original text minus moved statements, with edits; new imports after the existing ones
{
  let t = '', pos = 0;
  const moved = stmts.filter(s => s.move);
  for (const st of stmts) {
    if (st.move) { t += applyEdits(pos, st.node.getFullStart()); pos = st.node.getEnd(); }
  }
  t += applyEdits(pos, text.length);
  const lastImport = [...sf.statements].filter(ts.isImportDeclaration).pop();
  const app = files.app, extra = [];
  if (app.store) extra.push(`import { ${STORE} } from './state';`);
  for (const [from, names] of [...app.need].sort()) extra.push(`import { ${[...names].sort().join(', ')} } from '${rel('app', from)}';`);
  // insert after the last import line of the edited text
  const marker = lastImport.getText();
  const at = t.indexOf(marker) + marker.length;
  t = t.slice(0, at) + '\n' + extra.join('\n') + t.slice(at);
  // panels and helpers are imported for their functions; util first so its constants exist before anything else
  fs.writeFileSync(FILE, t.replace(/\n{3,}/g, '\n\n'));
}
for (const [f, o] of Object.entries(out)) {
  if (f === 'app') continue;
  const p = path.join(SRC, f + '.ts'); fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, o.head.join('\n') + '\n' + o.body.replace(/^\n+/, '\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n');
}
// state.ts: the store and the list of what is in it
{
  const names = [...stored].map(s => decls.get(s)).sort((a, b) => a.st.i - b.st.i);
  const lines = names.map(d => `  /** ${MEANING[d.name] || d.name} */\n  ${d.name}: any;`);
  fs.writeFileSync(path.join(SRC, 'state.ts'), `// The interface's shared state: everything more than one part of the interface reads or changes.
// Before build 5.9.0 these were module-level variables in app.ts. Each part imports \`store\` and reads or sets
// store.scn, store.sim and so on. Values are set where app.ts used to declare them, in the same order.
// Typing these fields properly is the next step (docs/SNAPSHOT.md, priority "stricter types").
export interface AppState {
${lines.join('\n')}
}
export const ${STORE} = {} as AppState;
`);
  console.log('store:', names.map(d => d.name).join(' '));
}
const summary = Object.entries(files).map(([f, F]) => `${f}: ${F.stmts.length} statements`).join('\n');
console.log(summary);
console.log('stayed in app.ts though their section moved:', stmts.filter(s => s.file !== 'app' && !s.move).map(s => `${s.file}@${lineOf(s.node.getStart())}`).join(' '));
