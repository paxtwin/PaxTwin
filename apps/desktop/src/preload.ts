// The only bridge between the window and the machine: a small, fixed API (no Node in the page).
import { contextBridge, ipcRenderer } from 'electron';

const call = (ch: string) => (...a: unknown[]) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('desktop', {
  kind: 'desktop',
  saveFile: (name: string, data: string | Uint8Array) => ipcRenderer.invoke('saveFile', name, data),
  openFile: (ext: string[]) => ipcRenderer.invoke('openFile', ext),
  runInBackground: call('runInBackground'),
  library: {
    listProjects: call('lib.listProjects'), createProject: call('lib.createProject'),
    saveVersion: call('lib.saveVersion'), listVersions: call('lib.listVersions'), getVersion: call('lib.getVersion'),
    saveRun: call('lib.saveRun'), listRuns: call('lib.listRuns'),
  },
  sync: { configure: call('sync.configure'), now: call('sync.now'), status: call('sync.status') },
  onMenu: (fn: (act: string) => void) => { ipcRenderer.on('menu', (_e, act: string) => fn(act)); },
});
