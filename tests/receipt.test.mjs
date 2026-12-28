import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleById, changeFor } from '../examples/index.js';
import { runBackcheck, reissueAfterChange } from '../src/lib/engine.js';
import {
  sealReceipt, verifyReceipt, verifyChain, computeReceiptHash, receiptIdFromHash,
  receiptPayload, snapshotHash, buildVerificationPackage, unpackVerificationPackage,
  GENESIS_HASH, RECEIPT_SCHEMA, PACKAGE_SCHEMA, VALID_VERDICTS
} from '../src/lib/receipt.js';

const ex = exampleById('eu-ai-act-emotion');
const baseRun = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
const base = baseRun.receipt;
const clone = (obj) => JSON.parse(JSON.stringify(obj));

test('sealed receipt has the documented shape', () => {
  assert.equal(base.schema, RECEIPT_SCHEMA);
  assert.match(base.receiptId, /^r_[0-9a-f]{16}$/);
  assert.match(base.hash, /^[0-9a-f]{64}$/);
  assert.equal(base.sequence, 1);
  assert.equal(base.prevHash, GENESIS_HASH);
  assert.equal(base.supersedes, null);
  assert.ok(VALID_VERDICTS.includes(base.assertions[0].verdict));
  assert.equal(receiptIdFromHash(base.hash), base.receiptId);
  const payload = receiptPayload(base);
  assert.deepEqual(Object.keys(payload).sort(),
    ['assertions', 'claim', 'prevHash', 'schema', 'sealedAt', 'sequence', 'source', 'supersedes']);
  assert.deepEqual(Object.keys(base.source).sort(), [
    'capturedAt', 'documentDate', 'effectiveDate', 'officialStatus', 'provenanceType',
    'publisher', 'revisionIdentifier', 'snapshotHash', 'sourceDomain', 'title', 'url'
  ]);
  assert.equal(base.source.provenanceType, 'curated_official');
  assert.equal(base.source.sourceDomain, 'ai-act-service-desk.ec.europa.eu');
  assert.equal(base.source.documentDate, '2026-07-27');
  assert.equal(base.source.effectiveDate, null);
  assert.ok(base.source.revisionIdentifier.includes('Article 5'));
  assert.deepEqual(base.source.officialStatus, {
    status: 'curated_official', method: 'curated_library_membership', humanVerified: false
  });
});

test('receipt hash ignores object key insertion order', () => {
  const a = sealReceipt({
    claim: 'c', assertions: base.assertions, source: base.source,
    sealedAt: base.sealedAt, prevHash: base.prevHash, sequence: 1, supersedes: null
  });
  const shuffled = {
    sealedAt: base.sealedAt, supersedes: null, sequence: 1, prevHash: base.prevHash,
    source: {
      snapshotHash: base.source.snapshotHash, capturedAt: base.source.capturedAt,
      officialStatus: { humanVerified: base.source.officialStatus.humanVerified, method: base.source.officialStatus.method, status: base.source.officialStatus.status },
      revisionIdentifier: base.source.revisionIdentifier, effectiveDate: base.source.effectiveDate,
      documentDate: base.source.documentDate, provenanceType: base.source.provenanceType,
      sourceDomain: base.source.sourceDomain, publisher: base.source.publisher, title: base.source.title, url: base.source.url
    },
    assertions: base.assertions.map((x) => ({ support: x.support, coverage: x.coverage, conflicts: x.conflicts, conflict: x.conflict, quoteEnd: x.quoteEnd, quoteStart: x.quoteStart, quote: x.quote, verdict: x.verdict, text: x.text })),
    claim: 'c', schema: RECEIPT_SCHEMA
  };
  assert.equal(computeReceiptHash(shuffled), computeReceiptHash(a));
  const a2 = sealReceipt({
    claim: 'c', assertions: base.assertions, source: base.source,
    sealedAt: base.sealedAt, prevHash: base.prevHash, sequence: 1, supersedes: null
  });
  assert.equal(a2.hash, a.hash);
  assert.notEqual(a.hash, base.hash);

  for (const [field, value] of [['documentDate', '2000-01-01'], ['provenanceType', 'user_provided'], ['effectiveDate', '2030-01-01'], ['revisionIdentifier', 'edited'], ['sourceDomain', 'example.org']]) {
    const tampered = clone(base);
    tampered.source[field] = value;
    assert.notEqual(computeReceiptHash(tampered), base.hash, field + ' is covered by the receipt hash');
    assert.equal(verifyReceipt(tampered, { snapshotText: ex.source.text }).ok, false);
  }
  const statusTampered = clone(base);
  statusTampered.source.officialStatus.humanVerified = true;
  assert.equal(verifyReceipt(statusTampered, { snapshotText: ex.source.text }).ok, false);
});

