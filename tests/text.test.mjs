import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMatch, normalizeDisplay, compactText, tokenize, contentTokens, tokensMatch,
  charNgrams, diceCoefficient, longestCommonSubstringLength, extractNumbers, detectLanguage
} from '../src/lib/text.js';

test('normalizeMatch folds case, punctuation, quotes, and commas in numbers', () => {
  assert.equal(normalizeMatch('  For $95,000\n adjusted gross income (AGI) or less. '), 'for 95000 adjusted gross income agi or less');
  assert.equal(normalizeMatch('NIST’s   “Framework”'), 'nist framework');
  assert.equal(normalizeMatch('NIST’s framework'), 'nist framework');
  assert.equal(normalizeMatch('café ÉCOLE'), 'cafe ecole');
  assert.equal(normalizeMatch('허용되지 않은 전자기기는, 시험장에!'), '허용되지 않은 전자기기는 시험장에');
});

test('normalizeMatch keeps apostrophes inside contractions', () => {
  assert.equal(normalizeMatch("don't do it"), "don't do it");
});

test('normalizeDisplay collapses spaces and blank lines but keeps sentence punctuation', () => {
  assert.equal(normalizeDisplay('  a   b \n\n\n c  '), 'a b\n\nc');
});

test('Korean tokens strip particles and keep a stem form', () => {
  const forms = (word) => tokenize(word)[0].forms;
  assert.ok(forms('시험에서').includes('시험'));
  assert.ok(forms('전자기기는').includes('전자기기'));
  assert.ok(forms('근로소득만').includes('근로소득'));
  assert.ok(forms('선택하여').includes('선택'));
  assert.ok(forms('시험장에').includes('시험장'));
  assert.ok(forms('허용되지').includes('허용'));
  assert.equal(forms('국가').includes('국'), false);
});

test('Korean prefix match requires at least three characters', () => {
  assert.equal(tokensMatch(tokenize('고려대')[0], tokenize('고려대학교')[0]), true);
  assert.equal(tokensMatch(tokenize('시험장')[0], tokenize('시험')[0]), false);
  assert.equal(tokensMatch(tokenize('시험에서')[0], tokenize('시험마다')[0]), true);
});

test('English stemming matches inflections and derived forms', () => {
  const match = (a, b) => tokensMatch(tokenize(a)[0], tokenize(b)[0]);
  assert.equal(match('prohibits', 'prohibited'), true);
  assert.equal(match('using', 'use'), true);
  assert.equal(match('emotions', 'emotion'), true);
  assert.equal(match('workplaces', 'workplace'), true);
  assert.equal(match('institutions', 'institution'), true);
  assert.equal(match('requires', 'required'), true);
  assert.equal(match('management', 'manage'), true);
  assert.equal(match('comments', 'comment'), true);
  assert.equal(match('framework', 'frameworks'), true);
  assert.equal(match('policies', 'policy'), true);
  assert.equal(match('education', 'educate'), true);
  assert.equal(match('system', 'systems'), true);
  assert.equal(match('apple', 'apply'), false);
});

test('contentTokens drops function words but keeps topic words and numbers', () => {
  const raws = (s) => contentTokens(s).map((t) => t.raw);
  assert.deepEqual(raws('고려대는 모든 시험에서 생성형 AI 사용을 금지한다'), ['고려대는', '시험에서', '생성형', 'ai', '사용을']);
  assert.deepEqual(raws('Anyone can use IRS Free File, regardless of income.'), ['use', 'irs', 'free', 'file', 'income']);
  assert.deepEqual(raws('For $95,000 or less'), ['95000', 'less']);
  assert.deepEqual(raws('수 없다 있는 자는 한다'), []);
});

test('extractNumbers finds distinct integers across text', () => {
  assert.deepEqual(extractNumbers('Age 17 to 85 with $95,000 or less, until February 8, 2027.'),
    ['17', '85', '95000', '8', '2027']);
  assert.deepEqual(extractNumbers('2007년생 20세'), ['2007', '20']);
  assert.deepEqual(extractNumbers('no digits here'), []);
});

test('charNgrams, diceCoefficient, and longestCommonSubstringLength behave', () => {
  assert.deepEqual([...charNgrams('abc', 2)], ['ab', 'bc']);
  assert.deepEqual([...charNgrams('ab', 3)], ['a', 'b']);
  assert.equal(diceCoefficient(new Set(['a', 'b']), new Set(['b', 'c'])), 0.5);
  assert.equal(diceCoefficient(new Set(), new Set(['a'])), 0);
  assert.equal(longestCommonSubstringLength('abcde', 'zzcdezz'), 3);
  assert.equal(longestCommonSubstringLength('', 'abc'), 0);
  assert.equal(longestCommonSubstringLength('고려대학교', '고려대'), 3);
});

test('compactText removes spaces and punctuation', () => {
  assert.equal(compactText('Hello, World! 한글 테스트.'), 'helloworld한글테스트');
  assert.equal(compactText(''), '');
});

test('detectLanguage distinguishes Korean and English', () => {
  assert.equal(detectLanguage('고려대는 모든 시험에서 AI 사용을 금지한다'), 'ko');
  assert.equal(detectLanguage('The AI Act prohibits social scoring.'), 'en');
  assert.equal(detectLanguage('12345'), 'unknown');
});
