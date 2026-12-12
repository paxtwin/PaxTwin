// Apron, taxiways and runway. PLANNED: interfaces only. Spec: docs/specs/airside.md

import type { Pt, SimModule } from '@paxtwin/core';

export type SizeCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F'; // ICAO aerodrome reference code letter

export interface Stand { id: string; pos: Pt; heading: number; maxCode: SizeCode; contact: boolean; gate?: string; walkToGateM?: number; busMinutes?: number; gpu?: boolean; pca?: boolean; adjacent?: string[] /* MARS / shadowing */ }
export interface TaxiNode { id: string; pos: Pt; kind: 'stand-exit' | 'junction' | 'holding' | 'runway-entry' | 'runway-exit' }
export interface TaxiEdge { from: string; to: string; length: number; maxCode: SizeCode; oneWay?: boolean; speedKt?: number }
export interface Runway { id: string; ends: [string, string] /* e.g. 12/30 */; lengthM: number; exits: string[]; inUse: string; arrArrSepSec: number; depDepSepSec: number; arrDepSepSec: number; rotArrSec: number; rotDepSec: number }

export interface TurnaroundTemplate { acType: string; minTurnMin: number; tasks: Array<{ task: 'deboard' | 'clean' | 'cater' | 'fuel' | 'load' | 'board' | 'deice' | 'pushback'; startMin: number; durMin: number; needs?: string }> }

export interface AirsideData {
  v: 1;
  stands: Stand[];
  nodes: TaxiNode[];
  edges: TaxiEdge[];
  runways: Runway[];
  turnarounds: TurnaroundTemplate[];
  /** stand allocation: fixed per flight, or by rules (airline preference, contact first, buffer minutes) */
  allocation: { mode: 'fixed' | 'rules'; bufferMin: number; contactFirst: boolean; fixed?: Record<string, string> };
  buses?: { count: number; capacity: number; loadMin: number; driveSpeedKmh: number };
}

export interface AirsideResults {
  standConflicts: Array<{ flight: string; reason: string }>;
  standUse: Array<{ stand: string; occupiedMin: number; flights: string[] }>;
  taxiMin: { outMean: number; inMean: number; p95: number };
  runway: { movements: number; peakHourMovements: number; delayMeanMin: number };
  /** passed back to the terminal module: boarding start/finish per flight given walk or bus times */
  boardingWindows: Array<{ flight: string; startMin: number; finishMin: number; bus: boolean }>;
}

export const airsideModule: SimModule = {
  id: 'airside', name: 'Apron, taxiways and runway', version: '0.0.0', status: 'planned', api: '^1.0', dataVersion: 1,
  summary: 'Stand allocation, turnarounds, buses to remote stands, taxi and runway sequencing.',
  activate() { /* not built yet: see docs/specs/airside.md */ },
};
export default airsideModule;
