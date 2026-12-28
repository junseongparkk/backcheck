import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCues, compareCues, isRestricted, CONFLICT_TEXT } from '../src/lib/cues.js';

test('extractCues reads Korean quantifier, prohibition, and permission', () => {
  const claim = extractCues('고려대는 모든 시험에서 생성형 AI 사용을 금지한다');
  assert.equal(claim.all, true);
  assert.equal(claim.prohibition, true);
  assert.equal(claim.negation, false);
  assert.equal(claim.optional, false);
  assert.equal(claim.permission, false);

  const negation = extractCues('허용되지 않은 전자기기는 시험장에 가져오지 않도록 하며');
  assert.equal(negation.negation, true);
  assert.equal(negation.permission, false);
  assert.equal(negation.prohibition, false);

  const allowed = extractCues('해당 시험에서 사전에 허용한 경우에만 안내된 범위 내에서 사용 가능');
  assert.equal(allowed.permission, true);
  assert.equal(allowed.only, true);
  assert.equal(allowed.condition, true);
  assert.equal(allowed.all, false);
  assert.equal(allowed.negation, false);
});

test('extractCues reads Korean obligation, optional, and exception', () => {
  assert.equal(extractCues('정기신청을 하셔야 합니다').obligation, true);
  assert.equal(extractCues('반기신청과 정기신청을 선택하여 신청할 수 있고').optional, true);
  assert.equal(extractCues('지원 대상에서 제외된다').exception, true);
  assert.equal(extractCues('예외 없이 모든 시험에서').noException, true);
  assert.equal(extractCues('예외 없이 모든 시험에서').exception, false);
  assert.equal(extractCues('예외 없이 모든 시험에서').negation, false);
  assert.equal(extractCues('불가능하다').optional, false);
  assert.equal(extractCues('불가능하다').permission, false);
});

test('extractCues reads English quantifier, obligation, optional, exception, and numbers', () => {
  const must = extractCues('Companies must legally follow the framework');
  assert.equal(must.obligation, true);
  assert.equal(must.optional, false);

  const voluntary = extractCues('The Framework is a set of guidelines for voluntary use');
  assert.equal(voluntary.optional, true);
  assert.equal(voluntary.obligation, false);

  const limited = extractCues('Guided tax software: For $95,000 adjusted gross income (AGI) or less.');
  assert.equal(limited.limit, true);
  assert.deepEqual(limited.numbers, ['95000']);

  const anyIncome = extractCues('Anyone can use it, regardless of income');
  assert.equal(anyIncome.all, true);
  assert.equal(anyIncome.optional, true);

  const except = extractCues('Applies to every branch, except the main office');
  assert.equal(except.exception, true);
  assert.equal(except.all, true);

  const noExcept = extractCues('Applies to everyone with no exceptions');
  assert.equal(noExcept.noException, true);
  assert.equal(noExcept.exception, false);
  assert.equal(noExcept.negation, false);
  assert.equal(noExcept.all, true);

  const notAllowed = extractCues('This is not allowed for visitors');
  assert.equal(notAllowed.permission, false);
  assert.equal(notAllowed.negation, true);
});

test('compareCues flags obligation-vs-optional', () => {
  const conflicts = compareCues(
    extractCues('Companies must follow the NIST framework'),
    extractCues('published the voluntary Risk Management Framework')
  );
  assert.ok(conflicts.includes('obligation-vs-optional'));
});

test('compareCues flags all-vs-limited and all-vs-some', () => {
  const limited = compareCues(
    extractCues('Anyone can use it, regardless of income'),
    extractCues('For $95,000 or less')
  );
  assert.ok(limited.includes('all-vs-limited'));

  const some = compareCues(extractCues('All students get this'), extractCues('Some students get this'));
  assert.ok(some.includes('all-vs-some'));

  const scope = compareCues(
    extractCues('The AI Act prohibits all emotion recognition'),
    extractCues('AI systems to infer emotions in the workplace and education institutions, except for medical or safety reasons')
  );
  assert.ok(scope.includes('all-vs-limited'));
});

