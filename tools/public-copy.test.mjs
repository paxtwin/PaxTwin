// Tests for the public-copy script: internal files left out, session links and keys stop the copy, one clean commit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { globRe, leftOut, scan, INTERNAL } from './public-copy.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'public-copy.mjs');
const sh = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' });

/** A small private repository with the script in tools/, the given files and one commit. */
function privateRepo(files) {
  const d = mkdtempSync(join(tmpdir(), 'paxtwin-priv-'));
  sh(['init', '-q', '-b', 'main'], d);
  mkdirSync(join(d, 'tools'));
  cpSync(SCRIPT, join(d, 'tools/public-copy.mjs'));
  const all = { 'package.json': JSON.stringify({ name: 'paxtwin', version: '5.9.0', release: 'R1' }), 'README.md': '# PaxTwin\n', 'CLAUDE.md': 'read the snapshot', 'docs/SNAPSHOT.md': 'internal', ...files };
  for (const [f, t] of Object.entries(all)) { mkdirSync(join(d, dirname(f)), { recursive: true }); writeFileSync(join(d, f), t); }
  sh(['add', '-A'], d); sh(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x'], d);
  return d;
}
const run = (repo, ...args) => { try { return { code: 0, out: execFileSync('node', [join(repo, 'tools/public-copy.mjs'), ...args], { encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: String(e.stdout) }; } };

test('globs: ** spans folders, * stays in one', () => {
  assert.ok(globRe('.claude/**').test('.claude/settings.json'));
  assert.ok(globRe('**/CLAUDE.md').test('a/b/CLAUDE.md') && globRe('**/CLAUDE.md').test('CLAUDE.md'));
  assert.ok(!globRe('docs/*.md').test('docs/specs/x.md') && globRe('docs/*.md').test('docs/x.md'));
  assert.ok(leftOut('docs/SNAPSHOT.md', INTERNAL) && !leftOut('docs/ARCHITECTURE.md', INTERNAL));
});

test('scan: session links, artifact links, keys and private emails block; allowed ones do not', () => {
  assert.equal(scan('see https://claude.ai/code/session_01ABC').block.length, 1);
  assert.equal(scan('Claude-Session: x').block.length, 1);
  assert.equal(scan('manual https://claude.ai/artifact/EYcd7').block.length, 1);
  assert.equal(scan('token ghp_' + 'a'.repeat(30)).block.length, 1);
  assert.equal(scan('mail someone@gmail.com').block.length, 1);
  assert.equal(scan('Co-Authored-By: Claude <noreply@anthropic.com>, PaxTwin <dev@paxtwin.com>').block.length, 0);
  assert.equal(scan('one runway at LJU').review.length, 1);
});

test('a clean repository is copied as one commit without the internal files', () => {
  const priv = privateRepo({ 'src/a.ts': 'export const a = 1;\n' });
  const pub = join(mkdtempSync(join(tmpdir(), 'paxtwin-pub-')), 'public');
  const r = run(priv, pub);
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(pub, 'src/a.ts')) && existsSync(join(pub, 'README.md')));
  assert.ok(!existsSync(join(pub, 'CLAUDE.md')) && !existsSync(join(pub, 'docs/SNAPSHOT.md')));
  assert.equal(sh(['rev-list', '--count', 'HEAD'], pub).trim(), '1');
  assert.match(sh(['log', '-1', '--format=%an <%ae>|%s'], pub), /^PaxTwin <dev@paxtwin\.com>\|PaxTwin R1 \(build 5\.9\.0\)/);
  // a second release adds one more commit, and a removed file goes away
  writeFileSync(join(priv, 'package.json'), JSON.stringify({ name: 'paxtwin', version: '5.10.0', release: 'R1.1' }));
  execFileSync('git', ['rm', '-q', 'src/a.ts'], { cwd: priv });
  sh(['add', '-A'], priv); sh(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'y'], priv);
  assert.equal(run(priv, pub).code, 0);
  assert.equal(sh(['rev-list', '--count', 'HEAD'], pub).trim(), '2');
  assert.ok(!existsSync(join(pub, 'src/a.ts')));
});

test('a session link stops the copy and nothing is written', () => {
  const priv = privateRepo({ 'docs/notes.md': 'done in https://claude.ai/code/session_01XYZ\n' });
  const pub = join(mkdtempSync(join(tmpdir(), 'paxtwin-pub-')), 'public');
  const r = run(priv, pub);
  assert.equal(r.code, 1);
  assert.match(r.out, /STOPPED.*\n.*docs\/notes\.md:1/);
  assert.ok(!existsSync(pub));
});

test('.publicignore leaves out more; --check copies nothing', () => {
  const priv = privateRepo({ '.publicignore': '# internal\nnotes/**\n', 'notes/plan.md': 'see someone@gmail.com\n' });
  const r = run(priv, '--check');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /- notes\/plan\.md/);
  assert.match(r.out, /- \.publicignore/);
  assert.match(r.out, /- tools\/public-copy\.mjs/);
  assert.doesNotMatch(r.out, /\?/);
  assert.ok(readFileSync(join(priv, 'notes/plan.md'), 'utf8'));
});
