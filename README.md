# Backcheck

**Say a claim out loud. Find the source line that supports it, or flags a conflict.**

Backcheck matches a spoken or pasted claim to the text of a selected source page. It highlights a quoted passage with character offsets, gives one of four rule-based verdicts, and seals the result into a SHA-256 hash-chained receipt that anyone can verify in the browser. It shows textual support and conflict cues; it does not determine legal meaning or establish whether a claim is true in every context.

The curated demo library focuses on AI governance and digital inclusion: the EU AI Act, Korean AI statutes, NIST, the OECD AI Principles, and the UK AI Security Institute.

**Live deployment: https://glad-grasshopper-814.convex.site** (Convex production deployment `glad-grasshopper-814`, US East region, free plan). The local demo (`npm run demo`) also runs with no server and no network requests. The privacy controls (private-by-default receipts, hashed revocable share tokens, consent before sharing, owner-key deletion, retention cleanup, Sentry minimisation, scrubbed audit events) are implemented in this repository and were exercised in a live smoke test on 2026-12-29; the results and the provider account settings are in [docs/privacy.md](docs/privacy.md) and [docs/verification.md](docs/verification.md). Microphone recording and audio upload are disabled in the live deployment (`BACKCHECK_ENABLE_MIC` unset).

- **Works now:** `npm run demo` runs the local demo with no server and no network requests. Eight curated examples match a claim against frozen source excerpts, show the quoted line with character offsets, and seal a deterministic SHA-256 receipt that verifies in the browser: 7 checks with the snapshot text (6 plus one quote-offset check per assertion) and 5 checks with a standalone receipt JSON. The live site also runs custom claims against the curated pages through the Convex backend, loads Firecrawl scrapes for non-curated URLs, and reports failed pipeline steps to Sentry without claim text.
- **Live and public repository:** https://github.com/junseongparkk/backcheck (public, default branch `main`, CI test workflow). AssemblyAI transcription is not called in this deployment: the microphone path is disabled (`BACKCHECK_ENABLE_MIC` unset, no audio is recorded or uploaded), and the adapter stays in the code behind that switch.
- **Receipt guarantees:** the canonical receipt hash, the receipt id, and, when the snapshot text is supplied, the snapshot hash and the quote offsets. A receipt does not establish who published the page, that a URL is an official source, the time of sealing, or whether the page is still current. There are no signing keys and no trusted timestamp.
- **Privacy gate:** the deployment implements the policy in [docs/privacy.md](docs/privacy.md): receipts are private by default and require a hashed share token for public reads, an owner key authorizes reading and deleting the owner's own receipt, share creation requires consent, and a daily retention cleanup removes expired runs and unshared receipts and snapshots. The live smoke test passed on 2026-12-29 (id alone fails, share token works, rotation and revocation invalidate the old link, owner delete removes the receipt, its run row, and an unreferenced snapshot, and `retention:cleanup` runs), and the provider account settings are recorded in `docs/privacy.md`.

## At a glance

| Works in the local demo today (`npm run demo`) | Live deployment and this repository (smoke-tested 2026-12-29) |
|---|---|
| Eight curated examples against seven frozen source excerpts from the curated library; deterministic matcher; five-step run view; receipt page with structured provenance fields; browser verification (7 checks with the snapshot text, 5 with a standalone receipt JSON); Before/After source-change scenario; `/verify` offline page for a receipt, a verification package, or an ordered chain array; `Copy verification package` | The live site at https://glad-grasshopper-814.convex.site: Convex receipt and snapshot storage, shared links with consent, rotation and revocation, owner-key read and deletion, Firecrawl scraping of non-curated URLs, Sentry error reporting, and the daily source watch. Microphone recording and AssemblyAI transcription are disabled in this build (`BACKCHECK_ENABLE_MIC` unset, so no audio is recorded or uploaded) |

