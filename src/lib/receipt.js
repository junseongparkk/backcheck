// Hash-chained evidence receipts. Each receipt is sealed with SHA-256 over a
// canonical JSON payload; verification needs only this file and sha256.js.

import { sha256Hex } from './sha256.js';
import { stableStringify } from './canonical.js';

export const RECEIPT_SCHEMA = 'backcheck.receipt';
export const PACKAGE_SCHEMA = 'backcheck.verification-package';
export const GENESIS_HASH = '0'.repeat(64);
export const VALID_VERDICTS = ['QUOTED', 'NO MATCHING LINE', 'CONFLICT CUE', 'NO SOURCE'];
export const PROVENANCE_TYPES = ['curated_official', 'user_provided'];

export function snapshotHash(snapshotText) {
  return sha256Hex(String(snapshotText ?? ''));
}

function pickAssertion(assertion) {
  return {
    text: assertion.text,
    verdict: assertion.verdict,
    quote: assertion.quote ?? null,
    quoteStart: assertion.quoteStart ?? null,
    quoteEnd: assertion.quoteEnd ?? null,
    conflict: assertion.conflict ?? null,
    conflicts: Array.isArray(assertion.conflicts) ? [...assertion.conflicts] : [],
    coverage: assertion.coverage ?? 0,
    support: assertion.support ?? 0
  };
}

// Structured provenance lives inside the sealed source object. officialStatus
// is assigned automatically from provenanceType (curated-list membership), not
// by a person at seal time, so humanVerified is recorded explicitly as false.
function pickOfficialStatus(source) {
  const provenanceType = source?.provenanceType ?? null;
  const given = source?.officialStatus && typeof source.officialStatus === 'object' ? source.officialStatus : null;
  const fallback = provenanceType === 'curated_official'
    ? { status: 'curated_official', method: 'curated_library_membership' }
    : (provenanceType === 'user_provided'
      ? { status: 'unverified', method: 'none' }
      : { status: 'not_applicable', method: 'none' });
  return {
    status: given?.status ?? fallback.status,
    method: given?.method ?? fallback.method,
    humanVerified: Boolean(given?.humanVerified)
  };
}

function pickSource(source) {
  return {
    url: source?.url ?? null,
    title: source?.title ?? null,
    publisher: source?.publisher ?? null,
    sourceDomain: source?.sourceDomain ?? null,
    provenanceType: source?.provenanceType ?? null,
    documentDate: source?.documentDate ?? null,
    effectiveDate: source?.effectiveDate ?? null,
    revisionIdentifier: source?.revisionIdentifier ?? null,
    officialStatus: pickOfficialStatus(source),
    capturedAt: source?.capturedAt ?? null,
    snapshotHash: source?.snapshotHash ?? null
  };
}

// Portable verification package: receipt JSON plus the snapshot text it quotes,
// so /verify can run the snapshot-hash and quote-offset checks from one paste.
export function buildVerificationPackage(receipt, snapshotText) {
  return {
    schema: PACKAGE_SCHEMA,
    receipt,
    snapshotText: typeof snapshotText === 'string' ? snapshotText : null
  };
}

export function unpackVerificationPackage(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)
    && value.schema === PACKAGE_SCHEMA
    && value.receipt && typeof value.receipt === 'object' && !Array.isArray(value.receipt)) {
    return {
      receipt: value.receipt,
      snapshotText: typeof value.snapshotText === 'string' ? value.snapshotText : null
    };
  }
  return null;
}

// The payload is exactly the fields covered by the hash. Extra UI metadata
// attached later (for example supersededBy) is ignored by design.
export function receiptPayload(receipt) {
  return {
    schema: receipt.schema,
    claim: receipt.claim,
    assertions: (receipt.assertions || []).map(pickAssertion),
    source: pickSource(receipt.source),
    prevHash: receipt.prevHash,
    sequence: receipt.sequence,
    supersedes: receipt.supersedes ?? null,
    sealedAt: receipt.sealedAt
  };
}

export function computeReceiptHash(receipt) {
  const payload = receiptPayload(receipt);
  return sha256Hex(RECEIPT_SCHEMA + '\n' + stableStringify(payload));
}

export function receiptIdFromHash(hash) {
  return 'r_' + String(hash).slice(0, 16);
}

export function sealReceipt({
  claim, assertions, source, sealedAt,
  prevHash = GENESIS_HASH, sequence = 1, supersedes = null
}) {
  const base = {
    schema: RECEIPT_SCHEMA,
    claim,
    assertions: (assertions || []).map(pickAssertion),
    source: pickSource(source),
    prevHash,
    sequence,
    supersedes,
    sealedAt
  };
  const hash = computeReceiptHash(base);
  return { ...base, receiptId: receiptIdFromHash(hash), hash };
}

