// Builds everything from source. No bundler config files: this script is the build.
//   node tools/build.mjs web       → dist/web      (browser / Claude artifact)
//   node tools/build.mjs desktop   → dist/desktop  (Electron app, works offline)
//   node tools/build.mjs server    → dist/server   (central server)
//   node tools/build.mjs tests     → build/tests   (TypeScript tests, compiled)
//   node tools/build.mjs all
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const r = (...p) => join(ROOT, ...p);
const pkg = JSON.parse(readFileSync(r('package.json'), 'utf8'));
// build number and release name come from package.json alone ("version", and "release" once there is one, e.g. "R1")
const RELEASE = pkg.release || '';
const define = { __APP_VERSION__: JSON.stringify(pkg.version), __APP_RELEASE__: JSON.stringify(RELEASE) };
const label = RELEASE ? `${RELEASE} (build ${pkg.version})` : `build ${pkg.version}`;
const alias = { '@paxtwin/core': r('packages/core/src/index.ts'), '@paxtwin/store': r('packages/store/src/index.ts') };
for (const m of readdirSync(r('packages/modules'))) alias[`@paxtwin/module-${m}`] = r('packages/modules', m, 'src/index.ts');
// the interface: TypeScript in apps/web/src, bundled to app.js (three.js stays external: the page's import map
// points it at the CDN, the desktop app at its own copy) and worker.js
const WEB_EXTERNAL = ['three', 'three/addons/*'];

// the engine, from TypeScript modules to one file that works as a browser script, in a Web Worker and with require()
const ENGINE = r('packages/engine/dist/engine.js');
async function engine() {
  await build({ entryPoints: [r('packages/engine/src/index.ts')], outfile: ENGINE, bundle: true, format: 'iife', globalName: '__PAXTWIN', target: 'es2020', legalComments: 'none',
    banner: { js: `/* PaxTwin ${label}: engine (built from packages/engine/src) */` },
    footer: { js: 'var CheckinSim = __PAXTWIN.api; if (typeof self !== "undefined") self.CheckinSim = CheckinSim; if (typeof module !== "undefined") module.exports = CheckinSim;' } });
  return ENGINE;
}
async function web(out = r('dist/web')) {
  if (!existsSync(ENGINE)) await engine();
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  cpSync(r('apps/web/index.html'), join(out, 'index.html'));
  cpSync(ENGINE, join(out, 'engine.js'));
  await build({ entryPoints: [r('apps/web/src/app.ts')], outfile: join(out, 'app.js'), bundle: true, format: 'esm', platform: 'browser', target: 'es2022', alias, define, external: WEB_EXTERNAL, legalComments: 'none', banner: { js: `// PaxTwin ${label}: user interface (built from apps/web/src, packages/core and packages/modules)` } });
  await build({ entryPoints: [r('apps/web/src/worker.ts')], outfile: join(out, 'worker.js'), bundle: true, format: 'iife', platform: 'browser', target: 'es2022', legalComments: 'none' });
  return out;
}

