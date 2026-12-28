# Partner adapter contract

The local demo runs every step in the browser and never records or transcribes audio. In the deployment configuration (`convex/`), a Convex action calls the same deterministic engine (`src/lib/engine.js`) and the partner adapters below. Keys stay in Convex environment variables and never reach the browser. The microphone path is disabled in this build (`BACKCHECK_ENABLE_MIC` unset): no audio is recorded or uploaded, and the AssemblyAI adapter is not called until the switch is enabled.

| Partner | Module | Env var | Status |
|---|---|---|---|
| Firecrawl | `src/adapters/firecrawl.js` | `FIRECRAWL_API_KEY` | adapter implemented, mocked-fetch tests, called from `convex/pipeline.ts` and `convex/sourceWatch.ts` |
| AssemblyAI | `src/adapters/assemblyai.js` | `ASSEMBLYAI_API_KEY` | adapter implemented, mocked-fetch tests, called from `convex/pipeline.ts` only when the microphone path is enabled (`BACKCHECK_ENABLE_MIC=1`); disabled in this deployment |
| Sentry | `src/adapters/sentry.js` | `SENTRY_DSN` | adapter implemented, mocked-fetch tests, called from `convex/pipeline.ts` |
| Convex | `convex/` (schema, runs, pipeline, receipts, sources, sourceWatch, examples, crons, http, convex.config) | `CONVEX_DEPLOYMENT`, `VITE_CONVEX_URL` | deployed as `glad-grasshopper-814`, verified live 2026-12-29 |

Every adapter accepts an injected `fetchImpl` so tests run without network access.

## AssemblyAI (Heard step)

```ts
createAssemblyAIAdapter({ apiKey, fetchImpl?, baseUrl?, pollIntervalMs?, maxPolls?, sleep? })
  .transcribe(audio: Uint8Array | ArrayBuffer, { languageCode?, speechModel? })
    -> { transcriptId, text, language, durationMs }
```

Request flow:

1. `POST https://api.assemblyai.com/v2/upload` with `authorization: <key>` and `content-type: application/octet-stream`. Reads `upload_url`.
2. `POST https://api.assemblyai.com/v2/transcript` with JSON `{ audio_url, speech_model: "universal", language_detection: true }`, or `language_code: "ko" | "en"` when the client already knows the language.
3. `GET https://api.assemblyai.com/v2/transcript/{id}` until `status` is `completed` or `error`.

Limits and failure handling:

- Recording length: the browser app in this deployment has no recorder (microphone path disabled). The adapter itself enforces no duration or byte limit; it uploads the bytes it receives.
- Data sent: the audio bytes and the transcript request (language detection, or a language code when supplied). Nothing else from the browser goes to AssemblyAI.
- Poll interval 1.5 seconds, up to 60 polls; a timeout throws `AssemblyAI transcription timed out`.
- HTTP errors throw `AdapterHttpError` with `service`, `status`, and the API message.
- A transcript with `status: "error"` throws with the API error text.
- If transcription fails, the UI falls back to the text field; the claim is never blocked on audio.

## Firecrawl (Found source and Reading steps)

```ts
createFirecrawlAdapter({ apiKey, fetchImpl?, baseUrl? })
  .scrape(url)                    -> { url, title, publisher, markdown, statusCode }
  .search(query, { limit })       -> [{ title, url, description }]
```

Request flow:

- `POST https://api.firecrawl.dev/v2/scrape` with `{ url, formats: ["markdown"], onlyMainContent: true, timeout: 20000 }`. Response `data.markdown` and `data.metadata` (`title`, `sourceURL`, `siteName`, `statusCode`) become the snapshot.
- `POST https://api.firecrawl.dev/v2/search` with `{ query, limit, sources: ["web"] }`. Both `data.web[]` and a plain `data[]` list are normalized; `limit` is clamped to 1 to 5.

Request data and budget:

- The source URL and the scrape options only. One scrape per run for a URL outside the curated library; curated pages use frozen snapshots and cost no credits.
- Free plan allows 1,000 credits per month.
- Snapshot markdown is cached in Convex by URL hash; a run reuses the cached snapshot when it is fresh.
- HTTP 402 sets `error.code = "CREDITS_EXHAUSTED"` so the UI can switch to manual URL entry and the curated library.
- `success: false` or empty markdown throws with the API message; an invalid or non-http(s) URL throws before any request is made.

## Sentry (errors and pipeline tags)

```ts
createSentryAdapter({ dsn, fetchImpl?, environment?, app?, now?, idFactory? })
  .captureError(error, { step?, route?, level?, extra? })
    -> { sent, eventId, status, error? }
```

- `parseDsn("https://<key>@<host>/<project-id>")` builds `https://<host>/api/<project-id>/envelope/` (a path prefix before the project id is preserved for self-hosted Sentry).
- Each error is one envelope: a JSON header line (`event_id`, `dsn`, `sent_at`), an item header `{"type":"event"}`, and the event JSON.
- Headers: `content-type: application/x-sentry-envelope` and `x-sentry-auth: Sentry sentry_version=7, sentry_client=backcheck, sentry_key=<key>`.
- Event tags: `app=backcheck`, `step=<heard|found|reading|matching|receipt>`, `route=<route>`. The event carries the error type and a redacted message (HTTP(S) and percent-encoded URLs replaced with `[url]`, echoed claim text passed in `context.redact` replaced with `[redacted]`, whitespace collapsed, capped at 160 characters) and optional numeric or boolean extras only; string, nested object, and array extras are dropped. The pipeline passes the caught error object, step and route tags, and the claim text only as a local `redact` term; it never attaches the claim, quote, snapshot, or URL as event fields. `redactSentryText` and `numericExtras` in `src/adapters/sentry.js` enforce this; `tests/adapters.test.mjs` checks a mid-message URL with a query string, the 160-character cap, dropped string extras, numeric or boolean extras only, a percent-encoded URL, a claim and quote redaction list, nested extras, and a long error name. The live Sentry check still open is listed in `docs/privacy.md`.
- The adapter never throws: a network error or non-2xx response returns `{ sent: false, status, error }` so telemetry cannot break a run.
- A failed run is reported at the step that failed; a sealed run records step completion.

## Convex backend implementation

The backend in `convex/` calls the pure modules in `src/lib/` (including `src/lib/privacy.js`) and the three partner adapters unchanged. `convex/pipeline.ts` is the orchestration action; `convex/runs.ts`, `convex/receipts.ts`, `convex/sources.ts`, `convex/sourceWatch.ts`, `convex/retention.ts`, `convex/audit.ts`, `convex/examples.ts`, `convex/crons.ts`, and `convex/http.ts` implement the functions below. `convex/convex.config.ts` registers `@convex-dev/static-hosting`, which serves the built site at the root and leaves the app's `/api/...` routes in place. `src/demo/backend.js` is the browser bridge (active only when `<meta name="backcheck-convex-url">` holds a deployment URL). `pipeline.ts` passes structured provenance to `runBackcheck`: curated pages keep their fixture fields (`provenanceType: "curated_official"`, dates, revision); Firecrawl scrapes and source-watch reissues are tagged `provenanceType: "user_provided"` with null dates and `officialStatus` derived as unverified. Receipt reads require a hashed share token (same check on the app query and `/api/receipt/<receiptId>`), share creation requires consent, the owner key authorizes deletion, and the daily retention cron cleans expired rows; the policy and pre-launch gate are in `docs/privacy.md`.