export function verifyReceipt(receipt, options = {}) {
  const checks = [];
  const add = (id, label, ok, detail = '') => checks.push({ id, label, ok: Boolean(ok), detail });
  const isObj = receipt !== null && typeof receipt === 'object' && !Array.isArray(receipt);
  const structureOk = isObj && receipt.schema === RECEIPT_SCHEMA && typeof receipt.claim === 'string'
    && Array.isArray(receipt.assertions) && receipt.assertions.length > 0;
  add('structure', 'Receipt has the Backcheck receipt shape', structureOk);
  if (!isObj) return { ok: false, checks, computedHash: null };

  const seqOk = Number.isInteger(receipt.sequence) && receipt.sequence >= 1
    && typeof receipt.prevHash === 'string' && /^[0-9a-f]{64}$/.test(receipt.prevHash)
    && ((receipt.sequence === 1 && receipt.prevHash === GENESIS_HASH && (receipt.supersedes ?? null) === null)
      || (receipt.sequence > 1 && receipt.prevHash !== GENESIS_HASH && receipt.supersedes === receipt.prevHash));
  add('sequence', 'Sequence and chain link fields are well formed (single-receipt check: previous receipt not compared)', seqOk);

  const verdictsOk = Array.isArray(receipt.assertions) && receipt.assertions.length > 0
    && receipt.assertions.every((a) => a && typeof a.text === 'string' && VALID_VERDICTS.includes(a.verdict));
  add('assertions', 'Every assertion carries a known verdict', verdictsOk);

  let computed = null;
  try {
    computed = computeReceiptHash(receipt);
  } catch (err) {
    computed = null;
  }
  add('hash', 'SHA-256 of the canonical receipt equals the sealed hash',
    computed !== null && typeof receipt.hash === 'string' && computed === receipt.hash,
    computed ? 'sealed ' + String(receipt.hash).slice(0, 16) + ', computed ' + computed.slice(0, 16) : '');
  add('id', 'Receipt id is derived from the hash', computed !== null && receipt.receiptId === receiptIdFromHash(computed));

  if (typeof options.snapshotText === 'string' && receipt.source && receipt.source.snapshotHash) {
    const sh = snapshotHash(options.snapshotText);
    add('snapshot', 'Snapshot hash matches the source text', sh === receipt.source.snapshotHash);
    if (Array.isArray(receipt.assertions)) {
      receipt.assertions.forEach((a, i) => {
        if (!a || typeof a !== 'object') {
          add('quote-' + (i + 1), 'Assertion ' + (i + 1) + ' must be an object', false);
          return;
        }
        if (a.verdict === 'NO SOURCE' || a.quote === null) {
          add('quote-' + (i + 1), 'Assertion ' + (i + 1) + ' records no quote', a.verdict === 'NO SOURCE' && a.quote === null);
          return;
        }
        const ok = Number.isInteger(a.quoteStart) && Number.isInteger(a.quoteEnd)
          && a.quoteStart >= 0 && a.quoteEnd <= options.snapshotText.length
          && a.quoteEnd > a.quoteStart
          && options.snapshotText.slice(a.quoteStart, a.quoteEnd) === a.quote;
        add('quote-' + (i + 1), 'Assertion ' + (i + 1) + ' quote matches its offsets in the snapshot', ok);
      });
    }
  }
  return { ok: checks.every((c) => c.ok), checks, computedHash: computed };
}

export function verifyChain(receipts, options = {}) {
  const list = Array.isArray(receipts) ? receipts : [];
  const snapshots = Array.isArray(options.snapshots) ? options.snapshots : [];
  const results = [];
  let ok = list.length > 0;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const single = verifyReceipt(r, { snapshotText: typeof snapshots[i] === 'string' ? snapshots[i] : undefined });
    const linkOk = i === 0
      ? Boolean(r && r.sequence === 1 && r.prevHash === GENESIS_HASH)
      : Boolean(r && list[i - 1] && r.prevHash === list[i - 1].hash && r.sequence === list[i - 1].sequence + 1);
    const passed = single.ok && linkOk;
    if (!passed) ok = false;
    results.push({ index: i, receiptId: r?.receiptId ?? null, ok: passed, linkOk, checks: single.checks });
  }
  return { ok: ok && results.length > 0, results };
}
