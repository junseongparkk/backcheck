// Source-change detection: sentence diff between two snapshots, quote
// re-location, and supersession helpers.

import { segmentSnapshot } from './segment.js';
import { sha256Hex } from './sha256.js';

// Sentence-level LCS diff. Returns [{ type: 'same' | 'removed' | 'added', text }].
export function diffUnits(oldText, newText) {
  const a = segmentSnapshot(oldText).map((u) => u.text);
  const b = segmentSnapshot(newText).map((u) => u.text);
  const m = a.length;
  const n = b.length;
  if (m * n > 400000) {
    // Very large inputs: fall back to a coarse whole-block comparison.
    const same = oldText === newText;
    if (same) return a.map((text) => ({ type: 'same', text }));
    return [...a.map((text) => ({ type: 'removed', text })), ...b.map((text) => ({ type: 'added', text }))];
  }
  const width = n + 1;
  const dp = new Uint32Array((m + 1) * width);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) dp[i * width + j] = dp[(i - 1) * width + (j - 1)] + 1;
      else dp[i * width + j] = Math.max(dp[(i - 1) * width + j], dp[i * width + (j - 1)]);
    }
  }
  const ops = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      ops.push({ type: 'same', text: a[i - 1] });
      i--; j--;
    } else if (dp[(i - 1) * width + j] > dp[i * width + (j - 1)]) {
      ops.push({ type: 'removed', text: a[i - 1] });
      i--;
    } else {
      ops.push({ type: 'added', text: b[j - 1] });
      j--;
    }
  }
  while (i > 0) { ops.push({ type: 'removed', text: a[i - 1] }); i--; }
  while (j > 0) { ops.push({ type: 'added', text: b[j - 1] }); j--; }
  return ops.reverse();
}

export function locateQuote(assertion, newText) {
  if (!assertion || assertion.quote === null || assertion.quote === undefined) {
    return { status: 'none', newStart: null, newEnd: null };
  }
  const { quote, quoteStart, quoteEnd } = assertion;
  if (Number.isInteger(quoteStart) && Number.isInteger(quoteEnd)
    && quoteStart >= 0 && quoteEnd <= newText.length
    && newText.slice(quoteStart, quoteEnd) === quote) {
    return { status: 'unchanged', newStart: quoteStart, newEnd: quoteEnd };
  }
  const pos = newText.indexOf(quote);
  if (pos >= 0) return { status: 'shifted', newStart: pos, newEnd: pos + quote.length };
  return { status: 'gone', newStart: null, newEnd: null };
}

export function assessChange({ receipt, oldText, newText }) {
  const newHash = sha256Hex(String(newText ?? ''));
  const oldHash = receipt?.source?.snapshotHash ?? null;
  const snapshotChanged = newHash !== oldHash;
  const quoteChecks = (receipt?.assertions || []).map((assertion, index) => ({
    index,
    verdict: assertion.verdict,
    ...locateQuote(assertion, newText)
  }));
  const diff = typeof oldText === 'string' ? diffUnits(oldText, newText) : [];
  const removedCount = diff.filter((op) => op.type === 'removed').length;
  const addedCount = diff.filter((op) => op.type === 'added').length;
  const quotesGone = quoteChecks.some((q) => q.status === 'gone');
  const quotesShifted = quoteChecks.some((q) => q.status === 'shifted');
  let status = 'unchanged';
  if (snapshotChanged) {
    if (quotesGone) status = 'quote-gone';
    else if (quotesShifted) status = 'quote-shifted';
    else status = 'text-changed';
  }
  return {
    snapshotChanged,
    oldHash,
    newHash,
    status,
    quoteChecks,
    diff,
    removedCount,
    addedCount
  };
}

export function buildChangeSummary(change) {
  if (!change || !change.snapshotChanged) return null;
  const gone = change.quoteChecks.filter((q) => q.status === 'gone').length;
  const shifted = change.quoteChecks.filter((q) => q.status === 'shifted').length;
  const parts = [];
  if (gone) parts.push(gone + ' quoted line' + (gone > 1 ? 's are' : ' is') + ' no longer on the page');
  if (shifted) parts.push(shifted + ' quoted line' + (shifted > 1 ? 's moved' : ' moved') + ' to a new offset');
  if (!parts.length) parts.push('the quoted line is still present, but the page text changed around it');
  return {
    headline: 'Source changed after this receipt',
    detail: parts.join('; '),
    removedCount: change.removedCount,
    addedCount: change.addedCount
  };
}
