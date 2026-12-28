# Two-minute demo scenario

This walkthrough uses the local browser demo at `npm run demo` (http://127.0.0.1:4173). The Convex backend and deployment path are implemented in the repository but are not yet represented as a live public deployment. Every number and string below comes from the local build on 2026-12-28; hashes are rounded for reading, the full values are on screen.

## Before you press record

- Run `npm test` (205 tests, 0 failures) and `npm run check` (8 examples plus the change scenario, offsets match).
- Start `npm run demo` and open http://127.0.0.1:4173 in a 1280 wide window. Use a fresh window or clear site data so the change demo starts from chain #1.
- Local mode makes no network requests while you check claims or verify receipts: the page loads only its own files from the local server.
- Interaction count for the core 2:00 run: one example card click, two button clicks (`Verify locally`, `Simulate the Digital Omnibus update`), and one receipt link click (`Open the new receipt (chain #2)`). `Show this line in the page text` and a second `Verify locally` on receipt #2 are optional beats.
- In the local demo and the public deployment the green button under the headline is labelled `Load sample claim`; it loads a preloaded example and never records audio. Microphone recording and audio upload are disabled in this build (`BACKCHECK_ENABLE_MIC` unset).

## 0:00 - 0:15 | The starting point

Show the home screen: headline "Say a claim out loud. Find the source line that supports it, or flags a conflict.", the `Load sample claim` button with the always-visible note "Local demo: sample claim only", the claim box, the four verdict cards, and the footer line "No account. No advertising analytics or behavioral tracking."

Say: "This is the local browser demo. Voice recording is not part of it: the sample button just loads a preloaded claim. Backcheck matches the claim against the text of the selected source page, shows the quoted line and its character offsets, and seals it into a receipt you can check in your browser. It shows textual support and conflict cues; it does not decide what the law means."

## 0:15 - 0:40 | A preloaded claim, five steps

1. Click the first example card, "EU AI Act: AI literacy duty". This is a preloaded example claim, not a recording. Claim: "The EU AI Act requires providers and deployers of AI systems to ensure, to their best extent, a sufficient level of AI literacy of their staff."
2. The live run view shows five steps turning from grey to green:
   - `Heard`: the claim, with the "I heard" frame removed. In local mode this step is text normalization and assertion parsing; no speech recognition runs (the note under the steps says so).
   - `Found source`: European Commission, AI Act Service Desk · Article 4: AI literacy.
   - `Reading`: 3 sentences, 578 characters.
   - `Matching`: 1 assertion checked against 4 candidate spans; 1 of 1 lined up with a source line.
   - `Receipt`: r_b5542111ac8c8ec7 · SHA-256 b5542111ac8c...

## 0:40 - 1:05 | The receipt

The page lands on `/r/r_b5542111ac8c8ec7`:

- Verdict `QUOTED`, with "1 assertion checked against the source text" and the scope label "Snapshot-based result · live page and current law not verified".
- Why line: "85% of the key terms in this claim appear on the line below, and no cue word in the line contradicts it." Then: "Text match against the captured snapshot. The live page and current legal effect have not been verified."
- The exact quoted line in the yellow box, from Article 4 as published in the Official Journal on 12 July 2024, with "character offsets [135, 578)" and "key-term coverage 846/1000 · support 708/1000". Explain the offsets as characters 135 up to 578, end exclusive: the slice `snapshot.slice(135, 578)` equals the quote, and 578 is also the snapshot length.
- Scoring, short: "846/1000 is key-term coverage, not an 85% probability. The support score combines coverage and character-level similarity; neither score is a confidence estimate." The formulas are in the Q&A backup below; do not spend the two minutes on them.
- Optional click: open "Show this line in the page text" to show the same sentence marked inside the snapshot.
- Source card, now driven by structured provenance fields sealed inside the receipt:
  - Source type "Curated official-source candidate (frozen excerpt)"; Official status "Curated official-source candidate (curated_library_membership; not human-verified at seal time)"; Source domain `ai-act-service-desk.ec.europa.eu`.
  - Document date `2024-07-12` (when the text was published); Effective date "Not stated in the snapshot"; Revision "Regulation (EU) 2024/1689, Article 4 (Official Journal, 12 July 2024)"; Captured snapshot "2026-07-01 09:00 UTC" (a different date from the publication date); Snapshot SHA-256.
  - The `Currentness not verified` badge with "Live page not checked. This records what the snapshot said when it was captured."
  - Note under the grid: these provenance fields are covered by the receipt hash; curated_official is an author-registered official-source candidate in the curated library, not a live or independent confirmation, and humanVerified is false; the live page and current law are not checked.
- Receipt seal (dark block): sequence #1, schema backcheck.receipt, receipt id, all-zero previous hash, and the receipt hash. Under it: "Seven checks run on this page because the snapshot text is loaded here. A standalone receipt JSON runs five checks ... the snapshot hash and quote offsets need the snapshot text." Beside `Copy verification package`: "The verification package includes the receipt and the full snapshot text required to reproduce the snapshot hash and quote offsets. Review the snapshot before copying or sharing the package."

## 1:05 - 1:20 | Verify locally

Click `Verify locally`. Seven checks pass in the browser: receipt shape, sequence and chain link fields well formed (the label says "single-receipt check: previous receipt not compared"), known verdicts, SHA-256 of the canonical receipt equals the sealed hash, receipt id derived from the hash, snapshot hash, and quote offsets. "Every check passed in this browser. No server was contacted."

Say: "The receipt page has the snapshot text locally, so it runs all seven checks. A standalone receipt JSON runs the first five; the snapshot hash and the quote offsets need the matching snapshot text. `Copy verification package` bundles both, including the full snapshot text. The chain link in one receipt is a form check: comparing prevHash with the real previous receipt needs the ordered array on `/verify`. And this confirms receipt and snapshot integrity, not who published the page or when: there are no signing keys and no trusted timestamp."

## 1:20 - 1:45 | The page changes: Before / After

Click `Simulate the Digital Omnibus update` in the source change panel. The old receipt stays intact and a change panel opens above the claim:

- Headline "Source changed after this receipt" with the snapshot hash moving from e95dee77144b... to 639c34e548f0....
- Summary strip: `-2 lines removed`, `+9 lines added`, and the verdict shift `QUOTED → CONFLICT CUE source-negates`.
- Two columns side by side. **Before**, Official Journal, 12 July 2024: the old sentence in red, "Providers and deployers of AI systems shall take measures to ensure, to their best extent, a sufficient level of AI literacy...". **After**, consolidated as at 27 July 2026: the new paragraph 1 in green, "shall take measures to support the development of AI literacy..." plus "This obligation does not require providers or deployers to guarantee any specific level of AI literacy of any individual."
- The assertion card carries the red note "The quoted line is no longer on the current page text."
- The banner says the earlier receipt keeps its seal and records what the snapshot text said when it was sealed; it does not claim the old text is the current law.

## 1:45 - 2:00 | Chain #2 and the close

Click `Open the new receipt (chain #2)`. The new receipt `r_a1af1039a12256e3` shows `CONFLICT CUE` with `source-negates`, the note "This receipt replaces r_b5542111ac8c8ec7 after the source page changed", sequence #2, a previous hash equal to the first receipt's hash, and the new provenance: Document date `2026-07-27` and Revision naming Regulation (EU) 2026/1744.

Close: "Backcheck never hides the quote. It compares characters, flags cue words that flip the claim, and records each result in a receipt you can verify in the browser. Verify here means receipt and snapshot integrity and quote offsets, not the publisher's identity or a legal ruling."

The second receipt's `Verify locally` is not part of the 2:00 run; it is the first optional beat below if you have 15 extra seconds.

## Optional beats if time allows

- **Verify chain #2 locally** (about 15 seconds): on receipt #2 press `Verify locally`; seven checks pass against the new snapshot. Add this beat or extend the closing segment to 2:15 rather than rushing the last 10 seconds.
- **/verify by hand, receipt JSON vs package**: open `/verify`, paste a standalone receipt JSON, press `Verify receipt` -> five checks. Paste a verification package (same receipt plus `snapshotText`, as produced by `Copy verification package`) -> seven checks. Change one character in the claim and press again ("Tampered or invalid").
- **/verify with an ordered array**: paste the two receipts from the change scenario as a JSON array (receipt #1 then receipt #2) -> the chain check compares each `prevHash` with the previous receipt's actual hash and checks the sequence increment.
- **A reversed claim**: on the home page paste "The AI Act allows real-time remote biometric identification in publicly accessible spaces for law enforcement.", pick `Article 5: Prohibited AI practices`, and press `Check this claim`. Result: `CONFLICT CUE` with "The claim says it is allowed, while the source prohibits it." The prohibition comes from the Article 5(1) lead-in sentence "The following AI practices shall be prohibited:".
- **A missing line**: pick "Korea AI Framework Act: pre-launch approval?" for `NO MATCHING LINE`, with the closest line shown as a reference only.
- **Deployment configuration**: when the site is built with `VITE_CONVEX_URL`, the `Load sample claim` button still loads a preloaded example claim and the microphone path stays disabled (`BACKCHECK_ENABLE_MIC` unset, so no audio is recorded, uploaded, or sent to AssemblyAI); a custom claim creates a run in Convex with the owner key hash, the run view streams `runs:get` step updates and calls `pipeline:run`, the receipt page loads from `receipts:getWithSnapshot` with a share token, and the source card shows `Watch this source`. Firecrawl scrapes non-curated URLs and tags them `provenanceType: "user_provided"`, `officialStatus: unverified`. In that configuration receipts are private by default: they open only in the browser that created them or through a share link whose token is stored hashed on the server; share creation requires a consent checkbox, the owner can rotate or revoke the link and delete the receipt with the owner key, and a daily retention cron cleans expired runs and unshared receipts and snapshots. The live deployment runs at https://glad-grasshopper-814.convex.site; the live smoke test of 2026-12-29 and the provider account settings are recorded in `docs/privacy.md` and `docs/verification.md`.

## Q&A backup (not for the 2:00 run)

- **Coverage and support**: `coverage` = matched unique claim content tokens / claim content tokens. `precision` = matched unique span content tokens / span content tokens (not stored in the receipt, not used in the verdict). `lcsRatio` = longest common substring of compact strings / compact claim length. `dice` = Dice coefficient of character trigrams. `support` = 0.55 * coverage + 0.25 * lcsRatio + 0.20 * dice. The receipt stores coverage and support as integers from 0 to 1000. Neither is a probability or a confidence level.
- **Verdict thresholds**: `CONFLICT CUE` needs at least one conflict kind, coverage >= 0.45, and either two matched claim tokens, a number in the claim, or an `antonym-conflict` with one matched token. `QUOTED` needs no conflict, all claim numbers present in the span, coverage >= 0.72, at least three matched claim tokens (or a claim of at most two content tokens with all matched), and support >= 0.50. Otherwise `NO MATCHING LINE`; `NO SOURCE` when no snapshot is attached.
- **Structured provenance fields in the receipt source object**: `url`, `title`, `publisher`, `sourceDomain`, `provenanceType` (`curated_official` or `user_provided`), `documentDate`, `effectiveDate`, `revisionIdentifier`, `officialStatus` (`status`, `method`, `humanVerified`), `capturedAt`, `snapshotHash`. All of them are inside the canonical payload and covered by the receipt hash. `officialStatus` is assigned automatically from the curated-list membership, so `humanVerified` is `false`. `curated_official` names an author-registered official-source candidate in the curated library; it is not a live or independent confirmation of official status.
- **Seven checks vs five**: receipt shape; sequence and chain link fields (structural only); known verdicts; canonical receipt hash; receipt id; snapshot hash; quote offsets. The last two need the snapshot text; the first five need only the receipt JSON. A receipt with N assertions has 6 + N checks with its snapshot.
- **What verification does not show**: publisher identity, official status of a user-provided URL, trusted sealing time (`sealedAt` is the sealing machine's clock), or currentness. No signing keys exist; anyone can recompute a hash over a different payload. Anchor a receipt id out of band if issuance must be proven.
- **Data flow and monitoring wording**: "No account. No advertising analytics or behavioral tracking." In the deployed configuration, diagnostic error events may be sent to Sentry: error type, URL-redacted message capped at 160 characters (percent-encoded URLs included, echoed claim text replaced through a local redact list), step tags, and numeric or boolean extras only; claim text, quotes, audio, and URLs are never attached as fields. See the README data-flow table and `docs/privacy.md`.
- **Privacy before launch**: the privacy controls are implemented: private-by-default receipts behind a hashed share token, share consent, owner key read and owner deletion, the owner key loss notice, source/watch/orphan snapshot retention, Sentry minimisation, and scrubbed audit events. They were exercised on the live deployment on 2026-12-29, and the provider account settings are recorded in `docs/privacy.md`; all 13 gate rows are met.
