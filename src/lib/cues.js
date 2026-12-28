// Cue extraction for quantifiers, obligation, negation, scope restrictions,
// prohibition, and numbers. Claims and source text are compared on these cues
// so that a reversed or overstated claim is flagged instead of being quoted.

import { normalizeDisplay } from './text.js';

function prep(text) {
  let s = normalizeDisplay(String(text || '')).normalize('NFKC').toLowerCase();
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
  return ' ' + s.replace(/\s+/g, ' ') + ' ';
}

function stripNegatedPermission(s) {
  let out = s;
  out = out.replace(/허용\s*(?:되지|하지|되지\s*않|될\s*수\s*없|할\s*수\s*없|불가)/g, ' ');
  out = out.replace(/가능하지\s*않|가능할\s*수\s*없|불가능/g, ' ');
  out = out.replace(/\bnot\s+(?:be\s+)?(?:allowed|permitted|eligible|authori[sz]ed)\b/g, ' ');
  out = out.replace(/\bno\s+longer\s+(?:allowed|permitted)\b/g, ' ');
  return out;
}

function stripNegatedException(s) {
  let out = s;
  out = out.replace(/\b(?:with\s+)?(?:no|without)\s+(?:any\s+)?exceptions?\b/g, ' ');
  out = out.replace(/예외\s*(?:는|가|를)?\s*없(?:이|다|음|습니다)?/g, ' ');
  out = out.replace(/제외\s*(?:는|가|를)?\s*없(?:이|다|음|습니다)?/g, ' ');
  return out;
}

// "not mandatory" and "의무가 아니다" mean optional, not negation of the source.
function stripNegatedObligation(s) {
  let out = s;
  out = out.replace(/\bnot\s+(?:be\s+)?(?:mandatory|required|obligatory|compulsory|a\s+(?:legal\s+)?requirement)\b/g, ' ');
  out = out.replace(/(?:의무|필수)(?:가|는|도|사항은)?\s*(?:아니(?:다|며|고|지|라는|라)?|아닌|없(?:다|음|습니다|어|는|고)?)/g, ' ');
  out = out.replace(/(?:의무화|강제)\s*(?:되지|하지)\s*않(?:는다|음|습니다|고|는|으면|아)?/g, ' ');
  return out;
}

const RE = {
  allKo: /모든|전부|전체|언제나|항상|누구나|어디서나|무조건|전면|일률적|아무나|매(?:년|월|일|주|번|학기|시험|사람|학생|과목|가구)/,
  allEn: /\b(?:all|every|everyone|everybody|anything|everything|anyone|anybody|any|always|unlimited|regardless|entire|whole|universal)\b/,
  someKo: /일부|몇몇|소수|특정|대부분|대다수|일반적으로|보통/,
  someEn: /\b(?:some|somebody|someone|something|several|certain|few|many|most|majority|generally|usually|typically|part\s+of|portion\s+of)\b/,
  noneKo: /아무도|어느\s*것도|전혀/,
  noneEn: /\b(?:none|nobody|no\s+one|nothing)\b/,
  obligationKo: /의무|필수|반드시|하여야|해야\s*(?:한다|합니다|해요|하며|하고|할|됨|된다|한다|입니다)|강제|의무화|하도록\s*(?:한다|합니다|하고|규정|되어)|준수해야|받아야|제출해야|신청해야|하셔야|따라야\s*(?:함|한다|합니다)|셔야/,
  obligationEn: /\b(?:must|required?|requires|mandatory|shall|obligated|obligation|obligatory|have\s+to|has\s+to|had\s+to|need\s+to|needs\s+to)\b/,
  optionalKo: /선택|임의|자율|권장|마음대로|재량|(?<!불)가능|할\s*수\s*있|노력\s*(?:을\s*)?(?:하여야|해야|한다|하도록|을\s*기울)|노력하여야|노력해야/,
  optionalEn: /\b(?:optional|optionally|voluntary|voluntarily|may|might|can|could|encouraged|recommended|recommends|recommend|choice|choose|discretion)\b|\bto\s+(?:their|its|his|her|the)\s+best\s+extent\b|\bbest\s+efforts?\b|\bendeavo(?:u)?r\w*\b/,
  effortKo: /노력\s*(?:을\s*)?(?:하여야|해야|한다|하도록|을\s*기울)|노력하여야|노력해야/,
  effortEn: /\b(?:endeavo(?:u)?r\w*|best\s+efforts?|to\s+(?:their|its|his|her|the)\s+best\s+extent|to\s+the\s+extent\s+appropriate|reasonably\s+endeavou?r\w*|use\s+(?:reasonable|best)\s+efforts?|best\s+endeavou?r\w*)\b/,
  negationKo: /않|못하|못한|못할|못함|아니다|아닌|없다|없음|없습니다|없어|없도록|없으면|없는|없고|불가능|불인정|불허|말아야|마십시오|해서는\s*안|하지\s*말/,
  negationEn: /\b(?:not|no|never|without|cannot|can't|don't|doesn't|isn't|aren't|won't|didn't|shouldn't|mustn't|neither|nor)\b/,
  prohibitionKo: /금지|불허|불가(?!능)|하지\s*못하도록|할\s*수\s*없도록|금한다/,
  prohibitionEn: /\b(?:prohibit\w*|ban|bans|banned|banning|forbid\w*|disallow\w*|outlaw\w*)\b/,
  permissionKo: /(?<!불)가능|허용|할\s*수\s*있|인정|자유롭게/,
  permissionEn: /\b(?:allow(?:s|ed|ing)?|permit(?:s|ted|ting)?|allowed|permitted|authori[sz]ed|eligible|may|can|could)\b/,
  onlyKo: /(?:에만|에서만|에게만|으로만|하고만)|(?:^|\s)[가-힣]+만(?:이|은|도|을|를)?(?=\s|$|[.,)])|뿐(?:이|임|이다)?|오직/,
  onlyEn: /\b(?:only|solely|exclusively|limited\s+to|restricted\s+to|no\s+more\s+than)\b/,
  limitKo: /이하|미만|이상|초과|최대|최소|한도|상한|내외|까지|저소득|수급자|차상위/,
  limitEn: /\b(?:or\s+less|or\s+fewer|or\s+more|at\s+least|at\s+most|up\s+to|more\s+than|less\s+than|fewer\s+than|greater\s+than|under|over|above|below|between|exceed\w*|maximum|minimum|max|min|threshold|within|low-income|low\s+income|need-based|income-based|means-tested|means\s+tested|eligible|qualifying)\b/,
  exceptionKo: /제외|예외|단,|다만|이외|그\s*외|외에는|외에|을\s*빼고|를\s*빼고|빼고|말고/,
  exceptionEn: /\b(?:except\w*|unless|excluding|excluded|other\s+than|apart\s+from|aside\s+from|but\s+not|not\s+including|with\s+the\s+exception)\b/,
  noExceptionKo: /예외\s*(?:는|가|를)?\s*없|제외\s*(?:는|가|를)?\s*없/,
  noExceptionEn: /\b(?:with\s+)?(?:no|without)\s+(?:any\s+)?exceptions?\b/,
  conditionKo: /경우|한해|한하여|조건|때문에|바탕으로|근거로/,
  conditionEn: /\b(?:if|unless|provided|subject\s+to|in\s+case|depending\s+on)\b/
};

