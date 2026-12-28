// Text normalization, tokenization, and similarity primitives for Korean and English.
// Everything here is deterministic and dependency free.

const HANGUL_RE = /[\uAC00-\uD7A3]/;

// Function words and cue-bearing tokens are excluded from content tokens.
// They still matter for cue detection (see cues.js), just not as topical evidence.
const STOP = new Set([
  // Korean particles, copulas, fillers
  '그', '이', '저', '것', '것은', '것을', '것이', '수', '때', '등', '및', '또는', '또', '그리고', '그러나',
  '하지만', '그래서', '그런데', '또한', '게다가', '위해', '대한', '관한', '통해', '따라', '따른', '때문',
  '사람', '있는', '있다', '있고', '있으며', '있으면', '있으므로', '있습니다', '있다는', '있다고',
  '없는', '없고', '하며', '하고', '하고는', '에서는', '에서', '에게', '으로', '로', '와', '과', '은', '는',
  '이', '가', '을', '를', '의', '에', '도', '만', '나', '께', '요', '다', '고', '면', '서', '며', '후', '전',
  '중', '안', '못', '않은', '않는', '않고', '않도록', '않는다', '않으며', '않음', '않습니다', '않아',
  '않으면', '하는', '한다', '한다는', '한다고', '했다', '하다', '되는', '된다', '된다는', '된다고',
  '되고', '이며', '이고', '이란', '라는', '이라고', '라고', '합니다', '됩니다', '입니다', '습니다',
  '합니', '자는', '년', '월', '일', '세', '개', '명', '원', '모든', '전부', '전체', '매년', '언제나',
  '항상', '누구나', '무조건', '의무', '필수', '반드시', '선택', '가능', '금지', '허용', '일부', '몇몇',
  '받아야', '하여야', '해야', '하도록', '따라야', '때문에', '경우에만', '경우', '없다', '없음', '없습니다', '없어',
  // English articles, prepositions, auxiliaries, and cue words
  'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or', 'but', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'am', 'that', 'this', 'these', 'those', 'it', 'its', 'as', 'by', 'with', 'from',
  'into', 'than', 'then', 'so', 'such', 'which', 'who', 'whom', 'whose', 'what', 'when', 'where', 'why',
  'how', 'do', 'does', 'did', 'done', 'has', 'have', 'had', 'having', 'will', 'would', 'could', 'should',
  'can', 'may', 'might', 'i', 'we', 'they', 'he', 'she', 'him', 'her', 'his', 'their', 'our', 'us', 'them',
  'there', 'here', 'if', 'about', 'also', 'just', 'very', 'more', 'most', 'other', 'another', 'via', 'per',
  'until', 'before', 'after', 'during', 'while', 'up', 'out', 'off', 'over', 'under', 'between', 'among',
  'through', 'within', 'without', 'all', 'some', 'any', 'every', 'each', 'no', 'not', 'only', 'must',
  'shall', 'required', 'require', 'requires', 'mandatory', 'optional', 'voluntary', 'prohibited',
  'prohibit', 'prohibits', 'banned', 'bans', 'ban', 'except', 'unless', 'exception', 'exceptions',
  'allowed', 'permitted', 'anyone', 'anybody', 'everyone', 'everybody', 'anything', 'everything',
  'always', 'never', 'regardless', 'unlimited', 'solely', 'exclusively', 'limited', 'restricted',
  'several', 'certain', 'none', 'nobody', 'nothing', 'own', 'same', 'too', 'get', 'gets', 'cannot',
  "can't", "don't", "doesn't", "isn't", "aren't", "won't", "didn't", "shouldn't", "mustn't", 'nor',
  'neither', 'yet', 'still', 'even', 'ever', 'else', 'whether', 'though', 'although', 'because', 'since'
]);

