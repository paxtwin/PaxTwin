// Typed event bus. Every module talks to the rest of the application through these events,
// never by reaching into another module's internals. The catalogue (docs/EVENTS.md) lists who emits what.

import type { Scenario, Results } from './scenario.js';

export interface RunInfo {
  runId: string;
  /** 'live' = the run on screen; 'batch' = optimiser / background / server run */
  kind: 'live' | 'batch';
  seed: number;
  /** simulated clock, seconds after midnight */
  t?: number;
}

/** Built-in events. Modules may add their own under their id, e.g. `sortation:bag-late`. */
export interface CoreEvents {
  'app:ready': { platform: 'web' | 'desktop' | 'server'; version: string };
  'scenario:loaded': { scenario: Scenario; source: 'file' | 'library' | 'local' | 'default' | 'server' };
  /** what = 'layout' | 'data' | 'ops' | 'params' | a module id */
  'scenario:changed': { scenario: Scenario; what: string };
  'run:started': RunInfo & { scenario: Scenario };
  /** emitted at most once per simulated minute on live runs */
  'run:progress': RunInfo & { t: number; inHall: number };
  'run:finished': RunInfo & { results: Results; scenario: Scenario };
  /** results panel or report is being built: modules add sections through `contribute('results.section')` */
  'results:render': { results: Results; scenario: Scenario };
  'project:saved': { projectId: string; versionId: string };
  'sync:status': { state: 'off' | 'idle' | 'syncing' | 'offline' | 'error'; pending: number; message?: string };
  'module:registered': { id: string };
  'module:error': { id: string; error: string };
}

export type EventName = keyof CoreEvents | `${string}:${string}`;
export type Payload<K> = K extends keyof CoreEvents ? CoreEvents[K] : unknown;
export type Handler<K> = (payload: Payload<K>) => void;

export class EventBus {
  private handlers = new Map<string, Set<(p: unknown) => void>>();
  private onError: (name: string, err: unknown) => void;

  constructor(onError?: (name: string, err: unknown) => void) {
    this.onError = onError ?? ((name, err) => console.error(`[bus] handler for ${name} failed`, err));
  }

  on<K extends EventName>(name: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(fn as (p: unknown) => void);
    return () => this.off(name, fn);
  }

  once<K extends EventName>(name: K, fn: Handler<K>): () => void {
    const off = this.on(name, (p) => { off(); fn(p); });
    return off;
  }

  off<K extends EventName>(name: K, fn: Handler<K>): void {
    this.handlers.get(name)?.delete(fn as (p: unknown) => void);
  }

  /** Handlers run synchronously in registration order; one failing handler never stops the others. */
  emit<K extends EventName>(name: K, payload: Payload<K>): void {
    const set = this.handlers.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { this.onError(name, err); }
    }
  }

  listenerCount(name: EventName): number { return this.handlers.get(name)?.size ?? 0; }
}
