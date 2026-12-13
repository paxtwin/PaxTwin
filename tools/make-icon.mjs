// Draws the app and installer icon (apps/desktop/icons/icon.png, 512 × 512) from the design system's mark
// (apps/web/assets/brand/paxtwin-mark.svg). Run again only when the mark changes:  node tools/make-icon.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const svg = readFileSync(new URL('../apps/web/assets/brand/paxtwin-mark.svg', import.meta.url), 'utf8').replace(/width="48" height="48"/, 'width="512" height="512"');
const b = await pw.chromium.launch(), p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg}`);
await p.screenshot({ path: new URL('../apps/desktop/icons/icon.png', import.meta.url).pathname, omitBackground: true, clip: { x: 0, y: 0, width: 512, height: 512 } });
await b.close();
