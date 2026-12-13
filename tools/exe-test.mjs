// Tests the compiled desktop app the way a person uses it, by starting the real executable and driving its window
// and its own File and Edit menus (Playwright's Electron driver). CI runs it on Windows against the built exe.
//   node tools/exe-test.mjs "dist/installers/win-unpacked/PaxTwin.exe" [--portable "dist/installers/PaxTwin 5.9.2 portable.exe"] [--shots dir]
//   here, on Linux:  xvfb-run -a node tools/exe-test.mjs node_modules/electron/dist/electron dist/desktop
// --smoke-only skips driving the window and runs only the app's own smoke test (what CI on GitHub does: its Windows
// machines have no graphics card, and clicking through the 3D views and a whole day there is too slow to finish).
// Needs playwright-core (or playwright) installed; no browser download. Exit code 0 = every check passed.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { smokeOk } from './smoke-check.mjs';

const require = createRequire(import.meta.url);
const pw = (() => { for (const m of ['playwright-core', 'playwright']) { try { return require(m); } catch (e) { } } throw new Error('install playwright-core first: npm i --no-save playwright-core'); })();
const argv = process.argv.slice(2), opt = n => { const i = argv.indexOf(n); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const smokeOnly = argv.includes('--smoke-only'); if (smokeOnly) argv.splice(argv.indexOf('--smoke-only'), 1);
const portable = opt('--portable'), shots = resolve(opt('--shots') || 'exe-test-shots');
const exe = resolve(argv[0] || ''), appArgs = argv.slice(1).map(a => resolve(a));
if (!argv[0] || !existsSync(exe)) { console.error('no executable: ' + argv[0]); process.exit(2); }
mkdirSync(shots, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push([name, !!ok]); console.log((ok ? '  ok   ' : '  FAIL ') + name + (!ok && detail ? '  (' + detail + ')' : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, step = 250) { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return v; await sleep(step); } }

async function drive() {
  const data = mkdtempSync(join(tmpdir(), 'paxtwin-exe-'));
  const app = await pw._electron.launch({ executablePath: exe, args: appArgs, env: { ...process.env, PAXTWIN_USER_DATA: data, PAXTWIN_SOFTWARE_GL: '1' }, timeout: 120000 });
  const errors = [];
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    const E = (js, arg) => page.evaluate(js, arg);
    // screenshots are for people to look at, not checks: without a graphics card (GitHub's Windows machines) one frame
    // of the 3D view can take longer than Playwright's 30 s, so wait up to 2 minutes and carry on without the picture
    const shot = path => page.screenshot({ path, timeout: 120000 }).catch(e => console.log('  (no screenshot ' + path + ': ' + String(e).split('\n')[0] + ')'));
    const menu = (top, label) => app.evaluate(({ Menu }, [top, label]) => {
      const m = Menu.getApplicationMenu().items.find(i => i.label === top), it = m && m.submenu.items.find(i => i.label === label);
      if (!it) throw new Error('no menu item ' + top + ' > ' + label); it.click(); return true;
    }, [top, label]);
    await page.setViewportSize({ width: 1500, height: 900 }).catch(() => { });

    check('the app starts and loads its interface', await until(() => E('!!window.__app && !!__app.scn'), 90000), errors.slice(0, 2).join('; '));
    check('it opens on the start screen, without the top bar', await E(`!document.getElementById('start').hidden && getComputedStyle(document.getElementById('top')).display === 'none'`));
    check('runs as the desktop app, with its build number', await E('!!window.desktop') && /^\d+\.\d+\.\d+/.test(await E('__app.version')));
    await shot(join(shots, '1-start.png'));

    const m = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(i => ({ label: i.label, items: i.submenu ? i.submenu.items.map(x => x.label) : [] })));
    const sub = n => (m.find(x => x.label === n) || { items: [] }).items;
    check('File and Edit are in the window menu', sub('File').includes('New test project (three floors)') && sub('File').includes('Open project (.json)…') && sub('Edit').includes('Undo') && sub('Edit').includes('Duplicate'), JSON.stringify(m).slice(0, 300));
    check('and not in the page', await E(`['fileMenu','editMenu'].every(id => getComputedStyle(document.getElementById(id)).display === 'none')`));

    await page.click('#stSample');
    check('Try the sample project opens it in Design', await until(() => E(`document.getElementById('start').hidden && __app.mode === 'design'`), 5000));
    const sample = await E('__app.scn.name');

    await menu('File', 'New test project (three floors)');
    check('File > New test project loads the three-floor airport', await until(() => E('__app.scn.levels.length === 3'), 10000), await E('__app.scn.name'));
    check('the test terminal has no layout errors', await E(`__app.ana.warnings.filter(w => w.level === 'error').length === 0`));
    await menu('Edit', 'Undo');
    check('Edit > Undo goes back to the sample', await until(() => E('__app.scn.name').then(n => n === sample), 5000));
    await menu('Edit', 'Redo');
    check('Edit > Redo brings the test terminal back', await until(() => E('__app.scn.levels.length === 3'), 5000));

    await page.click('#bCheck', { timeout: 120000 }); // the three-floor terminal draws slowly without a graphics card
    check('Check layout opens the layout check', await until(() => E(`!document.getElementById('p-insp').hidden`), 30000));

    await page.click('#mSim', { timeout: 120000 }); await sleep(800);
    check('Simulate: Run the day is the main button', await E(`[...document.querySelectorAll('#top .btn.pri')].filter(b => b.offsetParent).map(b => b.textContent).join()`) === 'Run the day');
    // Play, then pause. The simulation takes at most 30 ms of each frame; drawing takes the rest, and on GitHub's Windows
    // machines (no graphics card) one frame can take seconds, so a click waits for the next frame. The test says how
    // long frames took while playing, so a page that really stops answering shows up here.
    const t0 = await E('__app.sim.t'); await page.selectOption('#speed', '300'); await page.click('#bPlay', { timeout: 120000 });
    const fA = await E('__app.frames'), tA = Date.now(); await sleep(3000); const fB = await E('__app.frames'), tB = Date.now();
    const tp = Date.now(); await page.click('#bPlay', { timeout: 120000 }); const clickMs = Date.now() - tp;
    const msPerFrame = Math.round((tB - tA) / Math.max(1, fB - fA));
    console.log(`  (while playing: ${fB - fA} frames in ${((tB - tA) / 1000).toFixed(1)} s, about ${msPerFrame} ms a frame; pause answered in ${(clickMs / 1000).toFixed(1)} s)`);
    check('Play runs the clock', (await E('__app.sim.t')) > t0 + 300, `${t0} -> ${await E('__app.sim.t')}`);
    check('the page keeps answering while playing (pause within 60 s)', clickMs < 60000, `${(clickMs / 1000).toFixed(1)} s, ${msPerFrame} ms a frame`);
    for (const [btn, name] of [['#vOrbit', '3D'], ['#vWalk', 'walk'], ['#vPlan', 'plan']]) {
      // force: without a graphics card the 3D view draws so few frames that Playwright's wait for a still button can
      // run past 30 s (GitHub's Windows machines); the button is there, so click it without that wait
      await page.click(btn, { force: true, timeout: 60000 }); const f0 = await E('__app.frames');
      const drew = await until(async () => (await E('__app.frames')) > f0 + 2, 20000, 250); // software 3D on a CI machine can be slow
      check(`the ${name} view draws`, drew && await E(`__app.view === ${JSON.stringify(btn === '#vOrbit' ? 'orbit' : btn === '#vWalk' ? 'walk' : 'plan')}`), `${f0} -> ${await E('__app.frames')} frames, view ${await E('__app.view')}`);
      if (name === '3D') await shot(join(shots, '2-test-terminal-3d.png'));
    }

    await menu('File', 'New sample project'); await until(() => E('__app.scn.levels.length === 2'), 5000); await sleep(500);
    await page.click('#bRunDay');
    // a whole day takes about 2 min here and over 8 min on GitHub's Windows machines (no graphics card: the plan is drawn
    // by the processor while the day runs), so allow 15 min and say how far the day got if it is not done
    const dayDone = await until(() => E('__app.sim && __app.sim.finished()'), 15 * 60000, 2000);
    check('Run the day simulates the whole sample day', dayDone, dayDone ? '' : `clock at ${await E('__app.sim && __app.sim.t')} s after 15 min`);
    await sleep(1500);
    const res = await E(`document.getElementById('p-results').innerText`);
    check('the results show passengers and missed flights', /Passengers/.test(res) && /Missed/.test(res), res.slice(0, 200));
    await shot(join(shots, '3-results.png'));

    await page.keyboard.press('Escape'); await sleep(300); // the results window opens after a day
    if (await E(`document.querySelector('.modal.on') !== null`)) await page.click('.modal.on .btn:text("Close")').catch(() => { });
    await page.click('#bHome'); await sleep(800);
    const rec = await E(`document.getElementById('startRecent').innerText`);
    check('the logo goes back to the start screen, with the recent files', await E(`!document.getElementById('start').hidden`) && /Sample terminal/.test(rec) && /Simulate/.test(rec), rec.slice(0, 200));
    check('no errors in the window', !errors.length, errors.slice(0, 3).join('; '));
  } finally {
    await app.close().catch(() => { });
    clean(data);
  }
}

