import { internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const STEP = v.union(
  v.literal("heard"),
  v.literal("found"),
  v.literal("reading"),
  v.literal("matching"),
  v.literal("receipt"),
  v.literal("failed")
);

// Public mutation: the browser creates a run, then calls pipeline.run. The
// browser also creates a 256-bit owner key and sends only its SHA-256 hash.
export const create = mutation({
  args: {
    claimText: v.string(),
    ownerKeyHash: v.string(),
    sourceUrl: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const claimText = args.claimText.trim();
    if (!claimText && !args.sourceUrl) throw new Error("Enter a claim to check.");
    if (claimText.length > 2000) throw new Error("Claim is too long (2000 characters max).");
    if (!/^[0-9a-f]{64}$/.test(args.ownerKeyHash)) {
      throw new Error("ownerKeyHash must be a 64-character SHA-256 hex digest");
    }
    if (args.sourceUrl && !/^https?:\/\//i.test(args.sourceUrl)) {
      throw new Error("Source URL must start with http(s)://");
    }
    return await ctx.db.insert("runs", {
      claimText,
      ownerKeyHash: args.ownerKeyHash,
      sourceUrl: args.sourceUrl,
      step: "heard",
      stepDetail: "Claim received",
      createdAt: Date.now()
    });
  }
});

// The microphone and audio upload path stays disabled in this deployment.
// Audio upload is enabled only when the operator sets BACKCHECK_ENABLE_MIC=1
// after moving to an AssemblyAI plan with a model-training opt-out and TTL.
function micEnabled() {
  return process.env.BACKCHECK_ENABLE_MIC === "1";
}

// Public mutation: a one-time upload URL for recorded audio (Convex file storage).
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    if (!micEnabled()) throw new Error("Microphone recording is disabled in this deployment.");
    return await ctx.storage.generateUploadUrl();
  }
});

// Public query: subscribed to with useQuery / onUpdate for the live run view.
export const get = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => await ctx.db.get(args.runId)
});

// Public mutation: attaches an uploaded audio file to the run before pipeline.run.
export const attachAudio = mutation({
  args: { runId: v.id("runs"), fileId: v.id("_storage") },
  handler: async (ctx, args) => {
    if (!micEnabled()) throw new Error("Microphone recording is disabled in this deployment.");
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Run not found");
    if (run.step !== "heard") throw new Error("Audio can only be attached at the heard step");
    await ctx.db.patch(args.runId, { audioFileId: args.fileId });
    return null;
  }
});

export const setStep = internalMutation({
  args: {
    runId: v.id("runs"),
    step: STEP,
    stepDetail: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Run not found");
    await ctx.db.patch(args.runId, {
      step: args.step,
      stepDetail: args.stepDetail ?? run.stepDetail
    });
    return null;
  }
});

export const setClaim = internalMutation({
  args: { runId: v.id("runs"), claimText: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.runId, { claimText: args.claimText });
    return null;
  }
});

export const complete = internalMutation({
  args: {
    runId: v.id("runs"),
    receiptId: v.string(),
    verdict: v.string(),
    snapshotId: v.optional(v.id("snapshots")),
    stepDetail: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.runId, {
      step: "receipt",
      receiptId: args.receiptId,
      verdict: args.verdict,
      snapshotId: args.snapshotId,
      stepDetail: args.stepDetail,
      error: undefined
    });
    return null;
  }
});

export const fail = internalMutation({
  args: {
    runId: v.id("runs"),
    step: v.string(),
    error: v.string()
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.runId, {
      step: "failed",
      stepDetail: args.step,
      error: args.error
    });
    return null;
  }
});

// Hourly cron: remove audio that was never transcribed or left behind.
export const cleanupAudio = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 60 * 60 * 1000;
    const recent = await ctx.db.query("runs").withIndex("by_createdAt").order("desc").take(200);
    let removed = 0;
    for (const run of recent) {
      if (run.audioFileId && run.createdAt < cutoff) {
        await ctx.storage.delete(run.audioFileId);
        await ctx.db.patch(run._id, { audioFileId: undefined });
        removed += 1;
      }
    }
    return { removed };
  }
});