test('verifyReceipt passes for an untouched receipt with snapshot', () => {
  const result = verifyReceipt(base, { snapshotText: ex.source.text });
  assert.equal(result.ok, true);
  assert.ok(result.checks.length >= 7);
  assert.ok(result.checks.every((c) => c.ok));
  assert.equal(result.computedHash, base.hash);
  assert.equal(verifyReceipt(base).checks.length, 5);
  assert.equal(result.checks.length, 7);
  const pack = buildVerificationPackage(base, ex.source.text);
  assert.equal(pack.schema, PACKAGE_SCHEMA);
  const unpacked = unpackVerificationPackage(pack);
  assert.equal(unpacked.receipt.hash, base.hash);
  assert.equal(unpacked.snapshotText, ex.source.text);
  const fromPackage = verifyReceipt(unpacked.receipt, { snapshotText: unpacked.snapshotText });
  assert.equal(fromPackage.ok, true);
  assert.equal(fromPackage.checks.length, 7);
  assert.equal(unpackVerificationPackage(base), null);
  assert.equal(unpackVerificationPackage({ ...pack, schema: 'other' }), null);
  assert.equal(unpackVerificationPackage([base]), null);
  assert.equal(unpackVerificationPackage({ schema: PACKAGE_SCHEMA, receipt: base, snapshotText: null }).snapshotText, null);
});

const tamperCases = [
  ['claim', (r) => { r.claim = r.claim + ' (edited)'; }],
  ['assertion text', (r) => { r.assertions[0].text = 'edited unit'; }],
  ['quote', (r) => { r.assertions[0].quote = r.assertions[0].quote.replace('infer emotions', 'infer emotion'); }],
  ['quoteStart', (r) => { r.assertions[0].quoteStart += 1; }],
  ['quoteEnd', (r) => { r.assertions[0].quoteEnd -= 1; }],
  ['verdict', (r) => { r.assertions[0].verdict = 'CONFLICT CUE'; }],
  ['conflicts', (r) => { r.assertions[0].conflicts = ['claim-negates']; }],
  ['coverage', (r) => { r.assertions[0].coverage = 1000; }],
  ['source url', (r) => { r.source.url = 'https://example.org/other'; }],
  ['source title', (r) => { r.source.title = 'edited title'; }],
  ['snapshotHash', (r) => { r.source.snapshotHash = 'f'.repeat(64); }],
  ['prevHash', (r) => { r.prevHash = 'f'.repeat(64); }],
  ['sequence', (r) => { r.sequence = 2; }],
  ['sealedAt', (r) => { r.sealedAt = '2030-01-01T00:00:00.000Z'; }],
  ['hash', (r) => { r.hash = 'a' + r.hash.slice(1); }],
  ['receiptId', (r) => { r.receiptId = 'r_0000000000000000'; }],
  ['schema', (r) => { r.schema = 'other.schema'; }],
  ['assertions removed', (r) => { r.assertions = []; }]
];

for (const [name, mutate] of tamperCases) {
  test('tampering the ' + name + ' breaks verification', () => {
    const copy = clone(base);
    mutate(copy);
    const result = verifyReceipt(copy, { snapshotText: ex.source.text });
    assert.equal(result.ok, false);
  });
}

test('the hash check specifically fails on a changed quote', () => {
  const copy = clone(base);
  copy.assertions[0].quote += 'x';
  const result = verifyReceipt(copy);
  assert.equal(result.checks.find((c) => c.id === 'hash').ok, false);
});

test('extra UI metadata outside the payload does not break verification', () => {
  const withMeta = { ...clone(base), supersededBy: 'r_something', bookmarked: true };
  assert.equal(computeReceiptHash(withMeta), base.hash);
  assert.equal(verifyReceipt(withMeta).ok, true);
});

test('verification fails when the snapshot text changed', () => {
  const result = verifyReceipt(base, { snapshotText: ex.source.text + '\n추가된 줄' });
  assert.equal(result.ok, false);
  assert.equal(result.checks.find((c) => c.id === 'snapshot').ok, false);
});

test('offset checks catch a shifted snapshot or wrong offsets', () => {
  const shifted = '\n' + ex.source.text;
  const result = verifyReceipt(base, { snapshotText: shifted });
  assert.equal(result.ok, false);
  assert.equal(result.checks.find((c) => c.id === 'quote-1').ok, false);
});

test('malformed inputs return ok false without throwing', () => {
  for (const bad of [null, undefined, {}, [], 'receipt', 42]) {
    const result = verifyReceipt(bad);
    assert.equal(result.ok, false);
    assert.ok(Array.isArray(result.checks));
  }
  const broken = clone(base);
  broken.assertions = [null, 'nope'];
  assert.doesNotThrow(() => verifyReceipt(broken, { snapshotText: ex.source.text }));
  assert.equal(verifyReceipt(broken, { snapshotText: ex.source.text }).ok, false);
});

