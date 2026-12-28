// Privacy controls for the deployment configuration: share tokens, owner keys,
// owner deletion, retention planning, and audit-log scrubbing.
// Pure functions with no Convex imports, so the same module runs in the
// browser app, in Convex mutations, and in Node tests.

import { sha256Hex } from './sha256.js';

export const SHARE_TOKEN_BYTES = 16; // 128 bits
export const OWNER_KEY_BYTES = 32; // 256 bits
export const SHARE_TOKEN_PREFIX = 's_';
export const OWNER_KEY_PREFIX = 'o_';
export const SHARE_TOKEN_PATTERN = /^s_[0-9a-f]{32}$/;
export const OWNER_KEY_PATTERN = /^o_[0-9a-f]{64}$/;
export const SECRET_HASH_PATTERN = /^[0-9a-f]{64}$/;

export const RUN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const UNSHARED_RECEIPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const SOURCE_AFTER_SNAPSHOT_MS = 30 * 24 * 60 * 60 * 1000;
export const AUDIO_RETENTION_MS = 60 * 60 * 1000;

// Notices are part of the policy text in docs/privacy.md. A unit test checks
// that the policy document carries the same sentences.
export const OWNER_KEY_LOSS_NOTICE = 'Your deletion key is stored in this browser. Clearing site data or moving to another browser may remove your ability to manage or delete this receipt. Save the recovery key before leaving this device.';

export const SHARE_CONSENT_NOTICE = 'Anyone with this share link can read the claim, receipt, and the snapshot text used to verify the quoted passage. The link is a bearer credential: anyone who has it can read this content. Do not share claims or source content that must remain confidential. You can revoke access by deleting the shared receipt.';

export const PACKAGE_DISCLOSURE_NOTICE = 'The verification package includes the receipt and the full snapshot text required to reproduce the snapshot hash and quote offsets. Review the snapshot before copying or sharing the package.';

function toHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

// Fills a Uint8Array from a cryptographically secure source. Accepts an
// optional test source: either an object with getRandomValues (like
// globalThis.crypto) or a function that returns a Uint8Array of the given
// length. There is no Math.random fallback: without a secure source this
// throws, so a weak token or key is never issued.
export function secureRandomBytes(length, source) {
  const size = Number(length);
  if (!Number.isInteger(size) || size <= 0) throw new Error('Random byte length must be a positive integer');
  const bytes = new Uint8Array(size);
  if (typeof source === 'function') {
    const filled = source(size);
    if (!(filled instanceof Uint8Array) || filled.length !== size) {
      throw new Error('Random source returned the wrong number of bytes');
    }
    bytes.set(filled);
    return bytes;
  }
  const cryptoObj = source && typeof source.getRandomValues === 'function'
    ? source
    : (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function' ? globalThis.crypto : null);
  if (!cryptoObj) throw new Error('A cryptographically secure random source is not available');
  cryptoObj.getRandomValues(bytes);
  return bytes;
}

export function generateShareToken(source) {
  return SHARE_TOKEN_PREFIX + toHex(secureRandomBytes(SHARE_TOKEN_BYTES, source));
}

export function generateOwnerKey(source) {
  return OWNER_KEY_PREFIX + toHex(secureRandomBytes(OWNER_KEY_BYTES, source));
}

// The database stores only these SHA-256 hashes, never the raw token or key.
export function hashShareToken(token) {
  if (typeof token !== 'string' || !SHARE_TOKEN_PATTERN.test(token)) return null;
  return sha256Hex(token);
}

export function hashOwnerKey(ownerKey) {
  if (typeof ownerKey !== 'string' || !OWNER_KEY_PATTERN.test(ownerKey)) return null;
  return sha256Hex(ownerKey);
}

// Compares two strings without returning early on the first differing byte.
// JavaScript engines do not guarantee constant time, but this removes the
// length and prefix early-exit patterns from the comparison itself.
export function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const x = i < a.length ? a[i] : 0;
    const y = i < b.length ? b[i] : 0;
    diff |= x ^ y;
  }
  return diff === 0;
}

export function verifyShareToken(presentedToken, storedTokenHash) {
  if (typeof storedTokenHash !== 'string' || !SECRET_HASH_PATTERN.test(storedTokenHash)) return false;
  const computed = hashShareToken(presentedToken);
  if (!computed) return false;
  return constantTimeEqual(computed, storedTokenHash);
}

