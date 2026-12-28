// Type declarations for the pure engine module used by Convex functions.

export interface BackcheckSource {
  url?: string | null;
  title?: string | null;
  publisher?: string | null;
  capturedAt?: string | null;
  text?: string;
}

export interface BackcheckReceipt {
  schema: string;
  claim: string;
  assertions: Array<Record<string, unknown>>;
  source: Record<string, unknown>;
  prevHash: string;
  sequence: number;
  supersedes: string | null;
  sealedAt: string;
  hash: string;
  receiptId: string;
  [key: string]: unknown;
}

export interface BackcheckRun {
  claim: string;
  verdict: string;
  steps: Array<{ id: string; label: string; detail: string; status: string }>;
  analysis: Record<string, unknown>;
  receipt: BackcheckReceipt;
  snapshot: { hash: string; text: string; chars: number } | null;
}

export function hostOf(url: string | null | undefined): string;

export function runBackcheck(input: {
  claimText: string;
  source?: BackcheckSource | null;
  sealedAt?: string;
  prevReceipt?: { hash: string; sequence: number } | null;
}): BackcheckRun;

export function reissueAfterChange(input: {
  previousReceipt: Record<string, unknown> & { hash: string; sequence: number };
  oldText: string;
  newText: string;
  source?: BackcheckSource | null;
  sealedAt?: string;
}): BackcheckRun & { change: Record<string, unknown>; changeSummary: Record<string, unknown> };
