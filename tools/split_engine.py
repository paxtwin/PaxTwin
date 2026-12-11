# One-off: split packages/engine/engine.js (one IIFE) into TypeScript modules under packages/engine/src.
# Each top-level declaration goes to a module by name (or, for Sim methods, by section); imports are worked out
# from which top-level names each module uses. Kept in the repo as the record of how the port was done.
import re, sys, os, collections
SRC = sys.argv[1]; OUT = sys.argv[2]
lines = open(SRC).read().split('\n')
# body = lines between the IIFE header and the api/footer
start = next(i for i, l in enumerate(lines) if l.startswith("(function (root)")) + 1
api_i = next(i for i, l in enumerate(lines) if l.startswith('  const api = {'))
header = lines[:start - 1]
body = lines[start:api_i]
api_line = lines[api_i]
# chunks: a top-level statement starts at exactly two spaces of indent; comment lines join the next statement
chunks = []; cur = None; pending = []
for i, l in enumerate(body):
    top = l.startswith('  ') and not l.startswith('   ') and l.strip() and not l.strip().startswith(('}', ')', ']'))
    if top and l.strip().startswith('//'):
        pending.append(l); continue
    if top and l.strip() == "'use strict';": continue
    if top:
        cur = {'lines': pending + [l], 'start': i + start}; pending = []; chunks.append(cur)
    else:
        if cur is None: continue
        if not l.strip() and pending: pending.append(l); continue
        cur['lines'] += pending + [l]; pending = []
def names_of(c):
    first = next(l for l in c['lines'] if not l.strip().startswith('//') and l.strip())
    s = first.strip()
    m = re.match(r'function\s+([A-Za-z_$][\w$]*)', s)
    if m: return ('decl', [m.group(1)])
    m = re.match(r'const\s+(.*)', s)
    if m:
        # const A = …, B = …;  (only simple names at the start of each declarator)
        rest = m.group(1); names = [re.match(r'([A-Za-z_$][\w$]*)', rest).group(1)]
        depth = 0; buf = ''
        for ch in rest:
            if ch in '([{': depth += 1
            elif ch in ')]}': depth -= 1
            elif ch == ',' and depth == 0:
                buf = ''; continue
            buf += ch
            mm = re.match(r'\s*([A-Za-z_$][\w$]*)\s*=', buf)
            if depth == 0 and mm and mm.group(1) not in names and buf.count('=') == 1 and ch == '=': names.append(mm.group(1))
        return ('decl', names)
    m = re.match(r'([A-Z][\w]*)\.prototype\.([\w$]+)\s*=', s)
    if m: return ('proto', [m.group(1) + '.' + m.group(2)])
    return ('other', [])
MOD = {
 'util': 'VERSION DEG mulberry32 hm inDaySpan fmtT fmtHM tf toLocal pct mean clone acceptsAirline mix32 hashStr lognorm gauss segDist inPoly polyDist segX',
 'catalogue': 'COUNTER_W OBJ_TYPES VENUE_TYPES CONNECTOR_TYPES STATION_TYPES PERSONAS RELIAB parseHours INDIV edgeScore ARR_ONLY flowOf NO_QUEUE DISPATCH PKIND LANDSIDE KIND_NAMES QUEUE_KINDS AC_TYPES AC_ALIAS acInfo ARR_KEYS FLIGHT_KEYS AIRLINE_DEFAULTS TPL_DEFAULTS TPL_AFTER tplKey PARTY_KEYS mkParty lvOf',
 'geometry': 'connectorPts connectorRect venueRect venueDoor stationRect stationPoints zoneRect rectDist nearestZone inRect objectRect benchSeats counterRect kioskRect queueRect counterServicePoints kioskServicePoint rectCorners isCustomQ offsetLine customGeometry queueDist queueToPath queueGeometry pathAt formation entrancePoint exitPoint rectPerim',
 'scenario': 'normTemplates registerTemplates validateUnderlay flightParams flightSeats flightPax defaultScenario normalize makePartyShape',
 'grid': 'CELL Grid NB Heap',
 'analyze': 'avgPartyLen queueCapacity analyze',
}
NAME2MOD = {n: m for m, ns in MOD.items() for n in ns.split()}
SECTIONS = [  # Sim methods by name of the first method in each section (in file order)
 ('sim/core', 'Sim'), ('sim/arrivals', 'Sim.buildArrivals'), ('sim/passengers', 'Sim.pickPersona'), ('sim/operations', 'Sim.isOpen'),
 ('sim/passengers', 'Sim.spawn'), ('sim/problems', 'Sim.checkProblems'), ('sim/journey', 'Sim.stageKinds'), ('sim/core', 'Sim.step'),
 ('sim/queues', 'Sim.stepQueue'), ('sim/movement', 'Sim.stepWalk'), ('sim/bodies', 'Sim.sample'), ('sim/core', 'Sim.runUntil'), ('sim/results', 'LOS_BANDS'),
]
mods = collections.OrderedDict(); section = None
for c in chunks:
    kind, ns = names_of(c)
    key = ns[0] if ns else None
    for mod, first in SECTIONS:
        if key == first: section = mod
    if kind == 'proto' and not key.startswith('Sim.'): mod = NAME2MOD[key.split('.')[0]]
    elif kind == 'decl' and key in NAME2MOD and not (section and key in ('rectPerim',) and False): mod = NAME2MOD[key]
    elif section: mod = section
    else: raise SystemExit('no module for ' + str(ns) + ' at line ' + str(c['start']))
    c['mod'] = mod; c['names'] = ns if kind == 'decl' else []
    mods.setdefault(mod, []).append(c)
