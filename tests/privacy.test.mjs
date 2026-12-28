import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Hex } from '../src/lib/sha256.js';
import {
  SHARE_TOKEN_BYTES, OWNER_KEY_BYTES, SHARE_TOKEN_PATTERN, OWNER_KEY_PATTERN,
  OWNER_KEY_LOSS_NOTICE, SHARE_CONSENT_NOTICE, PACKAGE_DISCLOSURE_NOTICE,
  secureRandomBytes, generateShareToken, generateOwnerKey, hashShareToken, hashOwnerKey,
  constantTimeEqual, verifyShareToken, verifyOwnerKey, hasActiveShare, canReadSharedReceipt,
  authorizeOwner, mintShareGrant, rotateShareGrant, revokeShareGrant, mintOwnerKey,
  planOwnerDelete, planRetention, redactAuditText, scrubAuditEvent
} from '../src/lib/privacy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fill(byte) {
  return (length) => new Uint8Array(length).fill(byte);
}

function hex(byte, count) {
  return byte.toString(16).padStart(2, '0').repeat(count);
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2027-02-01T00:00:00.000Z');
const iso = (agoMs) => new Date(NOW - agoMs).toISOString();

test('share tokens carry 128 bits and owner keys carry 256 bits from a secure source', () => {
  assert.equal(SHARE_TOKEN_BYTES, 16);
  assert.equal(OWNER_KEY_BYTES, 32);
  const token = generateShareToken(fill(0x0a));
  assert.equal(token, 's_' + hex(0x0a, 16));
  assert.match(token, SHARE_TOKEN_PATTERN);
  const key = generateOwnerKey(fill(0x0b));
  assert.equal(key, 'o_' + hex(0x0b, 32));
  assert.match(key, OWNER_KEY_PATTERN);
  const real = new Set();
  for (let i = 0; i < 20; i++) {
    const t = generateShareToken();
    assert.match(t, SHARE_TOKEN_PATTERN);
    real.add(t);
  }
  assert.equal(real.size, 20);
});

test('random generation throws when no secure source exists instead of falling back', () => {
  assert.throws(() => secureRandomBytes(16, () => new Uint8Array(3)), /wrong number of bytes/);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    assert.throws(() => generateShareToken(), /secure random source/);
    assert.throws(() => generateOwnerKey(), /secure random source/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
  }
});

test('tokens and owner keys are stored only as SHA-256 hashes', () => {
  const token = 's_' + hex(0x1c, 16);
  const key = 'o_' + hex(0x2d, 32);
  assert.equal(hashShareToken(token), sha256Hex(token));
  assert.equal(hashOwnerKey(key), sha256Hex(key));
  assert.equal(hashShareToken('not-a-token'), null);
  assert.equal(hashShareToken('s_short'), null);
  assert.equal(hashOwnerKey('o_' + 'a'.repeat(32)), null);
  assert.equal(hashOwnerKey(null), null);

  const grant = mintShareGrant({ consent: true, now: 1000, randomSource: fill(0x33) });
  assert.equal(grant.token, 's_' + hex(0x33, 16));
  assert.equal(grant.record.shareTokenHash, sha256Hex(grant.token));
  assert.equal(grant.record.shareCreatedAt, 1000);
  assert.equal('shareToken' in grant.record, false);
  assert.equal(JSON.stringify(grant.record).includes(grant.token), false);

  const owner = mintOwnerKey({ randomSource: fill(0x44) });
  assert.equal(owner.ownerKey, 'o_' + hex(0x44, 32));
  assert.equal(owner.ownerKeyHash, sha256Hex(owner.ownerKey));
  assert.equal(JSON.stringify({ ownerKeyHash: owner.ownerKeyHash }).includes(owner.ownerKey), false);
});

test('constantTimeEqual and verification helpers reject wrong, missing and malformed values', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  assert.equal(constantTimeEqual(a, a), true);
  assert.equal(constantTimeEqual(a, b), false);
  assert.equal(constantTimeEqual(a, a.slice(0, 63)), false);
  assert.equal(constantTimeEqual('', ''), true);
  assert.equal(constantTimeEqual(a, null), false);

  const token = 's_' + hex(0x55, 16);
  const tokenHash = sha256Hex(token);
  assert.equal(verifyShareToken(token, tokenHash), true);
  assert.equal(verifyShareToken('s_' + hex(0x56, 16), tokenHash), false);
  assert.equal(verifyShareToken(token, 'not-a-hash'), false);
  assert.equal(verifyShareToken(undefined, tokenHash), false);

  const key = 'o_' + hex(0x66, 32);
  const keyHash = sha256Hex(key);
  assert.equal(verifyOwnerKey(key, keyHash), true);
  assert.equal(verifyOwnerKey('o_' + hex(0x67, 32), keyHash), false);
  assert.equal(verifyOwnerKey(key, ''), false);
});

