// What the user interface needs from where it runs. The web build (browser / Claude artifact) and the
// desktop build (Electron) each provide one; the UI code is the same for both.

import type { Id, Project, ProjectStore, RunRecord, ScenarioVersion } from './store.js';
import type { Results, Scenario } from './scenario.js';

export interface SaveOptions { filters?: Array<{ name: string; extensions: string[] }> }

export interface Platform {
  kind: 'web' | 'desktop';
  version: string;
  /** save a file the user chose a place for (desktop: native dialog; web: download) */
  saveFile(name: string, data: string | Uint8Array | Blob, opts?: SaveOptions): Promise<boolean>;
  /** pick and read a file */
  openFile?(accept: string[]): Promise<{ name: string; data: Uint8Array } | null>;
  /** the project library, when there is one (desktop: local database, optionally synced) */
  library?: LibraryApi;
  /** whole-day runs off the main thread (desktop: separate process; web: Web Worker) */
  runInBackground?(scenario: Scenario, opts?: { detail?: 'people' | 'groups' }): Promise<Results>;
  sync?: { configure(url: string, token: string, every: number): Promise<void>; now(): Promise<{ ok: boolean; pushed: number; pulled: number; error?: string }>; status(): Promise<{ url?: string; lastOk?: string; lastError?: string }> };
}

/** The library as the UI sees it (a thin, serialisable subset of ProjectStore). */
export interface LibraryApi {
  listProjects(): Promise<Project[]>;
  createProject(name: string, notes?: string): Promise<Project>;
  saveVersion(projectId: Id, scenario: Scenario, label: string, note?: string, parentId?: Id): Promise<ScenarioVersion>;
  listVersions(projectId: Id): Promise<Array<Omit<ScenarioVersion, 'scenario'>>>;
  getVersion(id: Id): Promise<ScenarioVersion | null>;
  saveRun(projectId: Id, versionId: Id, results: Results, seed: number): Promise<RunRecord>;
  listRuns(projectId: Id): Promise<Array<Omit<RunRecord, 'results'>>>;
}

export type { ProjectStore };
