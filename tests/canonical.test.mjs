import test from 'node:test';
import assert from 'node:assert/strict';
import { stableStringify, canonicalEqual } from '../src/lib/canonical.js';

test('key order does not change the canonical string', () => {
  const a = { b: 1, a: { d: [1, 2, { y: 'x', z: null }], c: true } };
  const b = { a: { c: true, d: [1, 2, { z: null, y: 'x' }] }, b: 1 };
  assert.equal(stableStringify(a), stableStringify(b));
  assert.equal(stableStringify(a), '{"a":{"c":true,"d":[1,2,{"y":"x","z":null}]},"b":1}');
  assert.equal(canonicalEqual(a, b), true);
});

test('undefined members are dropped and array undefined becomes null', () => {
  assert.equal(stableStringify({ a: 1, b: undefined }), '{"a":1}');
  assert.equal(stableStringify([1, undefined, 3]), '[1,null,3]');
});

test('negative zero and non-finite numbers are handled', () => {
  assert.equal(stableStringify(-0), '0');
  assert.throws(() => stableStringify(NaN), TypeError);
  assert.throws(() => stableStringify(Infinity), TypeError);
});

test('strings are escaped and Hangul is preserved literally', () => {
  const s = stableStringify({ claim: '고려대는 "시험"을 본다' });
  assert.equal(s, '{"claim":"고려대는 \\"시험\\"을 본다"}');
  assert.ok(s.includes('고려대는'));
});

test('unsupported types throw', () => {
  assert.throws(() => stableStringify(() => 1), TypeError);
  assert.throws(() => stableStringify(Symbol('x')), TypeError);
});