test('share grants require consent and the lifecycle revoke and rotate invalidate old links', () => {
  assert.throws(() => mintShareGrant({ now: 5 }), /consent/);
  assert.throws(() => mintShareGrant({ consent: false, now: 5 }), /consent/);
  assert.throws(() => mintShareGrant({ consent: 'yes', now: 5 }), /consent/);

  const first = mintShareGrant({ consent: true, now: 5, randomSource: fill(0x71) });
  const row = { receiptId: 'r_0123456789abcdef', ...first.record };
  assert.equal(hasActiveShare(row), true);
  assert.equal(canReadSharedReceipt(row, first.token), true);
  assert.equal(canReadSharedReceipt(row, 's_' + hex(0x72, 16)), false);
  assert.equal(canReadSharedReceipt(row, ''), false);
  assert.equal(canReadSharedReceipt(null, first.token), false);
  assert.equal(canReadSharedReceipt({ receiptId: row.receiptId }, first.token), false);

  const second = rotateShareGrant({ now: 6, randomSource: fill(0x73) });
  const rotated = { ...row, ...second.record };
  assert.equal(canReadSharedReceipt(rotated, first.token), false);
  assert.equal(canReadSharedReceipt(rotated, second.token), true);

  const revoked = { ...rotated, ...revokeShareGrant({ now: 7 }) };
  assert.equal(hasActiveShare(revoked), false);
  assert.equal(canReadSharedReceipt(revoked, second.token), false);
  assert.equal(revoked.shareRevokedAt, 7);
});

test('owner authorization fails closed for missing hashes and wrong keys', () => {
  const owner = mintOwnerKey({ randomSource: fill(0x81) });
  const row = { receiptId: 'r_0123456789abcdef', ownerKeyHash: owner.ownerKeyHash };
  assert.equal(authorizeOwner(row, owner.ownerKey), true);
  assert.equal(authorizeOwner(row, 'o_' + hex(0x82, 32)), false);
  assert.equal(authorizeOwner({ receiptId: row.receiptId }, owner.ownerKey), false);
  assert.equal(authorizeOwner(null, owner.ownerKey), false);
});