test('compareCues flags prohibition-vs-permission and negation mismatch', () => {
  const banned = compareCues(
    extractCues('고려대는 모든 시험에서 생성형 AI 사용을 금지한다'),
    extractCues('해당 시험에서 사전에 허용한 경우에만 안내된 범위 내에서 사용 가능')
  );
  assert.ok(banned.includes('prohibition-vs-permission'));
  assert.ok(banned.includes('all-vs-limited'));

  const negated = compareCues(
    extractCues('2007년생은 20세 검사 후 입영을 선택할 수 없다'),
    extractCues('2007년생은 19세 병역판정검사와 20세 검사 후 입영 중 선택이 가능합니다')
  );
  assert.ok(negated.includes('claim-negates'));
});

test('compareCues flags number-mismatch and stays quiet when numbers agree', () => {
  const mismatch = compareCues(extractCues('The fee is $30 per year'), extractCues('The fee is $40 per year'));
  assert.ok(mismatch.includes('number-mismatch'));
  const agree = compareCues(extractCues('The fee is $40 per year'), extractCues('The fee is $40 per year'));
  assert.equal(agree.length, 0);
});

test('compareCues returns no conflict when cues agree', () => {
  assert.deepEqual(compareCues(
    extractCues('근로소득만 있는 자는 반기신청과 정기신청을 선택하여 신청할 수 있다'),
    extractCues('근로소득만 있는 자는 반기신청과 정기신청을 선택하여 신청할 수 있고')
  ), []);
  assert.deepEqual(compareCues(
    extractCues('The AI Act prohibits using AI to infer emotions in workplaces, except for medical or safety reasons'),
    extractCues('the use of AI systems to infer emotions of a natural person in the areas of workplace and education institutions, except for medical or safety reasons')
  ), []);
});

test('conflict text exists for every conflict kind and restriction helper works', () => {
  for (const kind of ['claim-negates', 'source-negates', 'all-vs-some', 'all-vs-none', 'all-vs-limited',
    'obligation-vs-optional', 'optional-vs-obligation', 'obligation-vs-effort', 'claim-no-exception',
    'claim-only-vs-open', 'antonym-conflict',
    'prohibition-vs-permission', 'permission-vs-prohibition', 'number-mismatch']) {
    assert.equal(typeof CONFLICT_TEXT[kind], 'string');
  }
  assert.equal(isRestricted(extractCues('only for members')), true);
  assert.equal(isRestricted(extractCues('for members')), false);
});

test('opposite state words on the same point give antonym-conflict', () => {
  const closed = compareCues(extractCues('The office is open on weekends'), extractCues('The office is closed on weekends'));
  assert.ok(closed.includes('antonym-conflict'));
  const both = compareCues(extractCues('The office is open and closed on weekends'), extractCues('The office is closed on weekends'));
  assert.equal(both.includes('antonym-conflict'), false);
  const korean = compareCues(extractCues('신청은 무료다'), extractCues('신청은 유료다'));
  assert.ok(korean.includes('antonym-conflict'));
  assert.ok(compareCues(extractCues('등록금이 인상된다'), extractCues('등록금이 인하된다')).includes('antonym-conflict'));
});

test('limit words cover eligibility qualifiers and low-income scope', () => {
  const lowIncome = compareCues(extractCues('Tuition is free for all students'), extractCues('Tuition is free for low-income students'));
  assert.ok(lowIncome.includes('all-vs-limited'));
  const korean = compareCues(extractCues('등록금은 모든 학생에게 무료다'), extractCues('등록금은 저소득층 학생에게 무료다'));
  assert.ok(korean.includes('all-vs-limited'));
});

test('additional scope phrasings are recognized', () => {
  assert.equal(extractCues('Applies to all staff, but not to part-time staff').exception, true);
  assert.equal(extractCues('Open to everyone, not including contractors').exception, true);
  assert.equal(extractCues('학생만이 신청할 수 있다').only, true);
  assert.equal(extractCues('학생 외에는 이용할 수 없다').exception, true);
  assert.equal(extractCues('학생을 빼고 운영한다').exception, true);
});