test('sequence 1 must not carry a supersedes link and later receipts must supersede prevHash', () => {
  const badLink = clone(base);
  badLink.supersedes = 'a'.repeat(64);
  badLink.hash = computeReceiptHash(badLink);
  badLink.receiptId = receiptIdFromHash(badLink.hash);
  assert.equal(verifyReceipt(badLink).checks.find((c) => c.id === 'sequence').ok, false);

  const otherPrev = 'b'.repeat(64);
  const seqTwoWrongSupersedes = sealReceipt({
    claim: base.claim, assertions: base.assertions, source: base.source,
    sealedAt: base.sealedAt, prevHash: otherPrev, sequence: 2, supersedes: 'c'.repeat(64)
  });
  assert.equal(verifyReceipt(seqTwoWrongSupersedes).checks.find((c) => c.id === 'sequence').ok, false);
});

test('sequence and prevHash consistency rules hold', () => {
  const seqOneBad = clone(base);
  seqOneBad.prevHash = '1'.repeat(64);
  assert.equal(verifyReceipt(seqOneBad).checks.find((c) => c.id === 'sequence').ok, false);

  const seqTwoGenesis = sealReceipt({
    claim: base.claim, assertions: base.assertions, source: base.source,
    sealedAt: base.sealedAt, prevHash: GENESIS_HASH, sequence: 2, supersedes: base.hash
  });
  assert.equal(verifyReceipt(seqTwoGenesis).checks.find((c) => c.id === 'sequence').ok, false);
});

test('verifyChain accepts a linked pair and rejects a broken link or a sequence gap', () => {
  const change = changeFor('eu-ai-act-literacy');
  const ex2 = exampleById('eu-ai-act-literacy');
  const first = runBackcheck({ claimText: ex2.claim, source: ex2.source, sealedAt: ex2.sealedAt });
  const second = reissueAfterChange({
    previousReceipt: first.receipt, oldText: ex2.source.text, newText: change.text,
    source: { url: ex2.source.url, title: ex2.source.title, publisher: ex2.source.publisher, capturedAt: change.capturedAt },
    sealedAt: change.sealedAt
  });
  const good = verifyChain([first.receipt, second.receipt], { snapshots: [ex2.source.text, change.text] });
  assert.equal(good.ok, true);
  assert.ok(good.results.every((r) => r.ok));

  const broken = clone(second.receipt);
  broken.prevHash = 'c'.repeat(64);
  broken.hash = computeReceiptHash(broken);
  broken.receiptId = receiptIdFromHash(broken.hash);
  const badChain = verifyChain([first.receipt, broken]);
  assert.equal(badChain.ok, false);
  assert.equal(badChain.results[1].linkOk, false);

  const gap = clone(second.receipt);
  gap.sequence = 3;
  gap.hash = computeReceiptHash(gap);
  gap.receiptId = receiptIdFromHash(gap.hash);
  const gapChain = verifyChain([first.receipt, gap]);
  assert.equal(gapChain.ok, false);
  assert.equal(gapChain.results[1].linkOk, false);

  assert.equal(verifyChain([]).ok, false);
});

test('a NO SOURCE receipt verifies and records null quote fields', () => {
  const run = runBackcheck({ claimText: '도서관이 24시간 열려 있다고 하던데요.', source: null });
  assert.equal(run.receipt.assertions[0].verdict, 'NO SOURCE');
  assert.equal(run.receipt.source.provenanceType, null);
  assert.deepEqual(run.receipt.source.officialStatus, { status: 'not_applicable', method: 'none', humanVerified: false });
  const result = verifyReceipt(run.receipt);
  assert.equal(result.ok, true);
  const withEmptySnapshot = verifyReceipt(run.receipt, { snapshotText: '' });
  assert.equal(withEmptySnapshot.ok, true);

  const userRun = runBackcheck({
    claimText: 'The page says hello world.',
    source: { url: 'https://www.example.org/page', title: 'Example', publisher: 'Example', capturedAt: '2026-12-28T00:00:00Z', text: 'The page says hello world.' },
    sealedAt: '2026-12-28T00:00:00Z'
  });
  assert.equal(userRun.receipt.source.provenanceType, 'user_provided');
  assert.equal(userRun.receipt.source.sourceDomain, 'example.org');
  assert.equal(userRun.receipt.source.documentDate, null);
  assert.equal(userRun.receipt.source.effectiveDate, null);
  assert.deepEqual(userRun.receipt.source.officialStatus, { status: 'unverified', method: 'none', humanVerified: false });
  assert.equal(verifyReceipt(userRun.receipt, { snapshotText: 'The page says hello world.' }).ok, true);
});

test('snapshotHash is stable across calls and differs for different text', () => {
  assert.equal(snapshotHash(ex.source.text), snapshotHash(ex.source.text));
  assert.notEqual(snapshotHash(ex.source.text), snapshotHash(ex.source.text + ' '));
  assert.equal(snapshotHash(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});
