// Desktop app (Electron). The window shows the same user interface as the web version, served from
// inside the app (no internet needed: three.js and SheetJS are bundled). The main process adds what a
// browser cannot do: native file dialogs, a local project library (SQLite), whole-day runs in a separate
// process, and optional sync with the central server.

import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, shell, utilityProcess } from 'electron';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, chmodSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SyncClient, summarize, type Results, type Scenario, type SyncConfig, type SyncState } from '@paxtwin/core';
import { SqliteStore } from '@paxtwin/store';

const RENDERER = join(__dirname, 'renderer');
const SMOKE = process.argv.includes('--smoke');
// settings read from the environment: PAXTWIN_* names, with the older TFS_* names still understood
const env = (name: string) => process.env['PAXTWIN_' + name] ?? process.env['TFS_' + name];
if (env('USER_DATA')) app.setPath('userData', env('USER_DATA')!); // tests and portable use
else carryOverOldLibrary();
/** Until build 5.8 the app was called "Terminal flow simulator" and kept its library in a folder of that name.
 *  On the first start as PaxTwin, copy the library and settings across once; the old folder is left as it was. */
function carryOverOldLibrary() {
  try {
    const dir = app.getPath('userData'), old = join(app.getPath('appData'), 'Terminal flow simulator');
    if (existsSync(join(dir, 'library.db')) || !existsSync(join(old, 'library.db'))) return;
    mkdirSync(dir, { recursive: true });
    for (const f of ['library.db', 'library.db-wal', 'library.db-shm', 'settings.json']) if (existsSync(join(old, f))) copyFileSync(join(old, f), join(dir, f));
  } catch (e) { console.warn('could not copy the library from the old app folder', e); }
}
// an airport desktop app talks to nobody but its own server: no Chrome component updates
app.commandLine.appendSwitch('disable-component-update');
// machines without a usable GPU (virtual desktops, CI): draw 3D in software instead of failing
if (SMOKE || env('SOFTWARE_GL')) { app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); app.commandLine.appendSwitch('ignore-gpu-blocklist'); }

// the app:// scheme behaves like https (modules, workers, fetch) but reads from the app's own files
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

