/* Runs whole-day simulations off the main thread for the optimizer. */
importScripts('engine.js');
self.onmessage = function (e) {
  const { id, scenario, opts } = e.data;
  try {
    const sim = (self as any).CheckinSim.create(scenario, { batch: !opts });
    sim.runToEnd();
    self.postMessage({ id, ok: true, results: sim.results(opts || {}) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
