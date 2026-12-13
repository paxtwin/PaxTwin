// SQLite project library (Node's built-in node:sqlite, no native add-ons to build).
// Used by the desktop app for its local library and by the server as its default database.
// The rules are those of MemoryStore (packages/core/src/memory-store.ts); see docs/BACKEND.md.

import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { SCENARIO_SCHEMA, newerProject, stableJson } from '@paxtwin/core';
import type { Change, Id, ListOptions, ParamSet, Project, ProjectStore, RunRecord, ScenarioVersion } from '@paxtwin/core';

const now = () => new Date().toISOString();
const SCHEMA_VERSION = 1;

const DDL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, updated_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS versions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), created_at TEXT NOT NULL, hash TEXT NOT NULL, meta TEXT NOT NULL, scenario TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS versions_project ON versions(project_id, created_at);
CREATE TABLE IF NOT EXISTS paramsets (id TEXT PRIMARY KEY, project_id TEXT, created_at TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), version_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, meta TEXT NOT NULL, results TEXT);
CREATE INDEX IF NOT EXISTS runs_project ON runs(project_id, created_at);
CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, id TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'local');
`;

export class SqliteStore implements ProjectStore {
  readonly kind = 'sqlite' as const;
  readonly db: DatabaseSync;

  /** hub = the central server: everything it receives is offered to every client. A device (hub = false)
   *  offers only its own changes, so what it pulled is never sent back. */
  private remote = false;
  constructor(file: string, private opts: { hub?: boolean } = {}) {
    this.db = new DatabaseSync(file);
    this.db.exec(DDL);
    const v = this.metaGet('schema');
    if (!v) this.metaSet('schema', String(SCHEMA_VERSION));
    else if (+v > SCHEMA_VERSION) throw new Error(`library ${file} was written by a newer version (schema ${v})`);
  }
  close() { this.db.close(); }

  metaGet(key: string): string | undefined { const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined; return r?.value; }
  metaSet(key: string, value: string) { this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value); }

  private touch(entity: Change['entity'], id: Id) { this.db.prepare('INSERT INTO changes (entity, id, origin) VALUES (?, ?, ?)').run(entity, id, this.remote ? 'remote' : 'local'); }
  private tx<T>(fn: () => T): T { this.db.exec('BEGIN'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }

  // ---- projects
  async listProjects(o?: { includeArchived?: boolean }) {
    const rows = this.db.prepare(`SELECT doc FROM projects ${o?.includeArchived ? '' : 'WHERE archived = 0'} ORDER BY updated_at DESC`).all() as Array<{ doc: string }>;
    return rows.map(r => JSON.parse(r.doc) as Project);
  }
  async getProject(id: Id) { const r = this.db.prepare('SELECT doc FROM projects WHERE id = ?').get(id) as { doc: string } | undefined; return r ? JSON.parse(r.doc) as Project : null; }
  private putProject(p: Project) {
    this.db.prepare('INSERT INTO projects (id, rev, updated_at, archived, doc) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rev = excluded.rev, updated_at = excluded.updated_at, archived = excluded.archived, doc = excluded.doc')
      .run(p.id, p.rev, p.updatedAt, p.archived ? 1 : 0, JSON.stringify(p));
    this.touch('project', p.id);
  }
  async createProject(p: { name: string; notes?: string; airport?: string }) {
    const t = now(), rec: Project = { id: randomUUID(), name: p.name, notes: p.notes, airport: p.airport, createdAt: t, updatedAt: t, rev: 1 };
    this.tx(() => this.putProject(rec)); return rec;
  }
  async updateProject(id: Id, patch: Partial<Pick<Project, 'name' | 'notes' | 'airport' | 'archived'>>) {
    const cur = await this.getProject(id); if (!cur) throw new Error('no such project');
    const rec = { ...cur, ...patch, rev: cur.rev + 1, updatedAt: now() }; this.tx(() => this.putProject(rec)); return rec;
  }

  // ---- scenario versions (immutable)
  async saveVersion(v: Omit<ScenarioVersion, 'id' | 'createdAt' | 'hash' | 'schema'> & { id?: Id }) {
    if (!(await this.getProject(v.projectId))) throw new Error('no such project');
    const json = stableJson(v.scenario);
    const rec: ScenarioVersion = { ...v, id: v.id ?? randomUUID(), createdAt: now(), schema: SCENARIO_SCHEMA, hash: createHash('sha256').update(json).digest('hex') };
    this.tx(() => this.putVersion(rec)); return rec;
  }
  private putVersion(rec: ScenarioVersion) {
    const { scenario, ...meta } = rec;
    this.db.prepare('INSERT INTO versions (id, project_id, created_at, hash, meta, scenario) VALUES (?, ?, ?, ?, ?, ?)').run(rec.id, rec.projectId, rec.createdAt, rec.hash, JSON.stringify(meta), JSON.stringify(scenario));
    this.touch('version', rec.id);
  }
  async listVersions(projectId: Id, o?: ListOptions) {
    const rows = this.db.prepare('SELECT meta FROM versions WHERE project_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?').all(projectId, o?.before ?? '9999', o?.limit ?? 500) as Array<{ meta: string }>;
    return rows.map(r => JSON.parse(r.meta) as Omit<ScenarioVersion, 'scenario'>);
  }
  async getVersion(id: Id) {
    const r = this.db.prepare('SELECT meta, scenario FROM versions WHERE id = ?').get(id) as { meta: string; scenario: string } | undefined;
    return r ? { ...JSON.parse(r.meta), scenario: JSON.parse(r.scenario) } as ScenarioVersion : null;
  }

  // ---- parameter sets (immutable)
  async saveParamSet(p: Omit<ParamSet, 'id' | 'createdAt'> & { id?: Id }) {
    const rec: ParamSet = { ...p, id: p.id ?? randomUUID(), createdAt: now() };
    this.tx(() => { this.db.prepare('INSERT INTO paramsets (id, project_id, created_at, doc) VALUES (?, ?, ?, ?)').run(rec.id, rec.projectId ?? null, rec.createdAt, JSON.stringify(rec)); this.touch('paramset', rec.id); });
    return rec;
  }
  async listParamSets(projectId?: Id) {
    const rows = (projectId ? this.db.prepare('SELECT doc FROM paramsets WHERE project_id = ? OR project_id IS NULL ORDER BY created_at DESC').all(projectId) : this.db.prepare('SELECT doc FROM paramsets ORDER BY created_at DESC').all()) as Array<{ doc: string }>;
    return rows.map(r => JSON.parse(r.doc) as ParamSet);
  }

  // ---- runs
  async saveRun(r: Omit<RunRecord, 'id' | 'createdAt'> & { id?: Id }) {
    // a run belongs to a saved version of the same project (runs from another computer, applied by sync, may arrive
    // before their version, so only runs saved here are checked)
    const v = this.db.prepare('SELECT project_id FROM versions WHERE id = ?').get(r.versionId) as { project_id: string } | undefined;
    if (!v) throw new Error('no such version: ' + r.versionId);
    if (v.project_id !== r.projectId) throw new Error('version ' + r.versionId + ' belongs to another project');
    const rec: RunRecord = { ...r, id: r.id ?? randomUUID(), createdAt: now() };
    this.tx(() => this.putRun(rec, false)); return rec;
  }
  private putRun(rec: RunRecord, upsert: boolean) {
    const { results, ...meta } = rec;
    this.db.prepare(`INSERT INTO runs (id, project_id, version_id, status, created_at, meta, results) VALUES (?, ?, ?, ?, ?, ?, ?)${upsert ? ' ON CONFLICT(id) DO UPDATE SET status = excluded.status, meta = excluded.meta, results = excluded.results' : ''}`)
      .run(rec.id, rec.projectId, rec.versionId, rec.status, rec.createdAt, JSON.stringify(meta), results ? JSON.stringify(results) : null);
    this.touch('run', rec.id);
  }
  async updateRun(id: Id, patch: Partial<Pick<RunRecord, 'status' | 'summary' | 'results' | 'error' | 'finishedAt'>>) {
    const cur = await this.getRun(id); if (!cur) throw new Error('no such run');
    const rec = { ...cur, ...patch }; this.tx(() => this.putRun(rec, true)); return rec;
  }
  async listRuns(projectId: Id, o?: ListOptions & { versionId?: Id }) {
    const rows = (o?.versionId
      ? this.db.prepare('SELECT meta FROM runs WHERE project_id = ? AND version_id = ? ORDER BY created_at DESC LIMIT ?').all(projectId, o.versionId, o?.limit ?? 500)
      : this.db.prepare('SELECT meta FROM runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?').all(projectId, o?.limit ?? 500)) as Array<{ meta: string }>;
    return rows.map(r => JSON.parse(r.meta) as Omit<RunRecord, 'results'>);
  }
  async getRun(id: Id) {
    const r = this.db.prepare('SELECT meta, results FROM runs WHERE id = ?').get(id) as { meta: string; results: string | null } | undefined;
    return r ? { ...JSON.parse(r.meta), ...(r.results ? { results: JSON.parse(r.results) } : {}) } as RunRecord : null;
  }

  // ---- sync
  async changesSince(cursor: number, limit = 500) {
    const rows = this.db.prepare(`SELECT seq, entity, id FROM changes WHERE seq > ? ${this.opts.hub ? '' : "AND origin = 'local'"} ORDER BY seq LIMIT ?`).all(cursor, limit) as Array<{ seq: number; entity: Change['entity']; id: Id }>;
    const out: Change[] = [], seen = new Set<string>();
    for (const r of rows) {
      const key = r.entity + r.id; if (seen.has(key)) continue; seen.add(key);
      const record = r.entity === 'project' ? await this.getProject(r.id) : r.entity === 'version' ? await this.getVersion(r.id) : r.entity === 'paramset' ? (await this.listParamSets()).find(p => p.id === r.id) : await this.getRun(r.id);
      if (record) out.push({ entity: r.entity, record } as Change);
    }
    const max = (this.db.prepare(`SELECT COALESCE(MAX(seq), 0) AS m FROM changes ${this.opts.hub ? '' : "WHERE origin = 'local'"}`).get() as { m: number }).m;
    return { cursor: rows.length ? rows[rows.length - 1].seq : Math.max(cursor, max), changes: out };
  }

  async applyChanges(changes: Change[]) {
    this.remote = true; try { return await this.applyRemote(changes); } finally { this.remote = false; }
  }
  private async applyRemote(changes: Change[]) {
    let applied = 0, skipped = 0;
    // parents first, so a version never arrives before its project
    const order = { project: 0, paramset: 1, version: 2, run: 3 } as const;
    const sorted = [...changes].sort((a, b) => order[a.entity] - order[b.entity]);
    for (const c of sorted) {
      if (c.entity === 'project') {
        const cur = await this.getProject(c.record.id);
        if (cur && (newerProject(cur, c.record) === cur && cur.rev >= c.record.rev)) { skipped++; continue; }
        this.tx(() => this.putProject(c.record)); applied++;
      } else if (c.entity === 'version') {
        if (await this.getVersion(c.record.id)) { skipped++; continue; }
        if (!(await this.getProject(c.record.projectId))) { skipped++; continue; }
        this.tx(() => this.putVersion(c.record)); applied++;
      } else if (c.entity === 'paramset') {
        if ((await this.listParamSets()).some(p => p.id === c.record.id)) { skipped++; continue; }
        this.tx(() => { this.db.prepare('INSERT INTO paramsets (id, project_id, created_at, doc) VALUES (?, ?, ?, ?)').run(c.record.id, c.record.projectId ?? null, c.record.createdAt, JSON.stringify(c.record)); this.touch('paramset', c.record.id); }); applied++;
      } else {
        const cur = await this.getRun(c.record.id);
        if (cur && !(cur.status !== 'done' && c.record.status === 'done')) { skipped++; continue; }
        if (!(await this.getProject(c.record.projectId))) { skipped++; continue; }
        this.tx(() => this.putRun(c.record, true)); applied++;
      }
    }
    return { applied, skipped };
  }
}
