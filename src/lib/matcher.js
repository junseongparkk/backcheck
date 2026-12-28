// Deterministic claim-to-source matcher.
// No language model is involved: every verdict comes from token overlap,
// character n-grams, longest common substring, and cue comparison.

import { extractAssertions, segmentSnapshot, buildSpans, findLeadIns } from './segment.js';
import {
  contentTokens, matchTokens, tokensMatch, compactText, charNgrams,
  diceCoefficient, longestCommonSubstringLength, extractNumbers as numbersIn
} from './text.js';
import { extractCues, compareCues, isRestricted } from './cues.js';

export const VERDICT = {
  QUOTED: 'QUOTED',
  NO_MATCHING_LINE: 'NO MATCHING LINE',
  CONFLICT_CUE: 'CONFLICT CUE',
  NO_SOURCE: 'NO SOURCE'
};

export const THRESHOLDS = {
  quotedCoverage: 0.72,
  quotedMinMatched: 3,
  quotedSupport: 0.50,
  conflictCoverage: 0.45,
  conflictMinMatched: 2,
  maxSentences: 3,
  maxChars: 560
};

function uniqueTokens(tokens) {
  const seen = new Set();
  const out = [];
  for (const token of tokens) {
    if (seen.has(token.raw)) continue;
    seen.add(token.raw);
    out.push(token);
  }
  return out;
}

function permille(x) {
  return Math.max(0, Math.min(1000, Math.round(x * 1000)));
}

function splitClauses(text) {
  const sentences = segmentSnapshot(text);
  const parts = [];
  for (const sentence of sentences) {
    let cleaned = sentence.text;
    while (/(\d),(\d{3})(?!\d)/.test(cleaned)) cleaned = cleaned.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
    for (const piece of cleaned.split(/[,;，；]/)) {
      const trimmed = piece.trim();
      if (trimmed) parts.push(trimmed);
    }
  }
  return parts.length ? parts : [text];
}

// Cues are read from the clauses that carry the matched claim terms. A clause
// that adds no new matched term cannot change obligation or polarity. A
// trailing "except ..." modifier is the one scope cue read from the whole
// span, because exceptions usually arrive in a following clause.
export function scopedSourceCues(spanText, claimTokens) {
  const clauses = splitClauses(spanText);
  const covered = new Set();
  const coreParts = [];
  for (const clause of clauses) {
    const clauseTokens = uniqueTokens(contentTokens(clause));
    let added = false;
    for (let i = 0; i < claimTokens.length; i++) {
      if (covered.has(i)) continue;
      if (clauseTokens.some((wt) => tokensMatch(claimTokens[i], wt))) {
        covered.add(i);
        added = true;
      }
    }
    if (added) coreParts.push(clause);
  }
  const coreText = coreParts.length ? coreParts.join(', ') : spanText;
  const cues = extractCues(coreText);
  const full = extractCues(spanText);
  cues.exception = full.exception;
  cues.noException = full.noException;
  cues.effort = full.effort || cues.effort;
  return cues;
}

// Lead-in sentences such as "The following AI practices shall be prohibited:"
// govern the list items that follow them. Their governing cues (prohibition,
// obligation, negation, permission) are read together with the item text.
function mergeLeadCues(sourceCues, leadText) {
  if (!leadText) return;
  const lead = extractCues(leadText);
  sourceCues.prohibition = sourceCues.prohibition || lead.prohibition;
  sourceCues.obligation = sourceCues.obligation || lead.obligation;
  sourceCues.negation = sourceCues.negation || lead.negation;
  sourceCues.permission = sourceCues.permission || lead.permission;
}

function evaluateSpan(claimUnit, claimTokens, claimCues, claimCompact, claimGrams, snapshotText, span) {
  const spanText = snapshotText.slice(span.start, span.end);
  const windowTokens = uniqueTokens(contentTokens(spanText));
  const { matched, windowMatched } = matchTokens(claimTokens, windowTokens);
  const matchedCount = matched.filter(Boolean).length;
  const coverage = claimTokens.length ? matchedCount / claimTokens.length : 0;
  const precision = windowTokens.length ? windowMatched.filter(Boolean).length / windowTokens.length : 0;
  const spanCompact = compactText(spanText);
  const lcs = longestCommonSubstringLength(claimCompact, spanCompact);
  const lcsRatio = claimCompact.length ? lcs / claimCompact.length : 0;
  const dice = diceCoefficient(claimGrams, charNgrams(spanCompact));
  const support = 0.55 * coverage + 0.25 * lcsRatio + 0.20 * dice;
  const spanNumbers = numbersIn(spanText);
  const numbersOk = claimCues.numbers.every((n) => spanNumbers.includes(n));
  const sourceCues = scopedSourceCues(spanText, claimTokens);
  mergeLeadCues(sourceCues, span.leadText);
  if (!sourceCues.numbers.length) sourceCues.numbers = spanNumbers;
  const conflicts = compareCues(claimCues, sourceCues);

  const antonymOnly = conflicts.includes('antonym-conflict') && matchedCount >= 1;
  const conflictQualifies = conflicts.length > 0 && coverage >= THRESHOLDS.conflictCoverage
    && (matchedCount >= THRESHOLDS.conflictMinMatched || claimCues.numbers.length > 0 || antonymOnly);
  const shortClaim = claimTokens.length > 0 && claimTokens.length <= 2 && matchedCount === claimTokens.length;
  const quotedQualifies = conflicts.length === 0 && numbersOk
    && coverage >= THRESHOLDS.quotedCoverage
    && (matchedCount >= THRESHOLDS.quotedMinMatched || shortClaim)
    && support >= THRESHOLDS.quotedSupport;

  let verdict = VERDICT.NO_MATCHING_LINE;
  if (conflictQualifies) verdict = VERDICT.CONFLICT_CUE;
  else if (quotedQualifies) verdict = VERDICT.QUOTED;

  return {
    start: span.start,
    end: span.end,
    unitCount: span.unitCount,
    spanText,
    matchedCount,
    coverage,
    precision,
    lcsRatio,
    dice,
    support,
    numbersOk,
    conflicts,
    sourceCues,
    verdict
  };
}

