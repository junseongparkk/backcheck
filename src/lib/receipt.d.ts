// Type declarations for the receipt sealing and verification module.

export const GENESIS_HASH: string;

export function snapshotHash(text: string): string;
export function receiptIdFromHash(hash: string): string;

export function verifyReceipt(
  receipt: unknown,
  options?: { snapshotText?: string }
): { ok: boolean; checks: Array<{ ok: boolean; label: string; detail?: string }>; computedHash?: string };

export function verifyChain(
  receipts: unknown[],
  options?: { snapshots?: string[] }
): { ok: boolean; results: Array<{ ok: boolean; index: number; receiptId?: string; linkOk?: boolean }> };
