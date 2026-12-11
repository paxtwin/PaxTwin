// The module contract. A module is a package that registers with the kernel, listens to events,
// keeps its data in `scenario.modules[id]`, and contributes UI and report pieces through named slots.
// The terminal flow model itself is the first module ("terminal"); sortation, airside, staff and finance
// follow the same contract. See docs/MODULE-SDK.md.

import type { EventBus } from './events.js';
import type { Scenario, Results } from './scenario.js';

export type ModuleStatus = 'ready' | 'preview' | 'planned';

export interface ParamSpec {
  key: string;            // stored as scenario.modules[id][key]
  label: string;
  unit?: string;
  type: 'num' | 'int' | 'pct' | 'str' | 'bool';
  default: number | string | boolean;
  min?: number; max?: number;
  help?: string;
  group?: string;
}

/** A section shown in the Results panel and the HTML report. Plain HTML (already escaped by the module). */
export interface ResultsSection { title: string; html: string; order?: number; csv?: string }

export interface Contributions {
  /** called when results are shown or a report is built */
  'results.section': (r: Results, s: Scenario) => ResultsSection | null;
  /** extra figures appended to the run's results object under results.modules[id] (kept with saved runs) */
  'results.data': (r: Results, s: Scenario) => unknown;
  /** checks run before a simulation; messages are shown to the user */
  'scenario.check': (s: Scenario) => Array<{ level: 'info' | 'warn' | 'error'; text: string }>;
}

export type Slot = keyof Contributions;

export interface ModuleStorage {
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown): void;
}

export interface ModuleContext {
  readonly id: string;
  readonly bus: EventBus;
  /** current scenario (read only; change it through `updateData`) */
  scenario(): Scenario;
  /** this module's data in the scenario, defaults filled in */
  data<T extends { v: number }>(defaults: T): T;
  /** write this module's data into the scenario; emits scenario:changed with what = module id */
  updateData(patch: Record<string, unknown>): void;
  contribute<S extends Slot>(slot: S, fn: Contributions[S]): void;
  /** small per-user settings kept on this machine (not in the scenario) */
  storage: ModuleStorage;
  log(...a: unknown[]): void;
}

export interface SimModule {
  id: string;                 // kebab-case, unique, stable (used as data key)
  name: string;
  version: string;            // semver of the module
  status: ModuleStatus;
  summary: string;            // one line for the Modules list
  /** other modules this one needs (ids); the kernel activates them first */
  requires?: string[];
  /** core API range this module was built for, e.g. "^1.0" */
  api: string;
  params?: ParamSpec[];
  /** data schema version and upgrade of older data kept in scenarios */
  dataVersion?: number;
  migrate?(old: Record<string, unknown>, fromVersion: number): Record<string, unknown>;
  activate(ctx: ModuleContext): void | Promise<void>;
  deactivate?(): void;
}

export const CORE_API = '1.0';
