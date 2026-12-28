import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { createFirecrawlAdapter } from "../src/adapters/firecrawl.js";
import { snapshotHash } from "../src/lib/receipt.js";
import { reissueAfterChange, hostOf } from "../src/lib/engine.js";

interface ReceiptLike {
  receiptId: string;
  hash: string;
  sequence: number;
  [key: string]: unknown;
}

// Daily cron: re-scrape each watched source (one page each), compare the
// snapshot hash, and reconcile when the page text changed.
export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const key = process.env.FIRECRAWL_API_KEY;
    if (!key) return { checked: 0, changed: 0, failed: 0, skipped: "FIRECRAWL_API_KEY not set" };
    const list = await ctx.runQuery(internal.sources.watchList, {});
    if (!list.length) return { checked: 0, changed: 0, failed: 0 };
    const firecrawl = createFirecrawlAdapter({ apiKey: key });
    let checked = 0;
    let changed = 0;
    let failed = 0;
    for (const item of list) {
      checked += 1;
      try {
        const page = await firecrawl.scrape(item.url);
        const hash = snapshotHash(page.markdown);
        if (hash === item.lastSnapshotHash) {
          await ctx.runMutation(internal.sourceWatch.touch, { watchId: item.watchId, sourceId: item.sourceId });
          continue;
        }
        changed += 1;
        await ctx.runMutation(internal.sourceWatch.reconcile, {
          sourceId: item.sourceId,
          watchId: item.watchId,
          url: page.url || item.url,
          title: page.title || item.title,
          publisher: page.publisher || item.publisher,
          text: page.markdown,
          capturedAt: new Date().toISOString()
        });
      } catch (err) {
        failed += 1;
        console.error("source watch failed for " + item.url + ": " + (err instanceof Error ? err.message : String(err)));
      }
    }
    return { checked, changed, failed };
  }
});

export const touch = internalMutation({
  args: { watchId: v.id("watches"), sourceId: v.id("sources") },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.watchId, { lastCheckedAt: now });
    await ctx.db.patch(args.sourceId, { lastCheckedAt: now });
    return null;
  }
});

// When a watched page changed: store the new snapshot, reissue a chained
// receipt for every watched receipt on that source, and link old to new.
export const reconcile = internalMutation({
  args: {
    sourceId: v.id("sources"),
    watchId: v.id("watches"),
    url: v.string(),
    title: v.string(),
    publisher: v.string(),
    text: v.string(),
    capturedAt: v.string()
  },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceId);
    const watchRow = await ctx.db.get(args.watchId);
    if (!source || !watchRow) throw new Error("Watched source not found");
    const newHash = snapshotHash(args.text);
    const now = Date.now();
    const sealedAt = new Date().toISOString();

    const newSnapshotId = await ctx.db.insert("snapshots", {
      sourceId: args.sourceId,
      hash: newHash,
      text: args.text,
      capturedAt: args.capturedAt
    });
    await ctx.db.patch(args.sourceId, {
      lastSnapshotHash: newHash,
      lastCheckedAt: now,
      changeCount: source.changeCount + 1,
      title: args.title || source.title,
      publisher: args.publisher || source.publisher
    });

    const nextHashes: string[] = [];
    const issued: string[] = [];
    for (const oldHash of watchRow.receiptHashes) {
      const oldDoc = await ctx.db
        .query("receipts")
        .withIndex("by_hash", (q) => q.eq("hash", oldHash))
        .unique();
      if (!oldDoc) {
        nextHashes.push(oldHash);
        continue;
      }
      let oldPayload: ReceiptLike | null = null;
      try {
        oldPayload = JSON.parse(oldDoc.payload) as ReceiptLike;
      } catch (err) {
        oldPayload = null;
      }
      let oldText = "";
      if (oldDoc.snapshotId) {
        const oldSnapshot = await ctx.db.get(oldDoc.snapshotId);
        oldText = oldSnapshot ? oldSnapshot.text : "";
      }
      if (!oldPayload) {
        nextHashes.push(oldHash);
        continue;
      }
      const engineRun = reissueAfterChange({
        previousReceipt: oldPayload,
        oldText,
        newText: args.text,
        source: {
          url: args.url, title: args.title, publisher: args.publisher, capturedAt: args.capturedAt,
          sourceDomain: hostOf(args.url), provenanceType: "user_provided",
          documentDate: null, effectiveDate: null, revisionIdentifier: null
        },
        sealedAt
      });
      const next = engineRun.receipt;
      await ctx.db.insert("receipts", {
        receiptId: next.receiptId,
        ownerKeyHash: oldDoc.ownerKeyHash,
        hash: next.hash,
        prevHash: next.prevHash,
        sequence: next.sequence,
        supersedes: next.supersedes ?? oldDoc.hash,
        sourceId: args.sourceId,
        snapshotId: newSnapshotId,
        snapshotHash: newHash,
        sealedAt: next.sealedAt,
        payload: JSON.stringify(next)
      });
      await ctx.db.patch(oldDoc._id, { supersededBy: next.receiptId });
      nextHashes.push(next.hash);
      issued.push(next.receiptId);
    }

    await ctx.db.patch(args.watchId, {
      receiptHashes: nextHashes,
      lastCheckedAt: now,
      lastChangedAt: now
    });
    return { snapshotId: newSnapshotId, snapshotHash: newHash, issued };
  }
});