export function verifyOwnerKey(presentedKey, storedOwnerKeyHash) {
  if (typeof storedOwnerKeyHash !== 'string' || !SECRET_HASH_PATTERN.test(storedOwnerKeyHash)) return false;
  const computed = hashOwnerKey(presentedKey);
  if (!computed) return false;
  return constantTimeEqual(computed, storedOwnerKeyHash);
}

// A share is active only while a valid token hash is stored and the share has
// not been revoked. Revoking clears the hash, so the old link stops working.
export function hasActiveShare(receipt) {
  return Boolean(receipt
    && typeof receipt.shareTokenHash === 'string'
    && SECRET_HASH_PATTERN.test(receipt.shareTokenHash)
    && !receipt.shareRevokedAt);
}

// The same access check for the app query and the HTTP route. An unknown
// receipt, a missing token, a wrong token, and a revoked token all return false.
export function canReadSharedReceipt(receipt, presentedToken) {
  if (!receipt || typeof receipt !== 'object') return false;
  if (!hasActiveShare(receipt)) return false;
  return verifyShareToken(presentedToken, receipt.shareTokenHash);
}

export function authorizeOwner(receipt, presentedOwnerKey) {
  if (!receipt || typeof receipt !== 'object') return false;
  return verifyOwnerKey(presentedOwnerKey, receipt.ownerKeyHash);
}

// Mints a 128-bit share token after an explicit consent confirmation. The
// returned record holds only the hash, creation time and no revocation time.
export function mintShareGrant({ consent, now = Date.now(), randomSource } = {}) {
  if (consent !== true) throw new Error('Share consent must be confirmed before a share link is created');
  const token = generateShareToken(randomSource);
  return {
    token,
    record: {
      shareTokenHash: sha256Hex(token),
      shareCreatedAt: now,
      shareRevokedAt: undefined
    }
  };
}

// Rotating replaces the stored hash, so the previous link stops working at once.
export function rotateShareGrant({ now = Date.now(), randomSource } = {}) {
  const token = generateShareToken(randomSource);
  return {
    token,
    record: {
      shareTokenHash: sha256Hex(token),
      shareCreatedAt: now,
      shareRevokedAt: undefined
    }
  };
}

export function revokeShareGrant({ now = Date.now() } = {}) {
  return { shareTokenHash: undefined, shareRevokedAt: now };
}

// A new 256-bit owner key and the hash that is stored with the run and receipt.
// Only the hash ever goes to the server.
export function mintOwnerKey({ randomSource } = {}) {
  const ownerKey = generateOwnerKey(randomSource);
  return { ownerKey, ownerKeyHash: sha256Hex(ownerKey) };
}

function sameId(a, b) {
  return a !== undefined && a !== null && b !== undefined && b !== null && String(a) === String(b);
}

// Plans an owner-authenticated deletion. Returns { ok: false } for an unknown
// receipt or a wrong owner key alike, so the response does not reveal whether
// the receipt exists. On success: the receipt row, its run rows, its snapshot
// only when no other receipt references it, and watch links to its hash.
export function planOwnerDelete(state, request) {
  const receipts = Array.isArray(state && state.receipts) ? state.receipts : [];
  const runs = Array.isArray(state && state.runs) ? state.runs : [];
  const watches = Array.isArray(state && state.watches) ? state.watches : [];
  const receiptId = request && request.receiptId;
  const ownerKey = request && request.ownerKey;
  const target = receipts.find((row) => row && row.receiptId === receiptId);
  if (!target) return { ok: false, reason: 'not_found' };
  if (!authorizeOwner(target, ownerKey)) return { ok: false, reason: 'not_found' };

  const deleteReceiptIds = [target._id];
  const deleteRunIds = [];
  if (target.runId !== undefined && target.runId !== null) deleteRunIds.push(target.runId);
  for (const run of runs) {
    if (!run || run._id === undefined) continue;
    if (sameId(run._id, target.runId)) continue;
    if (sameId(run.receiptId, target.receiptId)) deleteRunIds.push(run._id);
  }

  let deleteSnapshotIds = [];
  if (target.snapshotId !== undefined && target.snapshotId !== null) {
    const sharedByOther = receipts.some((row) => row
      && row._id !== undefined
      && !sameId(row._id, target._id)
      && sameId(row.snapshotId, target.snapshotId));
    if (!sharedByOther) deleteSnapshotIds = [target.snapshotId];
  }

  const deleteWatchIds = [];
  const watchUpdates = [];
  for (const watch of watches) {
    if (!watch || watch._id === undefined) continue;
    const hashes = Array.isArray(watch.receiptHashes) ? watch.receiptHashes : [];
    if (!hashes.includes(target.hash)) continue;
    const remaining = hashes.filter((h) => h !== target.hash);
    if (remaining.length === 0) deleteWatchIds.push(watch._id);
    else watchUpdates.push({ watchId: watch._id, receiptHashes: remaining });
  }

  return {
    ok: true,
    receiptId: target.receiptId,
    deleteReceiptIds,
    deleteRunIds,
    deleteSnapshotIds,
    deleteWatchIds,
    watchUpdates
  };
}

