import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentSnapshot, buildSpans, findLeadIns, extractAssertions, stripHearsay } from '../src/lib/segment.js';

const sample = '첫 문장입니다. 두 번째 문장입니다!\n\n새 문단입니다? 소수점 3.7은 자르지 않습니다.\n마지막 줄';

test('segmentSnapshot returns trimmed text with exact offsets', () => {
  const units = segmentSnapshot(sample);
  assert.equal(units.length, 5);
  for (const unit of units) {
    assert.equal(sample.slice(unit.start, unit.end), unit.text);
    assert.equal(unit.text, unit.text.trim());
  }
  assert.equal(units[0].text, '첫 문장입니다.');
  assert.equal(units[1].text, '두 번째 문장입니다!');
  assert.equal(units[2].text, '새 문단입니다?');
  assert.equal(units[3].text, '소수점 3.7은 자르지 않습니다.');
  assert.equal(units[4].text, '마지막 줄');
  assert.equal(units[0].paragraph, 0);
  assert.equal(units[1].paragraph, 0);
  assert.ok(units[2].paragraph > units[1].paragraph);
});

test('segmentSnapshot skips blank units and punctuation only lines', () => {
  const text = '\n\n---\n\n...\n\n한 줄\n';
  const units = segmentSnapshot(text);
  assert.equal(units.length, 1);
  assert.equal(units[0].text, '한 줄');
});

test('segmentSnapshot keeps closing quotes with the sentence', () => {
  const text = 'He said "stop." Next sentence.';
  const units = segmentSnapshot(text);
  assert.equal(units[0].text, 'He said "stop."');
  assert.equal(units[1].text, 'Next sentence.');
  assert.equal(text.slice(units[0].start, units[0].end), units[0].text);
});

test('buildSpans stays within a paragraph and respects limits', () => {
  const text = 'A one. A two. A three.\n\nB one. B two.';
  const units = segmentSnapshot(text);
  const spans = buildSpans(units, { maxSentences: 2, maxChars: 100 });
  assert.ok(spans.some((s) => s.start === 0 && s.unitCount === 2));
  assert.ok(spans.every((s) => text.slice(s.start, s.end).length <= 100));
  const crossing = spans.filter((s) => {
    const slice = text.slice(s.start, s.end);
    return slice.includes('A three') && slice.includes('B one');
  });
  assert.equal(crossing.length, 0);
  const limited = buildSpans(segmentSnapshot(text), { maxSentences: 3, maxChars: 15 });
  assert.ok(limited.every((s) => s.end - s.start <= 15));
});

test('extractAssertions strips Korean hearsay frames and keeps the statement', () => {
  assert.deepEqual(extractAssertions('고려대는 모든 시험에서 생성형 AI 사용을 금지한다고 하던데요.'), ['고려대는 모든 시험에서 생성형 AI 사용을 금지한다']);
  assert.deepEqual(extractAssertions('2007년생은 20세 검사 후 입영을 선택할 수 없다고 하던데요.'), ['2007년생은 20세 검사 후 입영을 선택할 수 없다']);
  assert.deepEqual(extractAssertions('병역판정검사 대상자는 매년 19세가 되는 사람이라고 하던데요.'), ['병역판정검사 대상자는 매년 19세가 되는 사람이라']);
  assert.deepEqual(extractAssertions('근로장려금 신청은 5월에 한다던데요?'), ['근로장려금 신청은 5월에 한다']);
  assert.deepEqual(extractAssertions('등록금이 오른대요.'), ['등록금이 오른다']);
  assert.deepEqual(extractAssertions('"시험은 어렵다고요"'), ['시험은 어렵다']);
});

test('extractAssertions strips English hearsay frames', () => {
  assert.deepEqual(extractAssertions('I heard that the office is closed on Fridays.'), ['the office is closed on Fridays']);
  assert.deepEqual(extractAssertions('Apparently the deadline moved, or so I heard.'), ['the deadline moved']);
  assert.deepEqual(extractAssertions('They say students can choose their exam date.'), ['students can choose their exam date']);
});

test('extractAssertions splits sentences and connectors and caps at four units', () => {
  const units = extractAssertions('First claim here. Second claim here? Third one.');
  assert.equal(units.length, 3);
  const joined = extractAssertions('하나는 이렇고 그리고 둘은 저렇다');
  assert.equal(joined.length, 2);
  const many = extractAssertions('하나 하나 하나. 둘 둘 둘. 셋 셋 셋. 넷 넷 넷. 다섯 다섯 다섯.');
  assert.equal(many.length, 4);
  assert.ok(many[3].includes('넷') && many[3].includes('다섯'));
});

test('extractAssertions strips leading fillers and empty input returns empty list', () => {
  assert.deepEqual(extractAssertions('혹시, 도서관이 24시간 열려 있다고 하던데요.'), ['도서관이 24시간 열려 있다']);
  assert.deepEqual(extractAssertions(''), []);
  assert.deepEqual(extractAssertions('   ...  '), []);
});

test('stripHearsay leaves plain statements untouched', () => {
  assert.equal(stripHearsay('근로소득만 있는 자는 신청할 수 있다'), '근로소득만 있는 자는 신청할 수 있다');
});

test('buildSpans keeps a single sentence longer than maxChars as its own span', () => {
  const long = 'The following AI practice is prohibited: ' + 'the placing on the market of a system that deploys subliminal techniques '.repeat(8).trim() + '.';
  assert.ok(long.length > 560);
  const text = long + '\n\nA short second paragraph.';
  const units = segmentSnapshot(text);
  const spans = buildSpans(units, { maxSentences: 3, maxChars: 560 });
  const single = spans.find((s) => s.firstUnit === 0 && s.unitCount === 1);
  assert.ok(single, 'over-long single sentence span exists');
  assert.equal(text.slice(single.start, single.end), long);
  assert.equal(spans.some((s) => s.unitCount > 1 && s.end - s.start > 560), false);
  const tiny = buildSpans(segmentSnapshot('A one. A two.'), { maxSentences: 2, maxChars: 100, maxSingleChars: 3 });
  assert.equal(tiny.some((s) => s.unitCount === 1), false);
});

test('findLeadIns attaches a colon lead-in to the list items that follow it', () => {
  const text = '1. The following practices shall be prohibited:\n\n(a) the first practice;\n\n(b) the second practice.\n\n(c) the third practice. A later sentence that is not a list item.';
  const units = segmentSnapshot(text);
  const leads = findLeadIns(units);
  const indexOf = (needle) => units.findIndex((u) => u.text.includes(needle));
  assert.deepEqual(leads.get(indexOf('(a) the first')), ['The following practices shall be prohibited:']);
  assert.deepEqual(leads.get(indexOf('(b) the second')), ['The following practices shall be prohibited:']);
  assert.equal(leads.has(indexOf('later sentence')), false);
  assert.equal(findLeadIns(segmentSnapshot('No colon here. (a) not governed.')).size, 0);
});

test('extractAssertions keeps decimals intact and splits on real sentence ends', () => {
  assert.deepEqual(extractAssertions('The rate rose 3.7 percent last year.'), ['The rate rose 3.7 percent last year']);
  assert.deepEqual(extractAssertions('The fee is $9.50. The deadline is May 3. Apply now.'), ['The fee is $9.50', 'The deadline is May 3', 'Apply now']);
  assert.deepEqual(extractAssertions('정말? 맞다!'), ['정말', '맞다']);
});
