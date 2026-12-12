// Staff planning and rostering. PLANNED: interfaces only. Spec: docs/specs/staff.md

import type { SimModule } from '@paxtwin/core';

export interface Role { id: string; name: string; skills: string[]; ratePerHour?: number }
export interface Person { id: string; name: string; roles: string[]; contractHoursWeek: number; nightOk: boolean; unavailable?: Array<{ from: string; to: string }> }
export interface ShiftTemplate { id: string; start: string; end: string; breakMin: number; roles: string[] }
/** demand in 15-minute slots, per role: from the simulation (desks, lanes, gates open) or entered */
export interface Demand { role: string; date: string; slots: number[] /* 96 values */ }

export interface Rules {
  /** EU Working Time Directive 2003/88/EC and national law; checked, never relaxed silently */
  minDailyRestH: number;      // 11
  maxWeeklyAvgH: number;      // 48
  maxShiftH: number;
  breakAfterH: number;        // break due after this many hours
  minBreakMin: number;
  maxConsecutiveDays: number;
  maxNightsInRow?: number;
}

export interface StaffData { v: 1; roles: Role[]; people: Person[]; shifts: ShiftTemplate[]; rules: Rules; horizonDays: number }

export interface Roster { assignments: Array<{ person: string; date: string; shift: string; role: string }>; uncovered: Demand[]; overCover: Demand[]; violations: Array<{ person: string; rule: keyof Rules; detail: string }>; costPerDay: number[] }

export const staffModule: SimModule = {
  id: 'staff', name: 'Staff planning and rostering', version: '0.0.0', status: 'planned', api: '^1.0', dataVersion: 1,
  summary: 'From simulated workload to shifts and a legal roster, with coverage and cost.',
  activate() { /* not built yet: see docs/specs/staff.md */ },
};
export default staffModule;
