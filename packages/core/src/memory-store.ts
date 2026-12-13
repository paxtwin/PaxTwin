// In-memory ProjectStore: the reference implementation of the library rules, used by the tests,
// by the web build during a session, and as the model for the SQLite and Postgres stores.

import { SCENARIO_SCHEMA } from './scenario.js';
import { newerProject, stableJson } from './store.js';
import type { Change, Id, ListOptions, ParamSet, Project, ProjectStore, RunRecord, ScenarioVersion } from './store.js';

export const uuid = (): string => globalThis.crypto.randomUUID();
export const now = (): string => new Date().toISOString();

export async function sha256(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class MemoryStore implements ProjectStore {
  readonly kind = 'memory' as const;
  private projects = new Map<Id, Project>();
  private versions = new Map<Id, ScenarioVersion>();
  private params = new Map<Id, ParamSet>();
  private runs = new Map<Id, RunRecord>();
  private log: Array<{ seq: number; entity: Change['entity']; id: Id; remote: boolean }> = [];
  private seq = 0;
  private remote = false;
  /** hub = central server (offers everything); a device offers only its own changes */
  constructor(private opts: { hub?: boolean } = {}) {}

  private touch(entity: Change['entity'], id: Id) { this.log.push({ seq: ++this.seq, entity, id, remote: this.remote }); }

  async listProjects(o?: { includeArchived?: boolean }) { return [...this.projects.values()].filter(p => o?.includeArchived || !p.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
  async getProject(id: Id) { return this.projects.get(id) ?? null; }
  async createProject(p: { name: string; notes?: string; airport?: string }) {
    const t = now(), rec: Project = { id: uuid(), name: p.name, notes: p.notes, airport: p.airport, createdAt: t, updatedAt: t, rev: 1 };
    this.projects.set(rec.id, rec); this.touch('project', rec.id); return rec;
  }
  async updateProject(id: Id, patch: Partial<Pick<Project, 'name' | 'notes' | 'airport' | 'archived'>>) {
    const cur = this.projects.get(id); if (!cur) throw new Error('no such project');
    const rec = { ...cur, ...patch, rev: cur.rev + 1, updatedAt: now() }; this.projects.set(id, rec); this.touch('project', id); return rec;
  }

  async saveVersion(v: Omit<ScenarioVersion, 'id' | 'createdAt' | 'hash' | 'schema'> & { id?: Id }) {
    if (!this.projects.has(v.projectId)) throw new Error('no such project');
    const rec: ScenarioVersion = { ...v, id: v.id ?? uuid(), createdAt: now(), schema: SCENARIO_SCHEMA, hash: await sha256(stableJson(v.scenario)) };
    this.versions.set(rec.id, rec); this.touch('version', rec.id); return rec;
  }
  async listVersions(projectId: Id, o?: ListOptions) {
    return [...this.versions.values()].filter(v => v.projectId === projectId && (!o?.before || v.createdAt < o.before))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, o?.limit ?? 500).map(({ scenario, ...rest }) => rest);
  }
  async getVersion(id: Id) { return this.versions.get(id) ?? null; }

  async saveParamSet(p: Omit<ParamSet, 'id' | 'createdAt'> & { id?: Id }) { const rec: ParamSet = { ...p, id: p.id ?? uuid(), createdAt: now() }; this.params.set(rec.id, rec); this.touch('paramset', rec.id); return rec; }
  async listParamSets(projectId?: Id) { return [...this.params.values()].filter(p => !projectId || p.projectId === projectId || !p.projectId); }

  async saveRun(r: Omit<RunRecord, 'id' | 'createdAt'> & { id?: Id }) {
    const v = this.versions.get(r.versionId); if (!v) throw new Error('no such version: ' + r.versionId);
    if (v.projectId !== r.projectId) throw new Error('version ' + r.versionId + ' belongs to another project');
    const rec: RunRecord = { ...r, id: r.id ?? uuid(), createdAt: now() }; this.runs.set(rec.id, rec); this.touch('run', rec.id); return rec; }
  async updateRun(id: Id, patch: Partial<Pick<RunRecord, 'status' | 'summary' | 'results' | 'error' | 'finishedAt'>>) {
    const cur = this.runs.get(id); if (!cur) throw new Error('no such run');
    const rec = { ...cur, ...patch }; this.runs.set(id, rec); this.touch('run', id); return rec;
  }
  async listRuns(projectId: Id, o?: ListOptions & { versionId?: Id }) {
    return [...this.runs.values()].filter(r => r.projectId === projectId && (!o?.versionId || r.versionId === o.versionId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, o?.limit ?? 500).map(({ results, ...rest }) => rest);
  }
  async getRun(id: Id) { return this.runs.get(id) ?? null; }

  async changesSince(cursor: number, limit = 500) {
    const out: Change[] = [], seen = new Set<string>(); let last = cursor;
    for (const e of this.log) {
      if (e.seq <= cursor || (e.remote && !this.opts.hub)) continue; if (out.length >= limit) break; last = e.seq;
      const key = e.entity + e.id; if (seen.has(key)) continue; seen.add(key);
      const record = e.entity === 'project' ? this.projects.get(e.id) : e.entity === 'version' ? this.versions.get(e.id) : e.entity === 'paramset' ? this.params.get(e.id) : this.runs.get(e.id);
      if (record) out.push({ entity: e.entity, record } as Change);
    }
    const maxOwn = this.log.reduce((m, e) => (!e.remote || this.opts.hub) ? Math.max(m, e.seq) : m, 0);
    return { cursor: out.length ? last : Math.max(cursor, maxOwn), changes: out };
  }

  async applyChanges(changes: Change[]) { this.remote = true; try { return await this.applyRemote(changes); } finally { this.remote = false; } }
  private async applyRemote(changes: Change[]) {
    let applied = 0, skipped = 0;
    for (const c of changes) {
      if (c.entity === 'project') {
        const cur = this.projects.get(c.record.id);
        if (cur && newerProject(cur, c.record) === cur && cur.rev >= c.record.rev) { skipped++; continue; }
        this.projects.set(c.record.id, c.record);
      } else {
        const map = c.entity === 'version' ? this.versions : c.entity === 'paramset' ? this.params : this.runs;
        const cur = map.get(c.record.id) as RunRecord | undefined;
        // immutable records: keep what we have, except a run that has since finished
        if (cur && !(c.entity === 'run' && cur.status !== 'done' && (c.record as RunRecord).status === 'done')) { skipped++; continue; }
        (map as Map<Id, unknown>).set(c.record.id, c.record);
      }
      this.touch(c.entity, c.record.id); applied++;
    }
    return { applied, skipped };
  }
}