let win: BrowserWindow | null = null;
let store: SqliteStore;
let sync: SyncClient;
const settingsFile = () => join(app.getPath('userData'), 'settings.json');
// The sync token is kept encrypted by the operating system's key store (Windows DPAPI, macOS Keychain, Linux secret
// service) where there is one (tokenEnc); a plain token from an older version is encrypted at the next start. Where
// there is no key store the token is kept unencrypted only if the person ticks that they accept it (sync.configure).
// The file is readable by its owner only: the mode applies when the file is made, so it is set again on every save
// (on Windows the file sits in the user's own profile folder).
type StoredSync = { url: string; every: number; token?: string; tokenEnc?: string };
type Settings = { sync?: StoredSync | null; syncState?: SyncState; window?: { w: number; h: number } };
const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
const readSettings = (): Settings => { try { return JSON.parse(readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const writeSettings = (s: Settings) => { const f = settingsFile(); writeFileSync(f, JSON.stringify(s, null, 2), { mode: 0o600 }); try { chmodSync(f, 0o600); } catch { } };
const storeSync = (c: SyncConfig | null): StoredSync | null => !c ? null : canEncrypt() ? { url: c.url, every: c.every, tokenEnc: safeStorage.encryptString(c.token).toString('base64') } : { url: c.url, every: c.every, token: c.token };
const loadSync = (c: StoredSync | null | undefined): SyncConfig | null => {
  if (!c) return null;
  if (c.tokenEnc) { try { return { url: c.url, every: c.every, token: safeStorage.decryptString(Buffer.from(c.tokenEnc, 'base64')) }; } catch { return null; } }
  return { url: c.url, every: c.every, token: c.token || '' };
};

function createWindow() {
  const s = readSettings();
  const w = new BrowserWindow({
    width: s.window?.w ?? 1600, height: s.window?.h ?? 950, show: !SMOKE, backgroundColor: '#101418', title: 'PaxTwin', icon: join(__dirname, 'icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  if (!win) win = w; // the first window (the smoke test drives it); menus and dialogs use the window in front or the one asking
  w.on('close', () => { const [ww, hh] = w.getSize(); writeSettings({ ...readSettings(), window: { w: ww, h: hh } }); });
  w.on('closed', () => { if (win === w) win = BrowserWindow.getAllWindows().find(x => x !== w) ?? null; });
  // links to the web open in the browser, not in the app window
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  void w.loadURL('app://local/index.html');
}
// the window an IPC call came from (several windows can be open: Window → New window)
const winOf = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) ?? win;

// The window's own File and Edit menus hold what the top bar's File and Edit buttons hold in a browser (the page
// hides those two buttons in the desktop app). Each item sends the same action name as the page's menu button.
// Shortcuts that the page handles itself are only shown here (registerAccelerator: false), so Ctrl+Z still undoes
// typing in a text field and the plan's own keys keep working.
function menu() {
  const send = (act: string) => (_i: Electron.MenuItem, bw?: Electron.BaseWindow) => ((bw as BrowserWindow | undefined) ?? BrowserWindow.getFocusedWindow() ?? win)?.webContents.send('menu', act); // the window in front
  const item = (label: string, act: string, accelerator?: string, own = false): Electron.MenuItemConstructorOptions =>
    ({ label, click: send(act), ...(accelerator ? { accelerator, registerAccelerator: own } : {}) });
  const sep: Electron.MenuItemConstructorOptions = { type: 'separator' };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      item('Start screen', 'start'),
      sep,
      item('Project library…', 'library', 'CmdOrCtrl+L', true),
      item('Save version to library', 'saveVersion', 'CmdOrCtrl+S', true),
      item('Server connection…', 'server'),
      sep,
      item('New sample project', 'new'),
      item('New test project (three floors)', 'newTest'),
      item('Open project (.json)…', 'openScn'),
      item('Save project (.json)', 'saveScn'),
      sep,
      item('Import floor plan underlay (.json)…', 'impUnd'),
      item('Import parameters from experts (.xlsx)…', 'impPar'),
      item('Import queue definitions (.json)…', 'impQ'),
      item('Export queue definitions (.json)', 'expQ'),
      sep,
      item('Import flight schedule (.csv)…', 'impCsv'),
      item('Export flight schedule (.csv)', 'expCsv'),
      sep,
      item('Technical drawing (PDF, SVG, CAD)…', 'drawing'),
      item('HTML report…', 'html'),
      item('Export run data (.json)', 'report'),
      item('Copy summary for Claude', 'summary'),
      item('Modules…', 'modules'),
      sep, { role: 'quit' }] },
    { label: 'Edit', submenu: [
      item('Undo', 'undo', 'CmdOrCtrl+Z'),
      item('Redo', 'redo', 'CmdOrCtrl+Shift+Z'),
      sep,
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
      sep,
      item('Duplicate', 'dup', 'CmdOrCtrl+D'),
      item('Delete', 'del', 'Delete'),
      item('Rotate 15°', 'rot', 'R'),
      item('Select everything on this floor', 'all', 'CmdOrCtrl+A'),
      item('Clear selection', 'none', 'Escape'),
      sep,
      item('Keyboard shortcuts', 'keys', 'Shift+/')] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Window', submenu: [{ label: 'New window', accelerator: 'CmdOrCtrl+Shift+N', click: () => createWindow() }, { role: 'minimize' }] },
  ]));
}

/** A whole day in a separate process, so the window stays smooth. */
function runInBackground(scenario: Scenario): Promise<Results> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, 'runner.js'), [], { serviceName: 'Simulation run' });
    child.once('message', (m: { ok: boolean; results?: Results; error?: string }) => { m.ok ? resolve(m.results!) : reject(new Error(m.error)); child.kill(); });
    child.once('exit', (code) => { if (code) reject(new Error('simulation process stopped (' + code + ')')); });
    child.postMessage({ scenario, engine: join(RENDERER, 'engine.js') });
  });
}

