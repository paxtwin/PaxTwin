#!/usr/bin/env python3
"""Convert a DXF floor plan into a checkin-sim-underlay/1 JSON file.

Usage:
  python3 dxf_to_underlay.py plan.dxf -o plan.underlay.json \
      --wall "A-WALL,A-GLAZ" --obstacle "S-COLS" --skip "A-ANNO,DIMS" \
      [--units mm|cm|m] [--origin X,Y] [--crop X0,Y0,X1,Y1] [--list]

  --list         print layers with entity counts and stop (use this first)
  --wall/--obstacle/--reference   comma lists of layer names (wildcards * ? allowed);
                 layers not named default to reference
  --skip         layers to leave out entirely
  --origin X,Y   drawing point (in drawing units) that becomes the hall's top-left corner;
                 default = top-left of the drawing's extent
  --crop         keep only geometry inside this drawing-unit rectangle
  --units        override $INSUNITS when the drawing does not declare them
  --level L1     floor id written on every layer (default L0); convert one DXF per floor and merge
Blocks (INSERT) are exploded, arcs/circles/ellipses/splines are flattened to 0.05 m.
Requires: pip install ezdxf
"""
import argparse, fnmatch, json, math, sys
import ezdxf
from ezdxf import path as ezpath

UNIT = {1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1.0}
PALETTE = {'wall': '#3b4754', 'obstacle': '#5b6672', 'reference': '#9aa6b2'}


def match(name, patterns):
    return any(fnmatch.fnmatchcase(name.upper(), p.strip().upper()) for p in patterns if p.strip())


def entities(msp, parent=None):
    """Yield drawable entities; blocks are exploded and items on layer 0 inside a block take the block's layer (CAD rule)."""
    for e in msp:
        if parent and e.dxf.layer == '0':
            e.dxf.layer = parent
        if e.dxftype() == 'INSERT':
            try:
                yield from entities(list(e.virtual_entities()), e.dxf.layer)
            except Exception:
                continue
        else:
            yield e


def to_points(e, tol):
    t = e.dxftype()
    if t in ('TEXT', 'MTEXT', 'DIMENSION', 'HATCH', 'POINT', 'ATTDEF', 'ATTRIB', 'IMAGE', 'VIEWPORT', 'WIPEOUT'):
        return None, False
    try:
        p = ezpath.make_path(e)
    except Exception:
        return None, False
    pts = [(v.x, v.y) for v in p.flattening(tol)]
    if len(pts) < 2:
        return None, False
    closed = t == 'CIRCLE' or (t in ('LWPOLYLINE', 'POLYLINE') and getattr(e, 'is_closed', False)) or (len(pts) > 2 and math.dist(pts[0], pts[-1]) < 1e-6)
    if closed and math.dist(pts[0], pts[-1]) < 1e-6:
        pts = pts[:-1]
    return pts, closed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('dxf'); ap.add_argument('-o', '--out')
    ap.add_argument('--wall', default=''); ap.add_argument('--obstacle', default=''); ap.add_argument('--reference', default='*')
    ap.add_argument('--skip', default=''); ap.add_argument('--units'); ap.add_argument('--origin'); ap.add_argument('--crop')
    ap.add_argument('--name'); ap.add_argument('--list', action='store_true'); ap.add_argument('--thickness', type=float, default=0.2); ap.add_argument('--level', default='L0')
    a = ap.parse_args()

    doc = ezdxf.readfile(a.dxf)
    msp = doc.modelspace()
    if a.list:
        cnt = {}
        for e in entities(msp):
            cnt.setdefault(e.dxf.layer, {}).setdefault(e.dxftype(), 0)
            cnt[e.dxf.layer][e.dxftype()] += 1
        for l in sorted(cnt):
            print(f"{l:30s} " + ', '.join(f'{k}:{v}' for k, v in sorted(cnt[l].items())))
        print('INSUNITS =', doc.header.get('$INSUNITS', 0))
        return

    s = {'mm': 0.001, 'cm': 0.01, 'm': 1.0}.get(a.units) if a.units else UNIT.get(doc.header.get('$INSUNITS', 0))
    if not s:
        sys.exit('Drawing declares no units: pass --units mm|cm|m')
    tol = 0.05 / s
    walls, obst, skip = a.wall.split(','), a.obstacle.split(','), a.skip.split(',')
    crop = [float(v) for v in a.crop.split(',')] if a.crop else None

    layers = {}
    for e in entities(msp):
        ln = e.dxf.layer
        if match(ln, skip):
            continue
        pts, closed = to_points(e, tol)
        if not pts:
            continue
        if crop and not all(crop[0] <= x <= crop[2] and crop[1] <= y <= crop[3] for x, y in pts):
            continue
        role = 'wall' if match(ln, walls) else 'obstacle' if match(ln, obst) else 'reference'
        L = layers.setdefault(ln, {'name': ln, 'role': role, 'polylines': [], 'polygons': []})
        (L['polygons'] if closed and len(pts) >= 3 else L['polylines']).append(pts)

    allp = [p for L in layers.values() for g in (L['polylines'] + L['polygons']) for p in g]
    if not allp:
        sys.exit('No geometry found')
    minx = min(p[0] for p in allp); maxy = max(p[1] for p in allp)
    ox, oy = (minx, maxy) if not a.origin else tuple(float(v) for v in a.origin.split(','))

    def conv(g):
        return [[round((x - ox) * s, 3), round((oy - y) * s, 3)] for x, y in g]

    out_layers, npts = [], 0
    for L in layers.values():
        o = {'name': L['name'], 'role': L['role'], 'color': PALETTE[L['role']], 'level': a.level}
        if L['role'] != 'reference':
            o['thickness'] = a.thickness
        if L['polylines']:
            o['polylines'] = [conv(g) for g in L['polylines']]
        if L['polygons']:
            o['polygons'] = [conv(g) for g in L['polygons']]
        npts += sum(len(g) for g in L['polylines'] + L['polygons'])
        out_layers.append(o)
    out_layers.sort(key=lambda o: {'reference': 0, 'wall': 1, 'obstacle': 2}[o['role']])
    xs = [p[0] for o in out_layers for k in ('polylines', 'polygons') for g in o.get(k, []) for p in g]
    zs = [p[1] for o in out_layers for k in ('polylines', 'polygons') for g in o.get(k, []) for p in g]
    res = {
        'schema': 'checkin-sim-underlay/1', 'name': a.name or a.dxf.rsplit('/', 1)[-1], 'source': a.dxf.rsplit('/', 1)[-1], 'units': 'm',
        'extent': {'x0': round(min(xs), 2), 'z0': round(min(zs), 2), 'x1': round(max(xs), 2), 'z1': round(max(zs), 2)},
        'layers': out_layers
    }
    js = json.dumps(res, separators=(',', ':'))
    if a.out:
        open(a.out, 'w').write(js)
    else:
        print(js)
    print(f"{len(out_layers)} layers, {npts} points, extent {res['extent']['x1'] - res['extent']['x0']:.1f} x {res['extent']['z1'] - res['extent']['z0']:.1f} m", file=sys.stderr)
    for o in out_layers:
        print(f"  {o['role']:9s} {o['name']}: {len(o.get('polylines', []))} lines, {len(o.get('polygons', []))} shapes", file=sys.stderr)


if __name__ == '__main__':
    main()
