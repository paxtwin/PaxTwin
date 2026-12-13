// Starts the built desktop app headless (Linux: under Xvfb), lets it load the interface, save to its
// library and run a day in its background process, and checks the report it prints.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = mkdtempSync(join(tmpdir(), 'paxtwin-desktop-'));
const electron = join(ROOT, 'node_modules/.bin/electron');
const args = [electron, '--no-sandbox', join(ROOT, 'dist/desktop'), '--smoke'];
const cmd = process.platform === 'linux' && !process.env.DISPLAY ? ['xvfb-run', ['-a', ...args]] : [args[0], args.slice(1)];
const r = spawnSync(cmd[0], cmd[1], { env: { ...process.env, PAXTWIN_USER_DATA: data, PAXTWIN_SHOT: process.env.PAXTWIN_SHOT || process.env.TFS_SHOT || '' }, encoding: 'utf8', timeout: 240000 });
rmSync(data, { recursive: true, force: true });
const line = (r.stdout || '').split('\n').find(l => l.startsWith('SMOKE '));
if (!line) { console.error(r.stdout, r.stderr); process.exit(1); }
const rep = JSON.parse(line.slice(6));
console.log(JSON.stringify(rep, null, 2));
const ok = rep.ok && rep.ui && rep.ui.desktop && rep.ui.version && rep.ui.startScreen && rep.ui.pageMenusHidden && rep.ui.modules.includes('finance:preview') && rep.library.versions === 1 && rep.library.run.passengers > 50;
console.log(ok ? 'desktop smoke test passed' : 'desktop smoke test FAILED');
process.exit(ok ? 0 : 1);
