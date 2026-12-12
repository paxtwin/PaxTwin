// RiMEA test harness: builds the guideline's geometries as small scenarios, places walkers, measures.
const S = require(process.env.PAXTWIN_ENGINE ? require('path').resolve(process.env.PAXTWIN_ENGINE) : '../packages/engine/dist/engine.js'); // PAXTWIN_ENGINE: compare another build
function scenario({ w, d, walls = [], exits, levels, connectors = [], detail = 'people', seed = 1 }) {
  const s = S.defaultScenario();
  Object.assign(s, { name: 'RiMEA', hall: { w, d, h: 4, facade: 'solid', outerWalls: true }, walls: walls.map((pts, i) => ({ id: 'W' + i, kind: 'wall', level: pts.level || 'L0', points: pts.points || pts, thickness: 0.2 })),
    levels: levels || [{ id: 'L0', name: 'Floor', elev: 0 }], connectors, venues: [], counters: [], kiosks: [], stations: [], queues: [], zones: [], objects: [], paths: [], dims: [], underlay: null, flights: [], arrivals: [], templates: [], assets: [],
    entrances: [{ id: 'E0', name: 'E', x: 0.5, z: 0.5, rot: 0, width: 1 }], exits: exits.map((e, i) => Object.assign({ id: 'X' + i, name: 'Exit ' + (i + 1), rot: 0, flow: 'arr' }, e)) });
  s.params.detail = detail; s.params.seed = seed; s.params.days = 1;
  return s;
}
// walkers: [{x, z, v, lv}]; returns the sim with them standing there at t = 0
function place(s, walkers) {
  const sim = S.create(s, {});
  const door = { id: 'RD', kind: 'arrdoor', x: walkers[0].x, z: walkers[0].z, w: 1, d: 0.4, rot: 0, level: 'L0' };
  for (const [i, wk] of walkers.entries()) {
    door.x = wk.x; door.z = wk.z; door.level = wk.lv || 'L0';
    sim.spawnArr({ t: 0, arr: true, f: 'R', al: 'A', shape: { size: 1, mem: [{ bags: 0, bp: false, cabin: false }], bags: 0, trolley: false }, route: [], eu: true, egate: false, door, pri: false, vr: [0.5, 0.5, 0.5, 0.5], react: 0, speed: wk.v, bagReady: 0, car: null });
    const p = sim.active[sim.active.length - 1]; p.x = wk.x; p.z = wk.z; p.rimea = i; p.t0 = sim.t; if (p.body) for (const b of p.body) { b.x = wk.x; b.z = wk.z; }
  }
  return sim;
}
// run until everyone has left (or the time limit); calls tick(sim) every second
function run(sim, limit = 3600, tick) {
  const t0 = sim.t; let t = 0; while (t < limit) { t += 1; sim.runUntil(t0 + t, 1e9); if (tick) tick(sim); if (!sim.active.some(p => p.rimea != null && p.state !== 'gone')) break; }
  return t;
}
module.exports = { S, scenario, place, run };