// Opposite state words. A claim that uses one side while the source line uses
// the other (and neither uses both) is a contradiction on the same point.
const ANTONYM_PAIRS = [
  { id: 'open-closed', a: /\bopen(?:s|ed|ing)?\b|개방|열려|열림|열린/, b: /\bclos(?:e|ed|es|ing)\b|폐쇄|닫혀|닫힘|닫힌/ },
  { id: 'available-unavailable', a: /\bavailable\b/, b: /\bunavailable\b/ },
  { id: 'valid-invalid', a: /\bvalid\b|유효/, b: /\binvalid\b|무효/ },
  { id: 'legal-illegal', a: /\blegal\b|합법/, b: /\billegal\b|불법/ },
  { id: 'increase-decrease', a: /\bincreas(?:e|es|ed|ing)\b|인상|증가|확대/, b: /\bdecreas(?:e|es|ed|ing)\b|인하|감소|축소/ },
  { id: 'rise-fall', a: /\b(?:rise|rises|rose|rising)\b/, b: /\b(?:fall|falls|fell|falling)\b/ },
  { id: 'raise-lower', a: /\b(?:raise|raises|raised|raising)\b/, b: /\b(?:lower|lowers|lowered|lowering)\b/ },
  { id: 'accept-reject', a: /\baccept(?:s|ed|ing)?\b|승인|허가/, b: /\breject(?:s|ed|ing)?\b|거부|반려/ },
  { id: 'include-exclude', a: /\binclud(?:e|es|ed|ing)\b|포함/, b: /\bexclud(?:e|es|ed|ing)\b|제외/ },
  { id: 'free-paid', a: /무료/, b: /유료/ }
];

export function extractNumbers(text) {
  const s = prep(text);
  let normalized = s;
  while (/(\d),(\d{3})(?!\d)/.test(normalized)) normalized = normalized.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  const found = normalized.match(/\d+/g) || [];
  return Array.from(new Set(found));
}

