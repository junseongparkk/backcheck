import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { scrubAuditEvent } from "../src/lib/privacy.js";

// Scrubbed audit trail: only whitelisted PII-free fields are stored. Callers
// pass a plain event object and scrubAuditEvent drops claim text, quotes,
// snapshot text, tokens, owner keys, URLs, and nested values.
export const record = internalMutation({
  args: { event: v.any() },
  handler: async (ctx, args) => {
    const clean = scrubAuditEvent(args.event);
    if (!clean.type) return null;
    return await ctx.db.insert("auditEvents", clean as any);
  }
});

export const recent = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(50, args.limit ?? 20));
    return await ctx.db.query("auditEvents").withIndex("by_at").order("desc").take(limit);
  }
});
