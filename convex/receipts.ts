import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import {
  authorizeOwner,
  canReadSharedReceipt,
  mintShareGrant,
  planOwnerDelete,
  rotateShareGrant,
  revokeShareGrant,
  scrubAuditEvent
} from "../src/lib/privacy.js";

// Internal mutation called by pipeline.run and sourceWatch.reconcile.
export const store = internalMutation({
  args: {
    receiptId: v.string(),
    runId: v.optional(v.id("runs")),
    ownerKeyHash: v.optional(v.string()),
    hash: v.string(),
    prevHash: v.string(),
    sequence: v.number(),
    supersedes: v.optional(v.string()),
    sourceId: v.optional(v.id("sources")),
    snapshotId: v.optional(v.id("snapshots")),
    snapshotHash: v.optional(v.string()),
    sealedAt: v.string(),
    payload: v.string()
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (existing) return existing._id;
    return await ctx.db.insert("receipts", args);
  }
});

// Internal only: a receipt id alone reveals nothing. Kept for internal callers
// that already hold a receipt row; the public reads are getWithSnapshot and
// getForHttp, which both require a valid share token.
export const get = internalQuery({
  args: { receiptId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
  }
});

// Shared read used by the browser receipt page. Returns null when the receipt
// is missing, the token is missing or wrong, or the share was revoked, so every
// failure looks the same to the caller.
export const getWithSnapshot = query({
  args: { receiptId: v.string(), shareToken: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !canReadSharedReceipt(doc, args.shareToken)) return null;
    let receipt: unknown = null;
    try {
      receipt = JSON.parse(doc.payload);
    } catch (err) {
      receipt = null;
    }
    let snapshotText: string | null = null;
    if (doc.snapshotId) {
      const snapshot = await ctx.db.get(doc.snapshotId);
      snapshotText = snapshot ? snapshot.text : null;
    }
    return {
      receipt,
      snapshotText,
      supersededBy: doc.supersededBy ?? null,
      supersedes: doc.supersedes ?? null
    };
  }
});

// Owner read used by the browser that created the receipt. The owner key is
// kept in that browser's localStorage; the server stores only its SHA-256 hash
// and returns null for an unknown receipt and a wrong key alike.
export const getForOwner = query({
  args: { receiptId: v.string(), ownerKey: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !authorizeOwner(doc, args.ownerKey)) return null;
    let receipt: unknown = null;
    try {
      receipt = JSON.parse(doc.payload);
    } catch (err) {
      receipt = null;
    }
    let snapshotText: string | null = null;
    if (doc.snapshotId) {
      const snapshot = await ctx.db.get(doc.snapshotId);
      snapshotText = snapshot ? snapshot.text : null;
    }
    return {
      receipt,
      snapshotText,
      supersededBy: doc.supersededBy ?? null,
      supersedes: doc.supersedes ?? null
    };
  }
});

// HTTP route helper for /api/receipt/<receiptId>. Uses the same access check as
// getWithSnapshot: a receipt id alone returns nothing.
export const getForHttp = internalQuery({
  args: { receiptId: v.string(), shareToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!args.shareToken) return null;
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !canReadSharedReceipt(doc, args.shareToken)) return null;
    return doc.payload;
  }
});

// Public listing of shared receipts only; unshared receipts are never listed.
// Claim text is not included in the listing.
export const listSharedRecent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(20, args.limit ?? 8));
    const rows = await ctx.db.query("receipts").order("desc").take(200);
    return rows
      .filter((row) => typeof row.shareTokenHash === "string" && !row.shareRevokedAt)
      .slice(0, limit)
      .map((row) => ({
        receiptId: row.receiptId,
        hash: row.hash,
        sequence: row.sequence,
        sealedAt: row.sealedAt
      }));
  }
});

export const listRecent = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(20, args.limit ?? 8));
    return await ctx.db.query("receipts").order("desc").take(limit);
  }
});

export const latestForSource = internalQuery({
  args: { sourceId: v.id("sources") },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("receipts")
      .withIndex("by_sourceId_and_sequence", (q) => q.eq("sourceId", args.sourceId))
      .order("desc")
      .first();
    if (!row) return null;
    return { hash: row.hash, sequence: row.sequence, receiptId: row.receiptId };
  }
});

export const findByHash = internalQuery({
  args: { hash: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("receipts")
      .withIndex("by_hash", (q) => q.eq("hash", args.hash))
      .unique();
  }
});

export const markSuperseded = internalMutation({
  args: { receiptId: v.string(), supersededBy: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!row) return null;
    await ctx.db.patch(row._id, { supersededBy: args.supersededBy });
    return row._id;
  }
});

// Owner-authenticated share state. Returns null for an unknown receipt and a
// wrong owner key alike.
export const shareStatus = query({
  args: { receiptId: v.string(), ownerKey: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !authorizeOwner(doc, args.ownerKey)) return null;
    return {
      shared: Boolean(doc.shareTokenHash && !doc.shareRevokedAt),
      shareCreatedAt: doc.shareCreatedAt ?? null,
      shareRevokedAt: doc.shareRevokedAt ?? null,
      sealedAt: doc.sealedAt
    };
  }
});

