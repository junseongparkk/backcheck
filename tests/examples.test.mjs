import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, CHANGE_SCENARIOS, exampleById, changeFor, sourceCatalog } from '../examples/index.js';
import { analyzeClaim, summarize, verifyQuoteOffsets, VERDICT } from '../src/lib/matcher.js';
import { runBackcheck, reissueAfterChange, STEPS } from '../src/lib/engine.js';
import { verifyReceipt, verifyChain, snapshotHash, receiptIdFromHash, GENESIS_HASH } from '../src/lib/receipt.js';
import { assessChange } from '../src/lib/diff.js';

test('there are eight curated AI governance examples with unique ids and official sources', () => {
  assert.equal(EXAMPLES.length, 8);
  assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, 8);
  const languages = new Set();
  for (const ex of EXAMPLES) {
    languages.add(ex.lang);
    assert.match(ex.source.url, /^https:\/\//);
    assert.ok(ex.source.title.length > 0);
    assert.ok(ex.source.publisher.length > 0);
    assert.match(ex.source.capturedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.ok(ex.source.text.length > 200);
    assert.ok(ex.note.length > 0);
    assert.equal(ex.source.provenanceType, 'curated_official');
    assert.match(ex.source.sourceDomain, /^[a-z0-9.-]+$/);
    assert.equal(ex.source.url.includes(ex.source.sourceDomain), true);
    if (ex.source.documentDate !== null) assert.match(ex.source.documentDate, /^\d{4}(-\d{2}-\d{2})?$/);
    if (ex.source.effectiveDate !== null) assert.match(ex.source.effectiveDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(ex.source.revisionIdentifier === null || typeof ex.source.revisionIdentifier === 'string');
    assert.ok(exampleById(ex.id) === ex);
  }
  assert.deepEqual([...languages].sort(), ['en', 'ko']);
  const catalog = sourceCatalog();
  assert.equal(catalog.length, 7);
  assert.equal(new Set(catalog.map((s) => s.url)).size, 7);
});

test('the verdict distribution is three QUOTED, four CONFLICT CUE, and one NO MATCHING LINE', () => {
  const counts = {};
  for (const ex of EXAMPLES) counts[ex.expect.verdict] = (counts[ex.expect.verdict] || 0) + 1;
  assert.deepEqual(counts, { QUOTED: 3, 'CONFLICT CUE': 4, 'NO MATCHING LINE': 1 });
});

test('the example library covers the EU AI Act, Korean AI statutes, NIST, OECD, and the UK AI Security Institute', () => {
  const urls = EXAMPLES.map((ex) => ex.source.url);
  assert.ok(urls.some((u) => u.includes('ai-act-service-desk.ec.europa.eu') && u.endsWith('/article-4')));
  assert.ok(urls.some((u) => u.includes('ai-act-service-desk.ec.europa.eu') && u.endsWith('/article-5')));
  assert.ok(urls.some((u) => u.includes('law.go.kr') && u.includes('lsId=013792')));
  assert.ok(urls.some((u) => u.includes('law.go.kr') && u.includes('lsiSeq=282791')));
  assert.ok(urls.some((u) => u.includes('nist.gov/itl/ai-risk-management-framework')));
  assert.ok(urls.some((u) => u.includes('legalinstruments.oecd.org/en/instruments/OECD-LEGAL-0449')));
  assert.ok(urls.some((u) => u.includes('gov.uk/government/news/uk-drives-global-conversation-on-ai-safety')));
});

for (const ex of EXAMPLES) {
  test('example ' + ex.id + ' produces ' + ex.expect.verdict + ' with an exact quote', () => {
    const result = analyzeClaim(ex.claim, ex.source.text);
    assert.equal(result.assertions.length, 1);
    const a = result.assertions[0];
    assert.equal(a.verdict, ex.expect.verdict);
    for (const needle of ex.expect.quoteIncludes || []) assert.ok(a.quote.includes(needle), 'quote includes ' + needle);
    for (const kind of ex.expect.conflicts || []) assert.ok(a.conflicts.includes(kind), 'conflict includes ' + kind);
    assert.equal(verifyQuoteOffsets(a, ex.source.text), true);
    assert.equal(ex.source.text.slice(a.quoteStart, a.quoteEnd), a.quote);
    assert.equal(summarize(result.assertions), ex.expect.verdict);
    assert.ok(a.coverage >= 0 && a.coverage <= 1000);
    assert.ok(a.support >= 0 && a.support <= 1000);
  });

  test('example ' + ex.id + ' seals a receipt that verifies against its snapshot', () => {
    const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
    assert.deepEqual(run.steps.map((s) => s.id), STEPS.map((s) => s.id));
    assert.deepEqual(run.steps.map((s) => s.label), ['Heard', 'Found source', 'Reading', 'Matching', 'Receipt']);
    assert.equal(run.verdict, ex.expect.verdict);
    assert.equal(run.receipt.sequence, 1);
    assert.equal(run.receipt.prevHash, GENESIS_HASH);
    assert.equal(run.receipt.supersedes, null);
    assert.equal(run.receipt.receiptId, receiptIdFromHash(run.receipt.hash));
    assert.match(run.receipt.hash, /^[0-9a-f]{64}$/);
    assert.equal(run.receipt.source.snapshotHash, snapshotHash(ex.source.text));
    assert.equal(run.receipt.source.url, ex.source.url);
    assert.equal(run.receipt.source.sourceDomain, ex.source.sourceDomain);
    assert.equal(run.receipt.source.provenanceType, 'curated_official');
    assert.equal(run.receipt.source.documentDate, ex.source.documentDate);
    assert.equal(run.receipt.source.effectiveDate, ex.source.effectiveDate);
    assert.equal(run.receipt.source.revisionIdentifier, ex.source.revisionIdentifier);
    assert.deepEqual(run.receipt.source.officialStatus, {
      status: 'curated_official', method: 'curated_library_membership', humanVerified: false
    });
    assert.equal(run.snapshot.hash, snapshotHash(ex.source.text));
    const verified = verifyReceipt(run.receipt, { snapshotText: ex.source.text });
    assert.equal(verified.ok, true, JSON.stringify(verified.checks.filter((c) => !c.ok)));
    assert.equal(verified.computedHash, run.receipt.hash);
    const again = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
    assert.equal(again.receipt.hash, run.receipt.hash);
    assert.equal(again.receipt.receiptId, run.receipt.receiptId);
  });
}

test('eu-ai-act-literacy quote is the pre-amendment sufficient-level sentence', () => {
  const ex = exampleById('eu-ai-act-literacy');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const quote = run.receipt.assertions[0].quote;
  assert.ok(quote.startsWith('Providers and deployers of AI systems shall take measures to ensure'));
  assert.ok(quote.includes('sufficient level of AI literacy of their staff'));
  assert.equal(quote.includes('does not require'), false);
});

test('eu-ai-act-biometrics points at the real-time biometric identification exception', () => {
  const ex = exampleById('eu-ai-act-biometrics');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const quote = run.receipt.assertions[0].quote;
  assert.ok(quote.includes('remote biometric identification systems in publicly accessible spaces'));
  assert.ok(quote.includes('unless and in so far as such use is strictly necessary'));
});

test('korea-ai-admin-training reads the duty sentence from Article 28(1)', () => {
  const ex = exampleById('korea-ai-admin-training');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const quote = run.receipt.assertions[0].quote;
  assert.ok(quote.includes('제28조(인공지능 활용 역량 강화)'));
  assert.ok(quote.includes('교육을 실시하여야 한다'));
  assert.deepEqual(run.receipt.assertions[0].conflicts, ['optional-vs-obligation']);
});

test('the EU AI Act Article 4 change scenario detects the gone quote, diffs the page, and reissues a conflicting receipt', () => {
  assert.deepEqual(Object.keys(CHANGE_SCENARIOS), ['eu-ai-act-literacy']);
  const ex = exampleById('eu-ai-act-literacy');
  const change = changeFor('eu-ai-act-literacy');
  assert.ok(change);
  assert.equal(change.exampleId, ex.id);
  assert.notEqual(change.text, ex.source.text);
  assert.ok(change.note.includes('Regulation (EU) 2026/1744'));

  const first = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const assessment = assessChange({ receipt: first.receipt, oldText: ex.source.text, newText: change.text });
  assert.equal(assessment.snapshotChanged, true);
  assert.equal(assessment.status, 'quote-gone');
  assert.equal(assessment.quoteChecks[0].status, 'gone');
  assert.ok(assessment.removedCount >= 2);
  assert.ok(assessment.addedCount >= 2);
  assert.ok(assessment.diff.some((op) => op.type === 'removed' && op.text.includes('sufficient level of AI literacy')));
  assert.ok(assessment.diff.some((op) => op.type === 'removed' && op.text.includes('12 July 2024')));
  assert.ok(assessment.diff.some((op) => op.type === 'added' && op.text.includes('support the development of AI literacy')));
  assert.ok(assessment.diff.some((op) => op.type === 'added' && op.text.includes('does not require providers or deployers to guarantee any specific level of AI literacy')));
  assert.ok(assessment.diff.some((op) => op.type === 'added' && op.text.includes('27 July 2026')));
  assert.equal(change.text.includes('sufficient level'), false);

  const next = reissueAfterChange({
    previousReceipt: first.receipt,
    oldText: ex.source.text,
    newText: change.text,
    source: {
      url: ex.source.url, title: ex.source.title, publisher: ex.source.publisher, capturedAt: change.capturedAt,
      sourceDomain: change.sourceDomain, provenanceType: change.provenanceType,
      documentDate: change.documentDate, effectiveDate: change.effectiveDate,
      revisionIdentifier: change.revisionIdentifier
    },
    sealedAt: change.sealedAt
  });
  assert.equal(next.receipt.sequence, 2);
  assert.equal(next.receipt.prevHash, first.receipt.hash);
  assert.equal(next.receipt.supersedes, first.receipt.hash);
  assert.equal(next.receipt.source.snapshotHash, snapshotHash(change.text));
  assert.equal(first.receipt.source.documentDate, '2024-07-12');
  assert.equal(next.receipt.source.documentDate, '2026-07-27');
  assert.equal(next.receipt.source.effectiveDate, null);
  assert.ok(next.receipt.source.revisionIdentifier.includes('Regulation (EU) 2026/1744'));
  assert.equal(next.receipt.source.provenanceType, 'curated_official');
  assert.equal(next.verdict, VERDICT.CONFLICT_CUE);
  assert.deepEqual(next.receipt.assertions[0].conflicts, ['source-negates']);
  assert.ok(next.receipt.assertions[0].quote.includes('support the development of AI literacy'));
  assert.ok(next.receipt.assertions[0].quote.includes('does not require providers or deployers to guarantee any specific level of AI literacy'));
  assert.equal(verifyReceipt(next.receipt, { snapshotText: change.text }).ok, true);
  assert.notEqual(next.receipt.hash, first.receipt.hash);

  const chain = verifyChain([first.receipt, next.receipt], { snapshots: [ex.source.text, change.text] });
  assert.equal(chain.ok, true);
  assert.equal(chain.results.length, 2);
  assert.equal(next.change.status, 'quote-gone');
  assert.ok(next.changeSummary.headline.includes('Source changed'));
  assert.ok(next.changeSummary.detail.includes('no longer on the page'));
});

test('NO SOURCE flow seals a receipt with null quote fields', () => {
  const run = runBackcheck({ claimText: '도서관이 24시간 열려 있다고 하던데요.', source: null, sealedAt: '2026-12-28T01:40:00Z' });
  assert.equal(run.verdict, VERDICT.NO_SOURCE);
  assert.equal(run.receipt.assertions[0].quote, null);
  assert.equal(run.receipt.source.snapshotHash, null);
  assert.equal(run.steps[1].status, 'skipped');
  const verified = verifyReceipt(run.receipt);
  assert.equal(verified.ok, true);
  assert.equal(run.receipt.receiptId, receiptIdFromHash(run.receipt.hash));
});

test('empty claim throws in the engine', () => {
  assert.throws(() => runBackcheck({ claimText: '  ', source: null }), /Enter a claim/);
});

test('eu-ai-act-emotion source also answers Article 5(1)(a) subliminal techniques and a reversed permission claim', () => {
  const ex = exampleById('eu-ai-act-emotion');
  const subliminal = analyzeClaim('The AI Act prohibits the use of AI systems that deploy subliminal techniques beyond a person’s consciousness.', ex.source.text).assertions[0];
  assert.equal(subliminal.verdict, VERDICT.QUOTED);
  assert.ok(subliminal.quote.includes('(a) the placing on the market'));
  assert.ok(subliminal.quote.includes('subliminal techniques'));
  const reversed = analyzeClaim('The AI Act allows AI systems to infer emotions in workplaces.', ex.source.text).assertions[0];
  assert.equal(reversed.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(reversed.conflicts.includes('permission-vs-prohibition'));
  const noException = analyzeClaim('The AI Act prohibits emotion recognition in workplaces without exception.', ex.source.text).assertions[0];
  assert.equal(noException.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(noException.conflicts.includes('claim-no-exception'));
});

test('eu-ai-act-biometrics flags an allows claim against the prohibition lead-in', () => {
  const ex = exampleById('eu-ai-act-biometrics');
  const a = analyzeClaim('The AI Act allows real-time remote biometric identification in publicly accessible spaces for law enforcement.', ex.source.text).assertions[0];
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('permission-vs-prohibition'));
});

test('nist-voluntary agrees with a not mandatory claim', () => {
  const ex = exampleById('nist-voluntary');
  const a = analyzeClaim('Following the NIST AI Risk Management Framework is not mandatory.', ex.source.text).assertions[0];
  assert.equal(a.verdict, VERDICT.QUOTED);
  assert.deepEqual(a.conflicts, []);
});

test('korea-ai-basic-approval carries the complete Articles 31, 34 and 35 and flags a firm duty against best efforts', () => {
  const ex = exampleById('korea-ai-basic-approval');
  for (const needle of ['제31조', '③ 인공지능사업자는 인공지능시스템을 이용하여', '④ 그 밖에 제1항에 따른 사전고지', '제34조', '③ 인공지능사업자가 다른 법령에 따라', '제35조', '③ 그 밖에 영향평가의 구체적인 내용']) {
    assert.ok(ex.source.text.includes(needle), 'snapshot includes ' + needle);
  }
  const effort = analyzeClaim('인공지능기본법은 고영향 인공지능 영향평가를 의무로 하고 있다고 하던데요.', ex.source.text).assertions[0];
  assert.equal(effort.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(effort.conflicts.includes('obligation-vs-effort'));
  const transparency = analyzeClaim('인공지능기본법은 고영향 인공지능 이용 서비스가 해당 인공지능에 기반해 운용된다는 사실을 사전에 고지하도록 하고 있다.', ex.source.text).assertions[0];
  assert.equal(transparency.verdict, VERDICT.QUOTED);
});
