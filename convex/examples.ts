import { mutation, query } from "./_generated/server";
import { snapshotHash } from "../src/lib/receipt.js";
import { EXAMPLES } from "../examples/index.js";

// The eight curated claims are the same fixtures the local demo serves.
export const list = query({
  args: {},
  handler: async () => {
    return EXAMPLES.map((ex) => ({
      id: ex.id as string,
      lang: ex.lang as string,
      topic: ex.topic as string,
      claim: ex.claim as string,
      source: {
        url: ex.source.url as string,
        title: ex.source.title as string,
        publisher: ex.source.publisher as string,
        capturedAt: ex.source.capturedAt as string
      },
      sealedAt: ex.sealedAt as string,
      expectedVerdict: ex.expect.verdict as string
    }));
  }
});

// Idempotent: writes the fixed example rows (used by the examples table and
// the title search index).
export const seed = mutation({
  args: {},
  handler: async (ctx) => {
    let inserted = 0;
    for (const ex of EXAMPLES) {
      const existing = await ctx.db
        .query("examples")
        .withIndex("by_slug", (q) => q.eq("slug", ex.id as string))
        .unique();
      if (existing) continue;
      await ctx.db.insert("examples", {
        slug: ex.id as string,
        lang: ex.lang as string,
        topic: ex.topic as string,
        claim: ex.claim as string,
        sourceUrl: ex.source.url as string,
        snapshotHash: snapshotHash(ex.source.text as string),
        sealedAt: ex.sealedAt as string
      });
      inserted += 1;
    }
    return { inserted };
  }
});
