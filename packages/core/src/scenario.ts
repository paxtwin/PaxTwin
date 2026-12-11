// The scenario file (what is saved, versioned and synced) and the results of a run.
// The terminal engine (packages/engine) owns the full shape; these types cover what the kernel,
// the store and the modules rely on. Unknown fields are kept as they are.

export const SCENARIO_SCHEMA = 5;

export type Pt = [number, number];

export interface Level { id: string; name: string; elev: number }

export interface Unit {
  id: string;
  name?: string;
  level?: string;
  x: number; z: number; rot?: number;
  hours?: string;
  active?: boolean;
  [k: string]: unknown;
}

export interface Counter extends Unit { mode: 'manual' | 'sbd' | 'closed'; positions?: number; tPax?: number; tBag?: number }
export interface Station extends Unit { kind: string; flow?: 'dep' | 'arr'; positions?: number }
export interface Venue extends Unit { kind: 'shop' | 'food' | 'toilet' | 'lounge'; capacity: number; capF?: number; capM?: number; spend?: number }
export interface Flight { id: string; airline: string; std: string; acType?: string; seats?: number; pax?: number; gate?: string; schengen?: boolean; [k: string]: unknown }
export interface ExitPath { id: string; name?: string; level: string; points: Pt[]; units: string[]; next: string }
export interface Dimension { id: string; level: string; points: [Pt, Pt]; offset: number; text: string }

export interface UnitTemplate {
  id: string; name: string; kind: 'service' | 'venue' | 'seat' | 'prop';
  w: number; d: number; h: number; color?: string; model?: string; fit?: 'stretch' | 'uniform';
  // service
  tPax?: number; tPax2?: number; cv?: number; positions?: number; failRate?: number; tFail?: number; tAfter?: number;
  flow?: 'dep' | 'arr'; after?: 'start' | 'checkin' | 'security' | 'passport' | 'gate' | 'claim' | 'end'; share?: number;
  who?: 'all' | 'schengen' | 'nonschengen' | 'bags' | 'nobags'; airlines?: string; indiv?: boolean;
  // venue
  capacity?: number; dwellMin?: number; dwellMax?: number; spend?: number; need?: number; like?: 'shop' | 'food' | 'none'; seated?: boolean;
  // seat / prop
  seats?: number; walkable?: boolean;
}
export interface Asset { id: string; name: string; mime: 'model/gltf-binary'; size: number; sha256: string; bbox: { w: number; d: number; h: number }; data?: string }

export interface Params {
  seed: number;
  dt: number;
  detail: 'people' | 'groups';
  femaleShare: number;
  toiletFemaleFactor: number;
  [k: string]: unknown;
}

export interface Scenario {
  name?: string;
  schema?: number;
  hall: { w: number; d: number };
  levels: Level[];
  counters: Counter[];
  kiosks: Unit[];
  queues: Array<{ id: string; kind: string; targets: string[]; points: Pt[]; [k: string]: unknown }>;
  stations: Station[];
  venues: Venue[];
  flights: Flight[];
  arrivals: Flight[];
  airlines: Array<{ code: string; name: string; [k: string]: unknown }>;
  walls: Array<{ id: string; level?: string; points: Pt[]; kind?: string; thickness?: number }>;
  paths: ExitPath[];
  dims: Dimension[];
  params: Params;
  /** the airport's own unit types (service, venue, seat, prop), optionally with a 3D model */
  templates?: UnitTemplate[];
  /** imported 3D models (glTF binary, base64) */
  assets?: Asset[];
  /** Each module keeps its own settings and data here, under its id, with its own schema version. */
  modules?: Record<string, { v: number; [k: string]: unknown }>;
  [k: string]: unknown;
}

export interface ResourceResult { id: string; name: string; kind: string; mode?: string; positions?: number; openHours: number; utilization: number; parties: number; pax: number }
export interface VenueResult { id: string; name: string; kind: string; like?: 'shop' | 'food' | 'none'; visitors: number; spend: number; capacity: number; peakInside: number; queueMeanMin: number; queueMaxMin: number; ladies?: { capacity: number; queueMeanMin: number; queueMaxMin: number }; gents?: { capacity: number; queueMeanMin: number; queueMaxMin: number } }

export interface Results {
  simStart: string; simEnd: string;
  passengers: number; boarded: number; missedFlight: number;
  staffedCounterHours: number;
  resources: ResourceResult[];
  venues: VenueResult[];
  flights: Array<{ id: string; airline: string; pax: number; boarded: number; missed: number; [k: string]: unknown }>;
  arrivals: { passengers: number; exited: number; [k: string]: unknown };
  stages: Record<string, { meanWait: number; p95: number; pax: number; [k: string]: unknown }>;
  /** what each module added, under its id */
  modules?: Record<string, unknown>;
  [k: string]: unknown;
}

/** Module data inside a scenario, with defaults filled in. */
export function moduleData<T extends { v: number }>(s: Scenario, id: string, defaults: T): T {
  const cur = (s.modules?.[id] ?? {}) as Partial<T>;
  return { ...defaults, ...cur, v: defaults.v };
}