const KO_SUFFIXES = [
  '에서는', '에서도', '으로는', '으로도', '에게는', '께서는', '이라는', '라고는', '에서만', '으로만',
  '에게만', '까지는', '부터는', '보다는', '처럼은', '하기는', '하지는', '되지는', '않도록', '않는다',
  '않으며', '않습니다', '않으면', '있도록', '있으므로', '있습니다', '있으며', '있으면', '없습니다',
  '없도록', '없으며', '없으면', '하셔야', '합니다', '됩니다', '입니다', '습니다', '에서', '에게',
  '한테', '께서', '으로', '로써', '로서', '까지', '부터', '보다', '처럼', '마다', '조차', '마저',
  '밖에', '이나', '이든', '든지', '이며', '이고', '이면', '인데', '이라', '라고', '하고', '와는', '과는',
  '에는', '에도', '에만', '이란', '라는', '한다', '했다', '하다', '된다', '됐다', '되다', '하는', '되는',
  '하면', '되면', '해야', '하여야', '해서', '하여', '하지', '되지', '받아', '시키는', '시킨다', '다고',
  '는다고', 'ㄴ다고', '셔야', '이요', '할', '된', '될', '이', '가', '은', '는', '을', '를', '의', '에', '로', '와',
  '과', '도', '만', '나', '께', '야'
];

function stripDiacriticsChar(str) {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
}

export function isHangulText(str) {
  return HANGUL_RE.test(str);
}

export function detectLanguage(text) {
  const s = String(text || '');
  let ko = 0, en = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) ko++;
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) en++;
  }
  if (ko === 0 && en === 0) return 'unknown';
  return ko >= en * 0.25 ? 'ko' : 'en';
}