async function desktop() {
  const out = r('dist/desktop'); rmSync(out, { recursive: true, force: true });
  const ren = await web(join(out, 'renderer'));
  // offline: three.js and SheetJS from the app itself instead of the CDN
  const vend = join(ren, 'vendor'); mkdirSync(vend, { recursive: true });
  cpSync(r('node_modules/three/build/three.module.js'), join(vend, 'three/build/three.module.js'));
  if (existsSync(r('node_modules/three/build/three.core.js'))) cpSync(r('node_modules/three/build/three.core.js'), join(vend, 'three/build/three.core.js'));
  cpSync(r('node_modules/three/examples/jsm'), join(vend, 'three/examples/jsm'), { recursive: true });
  cpSync(r('node_modules/xlsx/xlsx.mjs'), join(vend, 'xlsx.mjs'));
  // the interface font (Manrope, SIL OFL) with Latin Extended for č, š, ž
  const fnt = r('node_modules/@fontsource/manrope'), W = [400, 500, 600, 700, 800];
  for (const w of W) cpSync(join(fnt, `${w}.css`), join(vend, 'manrope', `${w}.css`));
  for (const f of readdirSync(join(fnt, 'files'))) if (W.some(w => f.includes(`-${w}-normal`))) cpSync(join(fnt, 'files', f), join(vend, 'manrope/files', f));
  let html = readFileSync(join(ren, 'index.html'), 'utf8');
  html = html.replace(/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">.*\n/, '').replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2[^>]*>/, W.map(w => `<link rel="stylesheet" href="./vendor/manrope/${w}.css">`).join(''));
  if (html.includes('fonts.googleapis.com')) throw new Error('font links not rewritten');
  html = html.replace(/"three":"https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\/build\/three\.module\.js"/, '"three":"./vendor/three/build/three.module.js"')
    .replace(/"three\/addons\/":"https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\/examples\/jsm\/"/, '"three/addons/":"./vendor/three/examples/jsm/"');
  if (html.includes('cdn.jsdelivr.net/npm/three')) throw new Error('importmap not rewritten');
  writeFileSync(join(ren, 'index.html'), html);
  const common = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron'], alias, define, legalComments: 'none' };
  await build({ ...common, entryPoints: [r('apps/desktop/src/main.ts')], outfile: join(out, 'main.js') });
  await build({ ...common, entryPoints: [r('apps/desktop/src/preload.ts')], outfile: join(out, 'preload.js') });
  await build({ ...common, entryPoints: [r('apps/desktop/src/runner.ts')], outfile: join(out, 'runner.js') });
  writeFileSync(join(out, 'package.json'), JSON.stringify({
    name: 'paxtwin', productName: 'PaxTwin', version: pkg.version, release: RELEASE, main: 'main.js', description: pkg.description, author: 'PaxTwin', homepage: 'https://paxtwin.com',
    build: { appId: 'com.paxtwin.app', productName: 'PaxTwin', directories: { output: '../installers' }, files: ['**/*'], artifactName: '${productName} ' + (RELEASE ? RELEASE + ' ' : '') + 'Setup ${version}.${ext}', win: { target: [{ target: 'nsis', arch: ['x64'] }], signAndEditExecutable: false }, portable: { artifactName: '${productName} ' + (RELEASE ? RELEASE + ' ' : '') + '${version} portable.${ext}' }, nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: 'PaxTwin' }, mac: { category: 'public.app-category.business' }, linux: { target: 'AppImage' }, electronVersion: pkg.devDependencies.electron },
  }, null, 2));
  return out;
}

async function server() {
  const out = r('dist/server'); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  await build({ entryPoints: [r('apps/server/src/server.ts')], outfile: join(out, 'server.js'), bundle: true, platform: 'node', target: 'node22', format: 'esm', alias, legalComments: 'none', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  if (!existsSync(ENGINE)) await engine();
  cpSync(ENGINE, join(out, 'engine.cjs'));
  cpSync(r('apps/server/openapi.yaml'), join(out, 'openapi.yaml'));
  return out;
}

async function tests() {
  const out = r('build/tests'); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  const dir = r('tests'); if (!existsSync(dir)) return out;
  const entries = readdirSync(dir).filter(f => f.endsWith('.test.ts')).map(f => join(dir, f));
  await build({ entryPoints: entries, outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', target: 'node22', format: 'esm', alias, packages: 'external', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  return out;
}

const what = process.argv[2] ?? 'all';
const jobs = { engine, web, desktop, server, tests };
const list = what === 'all' ? ['engine', 'web', 'desktop', 'server', 'tests'] : [what];
for (const j of list) { if (!jobs[j]) throw new Error('unknown target ' + j); const t = Date.now(); const o = await jobs[j](); console.log(`${j.padEnd(8)} → ${o.replace(ROOT + '/', '')}  (${Date.now() - t} ms)`); }