```ts
// convex/schema.ts
runs: defineTable({
  claimText: v.string(),
  ownerKeyHash: v.optional(v.string()),
  audioFileId: v.optional(v.id('_storage')),
  sourceUrl: v.optional(v.string()),
  snapshotId: v.optional(v.id('snapshots')),
  step: v.union(v.literal('heard'), v.literal('found'), v.literal('reading'), v.literal('matching'), v.literal('receipt'), v.literal('failed')),
  stepDetail: v.optional(v.string()),
  verdict: v.optional(v.string()),
  receiptId: v.optional(v.string()),
  error: v.optional(v.string()),
  createdAt: v.number()
}).index('by_createdAt', ['createdAt']),

receipts: defineTable({
  receiptId: v.string(),
  runId: v.optional(v.id('runs')),
  ownerKeyHash: v.optional(v.string()),
  shareTokenHash: v.optional(v.string()),
  shareCreatedAt: v.optional(v.number()),
  shareRevokedAt: v.optional(v.number()),
  hash: v.string(),
  prevHash: v.string(),
  sequence: v.number(),
  supersedes: v.optional(v.string()),
  sourceId: v.optional(v.id('sources')),
  snapshotHash: v.optional(v.string()),
  sealedAt: v.string(),
  payload: v.string()            // canonical receipt JSON
}).index('by_receiptId', ['receiptId'])
  .index('by_hash', ['hash'])
  .index('by_sealedAt', ['sealedAt'])
  .index('by_sourceId_and_sequence', ['sourceId', 'sequence']),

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
}).index('by_url', ['url'])
  .searchIndex('search_text', { searchField: 'title', filterFields: ['domain'] }),

snapshots: defineTable({
  sourceId: v.id('sources'),
  hash: v.string(),
  text: v.string(),
  capturedAt: v.string(),
  fileId: v.optional(v.id('_storage'))
}).index('by_sourceId_and_hash', ['sourceId', 'hash']),

watches: defineTable({
  sourceId: v.id('sources'),
  receiptHashes: v.array(v.string()),
  lastCheckedAt: v.optional(v.number()),
  lastChangedAt: v.optional(v.number())
}).index('by_sourceId', ['sourceId']),

auditEvents: defineTable({
  type: v.string(),
  at: v.number(),
  receiptId: v.optional(v.string()),
  actor: v.optional(v.string()),
  result: v.optional(v.string()),
  sourceDomain: v.optional(v.string()),
  counts: v.optional(v.any())
}).index('by_at', ['at']),

examples: defineTable({
  slug: v.string(),
  lang: v.string(),
  topic: v.string(),
  claim: v.string(),
  sourceUrl: v.string(),
  snapshotHash: v.string(),
  sealedAt: v.string()
}).index('by_slug', ['slug'])
```

Functions:

| Function | Kind | Contract |
|---|---|---|
| `runs.create({ claimText, ownerKeyHash, sourceUrl? })` | mutation | Validates the 64-hex owner key hash, inserts a run at step `heard`, returns `runId`. |
| `runs.generateUploadUrl()` | mutation | Returns a one-time upload URL for recorded audio; rejected with `Microphone recording is disabled in this deployment.` unless `BACKCHECK_ENABLE_MIC=1`. |
| `runs.attachAudio({ runId, fileId })` | mutation | Stores the uploaded audio file id; the file is deleted after transcription. Rejected with the same message unless `BACKCHECK_ENABLE_MIC=1`. |
| `runs.get({ runId })` | query | Realtime run row used by the live view (`onUpdate` subscription). |
| `runs.setStep({ runId, step, detail })` | internal mutation | Written by the action after each awaited partner call. |
| `pipeline.run({ runId, languageCode? })` | action | Reads the run; calls `assemblyai.transcribe` when audio exists and the microphone path is enabled (audio is rejected unless `BACKCHECK_ENABLE_MIC=1`); uses the curated snapshot for library URLs and calls `firecrawl.scrape` for other URLs; calls `runBackcheck`; inserts the snapshot and receipt rows with the owner key hash; sets step `receipt`; on error calls `sentry.captureError` with the step name and the claim text as a local redact term, and marks the run `failed`. |
| `receipts.getWithSnapshot({ receiptId, shareToken })` | query | Checks `canReadSharedReceipt`; returns `{ receipt, snapshotText, supersededBy, supersedes }` or null for a missing, wrong, or revoked token. |
| `receipts.listSharedRecent({ limit })` | query | Shared receipts only (id, hash, sequence, seal time; no claim text). |
| `receipts.shareStatus({ receiptId, ownerKey })` | query | Owner-authenticated share state; null for an unknown receipt and a wrong key alike. |
| `receipts.createShare({ receiptId, ownerKey, consent })` | mutation | Requires `consent === true` and the owner key; stores the token hash and returns the 128-bit token once. |
| `receipts.rotateShare` / `receipts.revokeShare` | mutation | Owner-authenticated token rotation (old link stops working) and revocation (hash cleared). |
| `receipts.deleteByOwner({ receiptId, ownerKey })` | mutation | Deletes the receipt, its run rows, its snapshot when unreferenced, and watch links; confirms by reading the rows back. |
| `receipts.get` / `getForHttp` / `listRecent` / `findByHash` | internal queries | Internal only; `getForHttp` serves `/api/receipt/<receiptId>` after the same `canReadSharedReceipt` check. |
| `sources.watch({ sourceUrl, receiptHash, title?, publisher? })` | mutation | Adds the receipt hash to the watched source; the daily cron re-checks the page. |
| `sources.watchStatus({ sourceUrl })` | query | Returns the watch state for the receipt page button. |
| `sources.searchByTitle({ term, limit? })` | query | Uses the `search_text` search index on sources. |
| `sourceWatch.checkAll()` | internal action | Daily cron at 04:00 UTC: re-scrapes each watched source (one page), compares the snapshot hash, and calls `reconcile` when it changed. |
| `sourceWatch.reconcile(...)` | internal mutation | On change: inserts the new snapshot, runs `reissueAfterChange` for each receipt hash on that source, inserts the chained receipt with the owner key hash, marks the old one `supersededBy`, and updates `watches.lastChangedAt`. |
| `retention.cleanup()` | internal mutation | Daily cron at 03:20 UTC: runs `planRetention` over runs, receipts, snapshots, sources, and watches and deletes expired rows; writes one scrubbed audit event. |
| `runs.cleanupAudio()` | internal mutation | Hourly cron: removes audio files older than one hour. |
| `audit.record` / `audit.recent` | internal mutation / query | Scrubbed audit events (`scrubAuditEvent` drops PII, secrets, URLs, and nested values). |
| `http.ts` routes | HTTP actions | `/api/health` returns `{ ok: true, app: "backcheck" }`; `/api/receipt/<receiptId>` requires the `X-Backcheck-Share-Token` header and returns the sealed receipt JSON or one 404 body for every failure. |
| `examples.seed()` / `examples.list()` | mutation / query | Idempotent seed and list for the curated examples table. |
| `crons.ts` | crons | `sourceWatch.checkAll` daily; `runs.cleanupAudio` hourly; `retention.cleanup` daily. |

Environment variables set with `npx convex env set` (add `--prod` for the production deployment used by static-hosting deploy):

- `ASSEMBLYAI_API_KEY`
- `FIRECRAWL_API_KEY`
- `SENTRY_DSN`

Client environment: `VITE_CONVEX_URL` (injected by `scripts/build.mjs` during `npx @convex-dev/static-hosting deploy`). The browser bridge uses the `runs:get` subscription (`ConvexClient.onUpdate`) for the live run, `runs:create` with the owner key hash for creating a run, `pipeline:run` for the action, `receipts:getWithSnapshot` with the share token for shared receipt pages, `receipts:createShare` / `rotateShare` / `revokeShare` / `shareStatus` / `deleteByOwner` with the owner key for privacy controls, and `sources:watch` / `sources:watchStatus` for source watching.

## Failure matrix

| Failure | User sees | Receipt |
|---|---|---|
| AssemblyAI error or timeout | "Could not transcribe audio. Type the claim instead." | none created |
| Firecrawl 402 or 5xx | "Could not read that page. Pick a source from the library or paste the page text." | none created |
| No source selected | `NO SOURCE` on every assertion | sealed with null quote fields |
| Empty claim | inline prompt to enter a claim | none created |
| Sentry unavailable | nothing (error is swallowed after `{ sent: false }`) | unaffected |
| Source changed after sealing | red banner and sentence diff on the old receipt | old receipt kept; new chained receipt issued |
