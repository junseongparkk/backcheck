// Deterministic JSON serialization: object keys sorted, no whitespace,
// undefined members dropped, arrays kept in order.

export function stableStringify(value) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'string') return JSON.stringify(value);
  if (type === 'boolean') return value ? 'true' : 'false';
  if (type === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Cannot serialize a non-finite number');
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',') + ']';
  }
  if (type === 'object') {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return '{' + keys.map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
  }
  throw new TypeError('Cannot serialize value of type ' + type);
}

// Stable stringify for plain data read from JSON, used by callers that want
// to compare two receipts without caring about key order.
export function canonicalEqual(a, b) {
  return stableStringify(a) === stableStringify(b);
}
