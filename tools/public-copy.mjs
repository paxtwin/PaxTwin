// Makes the public copy of PaxTwin for a release (docs/SNAPSHOT.md, "Going public").
//
// paxtwin/PaxTwin stays private. At each release its committed files are copied into a separate public repository
// as ONE new commit, leaving out internal notes. Nothing is pushed: you review the commit and push it yourself.
//
//   node tools/public-copy.mjs --check                  list what would be left out and anything to look at; copy nothing
//   node tools/public-copy.mjs <public-repo-dir>        copy HEAD into that folder (a clone of the public repo, or a new
//                                                       folder, which becomes a git repository) and commit it
//   options: --ref <commit>   copy that commit instead of HEAD
//            --force          copy even if the working copy has uncommitted changes or the release name is not set
//
// What it does:
//   1. takes the files of the commit (git archive), so nothing uncommitted or ignored can leak;
//   2. leaves out the internal files below and any path listed in .publicignore (one glob per line);
//   3. stops if a file still holds something that must never go public (session links, artifact links, keys, private
//      email addresses), naming the file and line;
//   4. lists words worth a second look (the pilot airport, "internal") without stopping;
//   5. replaces everything in the target except .git with the copy and makes one commit, authored PaxTwin.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, cpSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUTHOR = 'PaxTwin <dev@paxtwin.com>';