**Evidence:** [Verification record](#verification-record) · [docs/verification.md](docs/verification.md) · [tests/](tests/) · [.github/workflows/ci.yml](.github/workflows/ci.yml) · [docs/demo-script.md](docs/demo-script.md) · [docs/architecture.md](docs/architecture.md) · [docs/privacy.md](docs/privacy.md) · [docs/limitations.md](docs/limitations.md) · [FINAL_SUBMIT_RUNBOOK.md](FINAL_SUBMIT_RUNBOOK.md)

## Verification scope (read this first)

- **Standalone receipt JSON** runs five checks: the receipt shape, the sequence and chain link fields, known verdicts, the canonical SHA-256 hash, and the derived receipt id. It cannot check the snapshot hash or the quote offsets without the snapshot text.
- **A single receipt's chain link is a structural check only.** It confirms that `sequence` is 1 with the all-zero genesis hash and no `supersedes`, or that `sequence` is greater than 1 with a non-zero `prevHash` equal to `supersedes`. It does not compare `prevHash` with the previous receipt's actual hash. Only the ordered-array check on `/verify` does that (`prevHash === previous.hash` and `sequence === previous.sequence + 1`).
- **With the snapshot text** (the receipt page in the local demo, or `Copy verification package` pasted on `/verify`), the snapshot hash and one quote-offset check per assertion run as well: seven checks in total for a one-assertion receipt. `snapshot.slice(quoteStart, quoteEnd) === quote`.
- **What no check establishes:** who published the page, that a URL is an official source, the real time of sealing (`sealedAt` is the clock of the machine that sealed the receipt), or whether the page is still current. There are no signing keys. Anyone can build a different receipt payload and recompute a matching hash and id. Anchor a receipt id out of band if issuance must be proven.

## What it does

1. **Heard**: your sentence is split into assertion units, and Korean or English hearsay frames ("...다고 하던데요", "I heard that ...") are removed. No speech recognition runs: the `Load sample claim` button and the example cards load a preloaded example claim into the box, and the Heard step is text normalization and assertion parsing. The public build, local and deployed alike, keeps the microphone and audio upload path disabled (`BACKCHECK_ENABLE_MIC` unset): the browser never calls the recorder, `convex/runs.ts` rejects upload and attach requests, and the AssemblyAI adapter stays in the code behind that switch for a later deployment on a plan with a training opt-out and TTL.
2. **Found source**: the source page is selected from the curated library (frozen excerpts) or, in the deployment configuration only, scraped to markdown with Firecrawl when a URL is not in the library.
3. **Reading**: the page snapshot is split into sentence spans with exact character offsets. A single long list item becomes its own span even past the usual window, and a colon lead-in sentence ("The following AI practices shall be prohibited:") governs the list items that follow it.
4. **Matching**: each assertion is compared with candidate spans using deterministic token, character n-gram, and longest-common-substring scores, plus a cue check for quantifiers, obligation, effort, negation, scope limits, exceptions, and numbers. No language model is involved.
5. **Receipt**: every assertion, quote, offset, source snapshot hash, structured provenance field, and chain link is sealed into canonical JSON with SHA-256.

## What it does not guarantee

- A verdict is a matching result against the text of the selected page, not legal advice and not a legal interpretation.
- `QUOTED` is a textual support signal: the line carries the claim's key terms and no cue word recognized by the rules contradicts it. The receipt card repeats: "Text match against the captured snapshot. The live page and current legal effect have not been verified." It does not guarantee that the claim is true in every context or that the page is current.
- `CONFLICT CUE` is a rule-based flag produced by a fixed cue list and thresholds. It is not a conclusion that understands the whole context and not a legal judgment.
- Whether a page is current, whether a URL outside the curated library is an official source, and whether a quoted sentence represents the full effect or scope of a rule all need separate confirmation. The receipt page labels every source `Currentness not verified` because the live page is not checked.
- A standalone receipt JSON confirms five things about itself; the snapshot hash and quote offsets need the snapshot text, and the chain link in one receipt is a form check, not a comparison with the previous receipt.
- Hash verification checks the integrity of the receipt payload and, when the snapshot text is supplied, the snapshot hash and quote offsets. It does not authenticate the publisher, prove that a URL is an official source, or provide a trusted timestamp.

## Verdicts

| Verdict | Meaning |
|---|---|
| `QUOTED` | Textual support: the source line carries the claim's key terms and no cue word in the line contradicts it. Text match against the captured snapshot. The live page and current legal effect have not been verified. The exact line is shown. |
| `CONFLICT CUE` | The source discusses the same terms, and a rule-matched cue word flips or narrows the claim: "all" vs "only", "must" vs "voluntary", "may" vs "banned", a negation, an exception, "without exception" vs a stated exception, a firm duty vs best efforts, an opposite state word (open vs closed), or a different number. A textual flag, not a legal judgment. |
| `NO MATCHING LINE` | No line on the page matches enough of the claim. The closest line is shown as a reference, not as support. |
| `NO SOURCE` | No source page was attached. The receipt records that nothing was compared. |

Backcheck compares characters; it does not interpret the law or decide what a rule means. The quoted line is always shown so a person can read it.

## Try it locally

Requirements: Node.js 20 or newer. The local demo has no runtime dependencies and no install step.

```bash
npm test          # unit, example, receipt, diff, adapter, backend, privacy, and hygiene suites (205 tests)
npm run check     # re-run the eight curated examples and verify quote offsets
npm run demo      # serves the app at http://127.0.0.1:4173
```

Open http://127.0.0.1:4173. Routes: `/` (check a claim), `/r/:id` (evidence receipt), `/verify` (paste a receipt JSON, a verification package, or an ordered chain array and verify it locally).

### Checking a receipt you were sent

1. On a receipt page press `Copy receipt JSON` for the receipt alone, or `Copy verification package` for one JSON object that holds both the receipt and the snapshot text (`"schema": "backcheck.verification-package"`, `receipt`, `snapshotText`).
2. Open `/verify`, paste it into the first box, optionally paste the snapshot text into the second box, and press `Verify receipt`.
3. A standalone receipt JSON runs five checks. A verification package (or a receipt with its snapshot text) runs seven checks for a one-assertion receipt, adding the snapshot hash and the quote-offset check. An ordered JSON array of chained receipts runs the chain comparison across adjacent receipts.
4. `Load a sample receipt` fills both boxes with the first curated example so the full seven checks can be seen immediately. Change one character in the claim and press `Verify receipt` again to see `Tampered or invalid`.

### Verification record

- Verified on 2026-12-29 at 02:41 KST in the workspace shell: Node.js v22.24.0, npm 10.9.9. `npm test`: 205 tests, 205 pass, 0 fail. `npm run check`: 8 examples ok plus the source-change scenario ok. `npm run build`: `dist/` built (44 entries). `node --check` on `src/demo/app.js` and `src/demo/backend.js` passes. The same commands passed on 2026-12-28 at 13:10 UTC with 204 tests before the owner read and live smoke fixes.
- Local browser check (Google Chrome for Testing 161.0.8219.4, headless, 1280 px and 390 px): home, all eight example receipts, the `QUOTED` notice and the verification package note on the receipt page, the `Curated official-source candidate` labels, `Verify locally` (7 checks), the before/after change panel, chain #2 (7 checks), the `/verify` page with receipt JSON (5 checks), with a verification package (7 checks), and with an ordered chain array, the sample-claim button, zero requests outside `http://127.0.0.1`, and no horizontal overflow on mobile. A deployment-mode build with a placeholder Convex URL showed the private-by-default receipt notice, the owner key loss notice on the home page, the owner controls panel, the share consent checkbox gate, the delete confirmation panel, the Watch this source button, the candidate labels, and the package note as designed; local mode and the placeholder build loaded with zero page errors and zero console warnings under the new Content-Security-Policy.
- The full command outputs and the claim-to-evidence map (report item → file or test) are in [docs/verification.md](docs/verification.md). Example results reproduce with `npm run check`, which prints the verdict and the coverage/support permille for each fixture and the change scenario. Receipt ids for the eight examples are deterministic from the fixture `sealedAt`, source provenance fields, and snapshot text.
- Live deployment check (2026-12-29, 02:37 to 02:52 KST) at https://glad-grasshopper-814.convex.site: `/` 200, `/api/health` 200 `{"ok":true,"app":"backcheck"}`, `/verify` and `/r/<id>` SPA fallback 200; the curated example card produced `QUOTED` with receipt `r_b5542111ac8c8ec7`; a custom claim against the Article 5 page ran through the Convex pipeline and landed on a `CONFLICT CUE` receipt; `/api/receipt/<id>` without a token returned 404 `{"error":"Receipt not found"}` and `receipts.getWithSnapshot` with an empty or wrong token returned null; share creation required the consent checkbox; the share token returned the receipt and the 5,546-character snapshot (HTTP 200) and opened the receipt in a fresh browser context with no owner controls; rotation made the old token return 404 and the new token 200; revocation made the token return 404; owner delete removed the receipt, its run row, and its snapshot when no other receipt referenced it (the snapshot stayed while another receipt referenced it), confirmed in the Convex tables; `retention:cleanup` ran and returned zero deletions; the served `app.js` has no recorder and `runs.generateUploadUrl` was rejected in the Convex log with `Microphone recording is disabled in this deployment.`; a non-curated URL (`https://www.gov.uk/government/organisations/ai-security-institute`) produced a Firecrawl snapshot, and a failing URL produced Sentry issue `BACKCHECK-1` with tags `app=backcheck`, `step=found`, `route=/run` and a redacted, 160-character-capped message. Two defects found in this run were fixed: the Content-Security-Policy now allows `wss://*.convex.cloud` (the Convex client sync socket), and `receipts.getForOwner` plus `fetchReceiptForOwner` load the owner's own receipt after a backend seal and on reload.
- Continuous integration: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs `npm test` on Node 22 for pushes and pull requests. First remote run: https://github.com/junseongparkk/backcheck/actions/runs/52347655005 (success, 13 s, 2026-12-28T17:28:09Z).
- Repository history: initial commit `fbf7a356eb9aacdcfc83d748d407b2e1fed5249d` (code, tests, and documentation with the microphone-disabled safe mode), the CI workflow commit `ef8f6ff` added through the GitHub web editor because the connection token cannot push workflow files, and the live smoke fix commit `65bad57599b058456bfc9e744b9b37fd3edf8ee2` (owner read, WebSocket CSP, live deployment record). CI runs: run 52347655005 (success, 13 s) and run 52353029610 for commit `65bad57` (success, https://github.com/junseongparkk/backcheck/actions/runs/52353029610). The deployed tree and the submitted entry map to the `main` branch head recorded in `hackathon.md`; the live URL is https://glad-grasshopper-814.convex.site and the Convex deployment is https://glad-grasshopper-814.convex.cloud.
- Local-mode network check: in local mode `src/demo/app.js` calls no network function; the only `fetch` paths live in `src/demo/backend.js` (used only when `<meta name="backcheck-convex-url">` holds a deployment URL) and in the adapters that run inside Convex. The bundled Convex browser client is not imported without that URL. Adapter tests inject a mock `fetchImpl` and make no network requests.
- Demo data: the eight examples and the change scenario are fixed fixtures in `examples/` with fixed `sealedAt` timestamps and fixed provenance fields, so the example receipt IDs and hashes are deterministic in any browser. Custom claims checked in local mode use the current time as `sealedAt` and are stored in `localStorage`.

## Curated examples

Eight claims against seven curated official-source candidates, stored as frozen excerpts in `examples/`. Each fixture carries the expected verdict and quote so `npm test` catches regressions.

| Example | Language | Source page | Expected verdict |
|---|---|---|---|
| `eu-ai-act-literacy` | English | European Commission AI Act Service Desk, Article 4 (text published in the Official Journal on 12 July 2024, before the Digital Omnibus on AI) | `QUOTED` |
| `eu-ai-act-emotion` | English | European Commission AI Act Service Desk, Article 5 (consolidated as at 27 July 2026) | `QUOTED` |
| `eu-ai-act-biometrics` | English | European Commission AI Act Service Desk, Article 5 (consolidated as at 27 July 2026) | `CONFLICT CUE` |
| `korea-ai-admin-training` | Korean | Korean National Law Information Center, Act on the Promotion of AI and Data-Based Administration, Article 28 (in force 28 August 2026) | `CONFLICT CUE` |
| `korea-ai-basic-approval` | Korean | Korean National Law Information Center, Framework Act on AI Development and Trust, Articles 31, 34 and 35 (in force 21 July 2026) | `NO MATCHING LINE` |
| `nist-voluntary` | English | NIST, SI Risk Management Framework overview (text says published in early 2023) | `CONFLICT CUE` |
| `oecd-digital-inclusion` | English | OECD, Recommendation of the Council on Artificial Intelligence (OECD AI Principles; adopted 22 May 2019, amended 3 May 2024) | `QUOTED` |
| `uk-aisi-best-practices` | English | GOV.UK, Cabinet Office and AI Security Institute, best practice news story (published 10 December 2026) | `CONFLICT CUE` |

`examples/eu-ai-act-literacy.change.json` holds the real source change behind the source-change demo: Regulation (EU) 2026/1744 (the Digital Omnibus on AI, OJ 24 July 2026) replaced Article 4 of Regulation (EU) 2024/1689. The snapshot is the Article 4 text published in the Official Journal on 12 July 2024 (a sufficient level of AI literacy); the change scenario is the consolidated Article 4 as at 27 July 2026 (measures to support the development of AI literacy, and a sentence stating that the obligation does not require providers or deployers to guarantee any specific level of AI literacy of any individual). The old receipt `r_b5542111ac8c8ec7` stays intact, shows a Before and After panel with red removed lines and green added lines, and a second receipt `r_a1af1039a12256e3` is chained to it (`prevHash` and `supersedes` point at the first). For the same claim the verdict moves from `QUOTED` to `CONFLICT CUE` with `source-negates`.

### Structured provenance in the fixtures

Every fixture carries the same provenance fields the receipt seals:

| Example | provenanceType | documentDate | effectiveDate | revisionIdentifier |
|---|---|---|---|---|
| `eu-ai-act-literacy` | `curated_official` | 2024-07-12 | not stated | Regulation (EU) 2024/1689, Article 4 (Official Journal, 12 July 2024) |
| `eu-ai-act-emotion` | `curated_official` | 2026-07-27 | not stated | Regulation (EU) 2024/1689, Article 5 (consolidated as at 27 July 2026) |
| `eu-ai-act-biometrics` | `curated_official` | 2026-07-27 | not stated | Regulation (EU) 2024/1689, Article 5 (consolidated as at 27 July 2026) |
| `korea-ai-admin-training` | `curated_official` | 2026-02-27 | 2026-08-28 | Act No. 21392 (amended 27 February 2026; in force 28 August 2026) |
| `korea-ai-basic-approval` | `curated_official` | 2026-01-20 | 2026-07-21 | Act No. 21311 (amended 20 January 2026; in force 21 July 2026) |
| `nist-voluntary` | `curated_official` | 2023 (as stated in the text) | not stated | AI RMF 1.0 |
| `oecd-digital-inclusion` | `curated_official` | 2024-05-03 | not stated | OECD/LEGAL/0449 (adopted 22 May 2019; amended 3 May 2024) |
| `uk-aisi-best-practices` | `curated_official` | 2026-12-10 | not stated | not stated |
| change scenario (`eu-ai-act-literacy`) | `curated_official` | 2026-07-27 | not stated | Regulation (EU) 2024/1689, Article 4 (consolidated as at 27 July 2026; amended by Regulation (EU) 2026/1744) |

`sourceDomain` is the host of `url` without `www.`. `officialStatus` is derived from `provenanceType` and stored in the sealed payload as `{ "status": "curated_official", "method": "curated_library_membership", "humanVerified": false }`. `curated_official` names an author-registered official-source candidate in the curated library; it is not a live or independent confirmation of official status, and `humanVerified` is `false`. Dates are ISO 8601 (a year alone when the snapshot states only a year). "Not stated" means `null` in the receipt and `Not stated in the snapshot` in the UI.

## Sources and provenance

- **Curated official-source candidate** (`provenanceType: "curated_official"`): the seven pages listed under "Official sources in the demo library". Their snapshots are frozen excerpts in `examples/`. `curated_official` means an author-registered official-source candidate in the curated library; it is not a live or independent check of official status. "Official" is used only for these curated items, the curated list was selected by the author, `officialStatus.method` is `curated_library_membership`, and `humanVerified` is `false` because no person re-checks the page at seal time.
- **User-provided URL** (`provenanceType: "user_provided"`): only in the deployment configuration, a URL that is not in the curated library is sent to Firecrawl and the returned markdown becomes the snapshot. Backcheck does not verify that such a URL is an official or authoritative source, does not check domain ownership, and does not compare it with the live page unless the user starts a source watch. `officialStatus` is `{ "status": "unverified", "method": "none", "humanVerified": false }`.
- **Fetched snapshot**: the local demo never fetches pages; it checks only the frozen excerpts.

What the receipt source object carries (all inside the hashed payload): `url`, `title`, `publisher`, `sourceDomain`, `provenanceType`, `documentDate`, `effectiveDate`, `revisionIdentifier`, `officialStatus` (`status`, `method`, `humanVerified`), `capturedAt`, and `snapshotHash`. There is no separate live-check field: currentness is never claimed.

How the receipt page shows it: source type and official status from the sealed fields, source domain, document date, effective date, revision identifier, captured snapshot time, and snapshot SHA-256. A `Currentness not verified` badge sits above the grid with the line "Live page not checked. This records what the snapshot said when it was captured." The verdict row repeats "Snapshot-based result · live page and current law not verified", and a `QUOTED` card adds "Text match against the captured snapshot. The live page and current legal effect have not been verified." The source card note adds that `curated_official` is an author-registered official-source candidate in the curated library, not a live or independent confirmation, and that `humanVerified` is false.

Dates are kept distinct: `capturedAt` is when this demo snapshot was taken; `documentDate` is the publication, consolidation, amendment, or adoption date the text states; `effectiveDate` is when a rule takes effect when the snapshot states it; `sealedAt` is when the receipt was sealed. All times are shown in UTC. Law pages can carry several dates (publication, amendment, consolidation, entry into force); a single "date" is never used to mean all of them.

## Receipts

A receipt is canonical JSON sealed with SHA-256:

```
hash = SHA-256("backcheck.receipt\n" + stableStringify(payload))
receiptId = "r_" + hash[0..16]
```

`payload` covers the schema id, the claim, every assertion (text, verdict, quote, `quoteStart`, `quoteEnd`, conflict kinds, integer coverage and support), the source object with the structured provenance fields and snapshot hash, `sequence`, `prevHash`, `supersedes`, and `sealedAt`. The first receipt of a chain uses the all-zero genesis hash in `prevHash`; every later receipt points at the previous receipt hash.

```json
"source": {
  "url": "https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-4",
  "title": "Article 4: AI literacy",
  "publisher": "European Commission, AI Act Service Desk",
  "sourceDomain": "ai-act-service-desk.ec.europa.eu",
  "provenanceType": "curated_official",
  "documentDate": "2024-07-12",
  "effectiveDate": null,
  "revisionIdentifier": "Regulation (EU) 2024/1689, Article 4 (Official Journal, 12 July 2024)",
  "officialStatus": { "status": "curated_official", "method": "curated_library_membership", "humanVerified": false },
  "capturedAt": "2026-07-01T09:00:00Z",
  "snapshotHash": "e95dee77144bddad94a41d4ff56e3dae514cc2ad1a7b85dd12178b1ee439d70d"
}
```

`Verify locally` on a receipt page and the `/verify` page recompute the hash in the browser with the same pure JavaScript SHA-256 code (`src/lib/sha256.js`).

### What each check confirms

| Check | What it confirms | Data needed |
|---|---|---|
| Receipt shape | `schema` is `backcheck.receipt`, `claim` is a string, and there is at least one assertion | Receipt JSON |
| Sequence and chain link | `sequence` is 1 with the all-zero genesis hash and no `supersedes`, or `sequence` is greater than 1 with a non-zero `prevHash` equal to `supersedes`. The check label says "previous receipt not compared" | Receipt JSON (structural check only) |
| Known verdicts | Every assertion carries one of the four verdicts | Receipt JSON |
| Canonical receipt hash | SHA-256 of the canonical payload equals the sealed `hash`; this covers the source provenance fields | Receipt JSON |
| Receipt id | `receiptId` equals `r_` plus the first 16 hex characters of the hash | Receipt JSON |
| Snapshot hash | SHA-256 of the supplied snapshot text equals `source.snapshotHash` | Snapshot text |
| Quote offsets | `snapshotText.slice(quoteStart, quoteEnd) === quote` for every assertion, or the assertion records `NO SOURCE` with a null quote | Snapshot text and quote fields |

With only a receipt JSON, the first five checks run. The local receipt page shows "seven checks" because its snapshot text is stored in the browser and its receipt has one assertion (a receipt with N assertions has 6 + N checks). A single receipt cannot compare its `prevHash` with the previous receipt's contents: at that point the chain link is a well-formedness check. The `/verify` page accepts an ordered JSON array and then also checks `prevHash === previous.hash` and `sequence === previous.sequence + 1` for each adjacent pair.

### Portable verification package

`Copy verification package` on a receipt page produces:

```json
{
  "schema": "backcheck.verification-package",
  "receipt": { "schema": "backcheck.receipt", "...": "the sealed receipt" },
  "snapshotText": "the exact page text the quote offsets point into"
}
```

The verification package includes the receipt and the full snapshot text required to reproduce the snapshot hash and quote offsets. The snapshot text can be a whole fetched page, not only the quoted line, so sharing the package shares the whole snapshot text. The receipt page shows this notice beside the copy buttons: "The verification package includes the receipt and the full snapshot text required to reproduce the snapshot hash and quote offsets. Review the snapshot before copying or sharing the package." A package limited to the quoted span would not reproduce the snapshot hash or the offset checks, so the seven-check scope depends on the full text.

Pasted on `/verify`, the page verifies `receipt` against `snapshotText` and runs all seven checks for a one-assertion receipt. The package is only a carrier: the receipt inside it is still verified by its own canonical hash, and the package itself carries no signature. A standalone receipt JSON (5 checks) and the receipt plus snapshot separately are equally valid ways to check integrity; without the snapshot text the snapshot hash and quote offsets cannot be reproduced.

SHA-256 verification detects changes to the receipt payload and, when the snapshot text is supplied, checks the snapshot hash and the quoted character range. It does not by itself authenticate the publisher, prove that a URL is an official source, or provide a trusted timestamp. There are no signing keys: anyone can build a different receipt payload and recompute a matching hash and id, and `sealedAt` is the clock of the machine that sealed it. The chain shows structural continuity between receipts; anchor a receipt id out of band if issuance must be proven.

## Local demo and deployment configuration

| Feature | Local demo (`npm run demo`) | Live deployment at https://glad-grasshopper-814.convex.site (`convex/` and a build with a Convex URL) |
|---|---|---|
| Matching pipeline | Runs in the browser from the same ES modules | Convex action `pipeline:run` runs the same engine |
| Curated examples | Eight frozen excerpts with structured provenance; deterministic receipts | Same, seeded into the `examples` table by `examples:seed` |
| Arbitrary URL | Not fetched; the source picker lists only the seven curated pages | Firecrawl scrape to markdown; `provenanceType: "user_provided"`; not verified as an official source |
| Audio input | `Load sample claim` button and example cards load a preloaded example claim; nothing is recorded or transcribed; the Heard step is text normalization | Same: `Load sample claim` loads a preloaded example claim. Microphone recording and audio upload are disabled in this build (`BACKCHECK_ENABLE_MIC` unset); `runs.generateUploadUrl`, `runs.attachAudio`, and the pipeline Heard step reject audio. The AssemblyAI adapter stays in the code behind that switch |
| Receipt storage | `localStorage` in this browser; the eight example receipts rebuild deterministically in any browser | Convex `receipts` and `snapshots` tables; private by default with a hashed revocable share token, owner-key deletion, and the daily retention cleanup |
| Source watch | Demo change scenario only (frozen fixture, `Simulate the Digital Omnibus update`) | `Watch this source` and the daily `sourceWatch.checkAll` cron at 04:00 UTC |
| Error reporting | No network requests at runtime; no advertising analytics or behavioral tracking | One Sentry envelope per failed pipeline step: tags, error type, URL-redacted message capped at 160 characters, numeric or boolean extras only; no claim text or quotes. The only call site is `convex/pipeline.ts`; the adapter is tested with mocked fetch |
| Partner keys | None | `FIRECRAWL_API_KEY`, `SENTRY_DSN` in Convex environment variables; `ASSEMBLYAI_API_KEY` only if the operator enables the microphone path (`BACKCHECK_ENABLE_MIC=1`) |

The deployment column is live at https://glad-grasshopper-814.convex.site on the free Convex plan with the Firecrawl and Sentry keys in Convex environment variables; the microphone path is disabled and AssemblyAI is not called. The live smoke results are in [docs/verification.md](docs/verification.md).

## Convex backend

The app backend lives in `convex/` and calls the same pure engine and partner adapters as the local demo. It is deployed as the Convex production deployment `glad-grasshopper-814` (US East, free plan) and covered by static checks, mocked-fetch adapter tests, and the live smoke test of 2026-12-29:

- `convex/schema.ts`: `runs`, `receipts`, `sources`, `snapshots`, `watches`, `auditEvents`, `examples` with indexes (including `by_sealedAt`) and a `search_text` search index; privacy hash fields `ownerKeyHash`, `shareTokenHash`, `shareCreatedAt`, `shareRevokedAt`, and `lastSnapshotDeletedAt`.
- `convex/runs.ts`: `create` (requires the 64-hex `ownerKeyHash`), `get`, `attachAudio`, `generateUploadUrl`, internal `setStep`, `setClaim`, `complete`, `fail`, and the hourly audio cleanup mutation. `generateUploadUrl` and `attachAudio` throw `Microphone recording is disabled in this deployment.` unless `BACKCHECK_ENABLE_MIC=1`.
- `convex/pipeline.ts`: the `run` action. Heard (AssemblyAI when audio is attached; the Heard step also rejects audio unless `BACKCHECK_ENABLE_MIC=1`), Found source (curated snapshot with its provenance fields, or Firecrawl scrape tagged `user_provided`), Reading (store the snapshot), Matching and Receipt (deterministic engine, SHA-256 chain, owner key hash copied from the run), with Sentry error capture per failed step (claim text passed only as a local redaction term).
- `convex/receipts.ts`: public `getWithSnapshot({ receiptId, shareToken })` and `listSharedRecent`; owner-authenticated `getForOwner({ receiptId, ownerKey })` for the creating browser, plus `shareStatus`, `createShare`, `rotateShare`, `revokeShare`, `deleteByOwner`; internal `get`, `getForHttp`, `listRecent`, `findByHash`, `store`, `latestForSource`, `markSuperseded`.
- `convex/retention.ts`: daily retention cleanup (runs, unshared receipts and snapshots, orphan and shared snapshots, watches, sources).
- `convex/audit.ts`: internal scrubbed audit event record and recent reader.
- `convex/sources.ts`: `upsertSnapshot`, `watch`, `watchStatus`, `searchByTitle`, internal `watchList`.
- `convex/sourceWatch.ts`: daily `checkAll` action and `reconcile` mutation that reissues chained receipts when a watched page changes (the reissued snapshot is tagged `user_provided` and keeps the owner key hash).
- `convex/examples.ts`: curated example list and idempotent seed.
- `convex/crons.ts`: daily source re-check at 04:00 UTC, hourly audio cleanup, and the daily retention cleanup at 03:20 UTC.
- `convex/http.ts`: `/api/health` and `/api/receipt/<receiptId>` (requires the `X-Backcheck-Share-Token` header and returns one 404 body for every failure) plus static site routes from the static-hosting component.
- `convex/convex.config.ts`: registers `@convex-dev/static-hosting`.
- `src/demo/backend.js`: browser bridge. When the built site carries a Convex deployment URL in `<meta name="backcheck-convex-url">`, custom claims create a run with `runs:create` and the owner key hash, stream step updates from the `runs:get` subscription, call the `pipeline:run` action, load shared receipts with `receipts:getWithSnapshot` and the share token, load the owner's own receipt with `receipts:getForOwner` and the owner key, manage shares and deletion with the owner key, and offer "Watch this source" (`sources:watch`). Without the URL the app stays in local mode and makes no network requests.

Environment variables (set with `npx convex env set`, never committed): `FIRECRAWL_API_KEY`, `SENTRY_DSN`. Optional: `ASSEMBLYAI_API_KEY` and `BACKCHECK_ENABLE_MIC=1` only if the microphone path is enabled (it stays unset in the public deployment).

## Privacy and data flow

No account is required in either mode. The local demo loads no analytics or tracking scripts and makes no network requests at runtime: claims, receipts, and snapshots stay in the browser (`localStorage` for receipts created during the session). No advertising analytics or behavioral tracking runs in either mode. In the live deployment, diagnostic error events may be sent to Sentry; the data-flow table below lists what each destination receives. "No analytics tracking" is not a statement that nothing leaves the browser in the live deployment. The live data paths are:

| Destination | Data sent | When | Retention and deletion |
|---|---|---|---|
| Browser `localStorage` | Receipts, snapshot text for quote offsets, and supersession links created in local mode | Local demo | Stays in this browser until site data is cleared |
| Convex deployment | Claim text, run rows and their error text, receipts, snapshots, source rows, watch rows, scrubbed audit events (type, time, receipt id, actor, numeric counts only) | Live deployment | Stored in the Convex deployment database. The daily retention cleanup (`convex/retention.ts`, rules in `src/lib/privacy.js`) deletes runs after 30 days and unshared receipts and their snapshots after 30 days; shared receipts stay until the owner deletes them; owner-authenticated deletion removes a receipt, its run rows, and an unreferenced snapshot (verified in the live smoke test) |
| Convex file storage (audio) | Recorded audio bytes | Deployment configuration only, microphone path (disabled by default; `BACKCHECK_ENABLE_MIC` unset) | Deleted in the pipeline right after the transcript is written; an hourly cron removes audio older than one hour that was left behind |
| AssemblyAI | Recorded audio bytes and the transcript request (language detection, or a language code when supplied) | Deployment configuration only, microphone path (disabled by default; `BACKCHECK_ENABLE_MIC` unset, so no audio is sent) | Terms checked 2026-12-28 (`docs/privacy.md`, "Partner retention terms"): default audio deletion begins at 24 hours and completes by 48 hours; transcripts older than 30 days are deleted on a rolling basis; free-plan audio can be used for model training because opt-out and TTL are paid-plan Data Controls; no zero-retention option for pre-recorded audio. Account plan, opt-out, TTL, and endpoint region still to confirm |
| Firecrawl | The URL of a source page that is not in the curated library | Live deployment | The returned markdown becomes the snapshot stored in Convex. Terms checked 2026-12-28: non-ZDR plans store request records and returned content with no published deletion schedule (more than 90 days after account termination per Firecrawl's own disclosure); Zero Data Retention is Enterprise-only. The project runs on the free plan (no DPA, no ZDR); recorded in `docs/privacy.md` |
| Sentry | Error type and a redacted message (HTTP(S) and percent-encoded URLs replaced with `[url]`, echoed claim text passed as a local redaction term replaced with `[redacted]`, whitespace collapsed, capped at 160 characters), tags (`app`, `step`, `route`), numeric or boolean extras only | Live deployment, failed pipeline step | Terms checked 2026-12-28 (`docs/privacy.md`, "Partner retention terms"): error events kept 30 days on the free Developer plan and 90 days on paid plans, backups deleted within 14 days after the retention period, data region US (Iowa) or EU (Frankfurt) chosen when the organization is created. The project uses the free Developer plan in the US region (`junseong-park` organization, `backcheck` project); one live event was inspected (`BACKCHECK-1`) and carried no claim text, quotes, or audio. Claim text, quotes, audio, URLs, and user identifiers are never attached as event fields; string, nested object, and array extras are dropped |

Shared links: in the deployment configuration, receipts are private by default. A receipt opens only in the browser that created it (which holds the owner key) or through a share link that carries a 128-bit token in the URL fragment (`/r/<receiptId>#t=<token>`). The server stores only the SHA-256 hash of the token and checks it on both `receipts.getWithSnapshot` and `/api/receipt/<receiptId>` (the HTTP route reads the `X-Backcheck-Share-Token` header). A missing, wrong, or revoked token returns the same not-found answer as an unknown id. Creating a share link shows a consent notice and requires confirmation; the owner can rotate or revoke the link or delete the receipt with the owner key. In the local demo there is no server: a `/r/:id` link opened in another browser works only for the eight curated example receipts, whose ids and payloads are deterministic.

### Deployment data policy and pre-launch privacy gate

The full policy is in [docs/privacy.md](docs/privacy.md). Every control below is implemented in this repository and was exercised in the live smoke test on 2026-12-29; the provider account settings are recorded in `docs/privacy.md`:

1. **Private by default.** A receipt is readable by its creator only; sharing is an explicit action that issues a random 128-bit share token separate from the receipt id, and an unshared receipt id reveals nothing. The token is stored hashed, can be revoked or rotated by the owner, and is treated as a bearer credential because anyone with the link can read the content. `/r/...` and `/api/receipt/...` enforce the same rule.
2. **Consent before sharing.** Before a share link is created, the UI states that anyone with the link can read the claim, receipt, and full snapshot text, that the link is a bearer credential, and the user confirms.
3. **Deletion by the owner.** A browser-held owner key (random 256-bit, created with the receipt) authorizes deleting the receipt, its snapshot when no other receipt references it, and its run rows. The key is not recoverable: clearing site data or changing browsers loses the ability to delete, so the UI warns before sealing and offers a one-time key download.
4. **Retention schedule.** With the microphone path disabled in this deployment, no audio is recorded or stored; the delete-after-transcription and hourly audio cleanup code stays in place for a later enabled path. Runs and their error text are deleted 30 days after creation; unshared receipts are purged 30 days after sealing; shared receipts stay until the owner deletes them; source rows, watch rows, and orphan snapshots are deleted when their last reference is removed. Convex terms checked 2026-12-28: customer-managed backups last 7 days (manual and daily) or 14 days (weekly), a deleted deployment is recoverable for 7 days, and dashboard logs keep only a short history of recent function logs.
5. **Partner retention recorded.** AssemblyAI, Firecrawl, Convex, and Sentry published retention, training, and free-plan terms were checked on 2026-12-28 and recorded in `docs/privacy.md` ("Partner retention terms"); the project-side account settings are recorded there: Convex free plan in the US East region, Firecrawl free plan (no DPA, no ZDR), Sentry free Developer plan in the US region, and AssemblyAI not called because the microphone path is disabled.
6. **Verification before launch.** Each control above was checked in the live smoke test on 2026-12-29 (read by id fails, share token works, rotate and revoke work, delete removes data, retention job runs) before the URL was shared or submitted.

Current state: every control above is implemented and was exercised in the live smoke test of 2026-12-29. `src/lib/privacy.js` holds the share token and owner key generators (128-bit and 256-bit from `crypto.getRandomValues`, stored only as SHA-256 hashes), the constant-time comparison helpers, `canReadSharedReceipt`, `authorizeOwner`, `planOwnerDelete`, `planRetention`, and `scrubAuditEvent`; `tests/privacy.test.mjs` covers them. `convex/receipts.ts` gates `getWithSnapshot` and `getForHttp` behind the share token, adds the owner-key read `getForOwner`, and adds owner-authenticated `createShare`, `rotateShare`, `revokeShare`, `shareStatus`, and `deleteByOwner`; `convex/retention.ts` runs the daily cleanup cron; `convex/audit.ts` and the mutation call sites store only scrubbed audit events; the browser app shows the owner key loss notice before sealing, a one-time key panel with download, the share consent checkbox, and owner controls for share, rotate, revoke, and delete; `index.html` carries a no-referrer meta tag and a Content-Security-Policy that allows the Convex sync socket (`wss://*.convex.cloud`). The deployment, gate records, and smoke results are in [docs/privacy.md](docs/privacy.md) and [docs/verification.md](docs/verification.md). [FINAL_SUBMIT_RUNBOOK.md](FINAL_SUBMIT_RUNBOOK.md) lists the deployment and submission steps.

## Deploying

The step-by-step deployment and submission checklist is in `FINAL_SUBMIT_RUNBOOK.md`. In short: `npm install`, `npx convex dev --once` to create the development deployment and generate `convex/_generated`, set `FIRECRAWL_API_KEY` and `SENTRY_DSN` (and leave `BACKCHECK_ENABLE_MIC` unset so the microphone path stays disabled), create the production deployment, then `npx @convex-dev/static-hosting deploy` with `CONVEX_DEPLOYMENT=prod:<deployment>`, which runs `npm run build` with `VITE_CONVEX_URL`, deploys the backend, and uploads `dist/` to `https://<deployment>.convex.site`. This repository was deployed this way on 2026-12-29; the privacy gate and its smoke results are in `docs/privacy.md`.

## Matching method

Full definitions are in `docs/architecture.md`; known failure modes are in `docs/limitations.md`.

- **Assertion splitting**: a claim is split at sentence boundaries, then at `;`, `그리고`, `또한`, `게다가`, "and also", "also", and `또`. Surrounding quotes and fillers are removed and Korean or English hearsay frames are stripped. At most four assertion units are kept; extra text is merged into the fourth. Korean and English are supported; a Korean claim against an English page usually lands on `NO MATCHING LINE` because there is no translation step.
- **Candidate spans**: sentence units inside one paragraph, 1 to 3 consecutive sentences and at most 560 characters. A single sentence longer than 560 characters stays its own span up to 1,000 characters; a longer single sentence is skipped. A colon lead-in sentence's prohibition, obligation, negation, and permission cues are merged into the list items that follow it.
- **Scores**: `coverage` = matched unique claim content tokens / claim content tokens. `precision` = matched unique span content tokens / span content tokens (computed during matching, not stored in the receipt, and not used in the verdict thresholds). `lcsRatio` = longest common substring of compact strings / compact claim length. `dice` = Dice coefficient of character trigrams. `support` = 0.55 * coverage + 0.25 * lcsRatio + 0.20 * dice. The receipt stores `coverage` and `support` as integers in permille (0 to 1000). They are matching scores, not probabilities. The receipt page's "85% of the key terms" line is the same coverage figure rounded: 846/1000.
- **Decision rules and order**: `CONFLICT CUE` is checked first: at least one conflict kind, `coverage >= 0.45`, and either two matched claim tokens, a number in the claim, or an `antonym-conflict` with one matched token. `QUOTED` needs no conflict, all claim numbers present in the span, `coverage >= 0.72`, at least three matched claim tokens (or a claim of at most two content tokens with all matched), and `support >= 0.50`. Otherwise the result is `NO MATCHING LINE` with the highest-support span as the closest line. `NO SOURCE` is returned when no snapshot text is attached.
- **Ties and multiple candidates**: qualifying spans are ranked by `support` plus 0.03 for a `CONFLICT CUE` span, so a qualified conflict is preferred over a qualified quote; a shorter span wins an exact tie. Each assertion gets one span; when no span qualifies, the highest-support span is shown as a reference.
- **Known error modes**: a paraphrase sharing few terms with the source can be a false `NO MATCHING LINE`; rare phrasing, irony, or a cue in an unrelated clause can be misread; conflict verdicts need coverage of at least 0.45; numbers are compared as digit runs and number words are not converted; a limitation stated without a recognized cue word falls to `NO MATCHING LINE` rather than `CONFLICT CUE`. The full list is in `docs/limitations.md`.

## Project layout

```
index.html                 app shell (single page, client-side routes)
src/
  lib/
    text.js                normalization, Korean and English tokens, n-grams, LCS
    cues.js                cue lexicon and conflict rules
    segment.js             sentence segmentation with offsets, claim assertion units, lead-ins
    matcher.js             deterministic matcher and verdict rules
    diff.js                sentence diff, quote re-location, change summary
    sha256.js              pure JavaScript SHA-256 (browser and Node)
    canonical.js           deterministic JSON serialization
    receipt.js             receipt sealing, verification, chain verification, provenance fields, verification package
    privacy.js             share token and owner key generation, hashing, constant-time compare, owner delete and retention planners, audit scrubbing
    engine.js              pipeline orchestration: Heard -> Found source -> Reading -> Matching -> Receipt
  adapters/
    assemblyai.js          pre-recorded speech-to-text adapter (upload, submit, poll)
    firecrawl.js           page search and scrape-to-markdown adapter
    sentry.js              Sentry envelope error sender with URL redaction
  demo/
    app.js                 browser app: home, live run, receipt, verify
    backend.js             Convex client bridge (only active when a deployment URL is set)
    styles.css             minimal white interface and Before/After diff styles
convex/                    Convex backend: schema, functions, crons, HTTP routes, static hosting
vendor/
  convex-browser.js        bundled Convex browser client (Apache-2.0, convex npm package)
examples/                  eight fixtures and one source-change scenario, with structured provenance
tests/                     node:test suites
docs/                      architecture, adapters, two-minute demo script, limitations, privacy, verification
scripts/                   serve.mjs (static server with route fallback), check-examples.mjs, build.mjs
FINAL_SUBMIT_RUNBOOK.md    deployment and submission checklist (steps that need approval)
hackathon.md               build log and partner evidence
```

## Official sources in the demo library

These seven curated pages are the only sources labeled `curated_official` (author-registered official-source candidates in the curated library; `humanVerified` is `false`):

- European Commission AI Act Service Desk, Article 4: AI literacy: https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-4
- European Commission AI Act Service Desk, Article 5: Prohibited AI practices: https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-5
- Korean National Law Information Center, Act on the Promotion of AI and Data-Based Administration: https://www.law.go.kr/LSW/lsInfoP.do?lsId=013792
- Korean National Law Information Center, Framework Act on the Development of Artificial Intelligence and Establishment of Trust: https://www.law.go.kr/LSW/lsInfoR.do?chrClsCd=010202&efYd=20260721&lsiSeq=282791
- NIST, SI Risk Management Framework: https://www.nist.gov/itl/ai-risk-management-framework
- OECD, Recommendation of the Council on Artificial Intelligence: https://legalinstruments.oecd.org/en/instruments/OECD-LEGAL-0449/
- GOV.UK, UK drives global conversation on AI safety as AISI sets out best practice: https://www.gov.uk/government/news/uk-drives-global-conversation-on-ai-safety-as-aisi-sets-out-best-practice

Change scenario sources: Regulation (EU) 2026/1744 (Digital Omnibus on AI): https://eur-lex.europa.eu/eli/reg/2026/1744/oj/eng and the consolidated AI Act as at 27 July 2026: https://eur-lex.europa.eu/eli/reg/2024/1689/2026-07-27/eng

## Partner adapters

The local demo runs the whole pipeline in the browser. The partner adapters are real modules with mocked-fetch tests; the Convex action calls them once deployment keys are set.

- **AssemblyAI**: `src/adapters/assemblyai.js` uploads audio, creates a transcript, polls until complete, and returns text, language, and duration. Key: `ASSEMBLYAI_API_KEY`.
- **Firecrawl**: `src/adapters/firecrawl.js` scrapes a page to markdown and searches for candidate pages. Key: `FIRECRAWL_API_KEY`.
- **Sentry**: `src/adapters/sentry.js` posts one error envelope per pipeline failure with step tags, a URL-redacted message capped at 160 characters (percent-encoded URLs included, echoed claim text replaced through a local redact list), and numeric or boolean extras only; no claim text, quotes, audio, or URLs. Key: `SENTRY_DSN`.
- **Convex**: backend functions in `convex/` (schema, queries, mutations, action, crons, HTTP routes, file storage, search index) plus static hosting through `@convex-dev/static-hosting`. See `docs/adapters.md`.

## License

MIT. See `LICENSE`.

Junseong Park · Independent researcher · B.B.A., Korea University