// remove a temporary folder; Windows can keep a file of a just-closed app locked for a while, which is no test failure
function clean(dir) { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { console.log(`  (could not remove ${dir}: ${e.code})`); } }

// the app's own smoke mode on an executable: library, background run, report written to a file
async function smoke(file, label) {
  const data = mkdtempSync(join(tmpdir(), 'paxtwin-smoke-')), out = join(data, 'smoke.json');
  const child = spawn(file, [...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...appArgs, '--smoke'], { env: { ...process.env, PAXTWIN_USER_DATA: join(data, 'user'), PAXTWIN_SMOKE_OUT: out }, stdio: 'ignore' });
  const rep = await until(() => existsSync(out) && JSON.parse(readFileSync(out, 'utf8')), 5 * 60000, 1000);
  try { child.kill(); } catch (e) { }
  await new Promise(r => { if (child.exitCode !== null) r(null); else { child.once('exit', r); setTimeout(r, 15000); } });
  check(label + ': its own smoke test (interface, library, a day run in the background)', smokeOk(rep), JSON.stringify(rep || 'no report').slice(0, 400));
  await sleep(2000); clean(data);
}

if (!smokeOnly) try { await drive(); } catch (e) { check('the app could be driven to the end', false, String(e && e.stack || e).slice(0, 500)); }
await smoke(exe, 'the app');
if (portable) await smoke(resolve(portable), 'the portable exe');
const bad = results.filter(r => !r[1]).length;
console.log(`\n${results.length - bad}/${results.length} app checks passed`);
process.exit(bad ? 1 : 0);