function ipc() {
  ipcMain.handle('saveFile', async (e, name: string, data: string | Uint8Array) => {
    const r = await dialog.showSaveDialog(winOf(e)!, { defaultPath: join(app.getPath('documents'), name) });
    if (r.canceled || !r.filePath) return false;
    writeFileSync(r.filePath, typeof data === 'string' ? data : Buffer.from(data)); return true;
  });
  ipcMain.handle('openFile', async (e, ext: string[]) => {
    const r = await dialog.showOpenDialog(winOf(e)!, { properties: ['openFile'], filters: ext.length ? [{ name: 'Files', extensions: ext }] : [] });
    if (r.canceled || !r.filePaths[0]) return null; const p = r.filePaths[0];
    return { name: p.split(/[\\/]/).pop(), data: new Uint8Array(readFileSync(p)) };
  });
  ipcMain.handle('runInBackground', (_e, scn: Scenario) => runInBackground(scn));
  // library
  ipcMain.handle('lib.listProjects', () => store.listProjects());
  ipcMain.handle('lib.createProject', (_e, name: string, notes?: string) => store.createProject({ name, notes }));
  ipcMain.handle('lib.saveVersion', (_e, projectId: string, scenario: Scenario, label: string, note?: string, parentId?: string) =>
    store.saveVersion({ projectId, scenario, label, note, parentId, appVersion: app.getVersion() }));
  ipcMain.handle('lib.listVersions', (_e, projectId: string) => store.listVersions(projectId));
  ipcMain.handle('lib.getVersion', (_e, id: string) => store.getVersion(id));
  ipcMain.handle('lib.saveRun', (_e, projectId: string, versionId: string, results: Results, seed: number) =>
    store.saveRun({ projectId, versionId, results, seed, where: 'desktop', status: 'done', summary: summarize(results), engineVersion: app.getVersion(), finishedAt: new Date().toISOString() }));
  ipcMain.handle('lib.listRuns', (_e, projectId: string) => store.listRuns(projectId));
  // sync
  ipcMain.handle('sync.configure', (_e, url: string, token: string, every: number, allowPlain?: boolean) => {
    if (url && token && !canEncrypt() && !allowPlain) throw new Error('This computer has no key store to keep the token encrypted. Tick the box to keep it in the settings file unencrypted, or ask your administrator.');
    const cfg = url ? { url, token, every } : null; sync.configure(cfg); writeSettings({ ...readSettings(), sync: storeSync(cfg) }); }); // configure first: it refuses an http address
  ipcMain.handle('sync.now', () => sync.syncNow());
  ipcMain.handle('sync.status', () => { const s = readSettings(); return { url: s.sync?.url, lastOk: s.syncState?.lastOk, lastError: s.syncState?.lastError, canEncrypt: canEncrypt() }; });
}

app.whenReady().then(async () => {
  protocol.handle('app', (req) => {
    const p = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^([\\/])+/, '');
    const file = join(RENDERER, p);
    const rel = relative(RENDERER, file); // inside the app's own files only: not a sibling folder whose name starts the same
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || !existsSync(file)) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const dir = app.getPath('userData'); mkdirSync(dir, { recursive: true });
  store = new SqliteStore(join(dir, 'library.db'));
  const st = readSettings();
  if (st.sync?.token && canEncrypt()) { st.sync = storeSync(loadSync(st.sync)); writeSettings({ ...readSettings(), sync: st.sync }); } // encrypt a token saved by an older version
  sync = new SyncClient(store, loadSync(st.sync), st.syncState ?? { pushed: 0, pulled: 0 }, (s) => writeSettings({ ...readSettings(), syncState: s }), (u, i) => net.fetch(u, i as RequestInit) as never);
  if (st.sync?.every) sync.start();
  ipc(); menu(); createWindow();
  if (SMOKE) void smoke();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || SMOKE) app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });

