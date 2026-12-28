export const SHARE_TOKEN_BYTES: number;
export const OWNER_KEY_BYTES: number;
export const SHARE_TOKEN_PREFIX: string;
export const OWNER_KEY_PREFIX: string;
export const SHARE_TOKEN_PATTERN: RegExp;
export const OWNER_KEY_PATTERN: RegExp;
export const SECRET_HASH_PATTERN: RegExp;
export const RUN_RETENTION_MS: number;
export const UNSHARED_RECEIPT_RETENTION_MS: number;
export const SOURCE_AFTER_SNAPSHOT_MS: number;
export const AUDIO_RETENTION_MS: number;
export const OWNER_KEY_LOSS_NOTICE: string;
export const SHARE_CONSENT_NOTICE: string;
export const PACKAGE_DISCLOSURE_NOTICE: string;

export function secureRandomBytes(length: number, source?: unknown): Uint8Array;
export function generateShareToken(source?: unknown): string;
export function generateOwnerKey(source?: unknown): string;
export function hashShareToken(token: unknown): string | null;
export function hashOwnerKey(ownerKey: unknown): string | null;
export function constantTimeEqual(left: unknown, right: unknown): boolean;
export function verifyShareToken(presentedToken: unknown, storedTokenHash: unknown): boolean;
export function verifyOwnerKey(presentedKey: unknown, storedOwnerKeyHash: unknown): boolean;
export function hasActiveShare(receipt: unknown): boolean;
export function canReadSharedReceipt(receipt: unknown, presentedToken: unknown): boolean;
export function authorizeOwner(receipt: unknown, presentedOwnerKey: unknown): boolean;
export function mintShareGrant(options?: { consent?: boolean; now?: number; randomSource?: unknown }): {
  token: string;
  record: { shareTokenHash: string; shareCreatedAt: number; shareRevokedAt: undefined };
};
export function rotateShareGrant(options?: { now?: number; randomSource?: unknown }): {
  token: string;
  record: { shareTokenHash: string; shareCreatedAt: number; shareRevokedAt: undefined };
};
export function revokeShareGrant(options?: { now?: number }): { shareTokenHash: undefined; shareRevokedAt: number };
export function mintOwnerKey(options?: { randomSource?: unknown }): { ownerKey: string; ownerKeyHash: string };
export function planOwnerDelete(state: unknown, request: { receiptId?: string; ownerKey?: string }): {
  ok: boolean;
  reason?: string;
  receiptId?: string;
  deleteReceiptIds?: unknown[];
  deleteRunIds?: unknown[];
  deleteSnapshotIds?: unknown[];
  deleteWatchIds?: unknown[];
  watchUpdates?: { watchId: unknown; receiptHashes: string[] }[];
};
export function planRetention(state: unknown, options?: { now?: number }): {
  now: number;
  deleteRunIds: unknown[];
  deleteReceiptIds: unknown[];
  deleteSnapshotIds: unknown[];
  deleteWatchIds: unknown[];
  watchUpdates: { watchId: unknown; receiptHashes: string[] }[];
  deleteSourceIds: unknown[];
  sourceUpdates: { sourceId: unknown; lastSnapshotDeletedAt: number }[];
};
export function redactAuditText(value: unknown, maxLength?: number): string;
export function scrubAuditEvent(event: unknown): Record<string, unknown>;