// Creates a share link after the caller confirms the consent screen. The
// returned token is shown once to the owner; only its SHA-256 hash is stored.
export const createShare = mutation({
  args: { receiptId: v.string(), ownerKey: v.string(), consent: v.boolean() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !authorizeOwner(doc, args.ownerKey)) throw new Error("Receipt not found");
    if (args.consent !== true) throw new Error("Share consent must be confirmed before a share link is created");
    if (doc.shareTokenHash && !doc.shareRevokedAt) throw new Error("This receipt already has an active share link");
    const now = Date.now();
    const grant = mintShareGrant({ consent: args.consent, now });
    await ctx.db.patch(doc._id, grant.record);
    const clean = scrubAuditEvent({ type: "share.created", at: now, receiptId: doc.receiptId, actor: "owner" });
    if (clean.type) await ctx.db.insert("auditEvents", clean as any);
    return { token: grant.token };
  }
});

// Rotates the share token: the previous link stops working and a new one is issued.
export const rotateShare = mutation({
  args: { receiptId: v.string(), ownerKey: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !authorizeOwner(doc, args.ownerKey)) throw new Error("Receipt not found");
    const now = Date.now();
    const grant = rotateShareGrant({ now });
    await ctx.db.patch(doc._id, grant.record);
    const clean = scrubAuditEvent({ type: "share.rotated", at: now, receiptId: doc.receiptId, actor: "owner" });
    if (clean.type) await ctx.db.insert("auditEvents", clean as any);
    return { token: grant.token };
  }
});

// Revokes the share link: the stored token hash is cleared and the old link
// returns the same not-found response as an unknown receipt.
export const revokeShare = mutation({
  args: { receiptId: v.string(), ownerKey: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("receipts")
      .withIndex("by_receiptId", (q) => q.eq("receiptId", args.receiptId))
      .unique();
    if (!doc || !authorizeOwner(doc, args.ownerKey)) throw new Error("Receipt not found");
    const now = Date.now();
    await ctx.db.patch(doc._id, revokeShareGrant({ now }));
    const clean = scrubAuditEvent({ type: "share.revoked", at: now, receiptId: doc.receiptId, actor: "owner" });
    if (clean.type) await ctx.db.insert("auditEvents", clean as any);
    return { revoked: true };
  }
});

// Owner-authenticated deletion: removes the receipt, its run rows, its snapshot
// when no other receipt references it, and watch links to its hash. Returns the
// same answer for an unknown receipt and a wrong owner key. Deletion is then
// confirmed by reading the rows back and checking they are gone.
export const deleteByOwner = mutation({
  args: { receiptId: v.string(), ownerKey: v.string() },
  handler: async (ctx, args) => {
    const allReceipts = await ctx.db.query("receipts").collect();
    const runs = await ctx.db.query("runs").collect();
    const snapshots = await ctx.db.query("snapshots").collect();
    const watches = await ctx.db.query("watches").collect();
    const plan = planOwnerDelete(
      { receipts: allReceipts, runs, snapshots, watches },
      { receiptId: args.receiptId, ownerKey: args.ownerKey }
    );
    if (!plan.ok) return { ok: false, deleted: false };
    const deleteRunIds = plan.deleteRunIds ?? [];
    const deleteReceiptIds = plan.deleteReceiptIds ?? [];
    const deleteSnapshotIds = plan.deleteSnapshotIds ?? [];
    const deleteWatchIds = plan.deleteWatchIds ?? [];
    const watchUpdates = plan.watchUpdates ?? [];
    for (const id of deleteRunIds) {
      const row = await ctx.db.get(id as any);
      if (!row) continue;
      if (row.audioFileId) await ctx.storage.delete(row.audioFileId);
      await ctx.db.delete(id as any);
    }
    for (const id of deleteReceiptIds) {
      const row = await ctx.db.get(id as any);
      if (row) await ctx.db.delete(id as any);
    }
    for (const id of deleteSnapshotIds) {
      const row = await ctx.db.get(id as any);
      if (!row) continue;
      if (row.fileId) await ctx.storage.delete(row.fileId);
      await ctx.db.delete(id as any);
    }
    for (const id of deleteWatchIds) {
      const row = await ctx.db.get(id as any);
      if (row) await ctx.db.delete(id as any);
    }
    for (const update of watchUpdates) {
      const row = await ctx.db.get(update.watchId as any);
      if (row) await ctx.db.patch(update.watchId as any, { receiptHashes: update.receiptHashes });
    }
    // Confirm by a read that returns nothing.
    const receiptStillThere = await Promise.all(deleteReceiptIds.map(async (id) => Boolean(await ctx.db.get(id as any))));
    const snapshotStillThere = await Promise.all(deleteSnapshotIds.map(async (id) => Boolean(await ctx.db.get(id as any))));
    const runStillThere = await Promise.all(deleteRunIds.map(async (id) => Boolean(await ctx.db.get(id as any))));
    const deleted = receiptStillThere.every((v) => !v) && snapshotStillThere.every((v) => !v) && runStillThere.every((v) => !v);
    const now = Date.now();
    const clean = scrubAuditEvent({
      type: "receipt.deleted",
      at: now,
      receiptId: args.receiptId,
      actor: "owner",
      counts: {
        receipts: deleteReceiptIds.length,
        runs: deleteRunIds.length,
        snapshots: deleteSnapshotIds.length,
        watches: deleteWatchIds.length
      }
    });
    if (clean.type) await ctx.db.insert("auditEvents", clean as any);
    return {
      ok: true,
      deleted,
      counts: { runs: deleteRunIds.length, snapshots: deleteSnapshotIds.length }
    };
  }
});
