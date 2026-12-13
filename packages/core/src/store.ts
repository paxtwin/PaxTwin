// The project library: where scenarios, expert parameter sets and simulation results are kept.
// The same interface is implemented by the desktop app's local database and by the central server,
// so the app works on its own and, when a server is configured, the two are kept in step (sync.ts).
//
// Records are immutable once written, except Project (name, notes, archived). A new scenario version,
// parameter set or run is always a new record with a new id. That makes syncing simple and safe:
// two people working offline can never overwrite each other's versions; both are kept.

import type { Results, Scenario } from './scenario.js';

export type Id = string; // UUID v4

export interface Project {
  id: Id;
  name: string;
  notes?: string;
  airport?: string;          // IATA/ICAO, e.g. ZRH
  archived?: boolean;
  createdAt: string;         // ISO time
  updatedAt: string;
  /** increases on every change; the higher rev wins when two copies differ (ties: later updatedAt) */
  rev: number;
}

export interface ScenarioVersion {
  id: Id;
  projectId: Id;
  parentId?: Id;             // the version it was made from
  label: string;             // e.g. "Winter 2027 peak, 12 desks"
  note?: string;
  appVersion: string;
  schema: number;
  hash: string;              // SHA-256 of the scenario JSON (finds duplicates)
  scenario: Scenario;
  createdAt: string;
  author?: string;
}

export interface ParamSet {
  id: Id;
  projectId?: Id;            // none = shared library (e.g. the airport's agreed values)
  name: string;
  source: 'spreadsheet' | 'manual' | 'measured' | 'import';
  /** keys as in the expert spreadsheet: "unit.manual.tPax", "targets.security", "airline.JU.ciDesks" … */
  values: Record<string, number | string | boolean>;
  note?: string;
  createdAt: string;
  author?: string;
}

export type RunStatus = 'queued' | 'running' | 'done' | 'failed';

export interface RunSummary { passengers: number; boarded: number; missedFlight: number; peakInHall?: number; securityP95?: number; checkinP95?: number }

export interface RunRecord {
  id: Id;
  projectId: Id;
  versionId: Id;
  paramSetId?: Id;
  seed: number;
  where: 'web' | 'desktop' | 'server';
  status: RunStatus;
  summary?: RunSummary;
  results?: Results;         // full results; large, loaded on demand
  error?: string;
  engineVersion: string;
  createdAt: string;
  finishedAt?: string;
  author?: string;
}

export interface ListOptions { limit?: number; before?: string }

export interface ProjectStore {
  readonly kind: 'sqlite' | 'memory' | 'remote' | 'postgres';
  listProjects(opts?: { includeArchived?: boolean }): Promise<Project[]>;
  getProject(id: Id): Promise<Project | null>;
  createProject(p: { name: string; notes?: string; airport?: string }): Promise<Project>;
  updateProject(id: Id, patch: Partial<Pick<Project, 'name' | 'notes' | 'airport' | 'archived'>>): Promise<Project>;

  saveVersion(v: Omit<ScenarioVersion, 'id' | 'createdAt' | 'hash' | 'schema'> & { id?: Id }): Promise<ScenarioVersion>;
  listVersions(projectId: Id, opts?: ListOptions): Promise<Array<Omit<ScenarioVersion, 'scenario'>>>;
  getVersion(id: Id): Promise<ScenarioVersion | null>;

  saveParamSet(p: Omit<ParamSet, 'id' | 'createdAt'> & { id?: Id }): Promise<ParamSet>;
  listParamSets(projectId?: Id): Promise<ParamSet[]>;

  saveRun(r: Omit<RunRecord, 'id' | 'createdAt'> & { id?: Id }): Promise<RunRecord>;
  updateRun(id: Id, patch: Partial<Pick<RunRecord, 'status' | 'summary' | 'results' | 'error' | 'finishedAt'>>): Promise<RunRecord>;
  listRuns(projectId: Id, opts?: ListOptions & { versionId?: Id }): Promise<Array<Omit<RunRecord, 'results'>>>;
  getRun(id: Id): Promise<RunRecord | null>;

  /** sync support: every record changed after the cursor, and the new cursor */
  changesSince(cursor: number, limit?: number): Promise<{ cursor: number; changes: Change[] }>;
  /** apply records that came from the other side (server or another device) */
  applyChanges(changes: Change[]): Promise<{ applied: number; skipped: number }>;
}

export type Change =
  | { entity: 'project'; record: Project }
  | { entity: 'version'; record: ScenarioVersion }
  | { entity: 'paramset'; record: ParamSet }
  | { entity: 'run'; record: RunRecord };

export function summarize(r: Results): RunSummary {
  const st = r.stages as Record<string, { p95?: number }>;
  return { passengers: r.passengers, boarded: r.boarded, missedFlight: r.missedFlight, peakInHall: (r.peakInHall as number) ?? undefined, securityP95: st.security?.p95, checkinP95: st.checkin?.p95 ?? st.manual?.p95 };
}

/** Stable JSON (sorted keys) so the same scenario always hashes the same. */
export function stableJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stableJson(o[k])).join(',') + '}';
}

/** Which of two copies of a project wins. */
export function newerProject(a: Project, b: Project): Project {
  if (a.rev !== b.rev) return a.rev > b.rev ? a : b;
  return a.updatedAt >= b.updatedAt ? a : b;
}
