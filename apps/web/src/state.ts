// The interface's shared state: everything more than one part of the interface reads or changes.
// Before build 5.9.0 these were module-level variables in app.ts. Each part imports `store` and reads or sets
// store.scn, store.sim and so on. Values are set where app.ts used to declare them, in the same order.
// Typing these fields properly is the next step (docs/SNAPSHOT.md, priority "stricter types").
export interface AppState {
  /** what is being drawn by hand (wall, queue, exit path), or null */
  drawMode: any;
  /** the scenario being edited: floors, walls, units, queues, flights and settings */
  scn: any;
  /** the name of the file the project was last opened from or saved to (for the report's provenance), or '' */
  fileName?: string;
  /** the module kernel (cost and income, planned modules), once loaded */
  kernel: any;
  /** layout check of the scenario: warnings, queue capacities, walkable geometry */
  ana: any;
  /** the simulation of the day (engine Sim), or null */
  sim: any;
  /** whether the day is playing */
  playing: any;
  /** 'plan', 'orbit' (3D) or 'walk' */
  view: any;
  /** the selected item { type, id }, or null */
  sel: any;
  /** everything selected (Shift+click, box select); sel is one of them */
  multi: any;
  /** grid snap in metres (0 = none) */
  snap: any;
  /** workspace: 'design' or 'sim' */
  mode: any;
  /** canvas tool: select, pan, measure, dimension, wall, queue, path */
  tool: any;
  /** grid and rulers shown */
  showGrid: any;
  /** the measuring line being dragged, or null */
  measure: any;
  /** what passengers are coloured by (area, flight, sex, …) */
  colorBy: any;
  /** heat map: 'off', 'now', 'flow', … */
  heatMode: any;
  /** the three.js renderer */
  renderer: any;
  /** the floor shown and edited */
  activeLv: any;
  /** labels shown on the plan */
  showLabels: any;
  /** colour of each flight */
  flightCol: any;
  /** the heat map drawn over the floor */
  heatMesh: any;
  /** flow map on */
  flowMap: any;
  /** the flow map needs drawing again */
  fmDirty: any;
  /** the floor the flow map was drawn for */
  fmLv: any;
  /** departure opened for editing in the schedule */
  openFlight: any;
  /** arrival opened for editing in the schedule */
  openArr: any;
  /** the last results tables as CSV (zip) */
  lastCsvZip: any;
  /** the last repeated runs and their spread */
  lastReps: any;
  /** next step of a whole-day run done in slices */
  tickFn: any;
  /** the Claude artifact downloads helper, when there is one */
  downloads: any;
  /** results kept to compare the HTML report against */
  baseline: any;
  /** the last HTML report */
  lastReportHtml: any;
  /** the last video recording */
  recorded: any;
  /** the palette tile being dragged onto the plan */
  palDrag: any;
  /** grid snap used before it was switched off */
  lastSnap: any;
}
export const store = {} as AppState;
