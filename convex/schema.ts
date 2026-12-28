import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Backcheck data model. A run moves through five steps; a sealed receipt is
// canonical JSON plus its SHA-256 hash and chain link. Snapshots keep the exact
// page text that quotes point into, so verification can re-check offsets.
// Privacy fields store only SHA-256 hashes of the owner key and share token;
// the raw values never enter the database.
export default defineSchema({
  runs: defineTable({
    claimText: v.string(),
    ownerKeyHash: v.optional(v.string()),
    audioFileId: v.optional(v.id("_storage")),
    sourceUrl: v.optional(v.string()),
    snapshotId: v.optional(v.id("snapshots")),
    step: v.union(
      v.literal("heard"),
      v.literal("found"),
      v.literal("reading"),
      v.literal("matching"),
      v.literal("receipt"),
      v.literal("failed")
    ),
    stepDetail: v.optional(v.string()),
    verdict: v.optional(v.string()),
    receiptId: v.optional(v.string()),
    error: v.optional(v.string()),
    createdAt: v.number()
  }).index("by_createdAt", ["createdAt"]),

  receipts: defineTable({
    receiptId: v.string(),
    runId: v.optional(v.id("runs")),
    ownerKeyHash: v.optional(v.string()),
    shareTokenHash: v.optional(v.string()),
    shareCreatedAt: v.optional(v.number()),
    shareRevokedAt: v.optional(v.number()),
    hash: v.string(),
    prevHash: v.string(),
    sequence: v.number(),
    supersedes: v.optional(v.string()),
    supersededBy: v.optional(v.string()),
    sourceId: v.optional(v.id("sources")),
    snapshotId: v.optional(v.id("snapshots")),
    snapshotHash: v.optional(v.string()),
    sealedAt: v.string(),
    payload: v.string()
  })
    .index("by_receiptId", ["receiptId"])
    .index("by_hash", ["hash"])
    .index("by_sealedAt", ["sealedAt"])
    .index("by_sourceId_and_sequence", ["sourceId", "sequence"]),

  sources: defineTable({
    url: v.string(),
    domain: v.string(),
    title: v.string(),
    publisher: v.string(),
    watch: v.boolean(),
    lastSnapshotHash: v.optional(v.string()),
    lastCheckedAt: v.optional(v.number()),
    lastSnapshotDeletedAt: v.optional(v.number()),
    changeCount: v.number()
  })
    .index("by_url", ["url"])
    .searchIndex("search_text", { searchField: "title", filterFields: ["domain"] }),

  snapshots: defineTable({
    sourceId: v.id("sources"),
    hash: v.string(),
    text: v.string(),
    capturedAt: v.string(),
    fileId: v.optional(v.id("_storage"))
  }).index("by_sourceId_and_hash", ["sourceId", "hash"]),

  watches: defineTable({
    sourceId: v.id("sources"),
    receiptHashes: v.array(v.string()),
    lastCheckedAt: v.optional(v.number()),
    lastChangedAt: v.optional(v.number())
  }).index("by_sourceId", ["sourceId"]),

  auditEvents: defineTable({
    type: v.string(),
    at: v.number(),
    receiptId: v.optional(v.string()),
    actor: v.optional(v.string()),
    result: v.optional(v.string()),
    sourceDomain: v.optional(v.string()),
    counts: v.optional(v.any())
  }).index("by_at", ["at"]),

  examples: defineTable({
    slug: v.string(),
    lang: v.string(),
    topic: v.string(),
    claim: v.string(),
    sourceUrl: v.string(),
    snapshotHash: v.string(),
    sealedAt: v.string()
  }).index("by_slug", ["slug"])
});
