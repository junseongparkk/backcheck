import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const CONVEX_FILES = [
  'convex/schema.ts',
  'convex/runs.ts',
  'convex/pipeline.ts',
  'convex/receipts.ts',
  'convex/sources.ts',
  'convex/sourceWatch.ts',
  'convex/examples.ts',
  'convex/retention.ts',
  'convex/audit.ts',
  'convex/crons.ts',
  'convex/http.ts',
  'convex/convex.config.ts'
];

test('every Convex backend file is checked in', () => {
  for (const rel of CONVEX_FILES) {
    const text = read(rel);
    assert.ok(text.length > 200, rel + ' has content');
  }
});

test('the schema defines the tables, privacy hash fields, the sequence index and the search index', () => {
  const schema = read('convex/schema.ts');
  assert.ok(schema.includes('defineSchema'));
  assert.ok(schema.includes('defineTable'));
  for (const table of ['runs:', 'receipts:', 'sources:', 'snapshots:', 'watches:', 'auditEvents:', 'examples:']) {
    assert.ok(schema.includes(table), 'schema includes ' + table);
  }
  for (const field of ['ownerKeyHash', 'shareTokenHash', 'shareCreatedAt', 'shareRevokedAt', 'lastSnapshotDeletedAt']) {
    assert.ok(schema.includes(field), 'schema includes ' + field);
  }
  assert.ok(schema.includes('.searchIndex("search_text"'));
  assert.ok(schema.includes('.index("by_sourceId_and_sequence"'));
  assert.ok(schema.includes('.index("by_sealedAt"'));
  assert.ok(schema.includes('v.id("_storage")'));
});

test('runs.ts exposes the public run API and internal step mutations', () => {
  const runs = read('convex/runs.ts');
  for (const name of ['create', 'get', 'attachAudio', 'generateUploadUrl', 'setStep', 'setClaim', 'complete', 'fail', 'cleanupAudio']) {
    assert.ok(runs.includes('export const ' + name), 'runs exports ' + name);
  }
  assert.ok(runs.includes('internalMutation'));
  assert.ok(runs.includes('ctx.storage.generateUploadUrl'));
  assert.ok(runs.includes('ctx.storage.delete'));
  assert.ok(runs.includes('ownerKeyHash: v.string()'));
  assert.ok(runs.includes('/^[0-9a-f]{64}$/.test(args.ownerKeyHash)'));
});

test('pipeline.ts imports the deterministic engine and all three partner adapters', () => {
  const pipeline = read('convex/pipeline.ts');
  assert.ok(pipeline.includes('runBackcheck'));
  assert.ok(pipeline.includes('../src/lib/engine.js'));
  assert.ok(pipeline.includes('../src/adapters/assemblyai.js'));
  assert.ok(pipeline.includes('../src/adapters/firecrawl.js'));
  assert.ok(pipeline.includes('../src/adapters/sentry.js'));
  assert.ok(pipeline.includes('process.env.ASSEMBLYAI_API_KEY'));
  assert.ok(pipeline.includes('process.env.FIRECRAWL_API_KEY'));
  assert.ok(pipeline.includes('process.env.SENTRY_DSN'));
  assert.ok(pipeline.includes('curatedSource'));
  assert.ok(pipeline.includes('runs.setStep'));
  assert.ok(pipeline.includes('receipts.store'));
  assert.ok(pipeline.includes('runs.fail'));
  assert.ok(pipeline.includes('ownerKeyHash: run.ownerKeyHash'));
  assert.ok(pipeline.includes('redact: claimText ? [claimText] : []'));
});

