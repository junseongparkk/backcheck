// Builds the static site into dist/ for Convex static hosting.
// The app has no bundler step: it is plain ES modules. This script copies the
// files the browser needs and writes the deployment URL into index.html so the
// same build talks to the local engine when no URL is set.
// Usage: node scripts/build.mjs   (reads VITE_CONVEX_URL from the environment)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const convexUrl = (process.env.VITE_CONVEX_URL || '').trim();
const metaTag = /<meta\s+name="backcheck-convex-url"\s+content="[^"]*"\s*\/?>/;

function copy(rel) {
  const from = path.join(root, rel);
  const to = path.join(dist, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

for (const rel of ['src', 'examples', 'vendor']) copy(rel);
for (const rel of ['LICENSE', 'README.md']) {
  if (fs.existsSync(path.join(root, rel))) copy(rel);
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const built = html.replace(metaTag, '<meta name="backcheck-convex-url" content="' + convexUrl.replace(/"/g, '') + '">');
if (!metaTag.test(html)) throw new Error('index.html is missing the backcheck-convex-url meta tag');
fs.writeFileSync(path.join(dist, 'index.html'), built);

const fileCount = fs.readdirSync(dist, { recursive: true }).length;
console.log('Built dist/ with ' + fileCount + ' entries' + (convexUrl ? ' (Convex URL set)' : ' (local mode)'));
