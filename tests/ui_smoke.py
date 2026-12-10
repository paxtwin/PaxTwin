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
        await E("__app.setQuality('cinematic')"); await E("__app.setView('walk')"); f0 = await E('__app.frames'); await pg.wait_for_timeout(1500)
        check('cinematic mode renders (ambient occlusion pass)', await E('!!__app.composer') and await E('__app.frames') > f0 and not errors, '; '.join(errors[:2]))
        await E("__app.setQuality('real')"); await E("__app.setView('plan')")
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

        # draw a queue by hand, then make a prebuilt one editable
        qn = await E('__app.scn.queues.length')
        qid = await E("__app.drawQueue([[150,40],[160,40],[160,41.2],[150,41.2],[150,42.4],[162,42.4]])"); await pg.wait_for_timeout(600)
        q = await E(f"__app.scn.queues.find(q=>q.id==='{qid}')")
        check('queue drawn by hand', await E('__app.scn.queues.length') == qn + 1 and q and len(q['path']) == 6 and await E(f"__app.ana.caps['{qid}'].pax") > 20 and await E("__app.sim.G('L0').isBlocked(155,41.2)"), str(q and q.get('path')))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)
        await E("__app.select('queue', __app.scn.queues[0].id)"); await pg.wait_for_timeout(300)
        cap0 = await E("__app.ana.caps[__app.scn.queues[0].id].pax")
        await pg.click('button[data-act=shape]'); await pg.wait_for_timeout(600)
        cap1 = await E("__app.ana.caps[__app.scn.queues[0].id].pax")
        check('prebuilt queue becomes freely editable', await E("Array.isArray(__app.scn.queues[0].path)") and abs(cap1 - cap0) <= cap0 * 0.15 and await E("!!document.querySelector('button[data-act=unshape]')"), f'{cap0} -> {cap1}')
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # flight settings: override one flight, leave the others on airline values
        await E("__app.showTab('flights')"); await pg.wait_for_timeout(300)
        f0 = await E('__app.scn.flights[0].id')
        await pg.click(f'button[data-ovf="{f0}"]'); await pg.wait_for_timeout(300)
        await pg.select_option('select[data-ov="0.boardModel"]', 'free'); await pg.wait_for_timeout(600)
        await pg.fill('input[data-ov="0.ciOpen"]', '180'); await pg.press('input[data-ov="0.ciOpen"]', 'Tab'); await pg.wait_for_timeout(600)
        check('flight overrides airline settings', await E(f"__app.sim.ft['{f0}'].model") == 'free' and await E("__app.scn.flights[0].over.ciOpen") == 180 and await E("__app.scn.flights[1].over.boardModel") is None)
        await E("(()=>{const i=document.querySelector('input[data-k=\"flights.0.pax\"]'); i.value=''; i.dispatchEvent(new Event('change',{bubbles:true}));})()"); await pg.wait_for_timeout(600)
        check('blank pax uses seats x load factor', await E("__app.scn.flights[0].pax") == '' and await E("__app.sim.flightStats[__app.scn.flights[0].id].pax") == round(180 * await E("__app.scn.airlines.find(a=>a.code===__app.scn.flights[0].airline).loadFactor")))
        for _ in range(3): await pg.keyboard.press('Control+z')
        await pg.wait_for_timeout(500)

        # colour by flight
        await E('__app.sim.runUntil(__app.sim.t0 + 5400)'); await pg.select_option('#colorBy', 'flight'); await pg.wait_for_timeout(1200)
        cols = await E("Object.values(__app.flightCol)")
        check('colour by flight: legend lists flights now in the terminal', await E("document.querySelectorAll('#legend span').length") >= 3 and len(set(cols)) >= 4)
        await pg.select_option('#colorBy', 'oneflight'); await pg.wait_for_timeout(300)
        check('one-flight highlight offers a flight picker', await E("!document.getElementById('fSel').hidden && document.getElementById('fSel').options.length") == await E('__app.scn.flights.length + __app.scn.arrivals.length'))
        await pg.select_option('#colorBy', 'area'); await E("__app.showTab('layout')")

        # follow a passenger in plan, then ride along in walk mode
        await E("__app.setView('plan')"); await pg.keyboard.press('f'); await pg.wait_for_timeout(1500)
        fid = await E('__app.follow && __app.follow.id')
        pos = await E(f"(()=>{{const p=__app.findParty({fid or 0});return p?[p.x,p.z,__app.plan.cx,__app.plan.cz]:null}})()")
        card = await E("document.getElementById('follow').classList.contains('on') && document.querySelectorAll('#follow li').length")
        check('follow: plan camera centres on the passenger, card shows their steps', bool(fid) and pos and abs(pos[0]-pos[2]) < 3 and abs(pos[1]-pos[3]) < 3 and card and card >= 3, str(pos) + ' ' + str(card))
        await pg.click('#follow button[data-fl=walk]'); await E('__app.togglePlay()'); await pg.wait_for_timeout(2500); await E('__app.togglePlay()')
        d = await E(f"(()=>{{const p=__app.findParty({fid or 0});return p?Math.hypot(p.x-__app.walk.x,p.z-__app.walk.z):99}})()")
        check('follow: walk view rides behind the passenger', d < 10, f'{d:.1f} m')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        check('Esc stops following', await E('__app.follow') is None and not await E("document.getElementById('follow').classList.contains('on')"))
        await E("__app.setView('plan')")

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
        await E("__app.showTab('flights')"); await pg.click('#impF'); await pg.set_input_files('#fileIn', csv); await pg.wait_for_timeout(800)
        await pg.click('#mapOk'); await pg.wait_for_timeout(800)
        check('CSV import: departures, arrivals, gates', await E("__app.scn.flights.length") == 2 and await E("__app.scn.arrivals.length") == 1 and await E("__app.scn.flights[1].schengen") is False and await E("__app.scn.flights[0].gate") == 'G2')
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)

        # an AODB-style export: other column names, two days, ICAO airports, no pax for some rows
        aodb = os.path.join(tmp, 'aodb.csv'); open(aodb, 'w').write('Flight No,ADI,Sched Date,SOBT,A/C Type,Pax Booked,Dest\nJU 410,D,10.12.2026,06:20,A319,,EDDF\nLH 1453,D,10.12.2026,07:05,320,151,EDDM\nBA 721,D,10.12.2026,08:15,A20N,170,EGLL\nJU 411,A,10.12.2026,09:40,A319,120,EDDF\nJU 410,D,11.12.2026,06:20,A319,99,EDDF\n')
        await pg.click('#impF'); await pg.set_input_files('#fileIn', aodb); await pg.wait_for_timeout(800)
        note = await E("document.getElementById('mapCount').textContent")
        await pg.click('#mapOk'); await pg.wait_for_timeout(800)
        fl = await E('__app.scn.flights')
        check('AODB export: columns mapped, one day, airline from flight no., Schengen from ICAO', len(fl) == 3 and fl[0]['airline'] == 'JU' and fl[0]['pax'] == '' and fl[0].get('acType') == 'A319' and fl[2]['schengen'] is False and fl[1]['schengen'] is True and await E('__app.scn.arrivals.length') == 1 and 'other days' in note, note + ' ' + json.dumps(fl)[:300])
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)

        # scenario export and re-import round trip
        await pg.click('#bFile'); await pg.click('button[data-act=saveScn]'); await pg.wait_for_timeout(600)
        txt = await E("document.getElementById('mText').value"); await pg.click('#mClose')
        scn_file = os.path.join(tmp, 'scn.json'); open(scn_file, 'w').write(txt)
        before = await E('JSON.stringify(__app.scn)')
        await pg.click('#bFile'); await pg.click('button[data-act=openScn]'); await pg.set_input_files('#fileIn', scn_file); await pg.wait_for_timeout(1000)
        check('scenario saves and loads back unchanged', await E('JSON.stringify(__app.scn)') == before)

        # link a queue to another counter by dragging from its exit node
        await E("__app.setView('plan'); __app.setLv('L0'); __app.fitPlan()"); await pg.wait_for_timeout(400)
        pos = await E("(()=>{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan,g=__app.geo['Q2'],c=__app.scn.counters.find(c=>c.id==='C8');P.zoom=14;P.cx=(g.exit[0]+c.x)/2;P.cz=(g.exit[1]+c.z)/2;__app.updatePlanCam();const sx=(x,z)=>[r.left+r.width/2+(x-P.cx)*P.zoom,r.top+r.height/2+(z-P.cz)*P.zoom];return sx(g.exit[0],g.exit[1]).concat(sx(c.x,c.z))})()")
        await pg.wait_for_timeout(300)
        await pg.mouse.move(pos[0], pos[1]); await pg.mouse.down(); await pg.mouse.move((pos[0]+pos[2])/2, (pos[1]+pos[3])/2, steps=3); await pg.mouse.move(pos[2], pos[3], steps=3); await pg.mouse.up(); await pg.wait_for_timeout(600)
        check('drag from a queue node links it to a counter', 'C8' in await E("__app.scn.queues.find(q=>q.id==='Q2').targets"), str(await E("__app.scn.queues.find(q=>q.id==='Q2').targets")))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # arrivals: carousel card, live heat map during the morning arrivals wave
        await E("__app.select('station','B1')"); await pg.wait_for_timeout(300)
        check('baggage belt card', 'Bags onto the belt per minute' in await E("document.getElementById('selCard').textContent"))
        await E("__app.setSel(null); __app.sim.runUntil(__app.sim.t0 + 2.2*3600)"); await pg.select_option('#heat', 'now'); await pg.wait_for_timeout(800)
        cells = await E('__app.liveHeatCells()')
        await pg.select_option('#heat', 'flow'); await E('__app.togglePlay()'); await pg.wait_for_timeout(1500); await E('__app.togglePlay()'); await pg.wait_for_timeout(400)
        cells2 = await E('__app.liveHeatCells()')
        check('live heat map: density now and the walking trail', cells > 20 and cells2 > 20 and not await E("document.getElementById('heatLeg').hidden"), f'{cells} / {cells2} cells')
        await pg.select_option('#heat', 'off')
        await E("__app.showTab('results')"); await pg.wait_for_timeout(900)
        txt = await E("document.getElementById('resBody').textContent")
        check('results include arrivals, belts and door-to-exit times', 'Arriving passengers' in txt and 'Belt 1' in txt and await E('__app.sim.results().arrivals.passengers') > 100)

        txt = await E("document.getElementById('resBody').textContent")
        check('results show welcomers and passengers by kind', 'Welcomers' in txt and 'Passengers by kind' in txt and 'Keen shopper' in txt)

        # HTML report comparing a changed layout with a kept baseline
        await pg.click('#keepBase'); await pg.wait_for_timeout(200)
        await E("__app.scn.counters.find(c=>c.id==='C4').mode='closed'")
        await pg.click('#htmlRep')
        for _ in range(120):
            await pg.wait_for_timeout(1000)
            if await E('__app.lastReport.length') > 0: break
        rep = await E('__app.lastReport')
        check('HTML report with KPIs, charts, findings, plans and the baseline comparison', 'Key figures' in rep and '<svg' in rep and 'What to look at' in rep and 'data:image/jpeg' in rep and 'vs baseline' not in rep and 'compared with' in rep and '▲' in rep or '▼' in rep, f'{len(rep)} chars')
        open(os.path.join(tmp, 'report.html'), 'w').write(rep)
        await E("__app.scn.counters.find(c=>c.id==='C4').mode='manual'")

        # record a few seconds of the 3D view
        await E("__app.setView('orbit')"); await E('__app.toggleRecord()'); await E('__app.togglePlay()'); await pg.wait_for_timeout(2500); await E('__app.togglePlay()'); await E('__app.toggleRecord()'); await pg.wait_for_timeout(1500)
        check('video recording of the view', await E('__app.recorded && __app.recorded.size') > 2000, str(await E('__app.recorded && __app.recorded.size')))
        await E("__app.setView('plan')")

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
