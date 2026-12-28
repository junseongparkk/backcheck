import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { snapshotHash } from "../src/lib/receipt.js";

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (err) {
    return "";
  }
}

// Upserts a source row and its snapshot row. Returns whether the text was new
// (created or changed) or already known (unchanged).
export const upsertSnapshot = internalMutation({
  args: {
    url: v.string(),
    title: v.string(),
    publisher: v.string(),
    text: v.string(),
    capturedAt: v.string()
  },
  handler: async (ctx, args) => {
    const hash = snapshotHash(args.text);
    const now = Date.now();
    const existingSource = await ctx.db
      .query("sources")
      .withIndex("by_url", (q) => q.eq("url", args.url))
      .unique();

    if (!existingSource) {
      const sourceId = await ctx.db.insert("sources", {
        url: args.url,
        domain: domainOf(args.url),
        title: args.title,
        publisher: args.publisher,
        watch: false,
        lastSnapshotHash: hash,
        lastCheckedAt: now,
        changeCount: 0
      });
      const snapshotId = await ctx.db.insert("snapshots", {
        sourceId,
        hash,
        text: args.text,
        capturedAt: args.capturedAt
      });
      return { sourceId, snapshotId, snapshotHash: hash, created: true, changed: false };
    }

    const existingSnapshot = await ctx.db
      .query("snapshots")
      .withIndex("by_sourceId_and_hash", (q) => q.eq("sourceId", existingSource._id).eq("hash", hash))
      .unique();

    if (existingSnapshot) {
      await ctx.db.patch(existingSource._id, {
        lastCheckedAt: now,
        title: existingSource.title || args.title,
        publisher: existingSource.publisher || args.publisher
      });
      return {
        sourceId: existingSource._id,
        snapshotId: existingSnapshot._id,
        snapshotHash: hash,
        created: false,
        changed: false
      };
    }

    const snapshotId = await ctx.db.insert("snapshots", {
      sourceId: existingSource._id,
      hash,
      text: args.text,
      capturedAt: args.capturedAt
    });
    await ctx.db.patch(existingSource._id, {
      lastSnapshotHash: hash,
      lastCheckedAt: now,
      changeCount: existingSource.lastSnapshotHash && existingSource.lastSnapshotHash !== hash
        ? existingSource.changeCount + 1
        : existingSource.changeCount
    });
    return {
      sourceId: existingSource._id,
      snapshotId,
      snapshotHash: hash,
      created: false,
      changed: Boolean(existingSource.lastSnapshotHash && existingSource.lastSnapshotHash !== hash)
    };
  }
});

// Public mutation: watch a source so the daily cron re-checks the page and
// reissues chained receipts when its text changes.
export const watch = mutation({
  args: {
    sourceUrl: v.string(),
    receiptHash: v.string(),
    title: v.optional(v.string()),
    publisher: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    if (!/^https?:\/\//i.test(args.sourceUrl)) throw new Error("Source URL must start with http(s)://");
    if (!/^[0-9a-f]{64}$/i.test(args.receiptHash)) throw new Error("Receipt hash must be 64 hex characters");
    let source = await ctx.db
      .query("sources")
      .withIndex("by_url", (q) => q.eq("url", args.sourceUrl))
      .unique();
    if (!source) {
      const sourceId = await ctx.db.insert("sources", {
        url: args.sourceUrl,
        domain: domainOf(args.sourceUrl),
        title: args.title || args.sourceUrl,
        publisher: args.publisher || "",
        watch: true,
        lastCheckedAt: Date.now(),
        changeCount: 0
      });
      source = await ctx.db.get(sourceId);
    }
    if (!source) throw new Error("Could not create the source row");
    const existingWatch = await ctx.db
      .query("watches")
      .withIndex("by_sourceId", (q) => q.eq("sourceId", source._id))
      .unique();
    if (!existingWatch) {
      await ctx.db.insert("watches", {
        sourceId: source._id,
        receiptHashes: [args.receiptHash]
      });
    } else if (!existingWatch.receiptHashes.includes(args.receiptHash)) {
      await ctx.db.patch(existingWatch._id, {
        receiptHashes: [...existingWatch.receiptHashes, args.receiptHash]
      });
    }
    if (!source.watch) await ctx.db.patch(source._id, { watch: true });
    return { watching: true, sourceId: source._id };
  }
});

export const watchStatus = query({
  args: { sourceUrl: v.string() },
  handler: async (ctx, args) => {
    const source = await ctx.db
      .query("sources")
      .withIndex("by_url", (q) => q.eq("url", args.sourceUrl))
      .unique();
    if (!source) return { watching: false, receipts: 0 };
    const watchRow = await ctx.db
      .query("watches")
      .withIndex("by_sourceId", (q) => q.eq("sourceId", source._id))
      .unique();
    return {
      watching: Boolean(source.watch),
      receipts: watchRow ? watchRow.receiptHashes.length : 0,
      changeCount: source.changeCount
    };
  }
});

export const searchByTitle = query({
  args: { term: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(20, args.limit ?? 5));
    return await ctx.db
      .query("sources")
      .withSearchIndex("search_text", (q) => q.search("title", args.term))
      .take(limit);
  }
});

// Internal query used by the daily source watch cron.
export const watchList = internalQuery({
  args: {},
  handler: async (ctx) => {
    const watches = await ctx.db.query("watches").take(100);
    const out = [];
    for (const watchRow of watches) {
      const source = await ctx.db.get(watchRow.sourceId);
      if (!source || !source.watch) continue;
      out.push({
        watchId: watchRow._id,
        sourceId: source._id,
        url: source.url,
        title: source.title,
        publisher: source.publisher,
        lastSnapshotHash: source.lastSnapshotHash ?? null,
        receiptHashes: watchRow.receiptHashes
      });
    }
    return out;
  }
});
