// Baggage sortation (BHS): from the bag drop to the make-up position. PLANNED: interfaces only.
// Spec: docs/specs/sortation.md

import type { Pt, SimModule } from '@paxtwin/core';

export interface ConveyorNode {
  id: string;
  kind: 'induct' | 'merge' | 'divert' | 'eds' | 'osr' | 'reclaim-l3' | 'manual-coding' | 'ebs' | 'makeup' | 'chute' | 'rejects';
  /** induct nodes are linked to terminal units (check-in desks, self bag drops) */
  units?: string[];
  pos: Pt; level: string;
  /** eds: machine throughput, bags/h; osr: operators; makeup: positions (carts/ULDs at once) */
  capacity?: number;
  /** eds: share of bags alarmed and sent to level 2/3 */
  alarmRate?: number;
}

export interface ConveyorEdge { from: string; to: string; length: number; speed: number /* m/s */; maxBags?: number }

export interface MakeupRule { flight?: string; airline?: string; position: string; opensMinBeforeStd: number; closesMinBeforeStd: number }

export interface SortationData {
  v: 1;
  nodes: ConveyorNode[];
  edges: ConveyorEdge[];
  makeup: MakeupRule[];
  /** bags arriving earlier than make-up opens go to the early bag store (if any) or wait on the line */
  ebsCapacity?: number;
  /** level 2 image review time, s; level 3 search time, s */
  l2Seconds: number; l3Seconds: number;
}

/** Fed by the terminal module: one record per bag set dropped at a desk or bag drop. */
export interface BagDrop { t: number; flight: string; unit: string; bags: number }

export interface SortationResults {
  bags: number;
  late: number;                         // reached make-up after it closed
  toMakeupMin: { mean: number; p95: number; max: number };
  eds: Array<{ id: string; utilisation: number; alarmed: number }>;
  ebsPeak?: number;
  makeup: Array<{ position: string; peakBags: number; flights: string[] }>;
}

export const sortationModule: SimModule = {
  id: 'sortation', name: 'Baggage sortation', version: '0.0.0', status: 'planned', api: '^1.0', dataVersion: 1,
  requires: ['terminal'],
  summary: 'Conveyors, screening levels 1–3, early bag store and make-up: are bags at the aircraft in time?',
  activate() { /* not built yet: see docs/specs/sortation.md */ },
};
export default sortationModule;
