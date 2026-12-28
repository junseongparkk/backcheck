import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXAMPLES } from '../examples/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') continue;
    const rel = dir + '/' + entry.name;
    if (entry.isDirectory()) listFiles(rel, out);
    else out.push(rel.replace(/^\.\//, ''));
  }
  return out;
}

const allFiles = listFiles('.');
const textFiles = allFiles.filter((f) => !/\.(png|jpg|jpeg|ico)$/i.test(f));
const proseFiles = ['README.md', 'hackathon.md', 'FINAL_SUBMIT_RUNBOOK.md', 'vendor/README.md', ...textFiles.filter((f) => f.startsWith('docs/') && f.endsWith('.md'))];

test('no em dash appears in any repository text file', () => {
  const offenders = [];
  for (const file of textFiles) {
    const text = read(file);
    if (text.includes('\u2014')) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('prose files carry no authoring-tool or draft markers', () => {
  const banned = /\b(?:pickle|draft|final|round|assistant|chatgpt|claude|openai|gpt|copilot|subagent|handoff|version|llm)\b/i;
  const offenders = [];
  for (const file of proseFiles) {
    const text = read(file);
    const match = text.match(banned);
    if (match) offenders.push(file + ': ' + match[0]);
  }
  assert.deepEqual(offenders, []);
});

test('the README carries the exact affiliation line and no disallowed locations', () => {
  const readme = read('README.md');
  assert.ok(readme.includes('Junseong Park · Independent researcher · B.B.A., Korea University'));
  assert.equal(/Seoul|Kyungnam|Changwon|Sejong/i.test(readme), false);
});

test('no prose or example file names disallowed locations', () => {
  const region = /Seoul|Kyungnam|Changwon|Sejong|서울|경남|창원|세종/;
  const offenders = [];
  for (const file of [...proseFiles, ...textFiles.filter((f) => f.startsWith('examples/') || f.startsWith('convex/'))]) {
    if (region.test(read(file))) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('no secret value is written into the repository', () => {
  const secretish = /(?:sk-[A-Za-z0-9]{20,}|fc-[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{30,})/;
  const offenders = [];
  for (const file of textFiles) {
    if (secretish.test(read(file))) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('hackathon.md has the required header labels in order and no email addresses', () => {
  const log = read('hackathon.md');
  const headerBlock = log.split('## Partner evidence')[0];
  const labels = [...headerBlock.matchAll(/^- \*\*([^*]+):\*\*/gm)].map((m) => m[1]);
  assert.deepEqual(labels, [
    'Project', 'Event', 'What it does', 'Live app', 'Repo', 'Frontend', 'Convex deployment',
    'Components', 'Partner stack', 'Convex features', 'Auth', 'AI models', 'Started', 'Last updated'
  ]);
  assert.match(log, /^- \*\*Event:\*\* Build Break$/m);
  assert.match(log, /^- \*\*Project:\*\* Backcheck$/m);
  assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(log), false);
  assert.match(log, /^## Partner evidence$/m);
  assert.match(log, /^## Log$/m);
});

test('hackathon.md partner stack matches the evidence lines in partner order', () => {
  const log = read('hackathon.md');
  const stackLine = log.match(/^- \*\*Partner stack:\*\* (.+)$/m);
  assert.ok(stackLine);
  const ids = stackLine[1].split(',').map((s) => s.trim());
  const order = ['convex', 'workos', 'firecrawl', 'daytona', 'treg', 'photon', 'composio', 'mastra', 'assemblyai',
    'revyl', 'supermemory', 'entire', 'sentry', 'instabox', 'hedra', 'anchorbrowser', 'gitcafe'];
  const sorted = [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  assert.deepEqual(ids, sorted);
  const evidenceSection = log.split('## Partner evidence')[1].split('## Log')[0];
  const names = [...evidenceSection.matchAll(/^- \*\*([^*]+):\*\*/gm)].map((m) => m[1].toLowerCase());
  assert.deepEqual(names, ids.map((id) => (id === 'assemblyai' ? 'assemblyai' : id)));
});

test('package.json has no version field and keeps the expected scripts', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal('version' in pkg, false);
  assert.ok(pkg.scripts.test.includes('node --test'));
  assert.ok(pkg.scripts.demo.includes('serve.mjs'));
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.type, 'module');
});

test('every example has a unique id, an https source, and a snapshot text', () => {
  assert.equal(EXAMPLES.length, 8);
  assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, 8);
  for (const ex of EXAMPLES) {
    assert.match(ex.source.url, /^https:\/\//);
    assert.ok(ex.source.text.length > 200);
    assert.ok(ex.expect.verdict);
  }
});

test('browser app strings avoid obvious injection sinks for dynamic data', () => {
  const app = read('src/demo/app.js');
  assert.equal(/\.innerHTML\s*=\s*[^`'"]*\b(?:claim|quote|url|title)\b/.test(app), false);
  assert.ok(app.includes('function esc('));
  assert.equal(/<script/i.test(read('index.html')), true);
  assert.ok(app.includes('Load sample claim'));
  assert.ok(app.includes('Local demo: sample claim only'));
  assert.ok(app.includes('No audio is recorded or transcribed in the local demo'));
  assert.ok(app.includes('No advertising analytics or behavioral tracking'));
  assert.ok(app.includes('Currentness not verified'));
  assert.ok(app.includes('Copy verification package'));
  assert.equal(app.includes('Listening...'), false);
  const receipt = read('src/lib/receipt.js');
  assert.ok(receipt.includes('single-receipt check: previous receipt not compared'));
  assert.ok(receipt.includes('buildVerificationPackage'));
  const readme = read('README.md');
  assert.ok(readme.includes('## At a glance'));
  assert.ok(readme.includes('## Verification scope (read this first)'));
  assert.ok(readme.includes('docs/privacy.md'));
  assert.ok(readme.includes('docs/verification.md'));
  assert.ok(read('docs/privacy.md').includes('Pre-launch privacy gate'));
});
