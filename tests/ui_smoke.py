#!/usr/bin/env python3
"""Browser smoke test: loads the page in headless Chrome and drives the main features.
Run:  python3 tests/ui_smoke.py [path/to/three.module.js]
Needs: pip install playwright (and a Chrome/Chromium), three.module.js 0.170.0 locally (npm i three@0.170.0).
Exit code 0 = all checks passed."""
import asyncio, json, os, sys, threading, http.server, functools, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
THREE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'node_modules/three/build/three.module.js')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('  ok   ' if ok else '  FAIL ') + name + (f'  ({detail})' if detail and not ok else ''))

def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

async def main():
    from playwright.async_api import async_playwright
    srv = serve(); url = f'http://127.0.0.1:{srv.server_address[1]}/index.html'
    tmp = tempfile.mkdtemp()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME if os.path.exists(CHROME) else None, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1500, 'height': 900})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        async def route(r):
            u = r.request.url
            if 'three.module.js' in u: await r.fulfill(path=THREE, content_type='application/javascript')
            elif '/three@' in u and '/examples/jsm/' in u:
                rel = u.split('/examples/jsm/')[1]; await r.fulfill(path=os.path.join(os.path.dirname(os.path.dirname(THREE)), 'examples/jsm', rel), content_type='application/javascript')
            elif 'fonts.g' in u: await r.abort()
            else: await r.continue_()
        await pg.route('**/*', route)
        await pg.goto(url); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(2500)
        E = pg.evaluate

        check('page loads without errors', not errors, '; '.join(errors[:3]))
        check('version shown', bool(await E("(document.getElementById('ver')||{}).textContent")))
        fixes = await E("[...document.querySelectorAll('#warnList .warn b.e')].length")
        check('sample layout has no spatial errors', fixes == 0, f'{fixes} errors')
        f0 = await E('__app.frames'); await pg.wait_for_timeout(500); f1 = await E('__app.frames')
        check('rendering loop runs', f1 > f0, f'{f0}->{f1}')

        t0 = await E('__app.sim.t'); await pg.click('#bPlay'); await pg.select_option('#speed', '300'); await pg.wait_for_timeout(1500); await pg.click('#bPlay')
        check('play advances the clock', await E('__app.sim.t') > t0 + 60)

        for v in ['orbit', 'walk', 'plan']:
            await E(f"__app.setView('{v}')"); await pg.wait_for_timeout(400)
        check('all three views switch without errors', not errors, '; '.join(errors[:3]))
        await E("__app.setQuality && __app.setQuality('real')"); await E("__app.setView('orbit')"); await pg.wait_for_timeout(600); await E("__app.setView('plan')")
        check('realistic graphics mode renders', not errors, '; '.join(errors[:3]))

        # move a queue by dragging it, then undo
        pos = await E("(()=>{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan,q=__app.scn.queues[1];return [r.left+r.width/2+(q.x-P.cx)*P.zoom, r.top+r.height/2+(q.z-P.cz)*P.zoom, q.x, q.z]})()")
        await pg.mouse.move(pos[0], pos[1]); await pg.mouse.down(); await pg.mouse.move(pos[0] + 30, pos[1] + 40, steps=4); await pg.mouse.up(); await pg.wait_for_timeout(600)
        moved = await E('[__app.scn.queues[1].x, __app.scn.queues[1].z]')
        check('dragging moves a queue', moved != [pos[2], pos[3]], str(moved))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
        check('undo restores it', await E('[__app.scn.queues[1].x, __app.scn.queues[1].z]') == [pos[2], pos[3]])

        # add a floor, a lift and a venue, then undo them
        n0 = await E('__app.scn.levels.length')
        await pg.click('#addLv'); await pg.wait_for_timeout(500)
        await pg.select_option('#vTpl', 'toilet'); await pg.click('button[data-add=venue]'); await pg.wait_for_timeout(500)
        check('floor and venue added', await E('__app.scn.levels.length') == n0 + 1 and await E("__app.scn.venues.slice(-1)[0].level") == await E("__app.scn.levels.slice(-1)[0].id"))
        await pg.keyboard.press('Control+z'); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
        check('undo removes them', await E('__app.scn.levels.length') == n0)

        # draw a freeform glass wall
        if await E("typeof __app.drawWall === 'function'"):
            w0 = await E('__app.scn.walls.length')
            await E("__app.drawWall([[110,50],[118,56],[126,52]], 'glass')"); await pg.wait_for_timeout(500)
            check('freeform wall drawn and blocks walking', await E('__app.scn.walls.length') == w0 + 1 and await E("__app.sim.G('L0').isBlocked(118,56)"))
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # underlay import: good and bad
        good = os.path.join(tmp, 'u.underlay.json'); bad = os.path.join(tmp, 'bad.json')
        json.dump({'schema': 'checkin-sim-underlay/1', 'units': 'm', 'layers': [{'name': 'W', 'role': 'wall', 'level': 'L0', 'polylines': [[[60, 40], [70, 40]]]}]}, open(good, 'w'))
        json.dump({'schema': 'checkin-sim-underlay/1', 'units': 'mm', 'layers': []}, open(bad, 'w'))
        await pg.click('#bUnd'); await pg.set_input_files('#fileIn', bad); await pg.wait_for_timeout(500)
        check('bad underlay is refused with a reason', 'units' in await E("document.getElementById('toast').textContent"))
        await pg.click('#bUnd'); await pg.set_input_files('#fileIn', good); await pg.wait_for_timeout(800)
        check('good underlay imports', await E('__app.scn.underlay && __app.scn.underlay.layers.length') == 1)
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # schedule CSV with departures and arrivals
        csv = os.path.join(tmp, 's.csv'); open(csv, 'w').write('type;flight;airline;time;pax;gate;schengen;from_to\nD;XA1;A;06:05;170;A2;Y;FRA\nD;XD2;D;06:40;150;B1;N;LHR\nA;XA3;A;05:30;160;;Y;FRA\n')
        await E("__app.showTab('flights')"); await pg.click('#impF'); await pg.set_input_files('#fileIn', csv); await pg.wait_for_timeout(1000)
        check('CSV import: departures, arrivals, gates', await E("__app.scn.flights.length") == 2 and await E("__app.scn.arrivals.length") == 1 and await E("__app.scn.flights[1].schengen") is False and await E("__app.scn.flights[0].gate") == 'G2')
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)

        # scenario export and re-import round trip
        await pg.click('#bFile'); await pg.click('button[data-act=saveScn]'); await pg.wait_for_timeout(600)
        txt = await E("document.getElementById('mText').value"); await pg.click('#mClose')
        scn_file = os.path.join(tmp, 'scn.json'); open(scn_file, 'w').write(txt)
        before = await E('JSON.stringify(__app.scn)')
        await pg.click('#bFile'); await pg.click('button[data-act=openScn]'); await pg.set_input_files('#fileIn', scn_file); await pg.wait_for_timeout(1000)
        check('scenario saves and loads back unchanged', await E('JSON.stringify(__app.scn)') == before)

        # results after an hour
        await E('__app.sim.runUntil(__app.sim.t0 + 3600)'); await E("__app.showTab('results')"); await pg.wait_for_timeout(800)
        check('results panel fills in', await E("document.querySelectorAll('#resBody .kpi').length") >= 6)

        check('no errors at the end', not errors, '; '.join(errors[:3]))
        await b.close()
    srv.shutdown()
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} UI checks passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
