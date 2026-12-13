#!/usr/bin/env python3
"""Browser smoke test: loads the page in headless Chrome and drives the main features.
Run:  python3 tests/ui_smoke.py [path/to/three.module.js]
Needs: pip install playwright (and a Chrome/Chromium), three.module.js 0.170.0 locally (npm i three@0.170.0).
Exit code 0 = all checks passed."""
import asyncio, json, os, re, sys, threading, http.server, functools, tempfile

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ROOT = os.path.join(REPO, 'dist', 'web')  # built by: node tools/build.mjs web
THREE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO, 'node_modules/three/build/three.module.js')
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
        # the start screen (docs/specs/ux-modules.md, rule 4): logo, Open project, the sample, recent files, the disclaimer; no top bar
        check('start screen first, without the top bar', await E("!document.getElementById('start').hidden && getComputedStyle(document.getElementById('top')).display === 'none'"))
        st = await E("document.getElementById('start').innerText")
        check('start screen: logo, Open project, the sample project and the disclaimer, nothing else',
              'PaxTwin' in st and 'Open project' in st and 'Try the sample project' in st and 'Decision support only, not for safety-critical decisions.' in st
              and await E("document.querySelectorAll('#start button, #start a').length") == 2, st[:200])
        check('no Getting started card any more', await E("!document.getElementById('guide') && !document.getElementById('bGuide')"))
        await pg.click('#stSample'); await pg.wait_for_timeout(600)
        rec = await E("__app.recentList()")
        check('Try the sample project opens it in Design and lists it as a recent file',
              await E("document.getElementById('start').hidden && __app.mode") == 'design' and len(rec) == 1 and rec[0]['mode'] == 'design', str(rec))
        order = await E("[...document.getElementById('top').children].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id || e.className)")
        check('top bar order: logo, workspace switch, clock, time bar, what is shown, ..., main action last',
              order[0] == 'bHome' and order.index('seg mode') < order.index('clock') < order.index('scrub') < order.index('ctx') and order[-1] == 'bCheck', str(order))
        check('one ink button in Design: Check layout', await E("[...document.querySelectorAll('#top .btn.pri')].filter(b => b.offsetParent).map(b => b.textContent)") == ['Check layout'])
        check('what is shown, in plain words', 'departures' in await E("document.getElementById('ctx').textContent"))
        await pg.click('#bCheck'); await pg.wait_for_timeout(300)
        check('Check layout opens the layout check', await E("!document.getElementById('p-insp').hidden"))
        await E("document.body.classList.remove('right-on')")  # wide screen: the panel shows anyway; start the small-screen check below from shut
        await E("__app.setMode('sim')"); await pg.wait_for_timeout(300)
        check('one ink button in Simulate: Run the day, last', await E("[...document.querySelectorAll('#top .btn.pri')].filter(b => b.offsetParent).map(b => b.textContent)") == ['Run the day']
              and await E("[...document.getElementById('top').children].filter(e => getComputedStyle(e).display !== 'none').pop().id") == 'bRunDay')
        await pg.click('#bHome'); await pg.wait_for_timeout(1200)
        rtext = await E("document.getElementById('startRecent').innerText")
        check('the logo goes back to the start screen; the recent file says where it was left', await E("!document.getElementById('start').hidden") and 'Simulate' in rtext and 'today' in rtext, rtext[:120])
        await E("__app.setMode('design')"); await pg.click('#startRecent button[data-r]'); await pg.wait_for_timeout(800)
        check('a recent file reopens in the workspace it was left in', await E("document.getElementById('start').hidden && __app.mode") == 'sim')
        await E("__app.setMode('design')"); await pg.wait_for_timeout(300)
        check('yellow only for the clock, the logo and the workspace switch',
              await E("[...document.querySelectorAll('body *')].filter(e => e.offsetParent && getComputedStyle(e).backgroundColor === 'rgb(255, 216, 74)').every(e => e.closest('#clock, .seg.mode, .logo'))"))
        # the test terminal: three floors, every kind of unit, no layout errors
        await E("document.querySelector('#fileMenu [data-act=newTest]').click()"); await pg.wait_for_timeout(1500)
        tt = await E("(()=>{const s=__app.scn; const k=new Set([...s.stations.map(o=>o.kind), ...s.venues.map(o=>o.kind), ...s.connectors.map(o=>o.kind), ...s.objects.map(o=>o.type)]); return [s.levels.length, k.size, __app.ana.warnings.filter(w=>w.level==='error').length, s.templates.length, !!(s.modules&&s.modules.finance)]})()")
        check('File → New test project: three floors, every kind of unit and template, no layout errors', tt[0] == 3 and tt[1] >= 30 and tt[2] == 0 and tt[3] == 7 and tt[4], str(tt))
        await E("document.querySelector('#fileMenu [data-act=new]').click()"); await pg.wait_for_timeout(800)
        check('version shown', bool(await E("(document.getElementById('ver')||{}).textContent")))
        check('named PaxTwin: page title and top bar', await E("document.title") == 'PaxTwin' and await E("document.querySelector('#bHome .logo-mark') && document.querySelector('#bHome .sr').textContent == 'PaxTwin'"))
        await pg.click('#ver'); await pg.wait_for_timeout(300)
        about = await E("document.getElementById('hModal').classList.contains('on') ? document.getElementById('hModal').innerText : ''")
        check('About box names the product, the release and the build', 'About PaxTwin' in about and 'Build' in about and await E("__app.version") in about, about[:120])
        check('About box shows the logo', await E("!!document.querySelector('#hModal.on .aboutlogo svg')"))
        check('no font or file loaded from Google', await E("![...document.querySelectorAll('link[href]')].some(l=>/googleapis|gstatic/.test(l.href)) && performance.getEntriesByType('resource').every(r=>!/googleapis|gstatic/.test(r.name))"))
        check('clock shows hours and minutes only', bool(re.fullmatch(r'\d{2}:\d{2}', (await E("document.getElementById('clock').textContent")).strip())), await E("document.getElementById('clock').textContent"))
        await E("document.getElementById('hModal').classList.remove('on')")
        # small screens: the right-hand panel lies over the plan only when asked for, and Esc closes it
        await pg.set_viewport_size({'width': 1100, 'height': 780}); await pg.wait_for_timeout(400)
        await E("__app.setMode('sim')"); await E("__app.setMode('design')"); await pg.wait_for_timeout(300)
        closed0 = not await E("document.body.classList.contains('right-on')")
        await E("__app.select('counter', __app.scn.counters[0].id)"); await pg.wait_for_timeout(200)
        opened = await E("document.body.classList.contains('right-on')")
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        check('small screen: the right panel stays shut on switching workspace, opens for a selection, Esc closes it', closed0 and opened and not await E("document.body.classList.contains('right-on')"))
        await E("__app.setSel(null)"); await pg.set_viewport_size({'width': 1500, 'height': 900}); await pg.wait_for_timeout(400); await E("__app.fitPlan()")
        fixes = await E("[...document.querySelectorAll('#warnList .warn b.e')].length")
        check('sample layout has no spatial errors', fixes == 0, f'{fixes} errors')
        f0 = await E('__app.frames'); await pg.wait_for_timeout(500); f1 = await E('__app.frames')
        check('rendering loop runs', f1 > f0, f'{f0}->{f1}')

        check('opens in the Design workspace: palette, inspector, tools; no play controls', await E("__app.mode") == 'design' and await E("document.querySelectorAll('#p-add .tile').length") > 30 and await E("document.getElementById('bPlay').offsetParent === null") and await E("getComputedStyle(document.getElementById('tools')).display") != 'none')
        await E("__app.setMode('sim')"); await pg.wait_for_timeout(600)
        check('Simulate workspace: schedule, passengers, operations, results tabs; tools hidden', await E("[...document.querySelectorAll('.tabs button[data-tab]')].filter(b=>!b.hidden).map(b=>b.dataset.tab).join()") == 'flights,pax,ops,results,opt,unit' and await E("getComputedStyle(document.getElementById('tools')).display") == 'none')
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

        # people as individuals: personal space from strangers, closer within their own group
        # a busy doorway can briefly hold 10-14% of walkers close together, so average five moments between 2.5 and 3.5 hours
        sp = await E("""(()=>{const S=__app.sim;let N=0,C=0;for(const m of [150,165,180,195,210]){S.runUntil(S.t0+m*60,1e9);const pts=[];for(const p of S.active){if(p.state==='gone'||p.state==='ride')continue;S.drawItems(p,(t,x,z)=>{if(t===0)pts.push([x,z,p,p.state==='queue'||p.state==='overflow'||p.seated||p.state==='inside'||p.state==='claim',p.lv])})}
          for(const a of pts){if(a[3])continue;let b=9;for(const o of pts)if(o[2]!==a[2]&&o[4]===a[4]){const d=Math.hypot(a[0]-o[0],a[1]-o[1]);if(d<b)b=d}N++;if(b<0.45)C++}}return [N,C]})()""")
        check('walking and standing strangers keep apart (under 0.45 m: less than 10% of people over five moments)', sp[0] > 1000 and sp[1] / sp[0] < 0.10, f'{sp[1]}/{sp[0]}')
        await E("__app.setMode('design')"); await pg.wait_for_timeout(600)

        # move a queue by dragging it, then undo
        pos = await E("(()=>{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan,q=__app.scn.queues[1];return [r.left+r.width/2+(q.x-P.cx)*P.zoom, r.top+r.height/2+(q.z-P.cz)*P.zoom, q.x, q.z]})()")
        await pg.mouse.move(pos[0], pos[1]); await pg.mouse.down(); await pg.mouse.move(pos[0] + 30, pos[1] + 40, steps=4); await pg.mouse.up(); await pg.wait_for_timeout(600)
        moved = await E('[__app.scn.queues[1].x, __app.scn.queues[1].z]')
        check('dragging moves a queue', moved != [pos[2], pos[3]], str(moved))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
        check('undo restores it', await E('[__app.scn.queues[1].x, __app.scn.queues[1].z]') == [pos[2], pos[3]])

        # add a floor, a lift and a venue, then undo them
        n0 = await E('__app.scn.levels.length')
        await E("__app.showTab('building')"); await pg.click('#addLv'); await pg.wait_for_timeout(500)
        await E("__app.showTab('add')"); t = pg.locator('.tile', has_text='Toilets'); await t.scroll_into_view_if_needed(); await t.click(); await pg.wait_for_timeout(500)
        check('floor and venue added', await E('__app.scn.levels.length') == n0 + 1 and await E("__app.scn.venues.slice(-1)[0].level") == await E("__app.scn.levels.slice(-1)[0].id"))
        await pg.keyboard.press('Control+z'); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
        check('undo removes them', await E('__app.scn.levels.length') == n0)
        await pg.keyboard.press('Control+Shift+z'); await pg.wait_for_timeout(500)
        check('redo puts the floor back', await E('__app.scn.levels.length') == n0 + 1)
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)
        await E("__app.setLv('L0'); __app.fitPlan()"); await pg.wait_for_timeout(300)

        # drag a tile from the palette onto the plan
        S2 = "(x,z)=>{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan;return [r.left+r.width/2+(x-P.cx)*P.zoom, r.top+r.height/2+(z-P.cz)*P.zoom]}"
        # zoom: the buttons and + / - keys zoom about the centre, the wheel about the pointer, and there are limits both ways
        z0 = (await E('__app.planPos'))[2]; c0 = (await E('__app.planPos'))[:2]
        await pg.click('[data-tool=zoomin]'); await pg.wait_for_timeout(150); z1 = (await E('__app.planPos'))[2]
        await pg.mouse.move(5, 5); await pg.keyboard.press('-'); await pg.wait_for_timeout(150); z2 = (await E('__app.planPos'))[2]
        await pg.keyboard.press('+'); await pg.keyboard.press('+'); await pg.wait_for_timeout(150); z3 = (await E('__app.planPos'))[2]
        c3 = (await E('__app.planPos'))[:2]
        check('zoom buttons and + / - keys zoom in and out about the centre', abs(z1 / z0 - 1.4) < 0.02 and abs(z2 - z0) < 0.01 and abs(z3 / z0 - 1.96) < 0.03 and abs(c3[0] - c0[0]) < 0.01 and abs(c3[1] - c0[1]) < 0.01, f'{z0:.2f} {z1:.2f} {z2:.2f} {z3:.2f}')
        pt = await E("(()=>{const r=document.getElementById('cv').getBoundingClientRect();return [r.left+r.width/2+80, r.top+r.height/2+40]})()")
        wp = await E(f"(()=>{{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan;return [P.cx+({pt[0]}-r.left-r.width/2)/P.zoom, P.cz+({pt[1]}-r.top-r.height/2)/P.zoom]}})()")
        await pg.mouse.move(pt[0], pt[1])
        for _ in range(3): await pg.mouse.wheel(0, -100); await pg.wait_for_timeout(60)
        await pg.wait_for_timeout(150); back = await E(f"(()=>{{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan;return [P.cx+({pt[0]}-r.left-r.width/2)/P.zoom, P.cz+({pt[1]}-r.top-r.height/2)/P.zoom, P.zoom]}})()")
        check('the wheel zooms in about the pointer', back[2] > z3 * 1.3 and abs(back[0] - wp[0]) < 0.1 and abs(back[1] - wp[1]) < 0.1, f'{back} vs {wp}')
        for _ in range(60): await pg.mouse.wheel(0, 240)
        await pg.wait_for_timeout(300); zmin = (await E('__app.planPos'))[2]
        for _ in range(80): await pg.mouse.wheel(0, -240)
        await pg.wait_for_timeout(300); zmax = (await E('__app.planPos'))[2]
        check('zoom stops at sensible limits (whole airport small, about one desk large)', 0.4 < zmin < z0 and zmin >= min(2, z0 * 0.5) - 0.01 and 100 <= zmax <= 120, f'{zmin:.2f} .. {zmax:.1f}')
        await E("__app.fitPlan()"); await pg.wait_for_timeout(200)

        v0 = await E('__app.scn.venues.length'); t = pg.locator('.tile', has_text='Restaurant'); await t.scroll_into_view_if_needed(); bb = await t.bounding_box()
        to = await E(f"({S2})(60, 30)")
        await pg.mouse.move(bb['x'] + 20, bb['y'] + 10); await pg.mouse.down(); await pg.mouse.move(bb['x'] + 90, bb['y'] + 40, steps=4); await pg.mouse.move(to[0], to[1], steps=8); await pg.mouse.up(); await pg.wait_for_timeout(600)
        v = await E('__app.scn.venues.slice(-1)[0]')
        check('drag a café from the palette onto the plan', await E('__app.scn.venues.length') == v0 + 1 and v['kind'] == 'food' and abs(v['x'] - 60) < 0.6 and abs(v['z'] - 30) < 0.6, f"{v['x']},{v['z']}")
        check('inspector shows building fields, hides operations in Design', await E("getComputedStyle(document.querySelector('#selCard input[data-p=w]').closest('.fld')).display") != 'none' and await E("getComputedStyle(document.querySelector('#selCard input[data-p=spend]').closest('.fld')).display") == 'none')
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # box-select the check-in row and align it
        a = await E(f"({S2})(128, -0.5)"); c = await E(f"({S2})(172, 6)")
        await pg.mouse.move(a[0], a[1]); await pg.mouse.down(); await pg.mouse.move(c[0], c[1], steps=6); await pg.mouse.up(); await pg.wait_for_timeout(400)
        n = await E("__app.selList.filter(s=>s.type==='counter').length")
        await E("__app.scn.counters[3].z = 2.1"); await pg.click('[data-al=top]'); await pg.wait_for_timeout(500)
        check('box select picks up the counters; align top lines them up', n == 14 and await E("new Set(__app.scn.counters.map(c=>c.z)).size") == 1, f'{n} counters')
        await pg.keyboard.press('Control+z'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)

        # measure tool
        await pg.keyboard.press('m'); a = await E(f"({S2})(100, 10)"); c = await E(f"({S2})(112, 10)")
        await pg.keyboard.down('Alt')  # Alt: free point, no snapping to nearby corners
        await pg.mouse.move(a[0], a[1]); await pg.mouse.down(); await pg.mouse.move(c[0], c[1], steps=4); await pg.mouse.up()
        await pg.keyboard.up('Alt')
        check('measure tool reads the distance', abs(await E("Math.hypot(__app.measure.b[0]-__app.measure.a[0],__app.measure.b[1]-__app.measure.a[1])") - 12) < 0.15)
        await pg.keyboard.press('Escape'); await pg.keyboard.press('v')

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
        # its card: equipment to order, and a side of a stretch left open (along kiosks or a wall) drops those belts
        await E(f"__app.select('queue', '{qid}')"); await pg.wait_for_timeout(300)
        b0 = await E(f"__app.geo['{qid}'].belts.length"); card = await E("document.getElementById('p-insp').innerText")
        await pg.click('details.qopen summary'); await pg.uncheck('input[data-qopen=L1]'); await pg.wait_for_timeout(400)
        b1 = await E(f"__app.geo['{qid}'].belts.length")
        check('queue card lists the posts and belts, and a stretch side can be left open', 'Equipment:' in card and 'posts' in card and await E(f"JSON.stringify(__app.scn.queues.find(q=>q.id==='{qid}').open)") == '["L1"]' and b1 < b0, f'belts {b0} -> {b1}')
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)
        # openings in a drawn queue's belt (a feeder lane along desks): double-click a belt to open it, again to close it;
        # a corner added on a stretch with an open side keeps both halves open; the card adds openings at its desks
        qn0 = await E('__app.scn.queues.length')
        qid = await E("__app.drawQueue([[150,40],[160,40],[160,41.2],[150,41.2],[150,42.4],[162,42.4]])"); await pg.wait_for_timeout(500)
        await E(f"__app.select('queue', '{qid}'); __app.lookAt(156, 41.5, 40)"); await pg.wait_for_timeout(300)
        await E(f"(()=>{{const q=__app.findObj('queue','{qid}'); q.open=['L1']; __app.commit('layout')}})()"); await pg.wait_for_timeout(300)
        QS = f"__app.scn.queues.find(q=>q.id==='{qid}')"
        sx, sy = await E(f"(({S2}))(155, 40)"); await pg.mouse.dblclick(sx, sy); await pg.wait_for_timeout(400)
        q = await E(QS)
        check('a corner added by double-click keeps the open side open on both halves', len(q['path']) == 7 and sorted(q.get('open') or []) == ['L1', 'L2'], f"{q.get('open')} {len(q['path'])} points")
        bl = f"__app.geo['{qid}'].belts.reduce((t,b)=>t+Math.hypot(b[2]-b[0],b[3]-b[1]),0)"
        L0 = await E(bl); sx, sy = await E(f"(({S2}))(156, 42.85)"); await pg.mouse.dblclick(sx, sy); await pg.wait_for_timeout(400)
        g1 = (await E(QS)).get('gaps'); L1 = await E(bl)
        card = await E("document.getElementById('p-insp').innerText")
        check('double-click on a belt opens it there, and the card lists the opening', g1 and len(g1) == 1 and abs(L0 - L1 - 1) < 0.3 and 'Openings in the belt (1)' in card, f'{g1} belt {L0:.1f} -> {L1:.1f} m')
        await pg.mouse.dblclick(sx, sy); await pg.wait_for_timeout(400)
        check('double-click on the opening closes it again', (await E(QS)).get('gaps') is None and abs(await E(bl) - L0) < 0.05)
        # desks beside the last stretch: the button puts an opening in front of each
        await E(f"(()=>{{const s=__app.scn, q=__app.findObj('queue','{qid}'); const b=s.counters.find(c=>c.mode==='sbd'); s.counters.push(Object.assign(JSON.parse(JSON.stringify(b)),{{id:'GX1',name:'GX1',x:153,z:45.6,rot:180}}),Object.assign(JSON.parse(JSON.stringify(b)),{{id:'GX2',name:'GX2',x:157,z:45.6,rot:180}})); q.kind='sbd'; q.targets=['GX1','GX2']; __app.commit('layout'); __app.select('queue','{qid}')}})()"); await pg.wait_for_timeout(500)
        await pg.click('details.qgaps summary'); await pg.click('[data-act=gapsAuto]'); await pg.wait_for_timeout(400)
        g2 = (await E(QS)).get('gaps') or []; geo = await E(f"__app.geo['{qid}'].gaps")
        check('“Openings at the desks it feeds” opens the belt in front of each desk', len(g2) == 2 and all(abs(a['x'] - b) < 0.3 for a, b in zip(sorted(geo, key=lambda o: o['x']), [153, 157])), f'{g2}')
        await pg.click('[data-gapdel="0"]'); await pg.wait_for_timeout(300)
        check('Close in the list removes one opening', len((await E(QS)).get('gaps') or []) == 1)
        await E(f"(()=>{{for(let i=0;i<30&&(__app.scn.queues.length>{qn0}||__app.scn.counters.some(c=>c.id==='GX1'));i++)__app.undo()}})()"); await pg.wait_for_timeout(500)
        check('undo takes it all back', await E('__app.scn.queues.length') == qn0 and not await E("__app.scn.counters.some(c=>c.id==='GX1')"))
        # drawing with the mouse: a corner a little off square snaps to 90°, and the length pill shows on the plan
        await E("__app.setSel(null); __app.lookAt(155, 50, 20)"); await E("__app.setTool('queue')"); await pg.wait_for_timeout(300)
        qn = await E('__app.scn.queues.length')
        for (x, z) in [(150, 50), (158, 50.35), (158.3, 54)]:
            sx, sy = await E(f"(({S2}))({x}, {z})"); await pg.mouse.move(sx, sy, steps=3); await pg.mouse.click(sx, sy); await pg.wait_for_timeout(150)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        mq = await E("__app.scn.queues[__app.scn.queues.length-1]")
        pth = mq and mq.get('path') or []
        check('drawing with the mouse snaps corners square', await E('__app.scn.queues.length') == qn + 1 and len(pth) == 3 and abs(pth[1][1] - pth[0][1]) < 1e-6 and abs(pth[2][0] - pth[1][0]) < 1e-6, str(pth))
        if await E('__app.scn.queues.length') == qn + 1: await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)
        # a double-click also ends a drawing (the last point is where it was double-clicked)
        await E("__app.setSel(null); __app.setTool('queue')"); await pg.wait_for_timeout(300)
        for (x, z) in [(150, 50), (156, 50)]:
            sx, sy = await E(f"(({S2}))({x}, {z})"); await pg.mouse.move(sx, sy, steps=3); await pg.mouse.click(sx, sy); await pg.wait_for_timeout(200)
        sx, sy = await E(f"(({S2}))(156, 53)"); await pg.mouse.move(sx, sy, steps=3); await pg.mouse.dblclick(sx, sy); await pg.wait_for_timeout(500)
        dq = await E("__app.scn.queues[__app.scn.queues.length-1]")
        check('a double-click ends a drawing', await E('__app.scn.queues.length') == qn + 1 and len(dq.get('path') or []) == 3, str(dq.get('path')))
        if await E('__app.scn.queues.length') == qn + 1: await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)
        await E("__app.setTool('select')")
        await E("__app.select('queue', __app.scn.queues[0].id)"); await pg.wait_for_timeout(300)
        cap0 = await E("__app.ana.caps[__app.scn.queues[0].id].pax")
        await pg.click('button[data-act=shape]'); await pg.wait_for_timeout(600)
        cap1 = await E("__app.ana.caps[__app.scn.queues[0].id].pax")
        check('prebuilt queue becomes freely editable', await E("Array.isArray(__app.scn.queues[0].path)") and abs(cap1 - cap0) <= cap0 * 0.15 and await E("!!document.querySelector('button[data-act=unshape]')"), f'{cap0} -> {cap1}')
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # Simulate: the layout is locked, operations are set in one table
        await E("__app.setMode('sim'); __app.setView('plan'); __app.fitPlan()"); await pg.wait_for_timeout(900)
        c0 = await E("[__app.scn.counters[0].x, __app.scn.counters[0].z]"); s0 = await E(f"(({S2}))({c0[0]}, {c0[1]})")
        await pg.mouse.move(s0[0], s0[1]); await pg.mouse.down(); await pg.mouse.move(s0[0] + 60, s0[1] + 40, steps=4); await pg.mouse.up(); await pg.wait_for_timeout(300)
        check('layout cannot be dragged while simulating', await E("[__app.scn.counters[0].x, __app.scn.counters[0].z]") == c0)
        await E("__app.showTab('ops')"); await pg.wait_for_timeout(300)
        await pg.select_option('select[data-o^="counter|C1|mode"]', 'closed'); await pg.wait_for_timeout(400)
        await pg.click('button[data-bulk^="kiosk|off"]'); await pg.wait_for_timeout(400)
        check('operations table: close a counter, switch off all kiosks', await E("__app.scn.counters[0].mode") == 'closed' and await E("__app.scn.kiosks.every(k=>k.active===false)") and await E("__app.sim.res['K1'].mode") == 'closed' and await E("__app.sim.res['C1'].mode") == 'closed')
        await pg.fill('input[data-o="kiosk|K1|hours|str"]', '05:00-09:00@1'); await pg.press('input[data-o="kiosk|K1|hours|str"]', 'Tab'); await pg.wait_for_timeout(400)
        await pg.fill('input[data-o="kiosk|K2|hours|str"]', 'sometimes'); await pg.press('input[data-o="kiosk|K2|hours|str"]', 'Tab'); await pg.wait_for_timeout(400)
        await pg.select_option('select[data-pk=breakdowns]', 'false'); await pg.wait_for_timeout(400)
        check('operations: own hours per unit, bad hours flagged, breakdowns switched off', await E("__app.scn.kiosks[0].hours") == '05:00-09:00@1' and await E("document.querySelector('input[data-o=\"kiosk|K2|hours|str\"]').classList.contains('bad')") and await E("__app.scn.params.breakdowns") is False)
        for _ in range(5): await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(250)
        await pg.wait_for_timeout(500)
        check('undo restores operations', await E("__app.scn.params.breakdowns") is True and await E("__app.scn.counters[0].mode") != 'closed' and await E("__app.scn.kiosks[0].hours") == 'auto')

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
        for _ in range(30):  # the camera glides to the passenger; on a slow machine (software 3D) that takes more frames
            pos = await E(f"(()=>{{const p=__app.findParty({fid or 0});return p?[p.x,p.z,__app.plan.cx,__app.plan.cz]:null}})()")
            if not pos or (abs(pos[0]-pos[2]) < 3 and abs(pos[1]-pos[3]) < 3): break
            await pg.wait_for_timeout(500)
        card = await E("document.getElementById('follow').classList.contains('on') && document.querySelectorAll('#follow li').length")
        check('follow: plan camera centres on the passenger, card shows their steps', bool(fid) and pos and abs(pos[0]-pos[2]) < 3 and abs(pos[1]-pos[3]) < 3 and card and card >= 3, str(pos) + ' ' + str(card))
        await pg.click('#follow button[data-fl=walk]'); await E('__app.togglePlay()'); await pg.wait_for_timeout(2500); await E('__app.togglePlay()')
        for _ in range(30):  # the walk camera glides in behind them; slower on a machine without a graphics card
            d = await E(f"(()=>{{const p=__app.findParty({fid or 0});return p?Math.hypot(p.x-__app.walk.x,p.z-__app.walk.z):99}})()")
            if d < 10: break
            await pg.wait_for_timeout(500)
        check('follow: walk view rides behind the passenger', d < 10, f'{d:.1f} m')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        check('Esc stops following', await E('__app.follow') is None and not await E("document.getElementById('follow').classList.contains('on')"))
        await E("__app.setView('plan')")

        # underlay import: good and bad
        good = os.path.join(tmp, 'u.underlay.json'); bad = os.path.join(tmp, 'bad.json')
        json.dump({'schema': 'checkin-sim-underlay/1', 'units': 'm', 'layers': [{'name': 'W', 'role': 'wall', 'level': 'L0', 'polylines': [[[60, 40], [70, 40]]]}]}, open(good, 'w'))
        json.dump({'schema': 'checkin-sim-underlay/1', 'units': 'mm', 'layers': []}, open(bad, 'w'))
        await pg.click('#bFile'); await pg.click('button[data-act=impUnd]'); await pg.set_input_files('#fileIn', bad)
        for _ in range(20):
            await pg.wait_for_timeout(500)
            if 'units' in (await E("document.getElementById('toast').textContent") or ''): break
        check('bad underlay is refused with a reason', 'units' in await E("document.getElementById('toast').textContent"), await E("document.getElementById('toast').textContent"))
        await pg.click('#bFile'); await pg.click('button[data-act=impUnd]'); await pg.set_input_files('#fileIn', good); await pg.wait_for_timeout(800)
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

        # link a queue to another counter by dragging from its exit node (Design)
        await E("__app.setMode('design'); __app.setView('plan'); __app.setLv('L0'); __app.fitPlan()"); await pg.wait_for_timeout(600)
        pos = await E("(()=>{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan,g=__app.geo['Q2'],c=__app.scn.counters.find(c=>c.id==='C8');P.zoom=14;P.cx=(g.exit[0]+c.x)/2;P.cz=(g.exit[1]+c.z)/2;__app.updatePlanCam();const sx=(x,z)=>[r.left+r.width/2+(x-P.cx)*P.zoom,r.top+r.height/2+(z-P.cz)*P.zoom];return sx(g.exit[0],g.exit[1]).concat(sx(c.x,c.z))})()")
        await pg.wait_for_timeout(300)
        await pg.mouse.move(pos[0], pos[1]); await pg.mouse.down(); await pg.mouse.move((pos[0]+pos[2])/2, (pos[1]+pos[3])/2, steps=3); await pg.mouse.move(pos[2], pos[3], steps=3); await pg.mouse.up(); await pg.wait_for_timeout(600)
        check('drag from a queue node links it to a counter', 'C8' in await E("__app.scn.queues.find(q=>q.id==='Q2').targets"), str(await E("__app.scn.queues.find(q=>q.id==='Q2').targets")))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)

        # technical drawing of the check-in queues
        await E("__app.setMode('design'); __app.setView('plan'); __app.setLv('L0'); __app.fitPlan()"); await pg.wait_for_timeout(500)
        await E("__app.select('queue','Q4')"); await E("__app.openDrawing()"); await pg.wait_for_timeout(600)
        prev = await E("document.querySelectorAll('#drPrev svg circle').length")
        await pg.select_option('#drScale', '100'); await pg.wait_for_timeout(400)
        note = await E("document.getElementById('drNote').textContent")
        html = await E("""(()=>{const D=__app.DRW,S=__app.S||window.CheckinSim,G=D.collect(__app.scn,S,'L0'),a=D.areaOf(G,[{type:'queue',id:'Q4'}],2),o={paper:'A3',scale:100,datum:[0,0],title:'T'};return [D.drawingHTML(G,a,o).length, D.drawingHTML(G,a,o).includes('Bill of materials'), D.drawingDXF(G,a,o).startsWith('0\\r\\nSECTION'), D.postsCSV(G,a,[0,0]).split('\\n').length]})()""")
        iso = await E("""(()=>{const D=__app.DRW,S=window.CheckinSim,G=D.collect(__app.scn,S,'L0'),a=D.areaOf(G,[{type:'queue',id:'Q4'}],2),o={paper:'A3',scale:100,datum:[0,0],title:'T',number:D.drawingId('XXX','L0')};const h=D.drawingHTML(G,a,o),x=D.drawingDXF(G,a,o);return [h.includes('osifont'), h.includes('Planning drawing from a simulation model. Not for construction. Check dimensions on site.'), h.includes('PTW-XXX-L0-001'), h.includes('Sheet 2 / '), x.includes('$INSUNITS'), x.includes('A-QUEU-BELT')]})()""")
        tn = await E("""(()=>{const D=__app.DRW,S=window.CheckinSim,sc=JSON.parse(JSON.stringify(__app.scn));sc.hall.north=30;const G=D.collect(sc,S,'L0'),a=D.areaOf(G,[{type:'queue',id:'Q4'}],2),o={paper:'A3',scale:100,datum:[0,0],title:'T'};const G0=D.collect(__app.scn,S,'L0');return [D.drawingSVG(G,a,o,D.layoutSheet(a,o)).svg.includes('True north 30°'), D.drawingDXF(G,a,o).includes('True north 30°'), !D.drawingSVG(G0,a,o,D.layoutSheet(a,o)).svg.includes('True north')]})()""")
        check('north set in Design shows as true north on the drawing and in the DXF, and not when unset', all(tn), str(tn))
        check('drawing to ISO: osifont, status line, drawing number, sheet n/m, DXF in metres with named layers', all(iso), str(iso))
        check('technical drawing: scaled plan with posts, 1:100, printable page with bill of materials, DXF and post coordinates', prev >= 20 and '1:100' in note and html[1] and html[2] and html[3] > 20, f'{prev} posts drawn, {note}, {html}')
        await pg.click('#drClose')

        # custom dimension drawn with the mouse, an exit path behind the desks; both printed on the drawing and in the CAD file
        await E("__app.setTool('dimension')"); await pg.wait_for_timeout(200)
        dp = await E("(()=>{const r=document.getElementById('cv').getBoundingClientRect(),P=__app.plan;P.zoom=10;P.cx=150;P.cz=5;__app.updatePlanCam();const sx=(x,z)=>[r.left+r.width/2+(x-P.cx)*P.zoom,r.top+r.height/2+(z-P.cz)*P.zoom];return sx(140,8).concat(sx(152,8))})()")
        await pg.wait_for_timeout(200)
        await pg.mouse.move(dp[0], dp[1]); await pg.mouse.down(); await pg.mouse.move((dp[0]+dp[2])/2, dp[1], steps=3); await pg.mouse.move(dp[2], dp[3], steps=3); await pg.mouse.up(); await pg.wait_for_timeout(400)
        nd = await E("__app.scn.dims.length"); dlen = await E("(()=>{const d=__app.scn.dims[__app.scn.dims.length-1];return d?Math.hypot(d.points[1][0]-d.points[0][0],d.points[1][1]-d.points[0][1]):0})()")
        check('dimension tool: drag between two points adds a dimension of that length', nd == 1 and abs(dlen - 12) < 0.6, f'{nd} {dlen}')
        await E("__app.setTool('select')")
        pid = await E("__app.drawPath([[172,4.2],[128,4.2],[118,10]])"); await pg.wait_for_timeout(300)
        pu = await E("(__app.scn.paths.find(p=>p.id===%r)||{}).units" % pid)
        check('exit path: drawn behind the desks, picks up the nearby desks, card lets you set where it leads', bool(pid) and pu and len(pu) >= 2 and await E("!!document.querySelector('#selCard select[data-p=next]')"), f'{pid} {pu}')
        await pg.fill('#selCard input[data-p=follow]', '60'); await pg.dispatch_event('#selCard input[data-p=follow]', 'change'); await pg.wait_for_timeout(200)
        check('exit path: share who follow it is set per path', abs((await E("__app.scn.paths.find(p=>p.id===%r).follow" % pid) or 0) - 0.6) < 1e-9)
        dd = await E("""(()=>{const D=__app.DRW,S=window.CheckinSim,G=D.collect(__app.scn,S,'L0'),a=D.areaOf(G,[{type:'queue',id:'Q1'}],12),o={paper:'A3',scale:200,datum:[0,0],title:'T'};const svg=D.drawingSVG(G,a,o,D.layoutSheet(a,o)).svg,dxf=D.drawingDXF(G,a,o);return [svg.includes('12.00')||svg.includes('12 000')||svg.includes('12000'), dxf.includes('A-ANNO-DIMS'), dxf.includes('A-CIRC-EXIT')]})()""")
        check('custom dimension and exit path printed on the drawing and in the DXF layers', all(dd), str(dd))

        # toilets: ladies' and gents' places on the card; colour by women and men
        wc = await E("(__app.scn.venues.find(v=>v.kind==='toilet')||{}).id")
        await E("__app.select('venue',%r)" % wc); await pg.wait_for_timeout(300)
        has = await E("!!document.querySelector('#selCard input[data-p=capF]') && !!document.querySelector('#selCard input[data-p=capM]')")
        await pg.fill('#selCard input[data-p=capF]', '7'); await pg.dispatch_event('#selCard input[data-p=capF]', 'change'); await pg.wait_for_timeout(300)
        cap = await E("(()=>{const v=__app.scn.venues.find(v=>v.id===%r);return [v.capF,v.capM,v.capacity]})()" % wc)
        check("toilet card: ladies' and gents' places, capacity follows", has and cap[0] == 7 and cap[2] == cap[0] + cap[1], str(cap))
        await pg.keyboard.press('Escape')
        await E("__app.setMode('simulate')"); await pg.wait_for_timeout(300)
        await pg.select_option('#colorBy', 'sex'); await pg.wait_for_timeout(300)
        lg = await E("document.getElementById('legend') ? document.getElementById('legend').textContent : ''")
        check('colour by women and men', 'Women' in lg and 'Men' in lg, lg[:80])
        await pg.select_option('#colorBy', 'area'); await E("__app.setMode('design')")

        # parameters back from the experts' spreadsheet
        xl = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'params-filled.xlsx')
        if os.path.exists(xl):
            await pg.click('#bFile'); await pg.click('button[data-act=impPar]'); await pg.set_input_files('#fileIn', xl); await pg.wait_for_timeout(1500)
            got = await E("[__app.scn.params.showMean, __app.scn.counters.find(c=>c.mode==='manual').tPax, __app.scn.params.targets.security, (__app.scn.airlines.find(a=>a.code==='C')||{}).ciDesks, (__app.scn.params.personas||{}).shopper && __app.scn.params.personas.shopper.shop]")
            check('expert spreadsheet imports: global, unit, target, airline and passenger-type values', got == [105, 80, 12, 3, 2.0], str(got))
            await E("document.getElementById('modal').classList.remove('on')"); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(600)
            check('undo removes the whole import', await E("__app.scn.params.showMean") == 120)

        # arrivals: carousel card, live heat map during the morning arrivals wave
        await E("__app.setMode('sim')"); await pg.wait_for_timeout(600)
        await E("__app.select('station','B1')"); await pg.wait_for_timeout(300)
        check('baggage belt card', 'Bags onto the belt per minute' in await E("document.getElementById('selCard').textContent"))
        await E("__app.setSel(null); __app.sim.runUntil(__app.sim.t0 + 3*3600)"); await pg.select_option('#heat', 'now'); await pg.wait_for_timeout(800)
        cells = await E('__app.liveHeatCells()')
        await pg.select_option('#heat', 'flow'); await E('__app.togglePlay()'); await pg.wait_for_timeout(1500); await E('__app.togglePlay()'); await pg.wait_for_timeout(400)
        cells2 = await E('__app.liveHeatCells()')
        check('live heat map: density now and the walking trail', cells > 20 and cells2 > 20 and not await E("document.getElementById('heatLeg').hidden"), f'{cells} / {cells2} cells')
        await pg.select_option('#heat', 'off')
        await E("__app.showTab('results')"); await pg.wait_for_timeout(900)
        txt = await E("document.getElementById('resBody').textContent")
        ap = await E('__app.sim.results().arrivals.passengers')
        check('results show desks and gates by flight, lanes on demand and breakdowns', all(x in txt for x in ['Desks and gates by flight', 'Lanes opened on demand', 'Equipment breakdowns']))
        check('results include arrivals, belts and door-to-exit times', 'Arriving passengers' in txt and 'Belt 1' in txt and ap > 100, f"{'Arriving passengers' in txt} {'Belt 1' in txt} {ap} {await E('__app.sim.t - __app.sim.t0')}")

        txt = await E("document.getElementById('resBody').textContent")
        check('results show welcomers and passengers by kind', 'Welcomers' in txt and 'Passengers by kind' in txt and 'Keen shopper' in txt)

        # HTML report comparing a changed layout with a kept baseline
        await pg.click('#keepBase'); await pg.wait_for_timeout(200)
        await E("__app.scn.counters.find(c=>c.id==='C4').mode='closed'")
        await pg.click('#htmlRep')
        for _ in range(300):
            await pg.wait_for_timeout(1000)
            if await E('__app.lastReport.length') > 0: break
        rep = await E('__app.lastReport')
        if not rep: print('    report toast:', await E("document.getElementById('toast').textContent"))
        check('HTML report with KPIs, charts, findings, plans and the baseline comparison', 'Key figures' in rep and '<svg' in rep and 'What to look at' in rep and 'data:image/jpeg' in rep and 'vs baseline' not in rep and 'compared with' in rep and '▲' in rep or '▼' in rep, f'{len(rep)} chars')
        check('report follows the template: provenance with SHA-256, method, exact disclaimer, A4 print, single run or median', all(k in rep for k in ['Provenance', 'SHA-256', 'Method and assumptions', 'Decision support only. Results come from a simulation model with stated assumptions and are not a guarantee of real-world performance.', 'size:A4']) and ('single run' in rep or 'median' in rep.lower()) and ' pax' not in rep, f'{len(rep)} chars')
        open(os.path.join(tmp, 'report.html'), 'w').write(rep)
        await E("__app.scn.counters.find(c=>c.id==='C4').mode='manual'")

        # record a few seconds of the 3D view
        await E("__app.setView('orbit')"); await E('__app.toggleRecord()'); await E('__app.togglePlay()'); await pg.wait_for_timeout(5000); await E('__app.togglePlay()'); await E('__app.toggleRecord()'); await pg.wait_for_timeout(1500)
        for _ in range(30):  # the file is finished after the recorder stops; slower on a machine without a graphics card
            if (await E('__app.recorded && __app.recorded.size') or 0) > 2000: break
            await pg.wait_for_timeout(500)
        check('video recording of the view', await E('__app.recorded && __app.recorded.size') > 2000, str(await E('__app.recorded && __app.recorded.size')))
        await E("__app.setView('plan')")

        # results after an hour
        await E('__app.sim.runUntil(__app.sim.t0 + 3600)'); await E("__app.showTab('results')"); await pg.wait_for_timeout(800)
        check('results panel fills in', await E("document.querySelectorAll('#resBody .kpi').length") >= 6)

        # modules: cost and income in the results, module list, module parameters
        txt = await E("document.getElementById('resBody').textContent")
        check('module results: cost and income section', 'Cost and income' in txt and 'Net for the day' in txt, txt[-200:])
        await E("__app.showModules()"); await pg.wait_for_timeout(200)
        mods = await E("document.getElementById('hBody').textContent")
        check('modules list: terminal, cost and income, planned sortation/airside/staff', all(x in mods for x in ['Terminal passenger flow', 'Cost and income', 'Baggage sortation', 'Apron, taxiways and runway', 'Staff planning', 'planned']), mods[:120])
        await E("document.getElementById('hModal').classList.remove('on')")
        await E("__app.showTab('pax')"); await pg.wait_for_timeout(300)
        await pg.fill('#p-pax input[data-mk="finance.rateCheckin"]', '40'); await pg.dispatch_event('#p-pax input[data-mk="finance.rateCheckin"]', 'change'); await pg.wait_for_timeout(200)
        check('module parameter edits are kept in the scenario', await E("(__app.scn.modules||{}).finance && __app.scn.modules.finance.rateCheckin") == 40)

        # unit templates: a service step with its own 3D model, placed from the palette with a queue
        await E("__app.setMode('design'); __app.setView('plan'); __app.setLv('L0'); __app.fitPlan()"); await pg.wait_for_timeout(300)
        await E("__app.showTemplates()"); await pg.wait_for_timeout(200)
        await pg.click('[data-newtpl=service]'); await pg.wait_for_timeout(300)
        tid = await E("(__app.scn.templates||[]).slice(-1)[0].id")
        await pg.fill('#hBody input[data-tk=name]', 'Bag wrapping'); await pg.dispatch_event('#hBody input[data-tk=name]', 'change'); await pg.wait_for_timeout(200)
        await pg.select_option('#hBody select[data-tk=after]', 'start'); await pg.dispatch_event('#hBody select[data-tk=after]', 'change')
        await pg.select_option('#hBody select[data-tk=who]', 'bags'); await pg.dispatch_event('#hBody select[data-tk=who]', 'change')
        await pg.fill('#hBody input[data-tk=share]', '20'); await pg.dispatch_event('#hBody input[data-tk=share]', 'change'); await pg.wait_for_timeout(200)
        T = await E("JSON.parse(JSON.stringify(__app.scn.templates.find(t=>t.id===%r)))" % tid)
        check('custom asset: a service step with name, place in the journey, who and share', T['name'] == 'Bag wrapping' and T['after'] == 'start' and T['who'] == 'bags' and abs(T['share'] - 0.2) < 1e-9, str({k: T[k] for k in ('name', 'after', 'who', 'share')}))
        glb = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'box-1x0.6x1.2.glb')
        await pg.click('#tplModel'); await pg.set_input_files('#fileIn', glb); await pg.wait_for_timeout(1500)
        T = await E("JSON.parse(JSON.stringify(__app.scn.templates.find(t=>t.id===%r)))" % tid)
        nas = await E("(__app.scn.assets||[]).length")
        check('3D model import: stored with the scenario, custom asset takes its size (1 × 0.6 × 1.2 m)', nas == 1 and abs(T['w'] - 1.0) < 0.01 and abs(T['d'] - 0.6) < 0.01 and abs(T['h'] - 1.2) < 0.01 and T['model'], f"{nas} {T['w']} {T['d']} {T['h']}")
        await E("document.getElementById('hModal').classList.remove('on')"); await E("__app.renderPalette()"); await pg.wait_for_timeout(200)
        tile = await pg.query_selector('.tile:has-text("Bag wrapping")')
        check('custom asset appears in the palette', tile is not None)
        if tile:
            await tile.click(); await pg.wait_for_timeout(600)
        placed = await E("(()=>{const s=__app.scn.stations.find(o=>o.kind==='tpl:'+%r);const q=s&&__app.scn.queues.find(q=>q.targets.includes(s.id));return [!!s, !!q, q&&q.kind]})()" % tid)
        check('placed from the palette with a linked queue in front', placed[0] and placed[1] and placed[2] == 'tpl:' + tid, str(placed))
        for _ in range(20):
            if await E("__app.modelState(%r)" % T['model']) == 'ok': break
            await pg.wait_for_timeout(250)
        check('the model is drawn in the scene', await E("__app.modelState(%r)" % T['model']) == 'ok')
        # a landside step belongs on the landside: move the unit and its queue to a free spot the layout check accepts
        moved = await E("""(()=>{const S=window.CheckinSim, scn=__app.scn, s=scn.stations.find(o=>o.kind==='tpl:'+%r), q=scn.queues.find(q=>q.targets.includes(s.id));
          const dx=q.x-s.x, dz=q.z-s.z, ok=()=>!S.analyze(scn).warnings.some(w=>w.level==='error'&&(w.ids||[]).some(i=>i===s.id||i===q.id));
          for (const e of scn.entrances) { const p=S.entrancePoint(e, scn, 0.5); for (const off of [8,12,16,20]) for (const sd of [-12,-6,0,6,12]) for (const sg of [-1,1]) {
            s.x=+(p[0]+sd).toFixed(1); s.z=+(p[1]+sg*off).toFixed(1); q.x=+(s.x+dx).toFixed(1); q.z=+(s.z+dz).toFixed(1); if (ok()) return [s.x,s.z]; } } return null; })()""" % tid)
        check('the unit is moved to a free landside spot without layout errors', moved is not None, str(moved))
        await E("__app.resetSim()")

        # whole day: the problem report opens by itself, with pictures; level of service, tables, repeat runs
        await E("__app.scn.params.detail='groups'; __app.resetSim()"); await E("__app.setMode('simulate')"); await E("__app.showTab('results')"); await pg.wait_for_timeout(500)
        await pg.click('#runDay')
        for _ in range(420):
            await pg.wait_for_timeout(1000)
            if await E("!!(__app.sim && __app.sim.finished())"): break
        await pg.wait_for_timeout(1500)
        modal = await E("document.getElementById('hModal').classList.contains('on') ? document.getElementById('hBody').innerHTML : ''")
        check('after a whole-day run the problem report opens, with pictures', 'What to try' in modal and '<svg' in modal, modal[:120])
        wrap = await E("(__app.sim.results().stages['tpl:'+%r]||{}).pax||0" % tid)
        check('passengers used the new service step', wrap > 10, str(wrap))
        await E("document.getElementById('hModal').classList.remove('on')")
        txt = await E("document.getElementById('resBody').textContent")
        check('results: IATA level of service, walking, facility requirement', all(x in txt for x in ['IATA level of service', 'Walking', 'facility requirement', 'Problems found']), '')
        await pg.click('#csvTabs'); await pg.wait_for_timeout(500)
        names = await E("(__app.lastCsvZip||[]).map(f=>f.name)")
        check('results tables as CSV (zipped)', all(n in names for n in ['level-of-service.csv', 'facility-requirement.csv', 'problems.csv', 'waits-by-process.csv']), str(names))
        await pg.click('#repRuns'); await pg.wait_for_timeout(200); await pg.fill('#repN', '2'); await pg.click('#repGo')
        for _ in range(240):
            await pg.wait_for_timeout(1000)
            if await E("!!__app.lastReps"): break
        reps = await E("__app.lastReps && [__app.lastReps.n, __app.lastReps.rows.length, document.getElementById('repOut').textContent.includes('95% range')]")
        check('repeat runs: mean and 95% range per figure', reps and reps[0] == 2 and reps[1] >= 4 and reps[2], str(reps))

        # flow map: white outlines on black with only the heat map, no people drawn; the run underneath is unchanged
        from PIL import Image
        import io
        async def dark_share():
            await pg.wait_for_timeout(600); box = await (await pg.query_selector('#cv')).bounding_box()
            png = await pg.screenshot(clip={'x': box['x'] + box['width'] * 0.25, 'y': box['y'] + box['height'] * 0.4, 'width': box['width'] * 0.5, 'height': box['height'] * 0.3})
            px = list(Image.open(io.BytesIO(png)).convert('L').getdata()); return sum(1 for v in px if v < 25) / len(px)
        await E("document.getElementById('hModal').classList.remove('on'); document.getElementById('modal').classList.remove('on'); __app.setView('plan'); __app.setLv('L0'); __app.fitPlan()"); before = await dark_share()
        await pg.click('#bFlowMap'); after = await dark_share()
        fm = await E("[__app.flowMap, document.getElementById('heat').value, !document.getElementById('bFmPng').hidden, __app.sim.active.length]")
        check('flow map: the plan turns black with the heat map, no people drawn; Save PNG offered', fm[0] and fm[1] != 'off' and fm[2] and after > 0.5 and before < 0.1, f"dark {before:.2f} -> {after:.2f} {fm}")
        img = await E("(()=>{const c=__app.flowMapImage('L0','occ',600); if(!c) return null; const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let blk=0,col=0,wht=0; for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2]; if(r<12&&g<12&&b<12) blk++; else if(r>240&&g>240&&b>240) wht++; else if(r>g+30) col++;} return [c.width, blk/(d.length/4), col, wht]})()")
        check('flow map picture: black background, white outlines and coloured footfall', img and img[0] == 600 and img[1] > 0.4 and img[2] > 200 and img[3] > 200, str(img))
        await E("__app.setView('orbit')"); await pg.wait_for_timeout(300)
        check('leaving the plan view switches the flow map off', not await E("__app.flowMap"))
        await E("__app.setView('plan')")
        await pg.click('#htmlRep')
        for _ in range(300):
            await pg.wait_for_timeout(1000)
            if 'Flow map' in (await E('__app.lastReport') or ''): break
        rep = await E('__app.lastReport') or ''
        check('HTML report has a flow map picture per floor', rep.count('alt="Flow map') >= 1 and 'data:image/jpeg' in rep, str(rep.count('alt="Flow map')))

        # gates without a boarding queue: passengers bunch up loosely in front of the scanners
        await E("__app.setFlowMap(false); __app.scn.queues = __app.scn.queues.filter(q => q.kind !== 'board'); __app.scn.params.detail = 'groups'; __app.resetSim()")
        lv = await E("CheckinSim.analyze(__app.scn).warnings.filter(w => /no boarding queue/.test(w.msg)).map(w => w.level)")
        check('a gate without a queue is a warning, not an error', len(lv) > 0 and all(x == 'warn' for x in lv), str(lv))
        fld = await E("(()=>{const i=document.querySelector('#p-pax [data-k=\"params.crowdOneLine\"]'); if(!i) return null; i.value='100'; i.dispatchEvent(new Event('change',{bubbles:true})); return [__app.scn.params.crowdOneLine, !!document.querySelector('#p-pax [data-k=\"params.crowdLineLen\"]')]})()")
        check('settings for gates without a queue (one-line share, line length) are offered and saved', fld and abs(fld[0] - 1) < 1e-9 and fld[1], str(fld))
        await E("__app.scn.params.crowdOneLine = 0.4; __app.resetSim(); __app.sim.runUntil(CheckinSim.hm('07:00'), 1e9)")
        cr = await E("(()=>{const sim=__app.sim; let b=0; for (const v of Object.values(sim.flightStats)) b+=v.boarded; return [b, sim.queues.filter(q=>q.o.loose && q.maxPax>0).length]})()")
        check('without gate queues everyone still boards, through loose lines and crowds', cr[0] > 300 and cr[1] >= 2, str(cr))

        # priority passengers: a fast-track security lane marked on its card, then a run
        await E("__app.setMode('design')")
        await E("(()=>{const s=__app.scn; s.queues=s.queues.filter(q=>!q.id.includes('~')); const q=s.queues.find(q=>q.kind==='security'); q.L=16; q.z=12; const lanes=s.stations.filter(o=>o.kind==='security'), ft=lanes[lanes.length-1]; q.targets=q.targets.filter(t=>t!==ft.id); s.queues.push({id:'QFT',name:'Fast track',kind:'security',level:ft.level,x:ft.x,z:ft.z,rot:ft.rot||0,w:1.0,path:[[0,ft.d/2+8.2],[0,ft.d/2+1.2]],targets:[ft.id],airlines:['*']}); window.__ft=ft.id; __app.commit && __app.commit('layout')})()")
        await E("__app.select('station', window.__ft)"); await pg.wait_for_timeout(300)
        who = await E("(()=>{const el=document.querySelector('#selCard select[data-p=\"priority\"]'); if(!el) return null; el.value='true'; el.dispatchEvent(new Event('change',{bubbles:true})); return true})()")
        await E("__app.select('queue','QFT')"); await pg.wait_for_timeout(300)
        who2 = await E("(()=>{const el=document.querySelector('#selCard select[data-p=\"priority\"]'); if(!el) return null; el.value='true'; el.dispatchEvent(new Event('change',{bubbles:true})); return [...el.options].map(o=>o.text).join('/')})()")
        pri = await E("[__app.scn.stations.find(o=>o.id===window.__ft).priority, __app.scn.queues.find(q=>q.id==='QFT').priority]")
        check('a unit and a queue can be set to priority only on their cards', who and who2 and pri == [True, True], f"{who} {who2} {pri}")
        await E("__app.scn.params.detail='groups'; __app.setMode('sim'); __app.resetSim(); __app.sim.runUntil(CheckinSim.hm('09:00'), 1e9); __app.showTab('results')"); await pg.wait_for_timeout(1500)
        pr = await E("(()=>{const R=__app.sim.results().priority; return [R.pax, R.stages.security.pri.mean, R.stages.security.other.mean, R.units.length]})()")
        txt = await E("document.getElementById('resBody').textContent")
        check('fast track: priority passengers wait far less at security, and Results shows the comparison', pr[0] > 0 and pr[1] < pr[2] / 3 and pr[3] == 2 and 'Priority passengers' in txt and 'Priority vs others' in txt, str(pr))
        await pg.select_option('#colorBy', 'priority'); await pg.wait_for_timeout(300)
        check('people can be coloured by priority', 'Priority passengers' in await E("document.getElementById('legend').innerText"))
        # click a passenger: a card with their details
        await pg.select_option('#colorBy', 'natural')
        # a party of 2 or more standing in a queue, in the plan
        await E("__app.scn.params.detail='people'; __app.resetSim(); __app.setMode('sim'); __app.setView('plan'); __app.setLv('L0')")
        await E("__app.sim.runUntil(CheckinSim.hm('05:05'), 1e9)")
        tgt = await E("(()=>{const sim=__app.sim; const p=sim.active.find(p=>p.state==='queue'&&p.size>=2&&p.lv==='L0'&&!p.moving); if(!p) return null; let at=null; sim.drawItems(p,(t,x,z,hx,hz,it)=>{ if(t===0&&(it.m||0)===1&&!at) at=[x,z]; }); return [p.id, at[0], at[1], p.size]})()")
        await E("__app.lookAt(%f, %f, 30)" % (tgt[1], tgt[2])); await pg.wait_for_timeout(500)
        before = await E("__app.planPos")
        sx, sy = await E("__app.screenOf(%f, 0, %f)" % (tgt[1], tgt[2]))
        await pg.mouse.click(sx, sy); await pg.wait_for_timeout(500)
        st = await E("__app.followState"); txt = await E("document.getElementById('follow').innerText")
        check('click a person in the plan: their card opens (the right person in the party)', st and st['id'] == tgt[0] and st['m'] == 1 and st['inspect'] and ('Person 2 of %d' % tgt[3]) in txt, f"{st} {txt[:160]!r}")
        check('the card says who they are, what they carry, how they walk, and what they are doing', any(w in txt for w in ['woman','man','girl','boy']) and 'km/h' in txt and 'passport' in txt and 'Queuing' in txt, txt[:300])
        await pg.wait_for_timeout(800); after = await E("__app.planPos")
        check('the camera stays put while the card is open', abs(before[0]-after[0]) < 0.01 and abs(before[1]-after[1]) < 0.01, f"{before} {after}")
        await pg.click('#follow button[data-fl=follow]'); await pg.wait_for_timeout(300)
        st2 = await E("__app.followState"); check('Follow them switches to following', st2 and not st2['inspect'] and st2['id'] == tgt[0], str(st2))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        check('Esc closes the card', await E("__app.followState") is None and not await E("document.getElementById('follow').classList.contains('on')"))
        # in 3D
        await E("__app.setView('orbit')"); await pg.wait_for_timeout(600)
        tgt3 = await E("(()=>{const sim=__app.sim; const ps=sim.active.filter(p=>p.state==='queue'&&p.lv==='L0'&&!p.moving); for (const p of ps) { let at=null; sim.drawItems(p,(t,x,z,hx,hz,it)=>{ if(t===0&&!at) at=[x,z,it.m||0]; }); const s=__app.screenOf(at[0], (p.elev||0)+1.0, at[1]); const r=document.getElementById('cv').getBoundingClientRect(); if (s[0]>r.left+40&&s[0]<r.right-40&&s[1]>r.top+40&&s[1]<r.bottom-40) return [p.id, at[2], s[0], s[1]]; } return null; })()")
        await pg.mouse.click(tgt3[2], tgt3[3]); await pg.wait_for_timeout(500)
        st3 = await E("__app.followState")
        check('click a person in 3D: their card opens', st3 and st3['inspect'], f"{st3} wanted {tgt3[:2]}")
        await pg.keyboard.press('Escape'); await E("__app.setView('plan')")
        # curved and oval walls, round columns, labels by type
        await E("__app.setMode('design'); __app.setView('plan'); __app.setLv('L0'); __app.lookAt(30, 45, 14)"); await pg.wait_for_timeout(400)
        async def tile(name):
            await E("__app.renderPalette()"); el = await pg.query_selector('.tile:has-text(\"%s\")' % name); await el.click(); await pg.wait_for_timeout(300)
        async def clickW(x, z, shift=False):
            sx, sy = await E("__app.screenOf(%f, 0, %f)" % (x, z))
            if shift: await pg.keyboard.down('Shift')
            await pg.mouse.move(sx, sy); await pg.mouse.click(sx, sy); await pg.wait_for_timeout(150)
            if shift: await pg.keyboard.up('Shift')
        # round or oval wall: centre, then size
        n0 = await E("__app.scn.walls.length")
        await tile('Round or oval wall'); await clickW(30, 45); await clickW(36, 49)
        ov = await E("(()=>{const w=__app.scn.walls[__app.scn.walls.length-1]; return [__app.scn.walls.length, w.curve, w.points.length, w.points[0], w.points[w.points.length-1]]})()")
        check('round or oval wall from two clicks', ov[0] == n0 + 1 and ov[1]['type'] == 'oval' and abs(ov[1]['rx'] - 6) < 0.3 and abs(ov[1]['rz'] - 4) < 0.3 and ov[2] > 40 and ov[3] == ov[4], str(ov[:2]))
        # resize it on the card
        await E("(()=>{const i=document.querySelector('#selCard input[data-p=\"crx\"]'); i.value='8'; i.dispatchEvent(new Event('change',{bubbles:true}))})()"); await pg.wait_for_timeout(200)
        ov2 = await E("(()=>{const w=__app.scn.walls[__app.scn.walls.length-1]; let x0=1e9,x1=-1e9; for(const p of w.points){x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);} return [w.curve.rx, +(x1-x0).toFixed(2), +(((x0+x1)/2)).toFixed(2)]})()")
        check('the oval resizes from its card and stays centred', abs(ov2[0]-8) < 1e-6 and abs(ov2[1]-16) < 0.1 and abs(ov2[2]-30) < 0.1, str(ov2))
        # curved wall: start, end, a point on the curve
        await tile('Curved wall'); await clickW(10, 60); await clickW(20, 60); await clickW(15, 63)
        arc = await E("(()=>{const w=__app.scn.walls[__app.scn.walls.length-1]; const ys=w.points.map(p=>p[1]); return [w.curve, w.points.length, w.points[0], w.points[w.points.length-1], Math.max(...ys)]})()")
        check('curved wall through three clicks', arc[0]['type'] == 'arc' and arc[1] > 10 and arc[2] == [10, 60] and arc[3] == [20, 60] and abs(arc[4] - 63) < 0.15, str(arc))
        # round column
        await E("(()=>{const s=__app.scn; s.objects.push({id:'RC9',type:'rcolumn',name:'Pillar',x:50,z:45,rot:0,w:1.2,d:1.2,level:'L0'}); __app.select('object','RC9')})()"); await E("__app.resetSim()"); await pg.wait_for_timeout(300)
        g = await E("(()=>{const sim=__app.sim; const g=sim.G('L0'); return [g.isBlocked(50,45), g.isBlocked(30,45), g.isBlocked(30+8,45), g.isBlocked(15,63)]})()")
        check('round column, oval wall and curved wall block walking (the inside of the oval stays open)', g == [True, False, True, True], str(g))
        # labels by type
        await pg.click('#tools [data-tool=labels]'); await pg.wait_for_timeout(200)
        await pg.click('#labelsList [data-lball=\"0\"]'); await pg.wait_for_timeout(200)
        await pg.click('#labelsList input[data-lbt=\"gate\"]'); await pg.wait_for_timeout(200)
        lab = await E("[document.getElementById('labelsBtn').textContent, JSON.parse(localStorage.getItem('tfs-labels'))]")
        check('labels by type: none, then only gates', lab[0].startswith('Labels: 1 of') and lab[1]['gate'] and not lab[1]['queue'], str(lab))
        await E("__app.setMode('sim')"); await pg.wait_for_timeout(200); await pg.click('#labelsBtn'); await pg.click('#labelsList [data-lball=\"1\"]')
        check('the same menu from Simulate: all back on', (await E("document.getElementById('labelsBtn').textContent")).startswith('Labels: all'))
        # layers, gates used for departures/arrivals/both, a model that starts later, the security seal
        await E("__app.setMode('design'); __app.setView('plan'); __app.setLv('L0'); __app.fitPlan()"); await pg.wait_for_timeout(500)
        await pg.click('#tools [data-tool=layers]'); await pg.wait_for_timeout(200)
        await pg.click('#layersList [data-lyall=\"0\"]'); await pg.wait_for_timeout(100)
        for k in ['base','equip']: await pg.click('#layersList input[data-ly=\"%s\"]' % k)
        await pg.wait_for_timeout(400)
        st = await E("[document.getElementById('layersBtn').textContent, JSON.parse(localStorage.getItem('tfs-layers'))]")
        check('layers: only building and equipment', st[0].startswith('Layers: 2 of') and st[1]['base'] and st[1]['equip'] and not st[1]['queues'], str(st))
        # a hidden layer can't be clicked: a queue's centre selects nothing (or something underneath), not the queue
        q = await E("(()=>{const q=__app.scn.queues.find(q=>q.kind==='security'); return [q.id,q.x,q.z]})()")
        sx, sy = await E("__app.screenOf(%f,0,%f)" % (q[1], q[2])); await pg.mouse.click(sx, sy); await pg.wait_for_timeout(200)
        selq = await E("document.getElementById('selCard').innerText")
        check('a hidden queue cannot be selected', q[0] not in selq[:80], selq[:80])
        await pg.click('#tools [data-tool=layers]'); await pg.click('#layersList [data-lyall=\"1\"]'); await pg.wait_for_timeout(300)
        # gate card: used for
        await E("__app.setLv('L1'); __app.select('station', __app.scn.stations.find(o=>o.kind==='gate').id)"); await pg.wait_for_timeout(300)
        opts = await E("(()=>{const s=document.querySelector('#selCard select[data-p=\"use\"]'); if(!s) return null; s.value='both'; s.dispatchEvent(new Event('change',{bubbles:true})); return [...s.options].map(o=>o.text)})()")
        used = await E("__app.scn.stations.find(o=>o.kind==='gate').use")
        check('gate card: used for departures, arrivals or both', opts and len(opts) == 3 and used == 'both', f"{opts} {used}")
        up = await E("!!document.querySelector('#p-flights input[data-k=\"params.upstreamMin\"]')")
        check('setting: time spent before this model starts', up)
        # seal: no gaps in the sample
        gap = await E("CheckinSim.analyze(__app.scn).warnings.filter(w=>/gap/i.test(w.msg)).length")
        check('the sample has no security or border gap', gap == 0, str(gap))
        await E("document.getElementById('hModal').classList.remove('on')")

        check('no errors at the end', not errors, '; '.join(errors[:3]))
        await b.close()
    srv.shutdown()
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} UI checks passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
