// Optional live backend.
// When the built site carries a Convex deployment URL in the meta tag
// <meta name="backcheck-convex-url">, custom claims run through the Convex
// pipeline (AssemblyAI transcription, Firecrawl scraping, Sentry reporting)
// and receipts are stored in Convex. Without that URL the app stays in local
// mode: everything runs in the browser against the curated snapshots.
//
// Privacy: receipts are private by default. The browser keeps the owner key and
// sends only its SHA-256 hash; share links carry a 128-bit token that the
// server stores hashed. Reads require the share token, and the owner key
// authorizes share, rotate, revoke, and delete mutations.

let client = null;
let clientPromise = null;

export function convexUrl() {
  if (typeof document === 'undefined') return '';
  const meta = document.querySelector('meta[name="backcheck-convex-url"]');
  const value = meta && meta.getAttribute('content') ? meta.getAttribute('content').trim() : '';
  return /^https:\/\/[a-z0-9-]+\.convex\.(cloud|site)$/i.test(value) ? value : '';
}

export function backendConfigured() {
  return Boolean(convexUrl());
}

export function backendLabel() {
  const url = convexUrl();
  if (!url) return '';
  try {
    return new URL(url).hostname.split('.')[0];
  } catch (err) {
    return '';
  }
}

async function getClient() {
  if (client) return client;
  if (!backendConfigured()) return null;
  if (!clientPromise) {
    clientPromise = import('/vendor/convex-browser.js')
      .then((mod) => {
        client = new mod.ConvexClient(convexUrl());
        return client;
      })
      .catch(() => null);
  }
  return clientPromise;
}

export async function createBackendRun({ claimText, sourceUrl, ownerKeyHash }) {
  const c = await getClient();
  if (!c) return null;
  const args = { claimText: claimText || '', ownerKeyHash };
  if (sourceUrl) args.sourceUrl = sourceUrl;
  const runId = await c.mutation('runs:create', args);
  return { client: c, runId };
}

export async function uploadAudioForRun({ client: c, runId, blob }) {
  const uploadUrl = await c.mutation('runs:generateUploadUrl', {});
  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'content-type': blob.type || 'audio/webm' },
    body: blob
  });
  if (!response.ok) throw new Error('Audio upload failed');
  const payload = await response.json();
  if (!payload || !payload.storageId) throw new Error('Upload returned no storage id');
  await c.mutation('runs:attachAudio', { runId, fileId: payload.storageId });
  return payload.storageId;
}

export function subscribeRun(c, runId, onChange) {
  return c.onUpdate('runs:get', { runId }, (row) => {
    if (row) onChange(row);
  });
}

export function startPipeline(c, runId, languageCode) {
  const args = { runId };
  if (languageCode) args.languageCode = languageCode;
  return c.action('pipeline:run', args);
}

// Shared read: requires the share token; returns null for a missing, wrong, or
// revoked token, the same answer as an unknown receipt.
export async function fetchReceiptWithSnapshot(receiptId, shareToken) {
  const c = await getClient();
  if (!c || !shareToken) return null;
  try {
    return await c.query('receipts:getWithSnapshot', { receiptId, shareToken });
  } catch (err) {
    return null;
  }
}

// Owner read: the browser that created the receipt holds the owner key, so it
// can load its own receipt again after a reload without a share token.
export async function fetchReceiptForOwner(receiptId, ownerKey) {
  const c = await getClient();
  if (!c || !ownerKey) return null;
  try {
    return await c.query('receipts:getForOwner', { receiptId, ownerKey });
  } catch (err) {
    return null;
  }
}

export async function createShareLink({ receiptId, ownerKey, consent }) {
  const c = await getClient();
  if (!c) return null;
  return await c.mutation('receipts:createShare', { receiptId, ownerKey, consent: consent === true });
}

export async function rotateShareLink({ receiptId, ownerKey }) {
  const c = await getClient();
  if (!c) return null;
  return await c.mutation('receipts:rotateShare', { receiptId, ownerKey });
}

export async function revokeShareLink({ receiptId, ownerKey }) {
  const c = await getClient();
  if (!c) return null;
  return await c.mutation('receipts:revokeShare', { receiptId, ownerKey });
}

export async function shareStatusForOwner({ receiptId, ownerKey }) {
  const c = await getClient();
  if (!c) return null;
  try {
    return await c.query('receipts:shareStatus', { receiptId, ownerKey });
  } catch (err) {
    return null;
  }
}

export async function deleteReceiptByOwner({ receiptId, ownerKey }) {
  const c = await getClient();
  if (!c) return null;
  return await c.mutation('receipts:deleteByOwner', { receiptId, ownerKey });
}

export async function watchSource({ sourceUrl, receiptHash, title, publisher }) {
  const c = await getClient();
  if (!c) return null;
  return await c.mutation('sources:watch', { sourceUrl, receiptHash, title, publisher });
}

export async function watchStatus(sourceUrl) {
  const c = await getClient();
  if (!c) return null;
  try {
    return await c.query('sources:watchStatus', { sourceUrl });
  } catch (err) {
    return null;
  }
}