export function extractCues(text) {
  const raw = prep(text);
  const negClean = stripNegatedObligation(stripNegatedException(raw));
  const permClean = stripNegatedPermission(raw);
  const obligClean = stripNegatedObligation(raw);
  const negatedObligation = /\bnot\s+(?:be\s+)?(?:mandatory|required|obligatory|compulsory|a\s+(?:legal\s+)?requirement)\b/.test(raw)
    || /(?:의무|필수)(?:가|는|도|사항은)?\s*(?:아니(?:다|며|고|지|라는|라)?|아닌|없(?:다|음|습니다|어|는|고)?)/.test(raw)
    || /(?:의무화|강제)\s*(?:되지|하지)\s*않/.test(raw);
  const noException = RE.noExceptionKo.test(raw) || RE.noExceptionEn.test(raw);
  const exception = !noException && (RE.exceptionKo.test(negClean) || RE.exceptionEn.test(negClean));
  const antonyms = [];
  for (const pair of ANTONYM_PAIRS) {
    if (pair.a.test(raw)) antonyms.push(pair.id + ':a');
    if (pair.b.test(raw)) antonyms.push(pair.id + ':b');
  }
  return {
    all: RE.allKo.test(raw) || RE.allEn.test(raw),
    some: RE.someKo.test(raw) || RE.someEn.test(raw),
    none: RE.noneKo.test(raw) || RE.noneEn.test(raw),
    obligation: RE.obligationKo.test(obligClean) || RE.obligationEn.test(obligClean),
    optional: RE.optionalKo.test(raw) || RE.optionalEn.test(raw) || negatedObligation,
    effort: RE.effortKo.test(raw) || RE.effortEn.test(raw),
    negation: RE.negationKo.test(negClean) || RE.negationEn.test(negClean),
    prohibition: RE.prohibitionKo.test(raw) || RE.prohibitionEn.test(raw),
    permission: RE.permissionKo.test(permClean) || RE.permissionEn.test(permClean),
    only: RE.onlyKo.test(raw) || RE.onlyEn.test(raw),
    limit: RE.limitKo.test(raw) || RE.limitEn.test(raw),
    exception,
    noException,
    condition: RE.conditionKo.test(raw) || RE.conditionEn.test(raw),
    antonyms,
    numbers: extractNumbers(text)
  };
}

export function isRestricted(cues) {
  return Boolean(cues.only || cues.limit || cues.exception || cues.condition);
}

export const CONFLICT_TEXT = {
  'claim-negates': 'The claim negates what the source states.',
  'source-negates': 'The source negates what the claim states.',
  'all-vs-some': 'The claim says all, while the source says some.',
  'all-vs-none': 'The claim says all, while the source says none.',
  'all-vs-limited': 'The claim is universal, while the source limits the scope with a condition, limit, or exception.',
  'obligation-vs-optional': 'The claim says it is required, while the source says it is voluntary, optional, or only possible.',
  'optional-vs-obligation': 'The claim says it is optional, while the source says it is required.',
  'obligation-vs-effort': 'The claim states a firm duty, while the source only requires best efforts or measures to support it.',
  'claim-no-exception': 'The claim says there is no exception, while the source states an exception.',
  'claim-only-vs-open': 'The claim says only, while the source states the rule without that restriction.',
  'antonym-conflict': 'The claim uses an opposite state word from the source line for the same point.',
  'prohibition-vs-permission': 'The claim says it is prohibited, while the source allows it under stated conditions.',
  'permission-vs-prohibition': 'The claim says it is allowed, while the source prohibits it.',
  'number-mismatch': 'A number in the claim does not appear in the source line.'
};

export function compareCues(claim, source) {
  const conflicts = [];
  const add = (kind) => {
    if (!conflicts.includes(kind)) conflicts.push(kind);
  };
  if (claim.negation !== source.negation) add(claim.negation ? 'claim-negates' : 'source-negates');
  if (claim.all && source.some && !source.all) add('all-vs-some');
  if (claim.all && source.none && !source.all) add('all-vs-none');
  if (claim.all && isRestricted(source) && !isRestricted(claim)) add('all-vs-limited');
  if (claim.obligation && source.optional && !source.obligation) add('obligation-vs-optional');
  if (claim.obligation && source.effort && !claim.effort && !claim.negation) add('obligation-vs-effort');
  if (claim.optional && source.obligation && !claim.obligation && !claim.negation) add('optional-vs-obligation');
  if (claim.noException && !claim.exception && source.exception && !source.noException) add('claim-no-exception');
  if (claim.only && !source.only && !source.negation && !claim.negation && (source.all || source.permission || source.optional)) {
    add('claim-only-vs-open');
  }
  for (const pair of ANTONYM_PAIRS) {
    const claimA = (claim.antonyms || []).includes(pair.id + ':a');
    const claimB = (claim.antonyms || []).includes(pair.id + ':b');
    const sourceA = (source.antonyms || []).includes(pair.id + ':a');
    const sourceB = (source.antonyms || []).includes(pair.id + ':b');
    if ((claimA && sourceB && !claimB && !sourceA) || (claimB && sourceA && !claimA && !sourceB)) add('antonym-conflict');
  }
  if (claim.prohibition && source.permission && !source.prohibition && !source.negation) add('prohibition-vs-permission');
  if (claim.permission && source.prohibition && !claim.prohibition && !claim.negation) add('permission-vs-prohibition');
  if (claim.numbers.length) {
    const missing = claim.numbers.filter((n) => !source.numbers.includes(n));
    if (missing.length) add('number-mismatch');
  }
  return conflicts;
}
