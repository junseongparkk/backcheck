import { internalMutation } from "./_generated/server";
import { planRetention, scrubAuditEvent } from "../src/lib/privacy.js";

// Daily retention cleanup. The rule set lives in src/lib/privacy.js
// (planRetention) so it can be unit-tested without a deployment:
// - runs (completed and failed) 30 days after creation;
// - unshared or revoked receipts 30 days after sealing, with their snapshots
//   when no surviving receipt references them;
// - shared receipts and their snapshots stay until the owner deletes them;
// - watches whose receipts are all gone are deleted and dead hash links pruned;
// - sources are kept while a snapshot, receipt, or watch references them.
export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const runs = await ctx.db.query("runs").collect();
    const receipts = await ctx.db.query("receipts").collect();
    const snapshots = await ctx.db.query("snapshots").collect();
    const sources = await ctx.db.query("sources").collect();
    const watches = await ctx.db.query("watches").collect();
    const plan = planRetention({ runs, receipts, snapshots, sources, watches }, { now });

    for (const id of plan.deleteRunIds) {
      const row = await ctx.db.get(id as any);
      if (!row) continue;
      if (row.audioFileId) await ctx.storage.delete(row.audioFileId);
      await ctx.db.delete(id as any);
    }
    for (const id of plan.deleteReceiptIds) {
      const row = await ctx.db.get(id as any);
      if (row) await ctx.db.delete(id as any);
    }
    for (const id of plan.deleteSnapshotIds) {
      const row = await ctx.db.get(id as any);
      if (!row) continue;
      if (row.fileId) await ctx.storage.delete(row.fileId);
      await ctx.db.delete(id as any);
    }
    for (const id of plan.deleteWatchIds) {
      const row = await ctx.db.get(id as any);
      if (row) await ctx.db.delete(id as any);
    }
    for (const update of plan.watchUpdates) {
      const row = await ctx.db.get(update.watchId as any);
      if (row) await ctx.db.patch(update.watchId as any, { receiptHashes: update.receiptHashes });
    }
    for (const id of plan.deleteSourceIds) {
      const row = await ctx.db.get(id as any);
      if (row) await ctx.db.delete(id as any);
    }
    for (const update of plan.sourceUpdates) {
      const row = await ctx.db.get(update.sourceId as any);
      if (row) await ctx.db.patch(update.sourceId as any, { lastSnapshotDeletedAt: update.lastSnapshotDeletedAt });
    }

    const counts = {
      runs: plan.deleteRunIds.length,
      receipts: plan.deleteReceiptIds.length,
      snapshots: plan.deleteSnapshotIds.length,
      watches: plan.deleteWatchIds.length,
      sources: plan.deleteSourceIds.length
    };
    const clean = scrubAuditEvent({ type: "retention.cleanup", at: now, counts });
    if (clean.type) await ctx.db.insert("auditEvents", clean as any);
    return {
      ...counts,
      watchUpdates: plan.watchUpdates.length,
      sourceUpdates: plan.sourceUpdates.length
    };
  }
});
