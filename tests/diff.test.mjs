import test from 'node:test';
import assert from 'node:assert/strict';
import { diffUnits, locateQuote, assessChange, buildChangeSummary } from '../src/lib/diff.js';
import { exampleById, changeFor } from '../examples/index.js';
import { runBackcheck } from '../src/lib/engine.js';

test('diffUnits returns all same for identical text', () => {
  const text = 'One line. Two line.\n\nThree line.';
  const ops = diffUnits(text, text);
  assert.ok(ops.length >= 3);
  assert.ok(ops.every((op) => op.type === 'same'));
});

test('diffUnits marks a replaced sentence as removed then added', () => {
  const oldText = 'First sentence. The old rule applies. Last sentence.';
  const newText = 'First sentence. The new rule applies. Last sentence.';
  const ops = diffUnits(oldText, newText);
  assert.deepEqual(ops, [
    { type: 'same', text: 'First sentence.' },
    { type: 'removed', text: 'The old rule applies.' },
    { type: 'added', text: 'The new rule applies.' },
    { type: 'same', text: 'Last sentence.' }
  ]);
});

test('diffUnits handles insertion, deletion, and empty input', () => {
  const added = diffUnits('A one.\nB one.', 'A one.\nInserted line.\nB one.');
  assert.ok(added.some((op) => op.type === 'added' && op.text === 'Inserted line.'));
  assert.equal(added.filter((op) => op.type === 'removed').length, 0);

  const deleted = diffUnits('A one.\nDeleted line.\nB one.', 'A one.\nB one.');
  assert.ok(deleted.some((op) => op.type === 'removed' && op.text === 'Deleted line.'));

  const fromEmpty = diffUnits('', 'Brand new.');
  assert.deepEqual(fromEmpty, [{ type: 'added', text: 'Brand new.' }]);
  assert.deepEqual(diffUnits('Only old.', ''), [{ type: 'removed', text: 'Only old.' }]);
});

test('locateQuote reports unchanged, shifted, gone, and none', () => {
  const newText = 'Preface line added here.\nThe quote lives here.\nOther.';
  const quote = 'The quote lives here.';
  const start = newText.indexOf(quote);
  assert.equal(locateQuote({ quote, quoteStart: start, quoteEnd: start + quote.length }, newText).status, 'unchanged');
  assert.deepEqual(locateQuote({ quote, quoteStart: 0, quoteEnd: quote.length }, newText),
    { status: 'shifted', newStart: start, newEnd: start + quote.length });
  assert.deepEqual(locateQuote({ quote: 'Vanished line.', quoteStart: 0, quoteEnd: 14 }, newText),
    { status: 'gone', newStart: null, newEnd: null });
  assert.deepEqual(locateQuote({ quote: null, quoteStart: null, quoteEnd: null }, newText),
    { status: 'none', newStart: null, newEnd: null });
});

test('assessChange reports no change for identical snapshots', () => {
  const ex = exampleById('oecd-digital-inclusion');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const change = assessChange({ receipt: run.receipt, oldText: ex.source.text, newText: ex.source.text });
  assert.equal(change.snapshotChanged, false);
  assert.equal(change.status, 'unchanged');
  assert.equal(change.removedCount, 0);
  assert.equal(change.addedCount, 0);
  assert.equal(change.quoteChecks[0].status, 'unchanged');
  assert.equal(buildChangeSummary(change), null);
});

test('assessChange reports a shifted quote when unrelated text is added above', () => {
  const ex = exampleById('eu-ai-act-emotion');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const newText = 'A new notice line was added at the top.\n' + ex.source.text;
  const change = assessChange({ receipt: run.receipt, oldText: ex.source.text, newText });
  assert.equal(change.snapshotChanged, true);
  assert.equal(change.status, 'quote-shifted');
  assert.equal(change.quoteChecks[0].status, 'shifted');
  assert.equal(newText.slice(change.quoteChecks[0].newStart, change.quoteChecks[0].newEnd), run.receipt.assertions[0].quote);
  assert.equal(change.diff.some((op) => op.type === 'added'), true);
});

test('assessChange reports text-changed when the quote survives but other text differs', () => {
  const ex = exampleById('eu-ai-act-literacy');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const newText = ex.source.text.replace('12 July 2024', '27 July 2026');
  const change = assessChange({ receipt: run.receipt, oldText: ex.source.text, newText });
  assert.equal(change.snapshotChanged, true);
  assert.equal(change.status, 'text-changed');
  assert.equal(change.quoteChecks[0].status, 'unchanged');
  const summary = buildChangeSummary(change);
  assert.equal(summary.headline, 'Source changed after this receipt');
  assert.ok(summary.detail.includes('still present'));
});

test('buildChangeSummary describes gone and shifted quotes', () => {
  const gone = buildChangeSummary({
    snapshotChanged: true,
    quoteChecks: [{ status: 'gone' }, { status: 'unchanged' }],
    removedCount: 2,
    addedCount: 2
  });
  assert.ok(gone.detail.includes('1 quoted line is no longer on the page'));
  const shifted = buildChangeSummary({
    snapshotChanged: true,
    quoteChecks: [{ status: 'shifted' }],
    removedCount: 0,
    addedCount: 1
  });
  assert.ok(shifted.detail.includes('1 quoted line moved'));
});

test('eu-ai-act-literacy change fixture status is quote-gone', () => {
  const ex = exampleById('eu-ai-act-literacy');
  const change = changeFor('eu-ai-act-literacy');
  const run = runBackcheck({ claimText: ex.claim, source: ex.source, sealedAt: ex.sealedAt });
  const assessment = assessChange({ receipt: run.receipt, oldText: ex.source.text, newText: change.text });
  assert.equal(assessment.status, 'quote-gone');
  assert.equal(buildChangeSummary(assessment).headline, 'Source changed after this receipt');
});