test('receipts.ts gates reads behind share tokens and offers owner-authenticated share and delete', () => {
  const receipts = read('convex/receipts.ts');
  assert.ok(receipts.includes('../src/lib/privacy.js'));
  for (const name of ['store', 'get', 'getWithSnapshot', 'getForHttp', 'listSharedRecent', 'listRecent', 'latestForSource', 'findByHash', 'markSuperseded', 'shareStatus', 'createShare', 'rotateShare', 'revokeShare', 'deleteByOwner']) {
    assert.ok(receipts.includes('export const ' + name), 'receipts exports ' + name);
  }
  assert.ok(receipts.includes('canReadSharedReceipt(doc, args.shareToken)'));
  assert.ok(receipts.includes('shareToken: v.string()'));
  assert.ok(receipts.includes('consent: v.boolean()'));
  assert.ok(receipts.includes('args.consent !== true'));
  assert.ok(receipts.includes('mintShareGrant'));
  assert.ok(receipts.includes('rotateShareGrant'));
  assert.ok(receipts.includes('revokeShareGrant'));
  assert.ok(receipts.includes('authorizeOwner(doc, args.ownerKey)'));
  assert.ok(receipts.includes('planOwnerDelete'));
  assert.ok(receipts.includes('scrubAuditEvent'));
  assert.ok(receipts.includes('auditEvents'));
  assert.ok(receipts.includes('Receipt not found'));
  // get, getForHttp, listRecent and findByHash are internal only.
  for (const internal of ['get', 'getForHttp', 'listRecent', 'findByHash']) {
    const pattern = new RegExp('export const ' + internal + ' = internalQuery');
    assert.ok(pattern.test(receipts), internal + ' is an internal query');
  }
  assert.ok(receipts.includes('export const getWithSnapshot = query'));
  assert.ok(receipts.includes('export const getForOwner = query'));
  assert.ok(receipts.includes('export const listSharedRecent = query'));
  assert.ok(receipts.includes('if (!doc || !canReadSharedReceipt(doc, args.shareToken)) return null;'));
  assert.ok(receipts.includes('if (!doc || !authorizeOwner(doc, args.ownerKey)) return null;'));
  assert.ok(receipts.includes('receiptStillThere.every((v) => !v)'));
});

test('http.ts requires the share token and answers with one not-found body', () => {
  const http = read('convex/http.ts');
  assert.ok(http.includes('httpRouter'));
  assert.ok(http.includes('/api/health'));
  assert.ok(http.includes('/api/receipt/'));
  assert.ok(http.includes('x-backcheck-share-token'));
  assert.ok(http.includes('internal.receipts.getForHttp'));
  assert.equal(http.includes('api.receipts.get'), false);
  assert.ok(http.includes('referrer-policy'));
  const notFound = http.match(/"Receipt not found"/g) || [];
  assert.equal(notFound.length, 2);
  assert.ok(http.includes('registerStaticRoutes'));
  const config = read('convex/convex.config.ts');
  assert.ok(config.includes('defineApp'));
  assert.ok(config.includes('@convex-dev/static-hosting/convex.config'));
});

test('source watch, retention cron, and audit helpers are wired', () => {
  const watch = read('convex/sourceWatch.ts');
  assert.ok(watch.includes('reissueAfterChange'));
  assert.ok(watch.includes('snapshotHash'));
  assert.ok(watch.includes('supersededBy'));
  assert.ok(watch.includes('ownerKeyHash: oldDoc.ownerKeyHash'));
  const crons = read('convex/crons.ts');
  assert.ok(crons.includes('cronJobs'));
  assert.ok(crons.includes('internal.sourceWatch.checkAll'));
  assert.ok(crons.includes('internal.runs.cleanupAudio'));
  assert.ok(crons.includes('internal.retention.cleanup'));
  const retention = read('convex/retention.ts');
  assert.ok(retention.includes('planRetention'));
  assert.ok(retention.includes('scrubAuditEvent'));
  assert.ok(retention.includes('lastSnapshotDeletedAt'));
  const audit = read('convex/audit.ts');
  assert.ok(audit.includes('scrubAuditEvent'));
  assert.ok(audit.includes('internalMutation'));
  assert.ok(audit.includes('internalQuery'));
});

test('package.json carries the Convex dependencies and deploy scripts', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.dependencies.convex);
  assert.ok(pkg.dependencies['@convex-dev/static-hosting']);
  assert.ok(pkg.scripts.build.includes('scripts/build.mjs'));
  assert.ok(pkg.scripts.deploy.includes('@convex-dev/static-hosting deploy'));
  assert.ok(pkg.scripts['convex:dev'].includes('convex dev'));
});

