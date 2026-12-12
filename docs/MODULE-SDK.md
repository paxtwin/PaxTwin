# Writing a module

A module is a TypeScript package in `packages/modules/<id>` that exports one `SimModule` object
(`packages/core/src/module.ts`). The kernel registers it, starts it after the modules it needs, and gives it a
`ModuleContext`. The cost-and-income module (`packages/modules/finance`) is the worked example.

```ts
import type { SimModule, Results } from '@paxtwin/core';

export const myModule: SimModule = {
  id: 'my-module',            // kebab-case, stable: it is the key of the module's data in every saved scenario
  name: 'My module', version: '0.1.0', api: '^1.0',
  status: 'preview',          // 'ready' | 'preview' | 'planned' (planned modules are listed but not started)
  summary: 'One line for the Modules list.',
  requires: ['terminal'],     // started after these; if one is missing this module is marked, the others run
  params: [ { key: 'rate', label: 'Rate', unit: '€/h', type: 'num', default: 30, group: 'Staff' } ],
  dataVersion: 1,
  migrate(old, from) { return old; },          // upgrade data saved by older versions of the module
  activate(ctx) {
    const data = () => ctx.data({ v: 1, rate: 30 });                   // scenario.modules['my-module'] + defaults
    ctx.contribute('results.data',    (r: Results) => ({ total: r.boarded * data().rate }));  // kept with saved runs
    ctx.contribute('results.section', (r: Results) => ({ title: 'My module', html: '<p>…</p>', order: 60 }));
    ctx.contribute('scenario.check',  (s) => []);                         // warnings before a run
    ctx.bus.on('run:finished', ({ results }) => ctx.log('day done', results.passengers));
  },
};
```

## Rules

- **Data:** only in `scenario.modules[id]`, always with `v` (the data version). Change it with
  `ctx.updateData(patch)` so undo, saving and sync see the change. Large inputs (a BHS drawing, a roster) belong
  there too; they are versioned with the scenario.
- **Parameters:** declare them in `params`; the interface shows them under Passengers → (module name), and the
  experts' spreadsheet can set them with keys `module.<id>.<key>`.
- **Results:** `results.data` returns plain JSON (it is saved with runs and sent to the server);
  `results.section` returns escaped HTML (use `table()` and `escapeHtml()` from `@paxtwin/core`) and optional CSV.
  Sections appear in the Results panel and in the HTML report, sorted by `order`.
- **Events:** listen to the catalogue in `EVENTS.md`; emit your own as `<id>:<name>`. Handlers must be quick
  and must not throw; the bus contains failures but logs them.
- **Failure is contained:** a module that throws while starting or rendering is reported in the Modules list
  and its section shows the error; the rest of the app is unaffected.
- **No DOM and no Node in the calculation.** Keep the computation pure (like `computeFinance`) so it runs in
  the browser, the desktop and the server, and can be tested with `node --test`.
- **Determinism:** if the module simulates, take randomness from a seeded generator derived from
  `scenario.params.seed` and the module id, never from `Math.random()`.

## Adding a module to the app

1. Create `packages/modules/<id>/src/index.ts` and `package.json` (`@paxtwin/module-<id>`).
2. Register it in `apps/web/src/kernel.ts` (`BUILTIN`).
3. Write tests in `tests/<id>.test.ts`; `npm run test:core` runs them.
4. `npm run build` and check the Modules list (File → Modules…).

## Distributing a module (next)

Desktop: a `plugins` folder in the user data directory, each plugin a signed ES module bundle with a manifest
(`id`, `version`, `api`, SHA-256). The app loads only plugins signed with the airport's key. Server: the same
bundle, registered by the administrator, so server-side runs include it.