// Plans the daily retention cleanup from snapshots of the tables:
// - runs (completed and failed) are deleted 30 days after creation;
// - unshared or revoked receipts are purged 30 days after sealing, with their
//   snapshots when no surviving receipt references them;
// - shared receipts and their snapshots stay until the owner deletes them;
// - watches whose receipts are all gone are deleted, and dead hash links pruned;
// - sources are kept while a snapshot, receipt, or watch references them and
//   deleted when the last reference goes, or 30 days after the last snapshot.
export function planRetention(state, { now = Date.now() } = {}) {
  const runs = Array.isArray(state && state.runs) ? state.runs : [];
  const receipts = Array.isArray(state && state.receipts) ? state.receipts : [];
  const snapshots = Array.isArray(state && state.snapshots) ? state.snapshots : [];
  const sources = Array.isArray(state && state.sources) ? state.sources : [];
  const watches = Array.isArray(state && state.watches) ? state.watches : [];

  const runCutoff = now - RUN_RETENTION_MS;
  const deleteRunIds = runs
    .filter((run) => run && run._id !== undefined && typeof run.createdAt === 'number' && run.createdAt <= runCutoff)
    .map((run) => run._id);

  const receiptCutoff = now - UNSHARED_RECEIPT_RETENTION_MS;
  const deleteReceiptIds = [];
  const deletedReceiptKeys = new Set();
  for (const receipt of receipts) {
    if (!receipt || receipt._id === undefined) continue;
    if (hasActiveShare(receipt)) continue;
    const sealed = Date.parse(receipt.sealedAt);
    if (Number.isFinite(sealed) && sealed <= receiptCutoff) {
      deleteReceiptIds.push(receipt._id);
      deletedReceiptKeys.add(String(receipt._id));
    }
  }
  const remainingReceipts = receipts.filter((row) => row && !deletedReceiptKeys.has(String(row._id)));

  const referencedSnapshotIds = new Set();
  for (const receipt of remainingReceipts) {
    if (receipt.snapshotId !== undefined && receipt.snapshotId !== null) referencedSnapshotIds.add(String(receipt.snapshotId));
  }
  const deleteSnapshotIds = [];
  const deletedSnapshotKeys = new Set();
  for (const snapshot of snapshots) {
    if (!snapshot || snapshot._id === undefined) continue;
    if (!referencedSnapshotIds.has(String(snapshot._id))) {
      deleteSnapshotIds.push(snapshot._id);
      deletedSnapshotKeys.add(String(snapshot._id));
    }
  }
  const remainingSnapshotSourceIds = new Set();
  for (const snapshot of snapshots) {
    if (!snapshot || snapshot._id === undefined) continue;
    if (!deletedSnapshotKeys.has(String(snapshot._id)) && snapshot.sourceId !== undefined && snapshot.sourceId !== null) {
      remainingSnapshotSourceIds.add(String(snapshot.sourceId));
    }
  }

  const remainingHashes = new Set();
  for (const receipt of remainingReceipts) {
    if (typeof receipt.hash === 'string') remainingHashes.add(receipt.hash);
  }
  const deleteWatchIds = [];
  const watchUpdates = [];
  const remainingWatchSourceIds = new Set();
  for (const watch of watches) {
    if (!watch || watch._id === undefined) continue;
    const hashes = Array.isArray(watch.receiptHashes) ? watch.receiptHashes : [];
    const next = hashes.filter((hash) => remainingHashes.has(hash));
    if (next.length === 0) {
      deleteWatchIds.push(watch._id);
      continue;
    }
    if (next.length !== hashes.length) watchUpdates.push({ watchId: watch._id, receiptHashes: next });
    if (watch.sourceId !== undefined && watch.sourceId !== null) remainingWatchSourceIds.add(String(watch.sourceId));
  }

  const remainingReceiptSourceIds = new Set();
  for (const receipt of remainingReceipts) {
    if (receipt.sourceId !== undefined && receipt.sourceId !== null) remainingReceiptSourceIds.add(String(receipt.sourceId));
  }
  const sourcesWithDeletedSnapshot = new Set();
  for (const snapshot of snapshots) {
    if (!snapshot || snapshot._id === undefined) continue;
    if (deletedSnapshotKeys.has(String(snapshot._id)) && snapshot.sourceId !== undefined && snapshot.sourceId !== null) {
      sourcesWithDeletedSnapshot.add(String(snapshot.sourceId));
    }
  }

  const deleteSourceIds = [];
  const sourceUpdates = [];
  for (const source of sources) {
    if (!source || source._id === undefined) continue;
    const sid = String(source._id);
    const hasSnapshot = remainingSnapshotSourceIds.has(sid);
    const hasReceipt = remainingReceiptSourceIds.has(sid);
    const hasWatch = remainingWatchSourceIds.has(sid);
    const lastDeletedAt = typeof source.lastSnapshotDeletedAt === 'number' ? source.lastSnapshotDeletedAt : null;
    if (hasSnapshot || hasReceipt || hasWatch) {
      if (!hasSnapshot && sourcesWithDeletedSnapshot.has(sid) && lastDeletedAt === null) {
        sourceUpdates.push({ sourceId: source._id, lastSnapshotDeletedAt: now });
      }
      continue;
    }
    if (sourcesWithDeletedSnapshot.has(sid)) {
      deleteSourceIds.push(source._id);
      continue;
    }
    if (lastDeletedAt !== null) {
      if (now - lastDeletedAt >= SOURCE_AFTER_SNAPSHOT_MS) deleteSourceIds.push(source._id);
      continue;
    }
    deleteSourceIds.push(source._id);
  }

  return {
    now,
    deleteRunIds,
    deleteReceiptIds,
    deleteSnapshotIds,
    deleteWatchIds,
    watchUpdates,
    deleteSourceIds,
    sourceUpdates
  };
}