test('planOwnerDelete removes the receipt and run, keeps a shared snapshot, and prunes watches', () => {
  const owner = mintOwnerKey({ randomSource: fill(0x91) });
  const otherOwner = mintOwnerKey({ randomSource: fill(0x92) });
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const base = {
    receipts: [
      { _id: 'recA', receiptId: 'r_aaaaaaaaaaaaaaaa', hash: hashA, runId: 'runA', snapshotId: 'snapShared', sourceId: 'src1', ownerKeyHash: owner.ownerKeyHash, sealedAt: iso(DAY) },
      { _id: 'recB', receiptId: 'r_bbbbbbbbbbbbbbbb', hash: hashB, runId: 'runB', snapshotId: 'snapShared', sourceId: 'src1', ownerKeyHash: otherOwner.ownerKeyHash, sealedAt: iso(DAY) }
    ],
    runs: [
      { _id: 'runA', receiptId: 'r_aaaaaaaaaaaaaaaa' },
      { _id: 'runOrphanLink', receiptId: 'r_aaaaaaaaaaaaaaaa' },
      { _id: 'runB', receiptId: 'r_bbbbbbbbbbbbbbbb' }
    ],
    snapshots: [
      { _id: 'snapShared', sourceId: 'src1' },
      { _id: 'snapB', sourceId: 'src1' }
    ],
    watches: [
      { _id: 'wBoth', sourceId: 'src1', receiptHashes: [hashA, hashB] },
      { _id: 'wOnlyA', sourceId: 'src1', receiptHashes: [hashA] },
      { _id: 'wOther', sourceId: 'src2', receiptHashes: [hashB] }
    ]
  };

  const shared = planOwnerDelete(base, { receiptId: 'r_aaaaaaaaaaaaaaaa', ownerKey: owner.ownerKey });
  assert.equal(shared.ok, true);
  assert.deepEqual(shared.deleteReceiptIds, ['recA']);
  assert.deepEqual(shared.deleteRunIds.sort(), ['runA', 'runOrphanLink']);
  assert.deepEqual(shared.deleteSnapshotIds, []);
  assert.deepEqual(shared.deleteWatchIds, ['wOnlyA']);
  assert.deepEqual(shared.watchUpdates, [{ watchId: 'wBoth', receiptHashes: [hashB] }]);

  const solo = {
    ...base,
    receipts: [{ _id: 'recA', receiptId: 'r_aaaaaaaaaaaaaaaa', hash: hashA, runId: 'runA', snapshotId: 'snapSolo', sourceId: 'src9', ownerKeyHash: owner.ownerKeyHash, sealedAt: iso(DAY) }],
    snapshots: [{ _id: 'snapSolo', sourceId: 'src9' }],
    watches: []
  };
  const unique = planOwnerDelete(solo, { receiptId: 'r_aaaaaaaaaaaaaaaa', ownerKey: owner.ownerKey });
  assert.equal(unique.ok, true);
  assert.deepEqual(unique.deleteSnapshotIds, ['snapSolo']);
  assert.deepEqual(unique.deleteWatchIds, []);

  assert.deepEqual(planOwnerDelete(base, { receiptId: 'r_ffffffffffffffff', ownerKey: owner.ownerKey }), { ok: false, reason: 'not_found' });
  assert.deepEqual(planOwnerDelete(base, { receiptId: 'r_aaaaaaaaaaaaaaaa', ownerKey: otherOwner.ownerKey }), { ok: false, reason: 'not_found' });
  assert.deepEqual(planOwnerDelete(base, { receiptId: 'r_aaaaaaaaaaaaaaaa', ownerKey: '' }), { ok: false, reason: 'not_found' });

  const legacy = { ...solo, receipts: [{ ...solo.receipts[0], ownerKeyHash: undefined }] };
  assert.deepEqual(planOwnerDelete(legacy, { receiptId: 'r_aaaaaaaaaaaaaaaa', ownerKey: owner.ownerKey }), { ok: false, reason: 'not_found' });
});

