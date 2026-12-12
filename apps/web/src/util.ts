// Small helpers every part of the interface uses: the engine, element lookup, escaping, the colour list.
// Split out of app.ts in build 5.9.0 (tools/split_app.cjs). Shared state lives in state.ts.

export const S: any = (window as any).CheckinSim;
export const $ = (id: string): any => document.getElementById(id);
export const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const r1 = v => (Math.round(v * 10) / 10);
export const clone = o => JSON.parse(JSON.stringify(o));
export const PAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const LS_KEY = 'checkin-sim-scenario-v1';