/** `electron . --smoke`: start, load the interface, use the library and a background run, print a report, quit. */
async function smoke() {
  const out: Record<string, unknown> = { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node };
  const consoleErrors: string[] = []; out.consoleErrors = consoleErrors;
  win!.webContents.on('console-message', (e) => { const ev = e as unknown as { level: string; message: string }; if (ev.level === 'error' || ev.level === 'warning') consoleErrors.push(String(ev.message).slice(0, 300)); });
  try {
    await new Promise<void>(r => win!.webContents.once('did-finish-load', () => r()));
    const E = (js: string) => win!.webContents.executeJavaScript(js);
    for (let i = 0; i < 60 && !(await E('!!window.__app')); i++) await new Promise(r => setTimeout(r, 500));
    out.ui = await E('({ version: __app.version, desktop: !!window.desktop, modules: (__app.kernel ? __app.kernel.list().map(m => m.id + ":" + m.status) : []), webgl: !!document.querySelector("canvas"), startScreen: !document.getElementById("start").hidden, pageMenusHidden: ["fileMenu", "editMenu"].every(id => getComputedStyle(document.getElementById(id)).display === "none") })');
    const p = await store.createProject({ name: 'Smoke test' });
    const scn = await E('JSON.parse(JSON.stringify(__app.scn))');
    const v = await store.saveVersion({ projectId: p.id, scenario: scn, label: 'from smoke test', appVersion: app.getVersion() });
    scn.params.detail = 'groups'; scn.flights = scn.flights.slice(0, 4); scn.arrivals = [];
    const t0 = Date.now(); const r = await runInBackground(scn); out.runSeconds = (Date.now() - t0) / 1000;
    const run = await store.saveRun({ projectId: p.id, versionId: v.id, seed: 7, where: 'desktop', status: 'done', results: r, summary: summarize(r), engineVersion: app.getVersion() });
    out.library = { projects: (await store.listProjects()).length, versions: (await store.listVersions(p.id)).length, run: run.summary };
    // the settings file: owner-only again after a save even if it was not, and the sync token encrypted, or refused
    // unencrypted until the person accepts it. Whatever settings were there are put back afterwards.
    const keep = existsSync(settingsFile()) ? readFileSync(settingsFile(), 'utf8') : null;
    try {
      writeSettings({ ...readSettings() }); if (process.platform !== 'win32') chmodSync(settingsFile(), 0o644);
      const cfg = (allow: boolean) => E(`window.desktop.sync.configure('https://sync.invalid', 'smoke-token', 0, ${allow}).then(() => 'saved', e => 'refused')`);
      const first = await cfg(false), second = canEncrypt() ? first : await cfg(true), st = readSettings().sync || {} as StoredSync;
      const mode = process.platform === 'win32' ? null : statSync(settingsFile()).mode & 0o777;
      const stored = st.tokenEnc ? 'encrypted' : st.token ? 'plain' : 'none';
      const ok = (canEncrypt() ? first === 'saved' && stored === 'encrypted' : first === 'refused' && second === 'saved' && stored === 'plain') && (mode === null || mode === 0o600);
      out.settings = { ok, keyStore: canEncrypt(), first, second, stored, mode: mode === null ? null : mode.toString(8) };
      await E(`window.desktop.sync.configure('', '', 0)`);
    } finally { if (keep === null) rmSync(settingsFile(), { force: true }); else { writeFileSync(settingsFile(), keep, { mode: 0o600 }); try { chmodSync(settingsFile(), 0o600); } catch { } } }
    if (env('SHOT')) { win!.setSize(1600, 950); await E('__app.hideStart(); __app.setMode("sim"); __app.setView && __app.setView("orbit"); __app.sim.runUntil(__app.sim.t0 + 3 * 3600); true'); await new Promise(r => setTimeout(r, 3000)); writeFileSync(env('SHOT')!, (await win!.webContents.capturePage()).toPNG()); }
    out.ok = true;
  } catch (e) { out.ok = false; out.error = String((e as Error)?.stack ?? e); }
  console.log('SMOKE ' + JSON.stringify(out));
  if (env('SMOKE_OUT')) writeFileSync(env('SMOKE_OUT')!, JSON.stringify(out)); // a packaged Windows exe may have no console to print to
  app.exit(out.ok ? 0 : 1);
}

