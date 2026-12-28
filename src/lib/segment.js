// Splits a spoken claim into assertion units and a source snapshot into
// sentence units that carry exact character offsets.

import { normalizeDisplay } from './text.js';

const SENTENCE_END = new Set(['.', '!', '?', '。', '！', '？', '…']);
const CLOSERS = new Set(['"', "'", '”', '’', ')', ']', '」', '』']);
const HAS_LETTER_OR_DIGIT = /[a-z0-9\uac00-\ud7a3]/i;

export function segmentSnapshot(text) {
  const s = String(text || '').replace(/\r\n?/g, '\n');
  const units = [];
  let start = 0;
  let paragraph = 0;
  let i = 0;

  const push = (from, to) => {
    let a = from;
    let b = to;
    while (a < b && /\s/.test(s[a])) a++;
    while (b > a && /\s/.test(s[b - 1])) b--;
    if (b - a < 2) return;
    const slice = s.slice(a, b);
    if (!HAS_LETTER_OR_DIGIT.test(slice)) return;
    units.push({ text: slice, start: a, end: b, paragraph });
  };

  while (i < s.length) {
    const ch = s[i];
    if (ch === '\n') {
      push(start, i);
      let j = i + 1;
      while (j < s.length && s[j] === ' ') j++;
      if (s[j] === '\n') paragraph++;
      start = i + 1;
      i++;
      continue;
    }
    if (SENTENCE_END.has(ch)) {
      const prev = i > start ? s[i - 1] : '';
      const next = s[i + 1] || '';
      const isDecimal = ch === '.' && /\d/.test(prev) && /\d/.test(next);
      if (!isDecimal) {
        let end = i + 1;
        while (end < s.length && CLOSERS.has(s[end])) end++;
        if (end >= s.length || /[\s\n]/.test(s[end])) {
          push(start, end);
          start = end;
          i = end;
          continue;
        }
      }
    }
    i++;
  }
  push(start, s.length);
  return units;
}

// A single sentence longer than maxChars (long list items in statutes can run
// past 560 characters) still becomes its own span, up to maxSingleChars, so a
// long provision is never invisible to the matcher.
export function buildSpans(units, { maxSentences = 3, maxChars = 560, maxSingleChars = 1000 } = {}) {
  const spans = [];
  for (let i = 0; i < units.length; i++) {
    for (let n = 1; n <= maxSentences && i + n - 1 < units.length; n++) {
      const group = units.slice(i, i + n);
      if (n > 1 && group.some((u) => u.paragraph !== group[0].paragraph)) break;
      const start = group[0].start;
      const end = group[group.length - 1].end;
      const length = end - start;
      if (n === 1) {
        if (length > maxSingleChars) continue;
      } else if (length > maxChars) {
        break;
      }
      spans.push({ start, end, firstUnit: i, unitCount: n });
    }
  }
  return spans;
}

const LIST_ITEM = /^(?:\([a-zA-Z0-9]{1,3}\)|[a-zA-Z][.)]|\d+[.)]|[\u2460-\u2473]|[ivxlc]{1,5}[.)])\s+/;
const BARE_NUMBER = /^\d+[.)]$/;

// A lead-in sentence that ends with a colon and is followed by list items
// ("The following AI practices shall be prohibited:") governs those items.
// Returns a map from unit index to the lead-in text(s) that apply.
export function findLeadIns(units) {
  const leads = new Map();
  for (let i = 0; i < units.length; i++) {
    const text = units[i].text.trim();
    if (!/:$/.test(text)) continue;
    let j = i + 1;
    while (j < units.length && BARE_NUMBER.test(units[j].text.trim())) j++;
    let count = 0;
    while (j < units.length && LIST_ITEM.test(units[j].text.trim())) {
      const existing = leads.get(j) || [];
      existing.push(text);
      leads.set(j, existing);
      count++;
      j++;
    }
    if (!count && i + 1 < units.length && LIST_ITEM.test(units[i + 1].text.trim())) {
      // handled above; kept for clarity
    }
  }
  return leads;
}

const KO_HEARSAY = [
  /고\s*(?:하던데요|하던데|하더라고요|하더라|하던|합니다|해요|했어요|했습니다|들었어요|들었는데요|들었습니다|들었어|한다|했다|해)$/,
  /던데요?$/,
  /는데요?$/,
  /고요$/,
  /(?:다고|라고)\s*$/
];

function endsWithBatchim(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
}

export function stripHearsay(clause) {
  let s = clause.trim();
  s = s.replace(/^(?:i\s+heard\s+(?:that\s+)?|they\s+say\s+(?:that\s+)?|someone\s+said\s+(?:that\s+)?|someone\s+told\s+me\s+(?:that\s+)?|people\s+say\s+(?:that\s+)?|apparently\s+|rumou?r\s+has\s+it\s+(?:that\s+)?)/i, '');
  s = s.replace(/,?\s*(?:or\s+so\s+i\s+heard|i\s+heard|they\s+say|so\s+i\s+heard)\s*$/i, '');
  let prev = null;
  let guard = 0;
  while (s !== prev && guard++ < 5) {
    prev = s;
    for (const re of KO_HEARSAY) s = s.replace(re, '');
    if (/[가-힣]대요$/.test(s)) {
      const stem = s.slice(0, -2);
      const last = stem.slice(-1);
      if (stem.length >= 2 && endsWithBatchim(last)) s = stem + '다';
    }
    if (/이래요$/.test(s)) s = s.slice(0, -3) + '이다';
  }
  return s.trim();
}

const LEADING_FILLER = /^(?:저기|있잖아요|그게|아|음|혹시|근데|그런데|실례지만|excuse me|so|um|uh|hey|well)[,\s]+/i;
const EDGE_QUOTES = /^["'“”‘’\s]+|["'“”‘’\s]+$/g;
const TRAILING_PUNCT = /[.!?。！？…\s]+$/g;

// Splits a claim into sentences while keeping decimals such as 3.7 intact.
function splitClaimSentences(text) {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!SENTENCE_END.has(ch)) continue;
    const prev = text[i - 1] || '';
    const next = text[i + 1] || '';
    if (ch === '.' && /\d/.test(prev) && /\d/.test(next)) continue;
    let end = i + 1;
    while (end < text.length && CLOSERS.has(text[end])) end++;
    if (end >= text.length || /\s/.test(text[end])) {
      out.push(text.slice(start, end));
      start = end;
      i = end - 1;
    }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

export function extractAssertions(claimText, { max = 4 } = {}) {
  const text = normalizeDisplay(claimText).replace(/\n+/g, '. ');
  if (!text) return [];
  const sentences = splitClaimSentences(text);
  const out = [];
  for (const rawSentence of sentences) {
    let s = rawSentence.trim().replace(EDGE_QUOTES, '');
    s = s.replace(LEADING_FILLER, '').replace(TRAILING_PUNCT, '');
    s = stripHearsay(s).replace(TRAILING_PUNCT, '').replace(EDGE_QUOTES, '');
    if (!s) continue;
    const clauses = s.split(/\s*(?:;|그리고|또한|게다가|,?\s+and\s+also\s+|,\s+also\s+|\s+또\s+)\s*/)
      .map((c) => c.replace(LEADING_FILLER, '').trim())
      .filter((c) => c.length > 0 && HAS_LETTER_OR_DIGIT.test(c));
    for (const clause of clauses) out.push(clause);
  }
  if (out.length > max) {
    return [...out.slice(0, max - 1), out.slice(max - 1).join(' ')];
  }
  return out;
}
