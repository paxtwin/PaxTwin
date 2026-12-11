// The kernel: registry of modules, the shared event bus, and the contribution slots.
// It is the same in the browser, in the desktop app and on the server.

import { EventBus } from './events.js';
import { CORE_API } from './module.js';
import type { Contributions, ModuleContext, ModuleStorage, ResultsSection, SimModule, Slot } from './module.js';
import type { Results, Scenario } from './scenario.js';

export interface KernelOptions {
  getScenario: () => Scenario;
  /** called after a module changes its data (the host saves / marks dirty / pushes undo) */
  onScenarioChange?: (what: string) => void;
  storage?: (moduleId: string) => ModuleStorage;
  log?: (id: string, ...a: unknown[]) => void;
}

interface Entry { mod: SimModule; active: boolean; error?: string; slots: { [S in Slot]?: Contributions[S][] } }

function memoryStorage(): ModuleStorage { const m = new Map<string, unknown>(); return { get: (k) => m.get(k) as never, set: (k, v) => { m.set(k, v); } }; }

export function apiCompatible(range: string, api = CORE_API): boolean {
  const want = range.replace(/^[\^~]/, '').split('.').map(Number), have = api.split('.').map(Number);
  return want[0] === have[0] && (have[1] ?? 0) >= (want[1] ?? 0);
}

export class Kernel {
  readonly bus: EventBus;
  private mods = new Map<string, Entry>();
  constructor(private opts: KernelOptions) {
    this.bus = new EventBus((name, err) => this.opts.log?.('kernel', `handler for ${name} failed`, err));
  }

  register(mod: SimModule): void {
    if (!/^[a-z][a-z0-9-]*$/.test(mod.id)) throw new Error(`module id "${mod.id}" must be kebab-case`);
    if (this.mods.has(mod.id)) throw new Error(`module "${mod.id}" is already registered`);
    if (!apiCompatible(mod.api)) throw new Error(`module "${mod.id}" needs core API ${mod.api}, this is ${CORE_API}`);
    this.mods.set(mod.id, { mod, active: false, slots: {} });
    this.bus.emit('module:registered', { id: mod.id });
  }

  /** Activate every registered module that is not 'planned', dependencies first. */
  async activateAll(): Promise<void> {
    const order: string[] = [], seen = new Set<string>(), broken = new Map<string, string>();
    const visit = (id: string, path: string[]) => {
      if (seen.has(id)) return;
      if (path.includes(id)) throw new Error(`module dependency loop: ${[...path, id].join(' → ')}`);
      const e = this.mods.get(id); if (!e) throw new Error(`needs "${id}", which is not installed`);
      for (const r of e.mod.requires ?? []) visit(r, [...path, id]);
      seen.add(id); order.push(id);
    };
    // a module whose dependencies are missing (or loop) is marked, the others still start
    for (const id of this.mods.keys()) { try { visit(id, []); } catch (err) { broken.set(id, String((err as Error).message)); } }
    for (const [id, why] of broken) { const e = this.mods.get(id)!; if (e.mod.status !== 'planned') { e.error = why; this.bus.emit('module:error', { id, error: why }); } }
    for (const id of order) {
      const e = this.mods.get(id)!;
      if (e.active || e.mod.status === 'planned' || broken.has(id)) continue;
      if ((e.mod.requires ?? []).some(r => !this.mods.get(r)?.active)) { e.error = 'a module it needs did not start'; continue; }
      try { this.migrateData(e.mod); await e.mod.activate(this.context(e)); e.active = true; }
      catch (err) { e.error = String((err as Error)?.message ?? err); this.bus.emit('module:error', { id, error: e.error }); }
    }
  }

  private migrateData(mod: SimModule): void {
    const s = this.opts.getScenario(), d = s.modules?.[mod.id];
    if (!d || !mod.migrate || !mod.dataVersion || (d.v ?? 0) >= mod.dataVersion) return;
    s.modules![mod.id] = { ...mod.migrate(d, d.v ?? 0), v: mod.dataVersion };
  }

  private context(e: Entry): ModuleContext {
    const id = e.mod.id, k = this;
    return {
      id, bus: this.bus,
      scenario: () => k.opts.getScenario(),
      data<T extends { v: number }>(defaults: T): T { const cur = (k.opts.getScenario().modules?.[id] ?? {}) as Partial<T>; return { ...defaults, ...cur, v: defaults.v }; },
      updateData(patch) {
        const s = k.opts.getScenario(); s.modules = s.modules ?? {};
        s.modules[id] = { ...(s.modules[id] ?? {}), ...patch, v: e.mod.dataVersion ?? 1 };
        k.opts.onScenarioChange?.(id); k.bus.emit('scenario:changed', { scenario: s, what: id });
      },
      contribute(slot, fn) { ((e.slots[slot] ??= []) as unknown[]).push(fn); },
      storage: this.opts.storage?.(id) ?? memoryStorage(),
      log: (...a) => this.opts.log?.(id, ...a),
    };
  }

  /** Every module's results sections, in order; a failing module is reported, not fatal. */
  resultsSections(r: Results, s: Scenario): Array<ResultsSection & { module: string }> {
    const out: Array<ResultsSection & { module: string }> = [];
    for (const e of this.mods.values()) for (const fn of e.slots['results.section'] ?? []) {
      try { const sec = fn(r, s); if (sec) out.push({ ...sec, module: e.mod.id }); }
      catch (err) { out.push({ module: e.mod.id, title: e.mod.name, html: `<p class="note">This module failed: ${String((err as Error)?.message ?? err).replace(/</g, '&lt;')}</p>`, order: 999 }); }
    }
    return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  /** Attach every module's figures to the results (results.modules[id]). */
  enrichResults(r: Results, s: Scenario): Results {
    for (const e of this.mods.values()) for (const fn of e.slots['results.data'] ?? []) {
      try { (r.modules ??= {})[e.mod.id] = fn(r, s); } catch (err) { this.bus.emit('module:error', { id: e.mod.id, error: String(err) }); }
    }
    return r;
  }

  checks(s: Scenario) {
    const out: Array<{ module: string; level: 'info' | 'warn' | 'error'; text: string }> = [];
    for (const e of this.mods.values()) for (const fn of e.slots['scenario.check'] ?? []) { try { for (const c of fn(s)) out.push({ module: e.mod.id, ...c }); } catch { /* a check that fails is skipped */ } }
    return out;
  }

  list() {
    return [...this.mods.values()].map(e => ({ id: e.mod.id, name: e.mod.name, version: e.mod.version, status: e.mod.status, summary: e.mod.summary, active: e.active, error: e.error, params: e.mod.params ?? [] }));
  }
  get(id: string): SimModule | undefined { return this.mods.get(id)?.mod; }
}
