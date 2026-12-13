// Offline-first sync between a local library (desktop) and the central server.
// The app never waits for the server: everything is written locally first. When a server is
// configured, push sends local changes, pull brings everyone else's. If the server is unreachable
// the app carries on and retries later. Records are immutable (see store.ts), so the only merge
// rule needed is for project names/notes: higher rev wins.

import type { Change, ProjectStore } from './store.js';
import type { EventBus } from './events.js';

export interface SyncConfig {
  url: string;              // e.g. https://sim.example-airport.si
  token: string;            // API token issued by the server admin
  /** seconds between automatic syncs; 0 = only when asked */
  every: number;
}

export interface SyncState {
  /** last local change already sent */
  pushed: number;
  /** server cursor: last server change already received */
  pulled: number;
  lastOk?: string;
  lastError?: string;
}

/** The server address must use https, so the token is never sent in clear text; plain http only for this computer
 *  (localhost, 127.0.0.1, ::1), for trying a server out. Returns an error in plain words, or null when the address is fine. */
export function serverUrlProblem(url: string): string | null {
  let u: URL; try { u = new URL(url); } catch { return 'The server address is not a web address (for example https://sim.example-airport.com).'; }
  if (u.protocol === 'https:') return null;
  if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return null;
  return 'The server address must start with https:// so the token is not sent in clear text (http:// only for a server on this computer).';
}

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class SyncClient {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  constructor(
    private local: ProjectStore,
    private cfg: SyncConfig | null,
    private state: SyncState,
    private saveState: (s: SyncState) => void,
    private fetchFn: Fetch,
    private bus?: EventBus,
  ) {}

  configure(cfg: SyncConfig | null) { if (cfg) { const why = serverUrlProblem(cfg.url); if (why) throw new Error(why); } this.cfg = cfg; this.stop(); if (cfg && cfg.every > 0) this.start(); this.status(cfg ? 'idle' : 'off'); }
  start() { if (!this.cfg || this.timer) return; this.timer = setInterval(() => { void this.syncNow(); }, Math.max(15, this.cfg.every) * 1000); }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  private status(state: 'off' | 'idle' | 'syncing' | 'offline' | 'error', message?: string, pending = 0) { this.bus?.emit('sync:status', { state, pending, message }); }

  private async call(path: string, body?: unknown): Promise<unknown> {
    const c = this.cfg!; const why = serverUrlProblem(c.url); if (why) throw new Error(why); // never send the token over plain http
    const r = await this.fetchFn(c.url.replace(/\/$/, '') + '/api/v1' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + c.token },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw Object.assign(new Error('server answered ' + r.status), { status: r.status });
    return r.json();
  }

  /** One push + pull round. Safe to call any time; never throws. */
  async syncNow(): Promise<{ ok: boolean; pushed: number; pulled: number; error?: string }> {
    if (!this.cfg) return { ok: false, pushed: 0, pulled: 0, error: 'no server configured' };
    if (this.busy) return { ok: true, pushed: 0, pulled: 0 };
    this.busy = true; this.status('syncing');
    let pushed = 0, pulled = 0;
    try {
      // push: local changes since the last push, in pages
      for (;;) {
        const { cursor, changes } = await this.local.changesSince(this.state.pushed, 200);
        if (!changes.length) break;
        await this.call('/sync/push', { changes });
        pushed += changes.length; this.state.pushed = cursor; this.saveState(this.state);
      }
      // pull: everything the server has that we have not seen
      for (;;) {
        const res = await this.call('/sync/pull?since=' + this.state.pulled) as { cursor: number; changes: Change[] };
        if (!res.changes.length) { this.state.pulled = res.cursor; break; }
        await this.local.applyChanges(res.changes);
        pulled += res.changes.length; this.state.pulled = res.cursor; this.saveState(this.state);
      }
      this.state.lastOk = new Date().toISOString(); this.state.lastError = undefined; this.saveState(this.state);
      this.status('idle');
      return { ok: true, pushed, pulled };
    } catch (err) {
      const msg = String((err as Error)?.message ?? err); this.state.lastError = msg; this.saveState(this.state);
      this.status((err as { status?: number }).status ? 'error' : 'offline', msg);
      return { ok: false, pushed, pulled, error: msg };
    } finally { this.busy = false; }
  }
}
