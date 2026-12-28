import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleById, changeFor } from '../examples/index.js';
import { runBackcheck, reissueAfterChange, hostOf, STEPS } from '../src/lib/engine.js';
import { verifyReceipt } from '../src/lib/receipt.js';
import { snapshotHash } from '../src/lib/receipt.js';

test('runBackcheck returns five steps with human-readable details', () => {
  const ex = exampleById('nist-voluntary');
  const run = runBackcheck({ claimText: '  ' + ex.claim + '  ', source: ex.source, sealedAt: ex.sealedAt });
  assert.equal(run.steps.length, 5);
  assert.deepEqual(run.steps.map((s) => s.id), STEPS.map((s) => s.id));
  assert.equal(run.steps[0].detail, ex.claim);
  assert.ok(run.steps[1].detail.includes('NIST'));
  assert.ok(/\d+ sentences, \d+ characters/.test(run.steps[2].detail));
  assert.ok(run.steps[3].detail.includes('1 assertion checked'));
  assert.ok(run.steps[4].detail.includes(run.receipt.receiptId));
  assert.ok(run.steps.every((s) => s.status === 'done'));
  assert.equal(run.snapshot.hash, snapshotHash(ex.source.text));
  assert.equal(run.snapshot.chars, ex.source.text.length);
});

test('runBackcheck marks the source and reading steps skipped without a source', () => {
  const run = runBackcheck({ claimText: 'The library opens at 8 AM.', source: null, sealedAt: '2026-12-28T02:00:00Z' });
  assert.equal(run.verdict, 'NO SOURCE');
  assert.equal(run.steps[1].status, 'skipped');
  assert.equal(run.steps[1].detail, 'No source attached');
  assert.equal(run.steps[2].status, 'skipped');
  assert.equal(run.steps[2].detail, 'Nothing to read');
  assert.equal(run.snapshot, null);
  assert.equal(run.receipt.source.snapshotHash, null);
  assert.equal(run.receipt.sealedAt, '2026-12-28T02:00:00Z');
});

test('a custom claim against a curated source seals a verifiable receipt', () => {
  const ex = exampleById('korea-ai-admin-training');
  const run = runBackcheck({
    claimText: '공공기관의 장은 소속 공무원 및 임직원을 대상으로 인공지능 교육을 실시하여야 한다.',
    source: ex.source,
    sealedAt: '2026-12-28T02:05:00Z'
  });
  assert.equal(run.verdict, 'QUOTED');
  assert.equal(run.receipt.sequence, 1);
  assert.equal(verifyReceipt(run.receipt, { snapshotText: ex.source.text }).ok, true);
  assert.notEqual(run.receipt.receiptId, runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt }).receipt.receiptId);
});

test('multiple assertions in one claim each get their own verdict in the receipt', () => {
  const ex = exampleById('eu-ai-act-emotion');
  const run = runBackcheck({
    claimText: 'The AI Act prohibits using AI to infer emotions in workplaces and education institutions, except for medical or safety reasons. The AI Act bans all real-time remote biometric identification in publicly accessible spaces for law enforcement.',
    source: ex.source,
    sealedAt: '2026-12-28T02:10:00Z'
  });
  assert.equal(run.receipt.assertions.length, 2);
  assert.deepEqual(run.receipt.assertions.map((a) => a.verdict), ['QUOTED', 'CONFLICT CUE']);
  assert.equal(run.verdict, 'CONFLICT CUE');
  assert.equal(verifyReceipt(run.receipt, { snapshotText: ex.source.text }).ok, true);
  assert.ok(run.steps[3].detail.includes('2 assertions checked'));
});

test('reissueAfterChange reports a shifted quote and chains the receipt', () => {
  const ex = exampleById('eu-ai-act-emotion');
  const first = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const prefix = 'Note: this page was updated.\n';
  const newText = prefix + ex.source.text;
  const next = reissueAfterChange({
    previousReceipt: first.receipt,
    oldText: ex.source.text,
    newText,
    source: { url: ex.source.url, title: ex.source.title, publisher: ex.source.publisher, capturedAt: '2026-12-28T02:20:00Z' },
    sealedAt: '2026-12-28T02:21:00Z'
  });
  assert.equal(next.change.status, 'quote-shifted');
  assert.equal(next.change.quoteChecks[0].status, 'shifted');
  assert.ok(next.changeSummary.detail.includes('moved'));
  assert.equal(next.receipt.sequence, 2);
  assert.equal(next.receipt.prevHash, first.receipt.hash);
  assert.equal(next.verdict, 'QUOTED');
  assert.equal(verifyReceipt(next.receipt, { snapshotText: newText }).ok, true);
  assert.equal(next.receipt.assertions[0].quoteStart, first.receipt.assertions[0].quoteStart + prefix.length);
});

test('reissueAfterChange falls back to the previous source metadata', () => {
  const ex = exampleById('oecd-digital-inclusion');
  const first = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const next = reissueAfterChange({
    previousReceipt: first.receipt,
    oldText: ex.source.text,
    newText: ex.source.text,
    sealedAt: '2026-12-28T02:30:00Z'
  });
  assert.equal(next.receipt.source.url, ex.source.url);
  assert.equal(next.receipt.source.title, ex.source.title);
  assert.equal(next.receipt.source.publisher, ex.source.publisher);
  assert.equal(next.receipt.source.sourceDomain, ex.source.sourceDomain);
  assert.equal(next.receipt.source.provenanceType, 'curated_official');
  assert.equal(next.receipt.source.documentDate, ex.source.documentDate);
  assert.equal(next.receipt.source.effectiveDate, ex.source.effectiveDate);
  assert.equal(next.receipt.source.revisionIdentifier, ex.source.revisionIdentifier);
  assert.equal(next.change.snapshotChanged, false);
  assert.equal(next.changeSummary, null);
});

test('reissueAfterChange uses the change fixture for eu-ai-act-literacy', () => {
  const ex = exampleById('eu-ai-act-literacy');
  const change = changeFor('eu-ai-act-literacy');
  const first = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const next = reissueAfterChange({
    previousReceipt: first.receipt, oldText: ex.source.text, newText: change.text,
    source: {
      url: ex.source.url, title: ex.source.title, publisher: ex.source.publisher, capturedAt: change.capturedAt,
      sourceDomain: change.sourceDomain, provenanceType: change.provenanceType,
      documentDate: change.documentDate, effectiveDate: change.effectiveDate,
      revisionIdentifier: change.revisionIdentifier
    },
    sealedAt: change.sealedAt
  });
  assert.equal(next.changeSummary.headline, 'Source changed after this receipt');
  assert.ok(next.changeSummary.detail.includes('no longer on the page'));
  assert.equal(next.receipt.sealedAt, change.sealedAt);
  assert.equal(next.receipt.source.capturedAt, change.capturedAt);
  assert.equal(next.receipt.source.documentDate, '2026-07-27');
  assert.equal(next.receipt.source.effectiveDate, null);
  assert.ok(next.receipt.source.revisionIdentifier.includes('Regulation (EU) 2026/1744'));
  assert.equal(next.verdict, 'CONFLICT CUE');
  assert.deepEqual(next.receipt.assertions[0].conflicts, ['source-negates']);
});

test('hostOf normalizes domains and tolerates bad input', () => {
  assert.equal(hostOf('https://www.gov.uk/government/news/x'), 'gov.uk');
  assert.equal(hostOf('https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-4'), 'ai-act-service-desk.ec.europa.eu');
  assert.equal(hostOf('not a url'), '');
  assert.equal(hostOf(null), '');
});