declared = {}
for m, cs in mods.items():
    for c in cs:
        for n in c['names']: declared[n] = m
os.makedirs(os.path.join(OUT, 'sim'), exist_ok=True)
def strip_strings(t):  # ignore names that only appear inside strings and comments
    t = re.sub(r'//[^\n]*', '', t)
    return re.sub(r"'(?:\\.|[^'\\\n])*'|\"(?:\\.|[^\"\\\n])*\"", "''", t)
for m, cs in mods.items():
    text = '\n'.join(l[2:] if l.startswith('  ') else l for c in cs for l in c['lines'])
    # export every top-level declaration
    out = []
    for l in text.split('\n'):
        if re.match(r'(function|const) ', l): l = 'export ' + l
        out.append(l)
    text = '\n'.join(out)
    code = strip_strings(text)
    uses = collections.defaultdict(list)
    for n, dm in declared.items():
        if dm == m: continue
        if re.search(r'(?<![\w$.])' + re.escape(n) + r'(?![\w$])(?!\s*:(?!:))', code): uses[dm].append(n)
    if m.startswith('sim/') and m != 'sim/core' and re.search(r'(?<![\w$.])Sim\.prototype', code): uses['sim/core'].append('Sim')
    rel = lambda target: ('./' if m.count('/') == target.count('/') else ('../' if m.count('/') > target.count('/') else './')) + target.split('/')[-1] if not (m.startswith('sim/') ^ target.startswith('sim/')) else (('../' + target) if m.startswith('sim/') else './' + target)
    imps = '\n'.join(f"import {{ {', '.join(sorted(set(ns)))} }} from '{rel(t)}';" for t, ns in sorted(uses.items()))
    hdr = f"// Terminal flow engine: {m.split('/')[-1]} (ported from engine.js; see docs/ARCHITECTURE.md)\n/* eslint-disable */\n"
    open(os.path.join(OUT, m + '.ts'), 'w').write(hdr + imps + ('\n\n' if imps else '') + text.strip() + '\n')
# index: the same api as before
api_names = re.findall(r'(?:^|[{,]\s*)([A-Za-z_$][\w$]*)(?=\s*[,}])', api_line.split('=', 1)[1])
special = api_line.split('{', 1)[1].rsplit('}', 1)[0]
open(os.path.join(OUT, 'index.ts'), 'w').write(
 "// Terminal flow engine: public API (same as the former engine.js global CheckinSim)\n" +
 ''.join(f"import '{('./' + m)}';\n" for m in mods if m.startswith('sim/') and m != 'sim/core') +
 ''.join(f"import {{ {', '.join(sorted(set(n for n, dm in declared.items() if dm == m and re.search(r'(?<![\\w$.])' + re.escape(n) + r'(?![\\w$])', special))))} }} from './{m}';\n" for m in mods if any(dm == m and re.search(r'(?<![\w$.])' + re.escape(n) + r'(?![\w$])', special) for n, dm in declared.items())) +
 "\nexport const api = {" + special + "};\nexport default api;\n")
print({m: len(cs) for m, cs in mods.items()})