function retentionFixture() {
  const hash = (ch) => ch.repeat(64);
  const sharedHash = sha256Hex('s_' + 'a'.repeat(32));
  return {
    runs: [
      { _id: 'runBoundary', createdAt: NOW - 30 * DAY, step: 'receipt' },
      { _id: 'runOldFailed', createdAt: NOW - 45 * DAY, step: 'failed', error: 'boom' },
      { _id: 'runFresh', createdAt: NOW - 29 * DAY, step: 'receipt' }
    ],
    receipts: [
      { _id: 'recUnsharedOld', receiptId: 'r_0000000000000001', hash: hash('1'), sealedAt: iso(40 * DAY), snapshotId: 'snapOld', sourceId: 'srcOld' },
      { _id: 'recUnsharedBoundary', receiptId: 'r_0000000000000002', hash: hash('2'), sealedAt: iso(30 * DAY), snapshotId: 'snapBoundary', sourceId: 'srcBoundary' },
      { _id: 'recUnsharedFresh', receiptId: 'r_0000000000000003', hash: hash('3'), sealedAt: iso(10 * DAY), snapshotId: 'snapFresh', sourceId: 'srcFresh' },
      { _id: 'recSharedOld', receiptId: 'r_0000000000000004', hash: hash('4'), sealedAt: iso(120 * DAY), snapshotId: 'snapShared', sourceId: 'srcShared', shareTokenHash: sharedHash, shareCreatedAt: NOW - 100 * DAY },
      { _id: 'recRevokedOld', receiptId: 'r_0000000000000005', hash: hash('5'), sealedAt: iso(50 * DAY), snapshotId: 'snapRevoked', sourceId: 'srcRevoked', shareTokenHash: sharedHash, shareCreatedAt: NOW - 40 * DAY, shareRevokedAt: NOW - 20 * DAY },
      { _id: 'recWatchSnapOld', receiptId: 'r_0000000000000006', hash: hash('6'), sealedAt: iso(35 * DAY), snapshotId: 'snapWatchKept', sourceId: 'srcKeepWithWatch' }
    ],
    snapshots: [
      { _id: 'snapOld', sourceId: 'srcOld' },
      { _id: 'snapBoundary', sourceId: 'srcBoundary' },
      { _id: 'snapFresh', sourceId: 'srcFresh' },
      { _id: 'snapShared', sourceId: 'srcShared' },
      { _id: 'snapRevoked', sourceId: 'srcRevoked' },
      { _id: 'snapOrphan', sourceId: 'srcOrphanOnly' },
      { _id: 'snapWatchKept', sourceId: 'srcKeepWithWatch' }
    ],
    watches: [
      { _id: 'wDead', sourceId: 'srcOld', receiptHashes: [hash('1')] },
      { _id: 'wMixed', sourceId: 'srcShared', receiptHashes: [hash('1'), hash('4')] },
      { _id: 'wShared', sourceId: 'srcShared', receiptHashes: [hash('4')] },
      { _id: 'wKeepWithWatch', sourceId: 'srcKeepWithWatch', receiptHashes: [hash('4')] }
    ],
    sources: [
      { _id: 'srcOld' },
      { _id: 'srcBoundary' },
      { _id: 'srcFresh' },
      { _id: 'srcShared' },
      { _id: 'srcRevoked' },
      { _id: 'srcOrphanOnly' },
      { _id: 'srcKeepWithWatch' },
      { _id: 'srcGrace', lastSnapshotDeletedAt: NOW - 10 * DAY },
      { _id: 'srcGraceExpired', lastSnapshotDeletedAt: NOW - 31 * DAY }
    ]
  };
}

test('planRetention applies the 30-day run, unshared receipt, and snapshot rules', () => {
  const plan = planRetention(retentionFixture(), { now: NOW });
  assert.deepEqual(plan.deleteRunIds.sort(), ['runBoundary', 'runOldFailed']);
  assert.deepEqual(plan.deleteReceiptIds.sort(), ['recRevokedOld', 'recUnsharedBoundary', 'recUnsharedOld', 'recWatchSnapOld']);
  assert.deepEqual(plan.deleteSnapshotIds.sort(), ['snapBoundary', 'snapOld', 'snapOrphan', 'snapRevoked', 'snapWatchKept']);
  assert.equal(plan.deleteSnapshotIds.includes('snapShared'), false);
  assert.equal(plan.deleteSnapshotIds.includes('snapFresh'), false);
  assert.equal(plan.deleteReceiptIds.includes('recSharedOld'), false);
  assert.equal(plan.deleteReceiptIds.includes('recUnsharedFresh'), false);
});

test('planRetention cleans watches and sources and starts the 30-day source clock', () => {
  const plan = planRetention(retentionFixture(), { now: NOW });
  assert.deepEqual(plan.deleteWatchIds.sort(), ['wDead']);
  assert.deepEqual(plan.watchUpdates, [{ watchId: 'wMixed', receiptHashes: ['4'.repeat(64)] }]);
  assert.deepEqual(plan.deleteSourceIds.sort(), ['srcBoundary', 'srcGraceExpired', 'srcOld', 'srcOrphanOnly', 'srcRevoked']);
  assert.deepEqual(plan.sourceUpdates, [{ sourceId: 'srcKeepWithWatch', lastSnapshotDeletedAt: NOW }]);
  assert.equal(plan.deleteSourceIds.includes('srcShared'), false);
  assert.equal(plan.deleteSourceIds.includes('srcFresh'), false);
  assert.equal(plan.deleteSourceIds.includes('srcKeepWithWatch'), false);
  assert.equal(plan.deleteSourceIds.includes('srcGrace'), false);
  assert.equal(plan.deleteSourceIds.includes('srcGraceExpired'), true);
});

