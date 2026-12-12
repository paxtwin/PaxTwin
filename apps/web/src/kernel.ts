// The module system as the user interface loads it (bundled to modules.js). The UI calls createKernel()
// once, then asks it for results sections, checks and the list of modules. Adding a module = adding it here
// (or, later, loading it from the desktop app's plugin folder: docs/MODULE-SDK.md, "Distributing a module").

import { Kernel, type ModuleStorage, type Scenario, type SimModule } from '@paxtwin/core';
import financeModule, { computeFinance, FINANCE_DEFAULTS, FINANCE_PARAMS } from '@paxtwin/module-finance';
import sortationModule from '@paxtwin/module-sortation';
import airsideModule from '@paxtwin/module-airside';
import staffModule from '@paxtwin/module-staff';

/** The terminal flow model itself, registered like any other module so others can depend on it. */
const terminalModule: SimModule = {
  id: 'terminal', name: 'Terminal passenger flow', version: '5.0.0', status: 'ready', api: '^1.0',
  summary: 'Check-in, bag drop, security, passport, gates, shops, toilets, arrivals: every person, second by second.',
  activate() { /* the engine runs in the UI; it reports through the run:* events */ },
};

export const BUILTIN = [terminalModule, financeModule, sortationModule, airsideModule, staffModule];

function localStorageFor(id: string): ModuleStorage {
  const key = (k: string) => `tfs.module.${id}.${k}`;
  return {
    get: (k) => { try { const v = localStorage.getItem(key(k)); return v == null ? undefined : JSON.parse(v); } catch { return undefined; } },
    set: (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch { /* private mode / storage off */ } },
  };
}

export async function createKernel(getScenario: () => Scenario, onChange?: (what: string) => void, platform: 'web' | 'desktop' = 'web', version = '') {
  const k = new Kernel({ getScenario, onScenarioChange: onChange, storage: localStorageFor, log: (id, ...a) => console.log(`[${id}]`, ...a) });
  for (const m of BUILTIN) k.register(m);
  await k.activateAll();
  k.bus.emit('app:ready', { platform, version });
  return k;
}

export { computeFinance, FINANCE_DEFAULTS, FINANCE_PARAMS };
