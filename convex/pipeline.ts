import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import { runBackcheck, hostOf } from "../src/lib/engine.js";
import { createAssemblyAIAdapter } from "../src/adapters/assemblyai.js";
import { createFirecrawlAdapter } from "../src/adapters/firecrawl.js";
import { createSentryAdapter } from "../src/adapters/sentry.js";
import { EXAMPLES } from "../examples/index.js";

interface SourceInput {
  url: string;
  title: string;
  publisher: string;
  sourceDomain: string;
  provenanceType: string;
  documentDate: string | null;
  effectiveDate: string | null;
  revisionIdentifier: string | null;
  capturedAt: string;
  text: string;
}

// Curated official pages use their frozen snapshot (zero Firecrawl credits).
// Any other http(s) URL is scraped through Firecrawl at run time and is not
// verified as an official source.
function curatedSource(url: string): SourceInput | null {
  for (const example of EXAMPLES) {
    if (example.source.url === url) {
      const s = example.source as {
        url: string; title: string; publisher: string; capturedAt: string; text: string;
        sourceDomain?: string; provenanceType?: string;
        documentDate?: string | null; effectiveDate?: string | null; revisionIdentifier?: string | null;
      };
      return {
        url: s.url, title: s.title, publisher: s.publisher,
        sourceDomain: s.sourceDomain ?? hostOf(s.url),
        provenanceType: s.provenanceType ?? "curated_official",
        documentDate: s.documentDate ?? null,
        effectiveDate: s.effectiveDate ?? null,
        revisionIdentifier: s.revisionIdentifier ?? null,
        capturedAt: s.capturedAt, text: s.text
      };
    }
  }
  return null;
}