test('large numbers with several separators stay one number', () => {
  assert.deepEqual(extractCues('The budget is 1,234,567 dollars').numbers, ['1234567']);
});

test('a negated obligation means optional, not negation of the source', () => {
  const notMandatory = extractCues('Following the framework is not mandatory');
  assert.equal(notMandatory.optional, true);
  assert.equal(notMandatory.obligation, false);
  assert.equal(notMandatory.negation, false);
  const notRequired = extractCues('Following the framework is not required');
  assert.equal(notRequired.optional, true);
  assert.equal(notRequired.obligation, false);
  assert.equal(notRequired.negation, false);
  const korean = extractCues('교육을 실시할 의무가 없다');
  assert.equal(korean.optional, true);
  assert.equal(korean.obligation, false);
  assert.equal(korean.negation, false);
  const voluntary = extractCues('The Framework is a set of guidelines for voluntary use');
  assert.deepEqual(compareCues(notMandatory, voluntary), []);
  const againstDuty = compareCues(korean, extractCues('교육을 실시하여야 한다'));
  assert.ok(againstDuty.includes('optional-vs-obligation'));
  assert.equal(againstDuty.includes('claim-negates'), false);
});

test('allow forms are read as permission and flip a prohibition source', () => {
  const allows = extractCues('The Act allows remote identification for law enforcement');
  assert.equal(allows.permission, true);
  const prohibited = extractCues('The following practices shall be prohibited: the use of remote identification systems, unless strictly necessary');
  assert.equal(prohibited.prohibition, true);
  assert.ok(compareCues(allows, prohibited).includes('permission-vs-prohibition'));
});

test('claim-no-exception fires when the claim drops a stated exception', () => {
  const claim = extractCues('The Act prohibits it in workplaces without exception');
  const source = extractCues('the use of AI systems to infer emotions in workplaces, except for medical or safety reasons');
  assert.equal(claim.noException, true);
  assert.ok(compareCues(claim, source).includes('claim-no-exception'));
  const kept = extractCues('The Act prohibits it in workplaces, except for medical or safety reasons');
  assert.equal(compareCues(kept, source).includes('claim-no-exception'), false);
});

test('obligation-vs-effort flags a firm duty against a best-effort clause', () => {
  const claim = extractCues('The Act requires providers to ensure a sufficient level of AI literacy');
  const effort = extractCues('Providers shall take measures to ensure, to their best extent, a sufficient level of AI literacy');
  assert.equal(effort.effort, true);
  assert.ok(compareCues(claim, effort).includes('obligation-vs-effort'));
  const withEffort = extractCues('The Act requires providers to ensure, to their best extent, a sufficient level of AI literacy');
  assert.equal(compareCues(withEffort, effort).includes('obligation-vs-effort'), false);
  const korean = compareCues(
    extractCues('법은 고영향 인공지능 영향평가를 의무로 정하고 있다'),
    extractCues('사전에 사람의 기본권에 미치는 영향을 평가하기 위하여 노력하여야 한다')
  );
  assert.ok(korean.includes('obligation-vs-effort'));
});

test('qualifiers weaker than all are treated as some and over-narrow only claims conflict', () => {
  assert.equal(extractCues('Most courses are free').some, true);
  assert.equal(extractCues('Courses are generally free').some, true);
  assert.equal(extractCues('대부분의 과정은 무료다').some, true);
  const allVsMost = compareCues(extractCues('All courses are free for everyone'), extractCues('Most courses are free'));
  assert.ok(allVsMost.includes('all-vs-some'));
  const onlyVsOpen = compareCues(extractCues('Only students can enter the library'), extractCues('Students and staff can enter the library'));
  assert.ok(onlyVsOpen.includes('claim-only-vs-open'));
  const onlyMatches = compareCues(extractCues('Only students can enter the library'), extractCues('Only students can enter the library'));
  assert.equal(onlyMatches.length, 0);
});