test('the client bridge calls the Convex functions and stays dormant without a URL', () => {
  const backend = read('src/demo/backend.js');
  for (const call of ['runs:create', 'runs:get', 'pipeline:run', 'receipts:getWithSnapshot', 'receipts:getForOwner', 'sources:watch', 'sources:watchStatus', 'runs:generateUploadUrl', 'runs:attachAudio', 'receipts:createShare', 'receipts:rotateShare', 'receipts:revokeShare', 'receipts:shareStatus', 'receipts:deleteByOwner']) {
    assert.ok(backend.includes(call), 'backend.js calls ' + call);
  }
  assert.ok(backend.includes('ownerKeyHash'));
  assert.ok(backend.includes('{ receiptId, shareToken }'));
  assert.ok(backend.includes('consent: consent === true'));
  assert.ok(backend.includes('backcheck-convex-url'));
  assert.ok(backend.includes('/vendor/convex-browser.js'));
  const html = read('index.html');
  assert.ok(html.includes('<meta name="backcheck-convex-url" content="">'));
  assert.ok(html.includes('name="referrer" content="no-referrer"'));
  assert.ok(html.includes('http-equiv="Content-Security-Policy"'));
  assert.ok(html.includes("default-src 'self'"));
  assert.ok(html.includes("script-src 'self'"));
  assert.ok(html.includes("object-src 'none'"));
  assert.ok(html.includes('connect-src ' + "'self' https://*.convex.cloud wss://*.convex.cloud https://*.convex.site"));
  const build = read('scripts/build.mjs');
  assert.ok(build.includes('VITE_CONVEX_URL'));
  assert.ok(build.includes('backcheck-convex-url'));
});

test('the browser app wires the owner key, share consent notice, and privacy controls', () => {
  const app = read('src/demo/app.js');
  assert.ok(app.includes("from '../lib/privacy.js'"));
  assert.ok(app.includes('generateOwnerKey'));
  assert.ok(app.includes('hashOwnerKey'));
  assert.ok(app.includes('OWNER_KEY_LOSS_NOTICE'));
  assert.ok(app.includes('SHARE_CONSENT_NOTICE'));
  assert.ok(app.includes('owner-key-notice'));
  assert.ok(app.includes('createShareLink'));
  assert.ok(app.includes('rotateShareLink'));
  assert.ok(app.includes('revokeShareLink'));
  assert.ok(app.includes('deleteReceiptByOwner'));
  assert.ok(app.includes('shareStatusForOwner'));
  assert.ok(app.includes('fetchReceiptForOwner'));
  assert.ok(app.includes('#t='));
  assert.ok(app.includes('private by default'));
  assert.ok(app.includes('Share link revoked. The old link now returns not found.'));
});

test('the microphone and audio upload path is disabled unless the operator enables it', () => {
  const app = read('src/demo/app.js');
  for (const forbidden of ['getUserMedia', 'MediaRecorder', 'uploadAudioForRun', 'startRecording']) {
    assert.equal(app.includes(forbidden), false, 'app.js no longer contains ' + forbidden);
  }
  assert.ok(app.includes('Microphone recording and audio upload are disabled in this public deployment'));
  const runs = read('convex/runs.ts');
  assert.ok(runs.includes('process.env.BACKCHECK_ENABLE_MIC === "1"'));
  assert.ok(runs.includes('Microphone recording is disabled in this deployment.'));
  assert.ok(runs.match(/Microphone recording is disabled in this deployment\./g).length >= 2);
  const pipeline = read('convex/pipeline.ts');
  assert.ok(pipeline.includes('Microphone recording is disabled in this deployment.'));
});

test('the vendored Convex browser client exports ConvexClient', () => {
  const bundle = read('vendor/convex-browser.js');
  assert.ok(bundle.includes('ConvexClient'));
  assert.ok(bundle.length > 20000);
  const readme = read('vendor/README.md');
  assert.ok(readme.includes('Apache License 2.0'));
});
