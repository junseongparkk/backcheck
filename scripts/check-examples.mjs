// Checks every example fixture against the matcher and verifies offsets,
// then replays each source-change scenario and verifies the chained receipt.
// Usage: node scripts/check-examples.mjs

import { analyzeClaim, verifyQuoteOffsets, summarize } from '../src/lib/matcher.js';
import { runBackcheck, reissueAfterChange } from '../src/lib/engine.js';
import { verifyReceipt, verifyChain, snapshotHash } from '../src/lib/receipt.js';
import { assessChange } from '../src/lib/diff.js';
import { EXAMPLES, CHANGE_SCENARIOS, exampleById } from '../examples/index.js';

let failures = 0;
const counts = {};

for (const example of EXAMPLES) {
  const result = analyzeClaim(example.claim, example.source.text);
  const assertion = result.assertions[0];
  const problems = [];
  if (result.assertions.length !== 1) problems.push('expected 1 assertion unit, got ' + result.assertions.length);
  if (!assertion) problems.push('no assertion produced');
  if (assertion) {
    if (assertion.verdict !== example.expect.verdict) problems.push('verdict ' + assertion.verdict + ' !== ' + example.expect.verdict);
    if (summarize(result.assertions) !== example.expect.verdict) problems.push('summary verdict differs');
    for (const needle of example.expect.quoteIncludes || []) {
      if (!assertion.quote || !assertion.quote.includes(needle)) problems.push('quote missing: ' + needle);
    }
    for (const kind of example.expect.conflicts || []) {
      if (!assertion.conflicts.includes(kind)) problems.push('conflict missing: ' + kind);
    }
    if (!verifyQuoteOffsets(assertion, example.source.text)) problems.push('offsets do not match quote');
    if (example.source.text.slice(assertion.quoteStart, assertion.quoteEnd) !== assertion.quote) problems.push('slice does not equal quote');
  }
  if (problems.length) {
    failures++;
    console.error('FAIL ' + example.id + ': ' + problems.join('; '));
  } else {
    counts[assertion.verdict] = (counts[assertion.verdict] || 0) + 1;
    console.log('ok   ' + example.id + ' -> ' + assertion.verdict + ' (coverage ' + assertion.coverage + ', support ' + assertion.support + ')');
  }
}

const expectedCounts = { QUOTED: 3, 'CONFLICT CUE': 4, 'NO MATCHING LINE': 1 };
for (const [verdict, want] of Object.entries(expectedCounts)) {
  if ((counts[verdict] || 0) !== want) {
    failures++;
    console.error('FAIL verdict distribution: ' + verdict + ' expected ' + want + ', got ' + (counts[verdict] || 0));
  }
}

for (const [exampleId, change] of Object.entries(CHANGE_SCENARIOS)) {
  const example = exampleById(exampleId);
  const problems = [];
  if (!example) {
    problems.push('unknown example ' + exampleId);
  } else if (!change.text || change.exampleId !== exampleId || change.text === example.source.text) {
    problems.push('change fixture is incomplete or identical to the snapshot');
  } else {
    const first = runBackcheck({ claimText: example.claim, source: example.source, sealedAt: example.sealedAt });
    const assessment = assessChange({ receipt: first.receipt, oldText: example.source.text, newText: change.text });
    if (assessment.snapshotChanged !== true) problems.push('snapshot did not change');
    if (assessment.status !== 'quote-gone') problems.push('expected quote-gone, got ' + assessment.status);
    if (assessment.quoteChecks[0].status !== 'gone') problems.push('quoted line should be gone from the new text');
    const next = reissueAfterChange({
      previousReceipt: first.receipt,
      oldText: example.source.text,
      newText: change.text,
      source: {
        url: example.source.url,
        title: example.source.title,
        publisher: example.source.publisher,
        sourceDomain: change.sourceDomain,
        provenanceType: change.provenanceType,
        documentDate: change.documentDate,
        effectiveDate: change.effectiveDate,
        revisionIdentifier: change.revisionIdentifier,
        capturedAt: change.capturedAt
      },
      sealedAt: change.sealedAt
    });
    if (next.receipt.sequence !== 2) problems.push('reissued receipt is not chain #2');
    if (next.receipt.prevHash !== first.receipt.hash) problems.push('reissued receipt prevHash mismatch');
    if (next.receipt.supersedes !== first.receipt.hash) problems.push('reissued receipt supersedes mismatch');
    if (next.receipt.source.snapshotHash !== snapshotHash(change.text)) problems.push('reissued snapshot hash mismatch');
    if (next.receipt.source.documentDate !== change.documentDate) problems.push('reissued document date mismatch');
    if (next.receipt.source.provenanceType !== 'curated_official') problems.push('reissued provenance type mismatch');
    if (verifyReceipt(first.receipt, { snapshotText: example.source.text }).ok !== true) problems.push('first receipt does not verify');
    const verified = verifyReceipt(next.receipt, { snapshotText: change.text });
    if (verified.ok !== true) problems.push('reissued receipt does not verify: ' + JSON.stringify(verified.checks.filter((c) => !c.ok)));
    if (verifyChain([first.receipt, next.receipt], { snapshots: [example.source.text, change.text] }).ok !== true) problems.push('chain does not verify');
    if (problems.length) {
      failures++;
      console.error('FAIL change ' + exampleId + ': ' + problems.join('; '));
    } else {
      console.log('ok   change ' + exampleId + ' -> quote-gone, reissued #2 is ' + next.verdict + ' (' + assessment.removedCount + ' removed, ' + assessment.addedCount + ' added)');
    }
  }
  if (problems.length && !example) {
    failures++;
    console.error('FAIL change ' + exampleId + ': ' + problems.join('; '));
  }
}

if (failures) {
  console.error(failures + ' example check(s) failed');
  process.exit(1);
}
console.log('All example checks passed');
