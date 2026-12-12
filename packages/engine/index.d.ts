// Types for the terminal engine (engine.js). The engine is plain JavaScript so it runs unchanged in the
// browser, in a Web Worker, in the desktop app and on the server; this file gives TypeScript callers its API.
// Porting the engine itself to TypeScript is planned module by module (docs/ARCHITECTURE.md, "Engine port").

import type { Results, Scenario } from '@paxtwin/core';

export interface Party {
  id: number; size: number; f: string; al: string; arr?: boolean; escort?: boolean; greeter?: boolean;
  state: string; goal?: string; lv: string; x: number; z: number;
  mem?: Array<{ bags: number; sex?: 'f' | 'm'; [k: string]: unknown }>;
  route: string[]; stage: number; tArr: number;
  [k: string]: unknown;
}

export interface Sim {
  t: number; t0: number; t1: number;
  active: Party[]; done: Party[];
  runUntil(t: number, budgetMs?: number): boolean;
  runToEnd(): void;
  finished(): boolean;
  results(opts?: Record<string, unknown>): Results;
  [k: string]: unknown;
}

export const VERSION: string;
export function create(scenario: Scenario, opts?: { batch?: boolean }): Sim;
export function defaultScenario(): Scenario;
export function normalize(s: Partial<Scenario>): Scenario;
export function hm(t: string): number;
export function fmtT(sec: number): string;
export function parseHours(h: string): null | { demand?: true; closed?: true; bad?: true; spans?: Array<[number, number, number | null]> };
export const VENUE_TYPES: Record<string, { name: string; capacity: number; dwellMin: number; dwellMax: number; [k: string]: unknown }>;
export const STATION_TYPES: Record<string, { name: string; [k: string]: unknown }>;
