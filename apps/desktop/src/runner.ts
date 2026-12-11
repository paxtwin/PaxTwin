// Runs one whole simulated day in its own process (Electron utility process) and sends back the results.
import { createRequire } from 'node:module';

const port = (process as unknown as { parentPort: { once(ev: 'message', fn: (e: { data: { scenario: unknown; engine: string } }) => void): void; postMessage(m: unknown): void } }).parentPort;
port.once('message', (e) => {
  try {
    const S = createRequire(__filename)(e.data.engine);
    const sim = S.create(e.data.scenario, { batch: true });
    sim.runToEnd();
    port.postMessage({ ok: true, results: sim.results() });
  } catch (err) {
    port.postMessage({ ok: false, error: String((err as Error)?.message ?? err) });
  }
});
