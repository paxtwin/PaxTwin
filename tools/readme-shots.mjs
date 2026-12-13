// Takes the pictures in docs/img for the README from the built web app (npm run build:web first) and the sample project.
// node tools/readme-shots.mjs  ·  needs playwright with Chromium, and ffmpeg for the moving picture.
import { createRequire } from 'node:module'; import http from 'node:http'; import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'; import { join, extname, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), WEB = join(ROOT, 'dist/web'), OUT = join(ROOT, 'docs/img'), NM = join(ROOT, 'node_modules');
if (!existsSync(join(WEB, 'index.html'))) { console.error('build the web app first: npm run build:web'); process.exit(1); }
const { chromium } = require('playwright');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const srv = http.createServer((q, r) => { let f = join(WEB, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(8771);
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1, colorScheme: 'light' });
await p.route('**/*', r => { const u = r.request().url(); // the three.js and spreadsheet libraries come from a CDN; use the installed copies
  if (u.includes('cdn.jsdelivr.net/npm/three@')) return r.fulfill({ path: join(NM, 'three', u.split(/three@[\d.]+\//)[1]), contentType: 'text/javascript' });
  if (u.includes('xlsx.mjs')) return r.fulfill({ path: join(NM, 'xlsx/xlsx.mjs'), contentType: 'text/javascript' });
  return r.continue(); });
p.on('pageerror', e => console.log('page error:', e.message));
const E = js => p.evaluate(js);
const shot = async (name, clip) => { await p.screenshot({ path: join(OUT, name), clip }); console.log('  ' + name); };
const closeModal = async () => { await p.keyboard.press('Escape'); await sleep(300); if (await E(`document.querySelector('.modal.on') !== null`)) await p.click('.modal.on .btn:text("Close")').catch(() => { }); };

await p.goto('http://localhost:8771/'); await sleep(2500);
await p.click('#stSample'); await sleep(2500); await closeModal();
const Z = await E('__app.planPos[2]'), look = k => p.evaluate(([z, k]) => window.__app.lookAt(127, 10, z * k), [Z, k]); // security and check-in, close up
await look(1.4); await E(`__app.select('queue', 'Q3')`); await sleep(800);
await shot('design.png');

await E(`__app.setSel(null)`); await p.click('#mSim'); await sleep(800); await look(1.6); await E(`__app.showTab('results')`);
await p.selectOption('#speed', '300'); await p.click('#bPlay'); await sleep(Number(process.env.WARM || 14000)); await p.click('#bPlay'); // into the morning peak

await p.click('#vOrbit', { force: true }); await sleep(1000);
await E(`Object.assign(__app.orbit, { tx: 125, tz: 8, dist: 40, pitch: 0.6, yaw: 0.35 })`); await sleep(4000);
await shot('3d.png');

// the moving picture: the 3D view while the day plays (a still camera keeps the file small: only people move)
const fr = join(OUT, '.frames'); rmSync(fr, { recursive: true, force: true }); mkdirSync(fr);
await p.selectOption('#speed', '10'); await p.click('#bPlay');
for (let i = 0; i < 64; i++) { await p.screenshot({ path: join(fr, String(i).padStart(3, '0') + '.png'), clip: { x: 391, y: 192, width: 648, height: 540 } }); await sleep(90); }
await p.click('#bPlay');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '9', '-i', join(fr, '%03d.png'), '-vf', 'scale=600:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[pl];[b][pl]paletteuse=dither=none:diff_mode=rectangle', join(OUT, 'simulate.gif')]);
rmSync(fr, { recursive: true, force: true }); console.log('  simulate.gif');

await p.click('#vPlan', { force: true }); await sleep(800);

await p.click('#bRunDay');
for (let t = 0; t < 600 && !(await E('__app.sim && __app.sim.finished()')); t++) await sleep(1000);
await sleep(1500);
await shot('problems.png'); // the window that opens after a day: what went wrong, worst first
await closeModal(); await sleep(500);
await shot('results.png');
await b.close(); srv.close();
