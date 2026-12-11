# One-off helper for the TypeScript port: applies the two mechanical fixes tsc asks for in former JavaScript.
#  TS2554 "Expected N arguments, but got M": the callee's parameters from M on become optional.
#  TS2339 "Property 'x' does not exist on type …": the object variable was built up after creation → typed as any.
import re, subprocess, sys, os, collections
cfg = sys.argv[1]
def errors():
    out = subprocess.run(['npx', 'tsc', '-p', cfg], capture_output=True, text=True, cwd='/home/claude/sim').stdout
    return [(m.group(1), int(m.group(2)), int(m.group(3)), m.group(4), m.group(5)) for m in re.finditer(r'^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$', out, re.M)]
def path(p): return os.path.normpath(os.path.join('/home/claude/sim', p))
for rnd in range(12):
    errs = errors(); print('round', rnd, len(errs))
    if not errs: break
    files = {}
    def L(f):
        if f not in files: files[f] = open(path(f)).read().split('\n')
        return files[f]
    done = set(); changed = 0
    for f, ln, col, code, msg in errs:
        lines = L(f); line = lines[ln - 1]
        if code == 'TS2554':
            m = re.match(r'Expected (\d+)(?:-\d+)? arguments, but got (\d+)', msg)
            if not m: continue
            got = int(m.group(2))
            seg = line[col - 1:]
            mm = re.match(r'(?:new\s+)?([A-Za-z_$][\w$.]*)\s*\(', seg)
            if not mm: continue
            name = mm.group(1).split('.')[-1]
            key = ('opt', name, got)
            if key in done: continue
            done.add(key)
            # find the declaration in any module of the same tree
            root = os.path.dirname(path(f)) if '/sim/' not in path(f) else os.path.dirname(os.path.dirname(path(f)))
            for dp, _, fs in os.walk(root):
                for fn in fs:
                    if not fn.endswith('.ts'): continue
                    full = os.path.join(dp, fn); rel = os.path.relpath(full, '/home/claude/sim')
                    ls = L(rel)
                    for i, l in enumerate(ls):
                        d = re.search(r'(function\s+' + re.escape(name) + r'\s*\(|(?:const|let)\s+' + re.escape(name) + r'\s*=\s*(?:function\s*)?\(|\.' + re.escape(name) + r'\s*=\s*function\s*\()([^)]*)\)', l)
                        if not d: continue
                        params = [x for x in d.group(2).split(',')]
                        newp = []
                        for k, pr in enumerate(params):
                            s2 = pr.strip()
                            if k >= got and s2 and '?' not in s2 and '=' not in s2 and not s2.startswith('...'): pr = pr.replace(s2, s2 + '?')
                            newp.append(pr)
                        ls[i] = l[:d.start(2)] + ','.join(newp) + l[d.end(2):]; changed += 1
        elif code == 'TS2339':
            seg = line[:col - 1]
            mm = re.search(r'([A-Za-z_$][\w$]*)\s*(\??\.)\s*$', seg)
            if not mm: continue
            var = mm.group(1)
            for i in range(ln - 1, -1, -1):
                d = re.search(r'\b(const|let|var)\s+' + re.escape(var) + r'\s*=', lines[i])
                if d:
                    if ': any' not in lines[i][d.end() - 1 - 3:d.end()]:
                        lines[i] = lines[i][:d.end() - 1].rstrip() + ': any =' + lines[i][d.end():]; changed += 1
                    break
                d = re.search(r'\b(const|let|var)\s+([^=;]*\b' + re.escape(var) + r'\b[^=;]*)=', lines[i])
                if d and ',' not in d.group(2) and '{' not in d.group(2): break
    for f, ls in files.items(): open(path(f), 'w').write('\n'.join(ls))
    if not changed: print('no automatic fix left'); break
for e in errors()[:40]: print(e)