test('planRetention keeps a snapshot while any surviving receipt references it', () => {
  const fixture = retentionFixture();
  fixture.receipts.find((r) => r._id === 'recUnsharedOld').snapshotId = 'snapFresh';
  const plan = planRetention(fixture, { now: NOW });
  assert.ok(plan.deleteReceiptIds.includes('recUnsharedOld'));
  assert.equal(plan.deleteSnapshotIds.includes('snapFresh'), false);
  assert.ok(plan.deleteSnapshotIds.includes('snapOrphan'));
});

test('a source whose snapshots were deleted in the same cleanup is removed with the last reference', () => {
  const plan = planRetention({
    runs: [],
    receipts: [],
    snapshots: [{ _id: 'snapOnly', sourceId: 'srcOnly' }],
    watches: [],
    sources: [{ _id: 'srcOnly' }]
  }, { now: NOW });
  assert.deepEqual(plan.deleteSnapshotIds, ['snapOnly']);
  assert.deepEqual(plan.deleteSourceIds, ['srcOnly']);
});

test('scrubAuditEvent drops PII, claim text, secrets, and nested values', () => {
  const event = {
    type: 'share.created',
    at: 1700000000000,
    receiptId: 'r_0123456789abcdef',
    actor: 'owner',
    result: 'shared',
    sourceDomain: 'example.org',
    claim: 'my private claim text',
    quote: 'a quoted sentence',
    snapshotText: 'the whole page',
    shareToken: 's_' + 'a'.repeat(32),
    ownerKey: 'o_' + 'b'.repeat(64),
    url: 'https://example.org/secret?token=abc',
    extra: { nested: true },
    counts: { deleted: 2, kept: 0, note: 'secret claim', nested: { a: 1 } }
  };
  const clean = scrubAuditEvent(event);
  assert.deepEqual(Object.keys(clean).sort(), ['actor', 'at', 'counts', 'receiptId', 'result', 'sourceDomain', 'type']);
  assert.deepEqual(clean.counts, { deleted: 2, kept: 0 });
  const text = JSON.stringify(clean);
  for (const secret of ['private claim', 'quoted sentence', 'whole page', 's_aaaaaaaa', 'o_bbbbbbbb', 'secret?token', 'secret claim']) {
    assert.equal(text.includes(secret), false, 'scrubbed event leaks ' + secret);
  }
  assert.equal(scrubAuditEvent({ type: 'x', receiptId: 'not a receipt id' }).receiptId, undefined);
  assert.equal(scrubAuditEvent({ type: 'x', sourceDomain: 'https://example.org/path' }).sourceDomain, undefined);
  assert.equal(scrubAuditEvent({ type: 'x', at: NaN, counts: { n: Infinity } }).counts.n, undefined);
  assert.deepEqual(scrubAuditEvent(null), {});
  assert.deepEqual(scrubAuditEvent(['type']), {});
});

test('redactAuditText masks URLs, tokens, owner keys, and email and caps length', () => {
  const token = 's_' + 'ab'.repeat(16);
  const key = 'o_' + 'cd'.repeat(32);
  const out = redactAuditText('see https://example.org/a?token=1 plus ' + token + ' and ' + key + ' mail a.person@example.co');
  assert.equal(out.includes('example.org'), false);
  assert.equal(out.includes(token), false);
  assert.equal(out.includes(key), false);
  assert.equal(out.includes('a.person@example.co'), false);
  assert.ok(out.includes('[url]'));
  assert.ok(out.includes('[share-token]'));
  assert.ok(out.includes('[owner-key]'));
  assert.ok(out.includes('[email]'));
  const capped = redactAuditText('x'.repeat(500), 50);
  assert.equal(capped.length, 50);
  assert.ok(capped.endsWith('...'));
});

test('privacy notices match docs/privacy.md and the gate table keeps 13 rows', () => {
  const policy = fs.readFileSync(path.join(root, 'docs/privacy.md'), 'utf8');
  assert.ok(policy.includes(OWNER_KEY_LOSS_NOTICE));
  assert.ok(policy.includes(SHARE_CONSENT_NOTICE));
  assert.ok(policy.includes(PACKAGE_DISCLOSURE_NOTICE));
  const gate = policy.split('## Pre-launch privacy gate')[1].split('## Change history')[0];
  const rows = gate.split('\n').filter((line) => line.startsWith('|') && !/^\|\s*-+/.test(line) && !line.startsWith('| Gate item'));
  assert.equal(rows.length, 13);
});
