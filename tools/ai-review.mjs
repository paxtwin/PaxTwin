// A second opinion from another AI (OpenAI, the maker of ChatGPT) on a change: it reads the diff with CLAUDE.md and
// the snapshot's rules and writes a short review. CI posts it on the pull request, or on the commit for a push to main.
//   OPENAI_API_KEY=… node tools/ai-review.mjs <base> <head> > review.md
// The model is OPENAI_MODEL (a repository variable), default below. Only the diff and the two rule files are sent.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [base, head] = process.argv.slice(2);
const key = process.env.OPENAI_API_KEY, model = process.env.OPENAI_MODEL || 'gpt-5';
if (!key) { console.error('no OPENAI_API_KEY'); process.exit(2); }
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
const LIMIT = 180000;
let diff = git('diff', '--stat', base, head) + '\n' + git('diff', '-U5', base, head, '--', '.', ':(exclude)package-lock.json', ':(exclude)docs/rimea.json', ':(exclude)docs/RIMEA.md');
const cut = diff.length > LIMIT; if (cut) diff = diff.slice(0, LIMIT);
const rules = readFileSync('CLAUDE.md', 'utf8') + '\n\n' + (readFileSync('docs/SNAPSHOT.md', 'utf8').match(/## Rules the code keeps[\s\S]*?(?=\n## )/) || [''])[0];

const system = `You review code changes to PaxTwin, a passenger flow simulator for airports (TypeScript engine, browser and Electron app).
Another AI (Claude) wrote most of the code; you are the independent reviewer. Be concrete and brief.
Report, most important first: bugs (wrong results, crashes, lost data), risks to simulation results (the snapshot's rules: behaviour
changes need a 20-seed comparison; speed-ups must keep results byte-identical), security problems, missing tests, and breaks of the
project rules below. For each: file and line, what is wrong, a failure case, and a fix. Skip style nits. If nothing is wrong, say so
in one line. End with one line: VERDICT: OK, or VERDICT: CHANGES NEEDED.

Project rules:
${rules}`;

const res = await fetch('https://api.openai.com/v1/chat/completions', {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
  body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: (cut ? 'The diff is cut at ' + LIMIT + ' characters.\n\n' : '') + diff }] }),
});
const j = await res.json();
if (!res.ok) { console.error('OpenAI API error', res.status, JSON.stringify(j).slice(0, 500)); process.exit(1); }
console.log(`### Review by ${model} (OpenAI)\n\n${j.choices[0].message.content}\n\n<sub>Automatic second opinion from another AI; a person decides. ${git('rev-parse', '--short', base).trim()}..${git('rev-parse', '--short', head).trim()}</sub>`);