export function noSourceAssertion(text) {
  return {
    text,
    verdict: VERDICT.NO_SOURCE,
    quote: null,
    quoteStart: null,
    quoteEnd: null,
    conflict: null,
    conflicts: [],
    coverage: 0,
    support: 0
  };
}

const CONFLICT_BOOST = 0.03;

function pickBest(evals) {
  const qualified = evals.filter((e) => e.verdict === VERDICT.QUOTED || e.verdict === VERDICT.CONFLICT_CUE);
  if (qualified.length) {
    const ranked = qualified.map((e) => ({ e, score: e.support + (e.verdict === VERDICT.CONFLICT_CUE ? CONFLICT_BOOST : 0) }));
    ranked.sort((a, b) => (b.score - a.score) || ((a.e.end - a.e.start) - (b.e.end - b.e.start)));
    return ranked[0].e;
  }
  const sorted = [...evals].sort((a, b) => (b.support - a.support) || ((a.end - a.start) - (b.end - b.start)));
  return sorted[0] || null;
}

export function matchUnit(unitText, snapshotText, spans) {
  const claimTokens = uniqueTokens(contentTokens(unitText));
  const claimCues = extractCues(unitText);
  const claimCompact = compactText(unitText);
  const claimGrams = charNgrams(claimCompact);
  const evals = spans.map((span) => evaluateSpan(unitText, claimTokens, claimCues, claimCompact, claimGrams, snapshotText, span));
  const best = pickBest(evals);
  if (!best) return noSourceAssertion(unitText);
  const conflict = best.verdict === VERDICT.CONFLICT_CUE ? best.conflicts[0] : null;
  return {
    text: unitText,
    verdict: best.verdict,
    quote: best.spanText,
    quoteStart: best.start,
    quoteEnd: best.end,
    conflict,
    conflicts: best.verdict === VERDICT.CONFLICT_CUE ? best.conflicts : [],
    coverage: permille(best.coverage),
    support: permille(best.support)
  };
}

export function analyzeClaim(claimText, snapshotText, options = {}) {
  const assertions = extractAssertions(claimText, { max: options.maxAssertions || 4 });
  if (!assertions.length) {
    throw new Error('Claim text is empty');
  }
  const text = typeof snapshotText === 'string' ? snapshotText : '';
  if (!text.trim()) {
    return {
      assertions: assertions.map(noSourceAssertion),
      sentenceCount: 0,
      spanCount: 0,
      language: detectClaimLanguage(claimText)
    };
  }
  const units = segmentSnapshot(text);
  const rawSpans = buildSpans(units, { maxSentences: THRESHOLDS.maxSentences, maxChars: THRESHOLDS.maxChars });
  const leads = findLeadIns(units);
  const spans = rawSpans.map((span) => {
    const list = leads.get(span.firstUnit);
    return list && list.length ? { ...span, leadText: list.join(' ') } : span;
  });
  const results = assertions.map((unit) => matchUnit(unit, text, spans));
  return {
    assertions: results,
    sentenceCount: units.length,
    spanCount: spans.length,
    language: detectClaimLanguage(claimText)
  };
}

function detectClaimLanguage(text) {
  let ko = 0, en = 0;
  for (const ch of String(text || '')) {
    const code = ch.codePointAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) ko++;
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) en++;
  }
  if (!ko && !en) return 'unknown';
  return ko > en ? 'ko' : 'en';
}

const SEVERITY = {
  [VERDICT.NO_SOURCE]: 3,
  [VERDICT.CONFLICT_CUE]: 2,
  [VERDICT.NO_MATCHING_LINE]: 1,
  [VERDICT.QUOTED]: 0
};

export function summarize(assertions) {
  let top = VERDICT.QUOTED;
  for (const a of assertions) {
    if (SEVERITY[a.verdict] > SEVERITY[top]) top = a.verdict;
  }
  return top;
}

export function verifyQuoteOffsets(assertion, snapshotText) {
  if (!assertion || assertion.quoteStart === null || assertion.quoteStart === undefined) {
    return assertion ? assertion.verdict === VERDICT.NO_SOURCE : false;
  }
  const { quoteStart, quoteEnd, quote } = assertion;
  if (!Number.isInteger(quoteStart) || !Number.isInteger(quoteEnd)) return false;
  if (quoteStart < 0 || quoteEnd > snapshotText.length || quoteEnd <= quoteStart) return false;
  return snapshotText.slice(quoteStart, quoteEnd) === quote;
}

export { isRestricted };