// Keeps sentence punctuation and line breaks, for display and segmentation.
export function normalizeDisplay(input) {
  if (typeof input !== 'string') return '';
  let s = input.normalize('NFKC');
  s = s.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '');
  s = s.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ');
  s = s.replace(/[ \t\f\v]+/g, ' ');
  s = s.replace(/ *\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

// Lowercase, punctuation folded to spaces, for token matching.
export function normalizeMatch(input) {
  if (typeof input !== 'string') return '';
  let s = input.normalize('NFKC');
  s = s.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '');
  s = s.replace(/[\u2018\u2019\u201A\u201B\u2032\u0060\u00B4]/g, "'");
  s = s.replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"');
  s = s.replace(/[\u2010-\u2015\u2212]/g, '-');
  s = stripDiacriticsChar(s).toLowerCase();
  s = s.replace(/['\u2019]s(?![a-z])/g, '');
  while (/(\d),(\d{3})(?!\d)/.test(s)) s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  s = s.replace(/[^a-z0-9\uac00-\ud7a3'\s]/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

export function compactText(input) {
  return normalizeMatch(input).replace(/[^a-z0-9\uac00-\ud7a3]/g, '');
}

function hangulForms(raw) {
  const forms = [raw];
  let cur = raw;
  for (let step = 0; step < 4; step++) {
    let next = null;
    for (const suffix of KO_SUFFIXES) {
      if (cur.length - suffix.length >= 2 && cur.endsWith(suffix)) {
        next = cur.slice(0, -suffix.length);
        break;
      }
    }
    if (!next || forms.includes(next)) break;
    forms.push(next);
    cur = next;
  }
  return forms;
}

function stemEnglishOnce(word) {
  const len = word.length;
  if (len <= 3) return null;
  if (word.endsWith('ies') && len > 4) return [word.slice(0, -3) + 'y'];
  if (word.endsWith('sses') && len > 5) return [word.slice(0, -2)];
  if (word.endsWith('ing') && len > 4) {
    let base = word.slice(0, -3);
    if (/([bdgklmnprt])\1$/.test(base)) base = base.slice(0, -1);
    return base.length >= 2 ? [base, base + 'e'] : null;
  }
  if (word.endsWith('ed') && len > 3) {
    const base = word.slice(0, -2);
    return base.length >= 2 ? [base, base + 'e'] : null;
  }
  if (word.endsWith('ly') && len > 5) return [word.slice(0, -2)];
  if (word.endsWith('ments') && len > 7) return [word.slice(0, -5) + 'ment', word.slice(0, -5)];
  if (word.endsWith('ment') && len > 6) return [word.slice(0, -4)];
  if (word.endsWith('ion') && len > 7) return [word.slice(0, -3)];
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && !word.endsWith('is') && len > 3) {
    return [word.slice(0, -1)];
  }
  if (word.endsWith('e') && len > 4) return [word.slice(0, -1)];
  return null;
}

function englishForms(raw) {
  const forms = [raw];
  let frontier = [raw];
  for (let step = 0; step < 4; step++) {
    const next = [];
    for (const w of frontier) {
      const stems = stemEnglishOnce(w) || [];
      for (const stem of stems) {
        if (stem.length >= 2 && !forms.includes(stem)) {
          forms.push(stem);
          next.push(stem);
        }
      }
    }
    if (!next.length) break;
    frontier = next;
  }
  return forms;
}

export function tokenForms(raw) {
  return HANGUL_RE.test(raw) ? hangulForms(raw) : englishForms(raw);
}

export function tokenize(text) {
  const norm = normalizeMatch(text);
  const raw = norm.match(/[a-z0-9]+(?:'[a-z]+)?|[\uac00-\ud7a3]+/g) || [];
  return raw.map((r) => ({ raw: r, forms: tokenForms(r) }));
}

export function isFunctionToken(token) {
  if (/^\d/.test(token.raw)) return false;
  if (/^(?:않|못하|못한|못할|못합|못했|못됩|못되|못드)/.test(token.raw)) return true;
  if (STOP.has(token.raw)) return true;
  const shortest = token.forms[token.forms.length - 1];
  return STOP.has(shortest);
}

export function contentTokens(text) {
  return tokenize(text).filter((token) => !isFunctionToken(token));
}

function formsOverlap(a, b) {
  for (const fa of a.forms) {
    for (const fb of b.forms) {
      if (fa === fb) return true;
      if (HANGUL_RE.test(fa) && HANGUL_RE.test(fb)) {
        const minLen = Math.min(fa.length, fb.length);
        if (minLen >= 3 && Math.abs(fa.length - fb.length) <= 2 && (fa.startsWith(fb) || fb.startsWith(fa))) {
          return true;
        }
      }
    }
  }
  return false;
}

export function tokensMatch(a, b) {
  return formsOverlap(a, b);
}

// Distinct content tokens with their matched flags against another text.
export function matchTokens(claimTokens, windowTokens) {
  const matched = new Array(claimTokens.length).fill(false);
  const windowMatched = new Array(windowTokens.length).fill(false);
  for (let i = 0; i < claimTokens.length; i++) {
    for (let j = 0; j < windowTokens.length; j++) {
      if (formsOverlap(claimTokens[i], windowTokens[j])) {
        matched[i] = true;
        windowMatched[j] = true;
      }
    }
  }
  return { matched, windowMatched };
}

export function charNgrams(compact, n = 3) {
  const grams = new Set();
  if (!compact) return grams;
  if (compact.length < n) {
    for (const ch of compact) grams.add(ch);
    return grams;
  }
  for (let i = 0; i + n <= compact.length; i++) grams.add(compact.slice(i, i + n));
  return grams;
}

export function diceCoefficient(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let overlap = 0;
  const [small, large] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const item of small) if (large.has(item)) overlap++;
  return (2 * overlap) / (setA.size + setB.size);
}

export function longestCommonSubstringLength(a, b) {
  if (!a || !b) return 0;
  let prev = new Uint16Array(b.length + 1);
  let curr = new Uint16Array(b.length + 1);
  let best = 0;
  for (let i = 1; i <= a.length; i++) {
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      if (ca === b.charCodeAt(j - 1)) {
        const v = prev[j - 1] + 1;
        curr[j] = v;
        if (v > best) best = v;
      } else {
        curr[j] = 0;
      }
    }
    const tmp = prev; prev = curr; curr = tmp;
  }
  return best;
}

export function extractNumbers(text) {
  const s = normalizeMatch(text);
  const found = s.match(/\d+/g) || [];
  return Array.from(new Set(found));
}

export function normalizeQuoteSpace(text) {
  return normalizeMatch(text);
}
