import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeClaim, matchUnit, summarize, verifyQuoteOffsets, scopedSourceCues, THRESHOLDS, VERDICT } from '../src/lib/matcher.js';
import { contentTokens } from '../src/lib/text.js';
import { segmentSnapshot } from '../src/lib/segment.js';

function check(claim, sourceText) {
  const result = analyzeClaim(claim, sourceText);
  return { result, a: result.assertions[0] };
}

test('a claim stated in the source is QUOTED with exact offsets', () => {
  const source = 'The library closes at 9 PM on weekdays. The library opens at 9 AM.';
  const { a } = check('The library closes at 9 PM on weekdays.', source);
  assert.equal(a.verdict, VERDICT.QUOTED);
  assert.equal(a.quote, 'The library closes at 9 PM on weekdays.');
  assert.equal(source.slice(a.quoteStart, a.quoteEnd), a.quote);
  assert.equal(verifyQuoteOffsets(a, source), true);
});

test('a negated source line gives CONFLICT CUE, not QUOTED', () => {
  const source = 'The library closes at 9 PM on weekdays. The library is not open on Sundays.';
  const { a } = check('The library is open on Sundays.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.equal(a.conflict, 'source-negates');
  assert.ok(a.quote.includes('not open on Sundays'));
});

test('universal claim against an only line gives CONFLICT CUE', () => {
  const source = 'Only graduate students can reserve a study room. Undergraduates may use the reading hall.';
  const { a } = check('All students can reserve a study room.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('all-vs-limited') || a.conflicts.includes('all-vs-some'));
});

test('a universal claim that drops a trailing exception is flagged', () => {
  const source = 'The rule applies to every branch, except the main office.';
  const { a } = check('The rule applies to every branch.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('all-vs-limited'));
});

test('a claim that keeps the exception is QUOTED', () => {
  const source = 'The rule applies to every branch, except the main office.';
  const { a } = check('The rule applies to every branch except the main office.', source);
  assert.equal(a.verdict, VERDICT.QUOTED);
});

test('opposite state words flip even a short claim to CONFLICT CUE', () => {
  const { a } = check('신청은 무료다.', '신청은 유료다.');
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('antonym-conflict'));
  const office = check('The office is open until 5 PM.', 'The office is closed at 5 PM.');
  assert.equal(office.a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(office.a.conflicts.includes('antonym-conflict'));
});

test('a dollar amount with a thousands separator is not split on its comma', () => {
  const { a } = check('The fee is $40 per month.', 'The fee is $40,000 per month.');
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('number-mismatch'));
  assert.equal(a.quote, 'The fee is $40,000 per month.');
});

test('a trailing "but not" restriction is caught as a scope conflict', () => {
  const source = 'The policy applies to all staff, but not to part-time staff.';
  const { a } = check('The policy applies to all staff.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('all-vs-limited'));
});

test('a separate rule in a following clause does not create a false conflict', () => {
  const source = 'All students must register for the seminar, and only full-time students pay the lab fee.';
  const { a } = check('All students must register for the seminar.', source);
  assert.equal(a.verdict, VERDICT.QUOTED);
  assert.deepEqual(a.conflicts, []);
});

test('an obligation claim against a voluntary line gives CONFLICT CUE', () => {
  const source = 'The Framework is a set of guidelines for voluntary use by organizations.';
  const { a } = check('Organizations must follow the Framework.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('obligation-vs-optional'));
});

test('a different number gives CONFLICT CUE with number-mismatch', () => {
  const source = 'The annual fee is $40 per household.';
  const { a } = check('The annual fee is $30 per household.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('number-mismatch'));
});

test('a claim that shares only a generic topic word is NO MATCHING LINE', () => {
  const source = 'The library closes at 9 PM on weekdays.';
  const { a } = check('The library has a rooftop garden and a cafe.', source);
  assert.equal(a.verdict, VERDICT.NO_MATCHING_LINE);
  assert.equal(a.conflicts.length, 0);
  assert.equal(verifyQuoteOffsets(a, source), true);
});

test('unrelated claim is NO MATCHING LINE and still carries a valid closest line', () => {
  const source = 'The office is closed on public holidays.\nApplications are accepted online.';
  const { a } = check('The office pays for parking for every visitor.', source);
  assert.equal(a.verdict, VERDICT.NO_MATCHING_LINE);
  assert.ok(a.quote.length > 0);
  assert.equal(source.slice(a.quoteStart, a.quoteEnd), a.quote);
});

test('no source gives NO SOURCE for every assertion unit', () => {
  const result = analyzeClaim('First claim. Second claim.', '');
  assert.equal(result.assertions.length, 2);
  for (const a of result.assertions) {
    assert.equal(a.verdict, VERDICT.NO_SOURCE);
    assert.equal(a.quote, null);
    assert.equal(a.quoteStart, null);
    assert.equal(a.quoteEnd, null);
    assert.equal(verifyQuoteOffsets(a, ''), true);
  }
  assert.equal(summarize(result.assertions), VERDICT.NO_SOURCE);
  assert.equal(analyzeClaim('A claim here.', null).assertions[0].verdict, VERDICT.NO_SOURCE);
});

test('mixed claim splits into assertions with separate verdicts', () => {
  const source = 'The library closes at 9 PM on weekdays. The library is not open on Sundays. Labs open at 8 AM.';
  const result = analyzeClaim('The library closes at 9 PM on weekdays. The library is open on Sundays. Labs open at 8 AM.', source);
  assert.equal(result.assertions.length, 3);
  assert.deepEqual(result.assertions.map((a) => a.verdict), ['QUOTED', 'CONFLICT CUE', 'QUOTED']);
  assert.equal(summarize(result.assertions), VERDICT.CONFLICT_CUE);
});

test('a claim mixing a quoted line and an absent line summarizes as NO MATCHING LINE', () => {
  const source = 'The library closes at 9 PM on weekdays.';
  const result = analyzeClaim('The library closes at 9 PM on weekdays. The library has a rooftop garden.', source);
  assert.deepEqual(result.assertions.map((a) => a.verdict), ['QUOTED', 'NO MATCHING LINE']);
  assert.equal(summarize(result.assertions), VERDICT.NO_MATCHING_LINE);
});

test('empty claim throws a clear error', () => {
  assert.throws(() => analyzeClaim('   ', 'some text'), /Claim text is empty/);
});

test('analysis is deterministic', () => {
  const source = 'Applications are accepted from March 1 to March 31.';
  const a = analyzeClaim('Applications are accepted from March 1 to March 31.', source);
  const b = analyzeClaim('Applications are accepted from March 1 to March 31.', source);
  assert.deepEqual(a, b);
});

test('quotes spanning sentence boundaries stay exact slices', () => {
  const source = 'First line about fees.\nSecond line about the deadline of June 30.\nThird line.';
  const { a } = check('Fees and the deadline of June 30.', source);
  assert.equal(source.slice(a.quoteStart, a.quoteEnd), a.quote);
  assert.ok(a.quote.includes('\n'));
});

test('scopedSourceCues ignores obligation in an unmatched trailing clause', () => {
  const claimTokens = contentTokens('Employees who work full time may choose remote days');
  const cues = scopedSourceCues('Employees who work full time may choose remote days, while contractors must come in daily.', claimTokens);
  assert.equal(cues.obligation, false);
  assert.equal(cues.optional, true);
});

test('thresholds are exported and sane', () => {
  assert.ok(THRESHOLDS.quotedCoverage > THRESHOLDS.conflictCoverage);
  assert.ok(THRESHOLDS.quotedSupport > 0 && THRESHOLDS.quotedSupport < 1);
});

test('matchUnit reports the best span for a single unit', () => {
  const source = 'Line one is unrelated.\nThe bus runs every 15 minutes on weekdays.\nLine three.';
  const spans = segmentSnapshot(source).map((u) => ({ start: u.start, end: u.end, unitCount: 1 }));
  const a = matchUnit('The bus runs every 15 minutes on weekdays.', source, spans);
  assert.equal(a.verdict, VERDICT.QUOTED);
  assert.equal(a.quote, 'The bus runs every 15 minutes on weekdays.');
});

const LONG_LIST_SOURCE = '1. The following practices shall be prohibited:\n\n'
  + '(a) the placing on the market, the putting into service or the use of an AI system that deploys subliminal techniques beyond a person’s consciousness or purposefully manipulative or deceptive techniques, with the objective, or the effect, of materially distorting the behaviour of a person or a group of persons by appreciably impairing their ability to make an informed decision, thereby causing them or a member of their family to take a decision that they would not have otherwise taken in a manner that causes or is reasonably likely to cause that person, another person or group of persons significant harm or serious damage;\n\n'
  + '(h) the use of ‘real-time’ remote biometric identification systems in publicly accessible spaces for the purposes of law enforcement, unless and in so far as such use is strictly necessary for listed objectives.';

test('a long single list item longer than the span limit is still matched', () => {
  assert.ok(LONG_LIST_SOURCE.includes('(a) the placing'));
  const sentence = segmentSnapshot(LONG_LIST_SOURCE).find((u) => u.text.startsWith('(a) '));
  assert.ok(sentence.text.length > THRESHOLDS.maxChars);
  const { a } = check('The Act prohibits the placing on the market of an AI system that deploys subliminal techniques beyond a person’s consciousness.', LONG_LIST_SOURCE);
  assert.equal(a.verdict, VERDICT.QUOTED);
  assert.ok(a.quote.startsWith('(a) the placing'));
  assert.ok(a.quote.includes('subliminal techniques'));
});

test('a prohibition lead-in governs its list items: an allows claim is a conflict', () => {
  const { a } = check('The Act allows real-time remote biometric identification systems in publicly accessible spaces for the purposes of law enforcement.', LONG_LIST_SOURCE);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('permission-vs-prohibition'));
  const consistent = check('The Act prohibits the use of real-time remote biometric identification systems in publicly accessible spaces for the purposes of law enforcement, unless strictly necessary for listed objectives.', LONG_LIST_SOURCE);
  assert.equal(consistent.a.verdict, VERDICT.QUOTED);
});

test('a claim that says without exception against a stated exception is a conflict', () => {
  const source = 'AI systems to infer emotions of a natural person in the areas of workplace and education institutions, except where the use of the AI system is intended for medical or safety reasons.';
  const { a } = check('The Act prohibits AI systems to infer emotions of a natural person in the areas of workplace and education institutions without exception.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('claim-no-exception'));
});

test('not mandatory is read as agreeing with a voluntary source', () => {
  const source = 'The Framework is a set of guidelines for voluntary use and is intended to improve trustworthiness. Organizations may follow the Framework.';
  const { a } = check('Following the Framework is not mandatory.', source);
  assert.equal(a.verdict, VERDICT.QUOTED);
  assert.deepEqual(a.conflicts, []);
});

test('a firm duty against a best-effort clause is flagged as obligation-vs-effort', () => {
  const source = 'Providers and deployers of AI systems shall take measures to ensure, to their best extent, a sufficient level of AI literacy of their staff.';
  const { a } = check('Providers and deployers of AI systems must ensure a sufficient level of AI literacy of their staff.', source);
  assert.equal(a.verdict, VERDICT.CONFLICT_CUE);
  assert.ok(a.conflicts.includes('obligation-vs-effort'));
  const withEffort = check('Providers and deployers of AI systems shall take measures to ensure, to their best extent, a sufficient level of AI literacy of their staff.', source);
  assert.equal(withEffort.a.verdict, VERDICT.QUOTED);
});