// Audit events: only whitelisted, PII-free fields survive. Free text is
// scrubbed of URLs, share tokens, owner keys and email addresses and capped.
export function redactAuditText(value, maxLength = 200) {
  let text = String(value ?? '');
  text = text.replace(/https?:\/\/[^\s"'<>]+/gi, '[url]');
  text = text.replace(/\bs_[0-9a-f]{16,}\b/gi, '[share-token]');
  text = text.replace(/\bo_[0-9a-f]{32,}\b/gi, '[owner-key]');
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > maxLength) text = text.slice(0, maxLength - 3) + '...';
  return text;
}

const AUDIT_TEXT_KEYS = { type: 40, actor: 20, receiptId: 64, result: 40, sourceDomain: 120 };

export function scrubAuditEvent(event) {
  const out = {};
  if (!event || typeof event !== 'object' || Array.isArray(event)) return out;
  for (const [key, max] of Object.entries(AUDIT_TEXT_KEYS)) {
    const value = event[key];
    if (typeof value !== 'string') continue;
    if (key === 'receiptId' && !/^r_[0-9a-f]{16}$/.test(value)) continue;
    if (key === 'sourceDomain' && !/^[a-z0-9.-]+$/i.test(value)) continue;
    out[key] = redactAuditText(value, max);
  }
  if (typeof event.at === 'number' && Number.isFinite(event.at)) out.at = event.at;
  if (event.counts && typeof event.counts === 'object' && !Array.isArray(event.counts)) {
    const safe = {};
    for (const [key, value] of Object.entries(event.counts)) {
      if (typeof value === 'number' && Number.isFinite(value)) safe[String(key).slice(0, 30)] = value;
    }
    out.counts = safe;
  }
  return out;
}