/** Never in the public copy: internal notes, and this release tooling (it holds the very patterns it looks for). */
export const INTERNAL = ['docs/SNAPSHOT.md', 'CLAUDE.md', '.claude/**', '**/CLAUDE.md', '.publicignore', 'tools/public-copy.mjs', 'tools/public-copy.test.mjs'];
/** The copy is refused while any of these is found in a file that goes public. */
export const BLOCK = [
  { what: 'Claude session link', re: /claude\.ai\/code\/session_|Claude-Session:/i },
  { what: 'Claude artifact or doc link', re: /claude\.ai\/(artifact|public|share)\//i },
  { what: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { what: 'access token', re: /\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}|\bsk-ant-[A-Za-z0-9-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bxox[bap]-[A-Za-z0-9-]{10,}/ },
  { what: 'email address', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, allow: /^(dev@paxtwin\.com|noreply@anthropic\.com|[^@]+@example\.(com|org)|i@izs\.me)$/i },
];
/** Shown for a second look; they do not stop the copy. */
export const REVIEW = [/ljubljana/i, /\bLJU\b/, /\binternal\b/i, /paxtwin\/internal/i, /customer/i];
/** Files checked as text; others are copied as they are. */
const TEXT = /\.(md|txt|ts|tsx|js|mjs|cjs|json|ya?ml|html|css|py|sh|xml|svg|csv|gitignore)$|^[^.]+$/i;

// ---------------------------------------------------------------- helpers
const git = (args, cwd = ROOT, opts = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
/** Glob with ** (any folders), * (anything but /) and ? to a regular expression over the whole path. */
export function globRe(g) {
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { re += g[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += g[i + 2] === '/' ? 2 : 1; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + (g.endsWith('/') ? '.*' : '') + '$');
}
export const leftOut = (path, globs) => globs.some(g => globRe(g).test(path));

/** Problems in one file's text: { block: [{line, what, text}], review: [{line, text}] }. */
export function scan(text) {
  const block = [], review = [];
  text.split('\n').forEach((l, i) => {
    for (const b of BLOCK) {
      const hits = b.re.global ? [...l.matchAll(b.re)].map(m => m[0]) : (b.re.test(l) ? [l] : []);
      for (const h of hits) if (!b.allow || !b.allow.test(h)) block.push({ line: i + 1, what: b.what, text: l.trim().slice(0, 160) });
    }
    if (REVIEW.some(r => r.test(l))) review.push({ line: i + 1, text: l.trim().slice(0, 160) });
  });
  return { block, review };
}

function walk(dir, base = dir, out = []) {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, base, out); else out.push(relative(base, p).split(sep).join('/')); }
  return out;
}

// ---------------------------------------------------------------- main
function main(argv) {
  const opt = { check: false, force: false, ref: 'HEAD', target: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opt.check = true; else if (a === '--force') opt.force = true; else if (a === '--ref') opt.ref = argv[++i];
    else if (a === '-h' || a === '--help') { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0]); return 0; }
    else if (!a.startsWith('--') && !opt.target) opt.target = a; else { console.error('unknown option ' + a); return 2; }
  }
  if (!opt.check && !opt.target) { console.error('Give the folder of the public repository, or --check. See --help.'); return 2; }

  const pkg = JSON.parse(git(['show', `${opt.ref}:package.json`]));
  const label = pkg.release ? `${pkg.release} (build ${pkg.version})` : `build ${pkg.version}`;
  const commit = git(['rev-parse', '--short', opt.ref]).trim();
  const dirty = git(['status', '--porcelain']).trim();
  const warnings = [];
  if (!pkg.release) warnings.push('package.json has no "release" yet (e.g. "R1"): this would be a build, not a release.');
  if (dirty && opt.ref === 'HEAD') warnings.push('the working copy has uncommitted changes; only what is committed is copied.');

  // 1. the committed files
  const tmp = mkdtempSync(join(tmpdir(), 'paxtwin-public-'));
  const src = join(tmp, 'src'); mkdirSync(src);
  execFileSync('sh', ['-c', `git archive --format=tar ${JSON.stringify(opt.ref)} | tar -x -C ${JSON.stringify(src)}`], { cwd: ROOT });
  // 2. leave out internal files
  const ignore = [...INTERNAL];
  const pi = join(src, '.publicignore');
  if (existsSync(pi)) ignore.push(...readFileSync(pi, 'utf8').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#')));
  const all = walk(src), out = all.filter(f => leftOut(f, ignore)), keep = all.filter(f => !leftOut(f, ignore));
  for (const f of out) rmSync(join(src, f));
  // 3–4. check what is left
  const blocked = [], review = [];
  for (const f of keep) {
    if (!TEXT.test(f.split('/').pop()) || f.endsWith('package-lock.json')) continue;
    const r = scan(readFileSync(join(src, f), 'utf8'));
    for (const b of r.block) blocked.push(`${f}:${b.line}  ${b.what}: ${b.text}`);
    for (const v of r.review) review.push(`${f}:${v.line}  ${v.text}`);
  }

  console.log(`PaxTwin public copy of ${label}, commit ${commit}`);
  console.log(`  ${keep.length} files go public; ${out.length} left out:`); for (const f of out) console.log('    - ' + f);
  if (review.length) { console.log(`  ${review.length} lines worth a second look (they do not stop the copy):`); for (const l of review) console.log('    ? ' + l); }
  for (const w of warnings) console.log('  ! ' + w);
  if (blocked.length) {
    console.log(`  STOPPED: ${blocked.length} lines must not go public. Fix them in the private repository (or list the file in .publicignore) and commit:`);
    for (const l of blocked) console.log('    x ' + l);
    rmSync(tmp, { recursive: true, force: true }); return 1;
  }
  if (opt.check) { console.log('  Check passed. Nothing was copied.'); rmSync(tmp, { recursive: true, force: true }); return 0; }
  if (warnings.length && !opt.force) { console.log('  Not copied because of the warnings above; add --force to copy anyway.'); rmSync(tmp, { recursive: true, force: true }); return 1; }

  // 5. replace the public repository's files and commit once
  const dst = opt.target; mkdirSync(dst, { recursive: true });
  if (!existsSync(join(dst, '.git'))) git(['init', '-q', '-b', 'main'], dst);
  if (git(['status', '--porcelain'], dst).trim()) { console.error(`  ${dst} has uncommitted changes; clean it first.`); rmSync(tmp, { recursive: true, force: true }); return 1; }
  for (const n of readdirSync(dst)) if (n !== '.git') rmSync(join(dst, n), { recursive: true, force: true });
  cpSync(src, dst, { recursive: true });
  rmSync(tmp, { recursive: true, force: true });
  git(['add', '-A'], dst);
  if (!git(['status', '--porcelain'], dst).trim()) { console.log('  The public copy already matches; no commit made.'); return 0; }
  const msg = `PaxTwin ${label}\n\nPublic copy of the release. Developed by the PaxTwin team with AI assistance (Claude, by Anthropic).\n`;
  git(['-c', 'user.name=PaxTwin', '-c', 'user.email=dev@paxtwin.com', 'commit', '-q', '--author', AUTHOR, '-F', '-'], dst, { input: msg });
  console.log(`  Committed in ${dst}: "PaxTwin ${label}". Review it (git -C ${dst} show --stat), then push it yourself.`);
  if (pkg.release) console.log(`  Tag it there too: git -C ${dst} tag ${pkg.release}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
