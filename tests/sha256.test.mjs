import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../src/lib/sha256.js';

const nodeHash = (input) => createHash('sha256').update(input).digest('hex');

test('sha256 matches known vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});

test('sha256 matches node crypto at padding boundaries', () => {
  for (const len of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 100000]) {
    const input = 'a'.repeat(len);
    assert.equal(sha256Hex(input), nodeHash(input), 'length ' + len);
  }
});

test('sha256 matches node crypto for Korean and mixed text', () => {
  const samples = [
    '고려대는 모든 시험에서 생성형 AI 사용을 금지한다',
    '허용되지 않은 전자기기는 시험장에 가져오지 않도록 하며',
    'Article 5: Prohibited AI practices - note',
    '한글 English 123 !@# \n 줄바꿈',
    '😀 emoji and 한국어'
  ];
  for (const s of samples) assert.equal(sha256Hex(s), nodeHash(s));
});

test('sha256 accepts Uint8Array and ArrayBuffer', () => {
  const bytes = new TextEncoder().encode('backcheck');
  assert.equal(sha256Hex(bytes), nodeHash('backcheck'));
  assert.equal(sha256Hex(bytes.buffer), nodeHash('backcheck'));
});

test('sha256 does not mutate its input', () => {
  const bytes = new TextEncoder().encode('unchanged');
  const copy = bytes.slice();
  sha256Hex(bytes);
  assert.deepEqual(bytes, copy);
});
