// Orchestrates one Backcheck run: claim -> source -> read -> match -> sealed receipt.

import { analyzeClaim, summarize } from './matcher.js';
import { normalizeDisplay } from './text.js';
import { sha256Hex } from './sha256.js';
import { sealReceipt, GENESIS_HASH } from './receipt.js';
import { assessChange, buildChangeSummary } from './diff.js';

export const STEPS = [
  { id: 'heard', label: 'Heard' },
  { id: 'found', label: 'Found source' },
  { id: 'reading', label: 'Reading' },
  { id: 'matching', label: 'Matching' },
  { id: 'receipt', label: 'Receipt' }
];

export function hostOf(url) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (err) {
    return '';
  }
}

export function runBackcheck({ claimText, source, sealedAt, prevReceipt }) {
  const claim = normalizeDisplay(String(claimText || ''));
  if (!claim) throw new Error('Enter a claim to check.');
  const text = source && typeof source.text === 'string' ? source.text : '';
  const analysis = analyzeClaim(claim, text);
  const hasSource = text.trim().length > 0;
  const hash = hasSource ? sha256Hex(text) : null;

  const sourceMeta = {
    url: source?.url ?? null,
    title: hasSource ? (source?.title ?? null) : null,
    publisher: hasSource ? (source?.publisher ?? null) : null,
    sourceDomain: hasSource ? (source?.sourceDomain ?? hostOf(source?.url)) : null,
    provenanceType: hasSource ? (source?.provenanceType ?? 'user_provided') : null,
    documentDate: hasSource ? (source?.documentDate ?? null) : null,
    effectiveDate: hasSource ? (source?.effectiveDate ?? null) : null,
    revisionIdentifier: hasSource ? (source?.revisionIdentifier ?? null) : null,
    officialStatus: hasSource ? (source?.officialStatus ?? null) : null,
    capturedAt: hasSource ? (source?.capturedAt ?? null) : null,
    snapshotHash: hash
  };

  const prevHash = prevReceipt ? prevReceipt.hash : GENESIS_HASH;
  const sequence = prevReceipt ? prevReceipt.sequence + 1 : 1;
  const supersedes = prevReceipt ? prevReceipt.hash : null;
  const stamp = sealedAt || new Date().toISOString();

  const receipt = sealReceipt({
    claim,
    assertions: analysis.assertions,
    source: sourceMeta,
    sealedAt: stamp,
    prevHash,
    sequence,
    supersedes
  });

  const verdict = summarize(analysis.assertions);
  const matched = analysis.assertions.filter((a) => a.verdict === 'QUOTED' || a.verdict === 'CONFLICT CUE').length;

  const steps = [
    {
      id: 'heard',
      label: 'Heard',
      detail: claim,
      status: 'done'
    },
    {
      id: 'found',
      label: 'Found source',
      detail: hasSource ? ((source.publisher ? source.publisher + ' · ' : '') + (source.title || source.url || '')) : 'No source attached',
      status: hasSource ? 'done' : 'skipped'
    },
    {
      id: 'reading',
      label: 'Reading',
      detail: hasSource ? (analysis.sentenceCount + ' sentences, ' + text.length + ' characters') : 'Nothing to read',
      status: hasSource ? 'done' : 'skipped'
    },
    {
      id: 'matching',
      label: 'Matching',
      detail: analysis.assertions.length + ' assertion' + (analysis.assertions.length === 1 ? '' : 's') + ' checked against ' + analysis.spanCount + ' candidate spans; '
        + matched + ' of ' + analysis.assertions.length + ' lined up with a source line',
      status: 'done'
    },
    {
      id: 'receipt',
      label: 'Receipt',
      detail: receipt.receiptId + ' · SHA-256 ' + receipt.hash.slice(0, 12) + '...',
      status: 'done'
    }
  ];

  return {
    claim,
    verdict,
    steps,
    analysis,
    receipt,
    snapshot: hasSource ? { hash, text, chars: text.length } : null
  };
}

export function reissueAfterChange({ previousReceipt, oldText, newText, source, sealedAt }) {
  const prev = previousReceipt.source || {};
  const given = source || {};
  const pick = (key) => (Object.prototype.hasOwnProperty.call(given, key) ? given[key] : (prev[key] ?? null));
  const nextSource = {
    url: pick('url'),
    title: pick('title'),
    publisher: pick('publisher'),
    sourceDomain: pick('sourceDomain'),
    provenanceType: pick('provenanceType'),
    documentDate: pick('documentDate'),
    effectiveDate: pick('effectiveDate'),
    revisionIdentifier: pick('revisionIdentifier'),
    officialStatus: pick('officialStatus'),
    capturedAt: pick('capturedAt'),
    text: String(newText ?? '')
  };
  const run = runBackcheck({
    claimText: previousReceipt.claim,
    source: nextSource,
    sealedAt,
    prevReceipt: previousReceipt
  });
  const change = assessChange({ receipt: previousReceipt, oldText, newText: nextSource.text });
  return { ...run, change, changeSummary: buildChangeSummary(change) };
}