// One pipeline run: Heard -> Found source -> Reading -> Matching -> Receipt.
// Each awaited partner call is followed by a step mutation so the browser's
// live subscription (runs.get) updates in real time.
export const run = action({
  args: { runId: v.id("runs"), languageCode: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.runQuery(api.runs.get, { runId: args.runId });
    if (!run) throw new Error("Run not found");
    if (run.step === "receipt") throw new Error("Run is already sealed");

    const sentryDsn = process.env.SENTRY_DSN;
    let currentStep = "heard";
    let claimText = run.claimText.trim();
    const report = async (error: unknown) => {
      if (!sentryDsn) return;
      try {
        const sentry = createSentryAdapter({ dsn: sentryDsn, environment: "production" });
        // The claim text is passed only as a local redaction term, so any echo
        // of it in an error message becomes [redacted] before sending.
        await sentry.captureError(error, {
          step: currentStep,
          route: "/run",
          redact: claimText ? [claimText] : []
        });
      } catch (err) {
        console.error("sentry capture failed", err);
      }
    };

    try {
      // 1. Heard: transcribe recorded audio through AssemblyAI when present.
      // The microphone path is disabled unless BACKCHECK_ENABLE_MIC=1.
      if (run.audioFileId) {
        currentStep = "heard";
        if (process.env.BACKCHECK_ENABLE_MIC !== "1") throw new Error("Microphone recording is disabled in this deployment.");
        await ctx.runMutation(internal.runs.setStep, { runId: args.runId, step: "heard", stepDetail: "Transcribing audio with AssemblyAI" });
        const audio = await ctx.storage.get(run.audioFileId);
        if (!audio) throw new Error("Audio file is no longer available");
        const assemblyKey = process.env.ASSEMBLYAI_API_KEY;
        if (!assemblyKey) throw new Error("ASSEMBLYAI_API_KEY is not set in the Convex environment");
        const assemblyai = createAssemblyAIAdapter({ apiKey: assemblyKey });
        const transcript = await assemblyai.transcribe(new Uint8Array(await audio.arrayBuffer()), { languageCode: args.languageCode });
        claimText = transcript.text;
        if (!claimText) throw new Error("AssemblyAI returned an empty transcript");
        await ctx.runMutation(internal.runs.setClaim, { runId: args.runId, claimText });
        await ctx.storage.delete(run.audioFileId);
      }
      if (!claimText) throw new Error("Enter a claim to check.");
      await ctx.runMutation(internal.runs.setStep, { runId: args.runId, step: "heard", stepDetail: claimText });

      // 2. Found source: curated snapshot, or Firecrawl scrape for other URLs.
      currentStep = "found";
      await ctx.runMutation(internal.runs.setStep, {
        runId: args.runId,
        step: "found",
        stepDetail: run.sourceUrl ? "Looking up the source page" : "No source page attached"
      });
      let source: SourceInput | null = null;
      if (run.sourceUrl) {
        const curated = curatedSource(run.sourceUrl);
        if (curated) {
          source = curated;
        } else {
          const firecrawlKey = process.env.FIRECRAWL_API_KEY;
          if (!firecrawlKey) throw new Error("FIRECRAWL_API_KEY is not set in the Convex environment");
          const firecrawl = createFirecrawlAdapter({ apiKey: firecrawlKey });
          const page = await firecrawl.scrape(run.sourceUrl);
          source = {
            url: page.url,
            title: page.title,
            publisher: page.publisher,
            sourceDomain: hostOf(page.url),
            provenanceType: "user_provided",
            documentDate: null,
            effectiveDate: null,
            revisionIdentifier: null,
            capturedAt: new Date().toISOString(),
            text: page.markdown
          };
        }
      }

      // 3. Reading: store the snapshot that quotes will point into.
      currentStep = "reading";
      let sourceId: any = undefined;
      let snapshotId: any = undefined;
      if (source) {
        const stored = await ctx.runMutation(internal.sources.upsertSnapshot, {
          url: source.url,
          title: source.title,
          publisher: source.publisher,
          text: source.text,
          capturedAt: source.capturedAt
        });
        sourceId = stored.sourceId;
        snapshotId = stored.snapshotId;
        await ctx.runMutation(internal.runs.setStep, {
          runId: args.runId,
          step: "reading",
          stepDetail: "Stored the page snapshot (" + source.text.length + " characters)"
        });
      } else {
        await ctx.runMutation(internal.runs.setStep, {
          runId: args.runId,
          step: "reading",
          stepDetail: "Nothing to read"
        });
      }

      // 4. Matching and 5. Receipt: deterministic engine, SHA-256 chain.
      currentStep = "matching";
      await ctx.runMutation(internal.runs.setStep, {
        runId: args.runId,
        step: "matching",
        stepDetail: "Comparing the claim with candidate lines"
      });
      let previous: { hash: string; sequence: number } | null = null;
      if (sourceId) {
        previous = await ctx.runQuery(internal.receipts.latestForSource, { sourceId });
      }
      const sealedAt = new Date().toISOString();
      const engineRun = runBackcheck({
        claimText,
        source: source
          ? {
              url: source.url, title: source.title, publisher: source.publisher,
              sourceDomain: source.sourceDomain, provenanceType: source.provenanceType,
              documentDate: source.documentDate, effectiveDate: source.effectiveDate,
              revisionIdentifier: source.revisionIdentifier,
              capturedAt: source.capturedAt, text: source.text
            }
          : null,
        sealedAt,
        prevReceipt: previous ? { hash: previous.hash, sequence: previous.sequence } : undefined
      });
      const receipt = engineRun.receipt;

      currentStep = "receipt";
      await ctx.runMutation(internal.receipts.store, {
        receiptId: receipt.receiptId,
        runId: args.runId,
        ownerKeyHash: run.ownerKeyHash,
        hash: receipt.hash,
        prevHash: receipt.prevHash,
        sequence: receipt.sequence,
        supersedes: receipt.supersedes ?? undefined,
        sourceId,
        snapshotId,
        snapshotHash: (receipt.source as { snapshotHash?: string }).snapshotHash,
        sealedAt: receipt.sealedAt,
        payload: JSON.stringify(receipt)
      });
      await ctx.runMutation(internal.runs.complete, {
        runId: args.runId,
        receiptId: receipt.receiptId,
        verdict: engineRun.verdict,
        snapshotId,
        stepDetail: receipt.receiptId + " · SHA-256 " + receipt.hash.slice(0, 12)
      });
      return { receiptId: receipt.receiptId, verdict: engineRun.verdict };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      await report(error);
      await ctx.runMutation(internal.runs.fail, {
        runId: args.runId,
        step: currentStep,
        error: error.message
      });
      throw error;
    }
  }
});
