# Verification record and claim-to-evidence map

This file records what was run locally for this tree and where each claim in the README or the demo script finds its evidence. The repository is public at https://github.com/junseongparkk/backcheck, the first CI run is https://github.com/junseongparkk/backcheck/actions/runs/52347655005 (success), and the live deployment is https://glad-grasshopper-814.convex.site. The local run of 2026-12-28 is kept below together with the live deployment verification of 2026-12-29.

## Live deployment verification (2026-12-29, 02:37 to 02:52 KST)

- Deployment: Convex production deployment `glad-grasshopper-814` (US East, free plan), static site at https://glad-grasshopper-814.convex.site, examples seeded (8 rows). Environment variables on production: `FIRECRAWL_API_KEY`, `SENTRY_DSN`. `BACKCHECK_ENABLE_MIC` and `ASSEMBLYAI_API_KEY` are not set.
- HTTP: `/` 200, `/api/health` 200 `{"ok":true,"app":"backcheck"}`, `/verify` 200 and `/r/<id>` 200 through the SPA fallback, and the page meta carries `https://glad-grasshopper-814.convex.cloud`.
- Receipts: the curated example card produced `QUOTED` receipt `r_b5542111ac8c8ec7`; a custom claim against the Article 5 page ran through the live pipeline (`runs:create`, `runs:get`, `pipeline:run`) and produced a `CONFLICT CUE` receipt. The first pass found two defects, both fixed: the Content-Security-Policy blocked the Convex client sync socket (`wss://glad-grasshopper-814.convex.cloud`), now allowed in `connect-src`; and the owner browser had no way to load its own backend-sealed receipt, now `receipts.getForOwner` with `fetchReceiptForOwner` in the browser.
- Privacy smoke: `/api/receipt/r_0b1c7d93fae5208f` without a token returned 404 `{"error":"Receipt not found"}`, and `receipts.getWithSnapshot` with an empty or wrong token returned null; the share link created after the consent checkbox returned the receipt and the 5,546-character snapshot (HTTP 200) and opened in a fresh Playwright browser context with no owner controls while the plain URL showed not found; rotation made the old token 404 and the new token 200; revocation made the token 404; owner delete removed the receipt and its run row, kept the shared snapshot while another receipt referenced it, and the last delete removed the snapshot too (confirmed with `convex data`); `retention:cleanup` ran on production and returned zero deletions on fresh data.
- Safe mode: the served `/src/demo/app.js` contains no `getUserMedia` or `MediaRecorder`; `runs:generateUploadUrl` was rejected and the Convex log shows `Microphone recording is disabled in this deployment.`
- Partners: a pipeline run on the non-curated URL `https://www.gov.uk/government/organisations/ai-security-institute` stored a new Firecrawl markdown snapshot; a failing URL produced Sentry issue `BACKCHECK-1` (event id 3a0e3fbb) with tags `app=backcheck`, `environment=production`, `step=found`, `route=/run`, a redacted 160-character message, and no claim text.
- After the smoke test, the test receipts were deleted by their owner keys and the remaining test rows are the failed run row and one unshared receipt created through the HTTP API with a non-app key format (not readable without a token, removed by the 30-day retention cleanup).

## Environment

- Date and time: 2026-12-28 13:10 UTC (local workspace shell)
- Node.js v22.24.0, npm 10.9.9
- Headless browser: Google Chrome for Testing 161.0.8219.4 (chrome-headless-shell) driven by Playwright (Python)
- No network access was used by the tests, the example check, or the build. The browser smoke check loaded only `http://127.0.0.1` pages served locally (`scripts/serve.mjs` for the repository root, `python3 -m http.server` for the deployment-mode build); the request log recorded zero requests outside `http://127.0.0.1`.

## Commands and outputs

### `npm test`

```
# tests 205
# suites 0
# pass 205
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 683.813269
```

### `npm run check`

```
ok   eu-ai-act-literacy -> QUOTED (coverage 846, support 708)
ok   eu-ai-act-emotion -> QUOTED (coverage 909, support 671)
ok   eu-ai-act-biometrics -> CONFLICT CUE (coverage 833, support 669)
ok   korea-ai-admin-training -> CONFLICT CUE (coverage 1000, support 714)
ok   korea-ai-basic-approval -> NO MATCHING LINE (coverage 286, support 261)
ok   nist-voluntary -> CONFLICT CUE (coverage 625, support 484)
ok   oecd-digital-inclusion -> QUOTED (coverage 786, support 589)
ok   uk-aisi-best-practices -> CONFLICT CUE (coverage 667, support 595)
ok   change eu-ai-act-literacy -> quote-gone, reissued #2 is CONFLICT CUE (2 removed, 9 added)
All example checks passed
```

### `npm run build` and syntax checks

```
Built dist/ with 44 entries (local mode)
Built dist/ with 44 entries (Convex URL set)
node --check src/demo/app.js        -> ok
node --check src/demo/backend.js    -> ok
```

`dist/` was removed after the build checks.

### Deterministic ids after the structured provenance change

- `eu-ai-act-literacy` receipt: `r_b5542111ac8c8ec7` (hash starts `b5542111ac8c`)
- `eu-ai-act-literacy` change scenario, chain #2: `r_a1af1039a12256e3` (hash starts `a1af1039a122`)
- Snapshot hashes are unchanged by the receipt change: the old Article 4 text hashes to `e95dee77144b...` and the consolidated text to `639c34e548f0...`.

### Local browser smoke check (headless Chromium)

Served with `node scripts/serve.mjs` on `127.0.0.1` and driven with Playwright in headless Chromium at 1280 px and 390 px (script: `work/build-break-2027/qa/final_polish_check.py`):

- Home: 8 example cards, 4 verdict legend items, the button label `Load sample claim` (not a microphone prompt), the note "Local demo: sample claim only", footer "No account. No advertising analytics or behavioral tracking."; zero page errors; zero requests outside `http://127.0.0.1`; zero horizontal overflow at 1280 px and at 390 px.
- All eight example cards land on their expected verdict.
- `eu-ai-act-literacy` receipt `r_b5542111ac8c8ec7`: source card shows `Curated official-source candidate (frozen excerpt)`, `Curated official-source candidate (curated_library_membership; not human-verified at seal time)`, the note "curated_official is an author-registered official-source candidate in the curated library, not a live or independent confirmation, and humanVerified is false", source domain `ai-act-service-desk.ec.europa.eu`, document date `2024-07-12`, effective date `Not stated in the snapshot`, revision `Regulation (EU) 2024/1689, Article 4 (Official Journal, 12 July 2024)`, captured snapshot `2026-07-01 09:00 UTC`, and the `Currentness not verified` badge. Verdict row shows "Snapshot-based result · live page and current law not verified". The `QUOTED` card carries "Text match against the captured snapshot. The live page and current legal effect have not been verified." Beside the copy buttons, the package note reads "The verification package includes the receipt and the full snapshot text required to reproduce the snapshot hash and quote offsets. Review the snapshot before copying or sharing the package."
- `Verify locally`: `Verified locally`, 7 checks, 0 failures; the sequence check label includes "single-receipt check: previous receipt not compared".
- `Simulate the Digital Omnibus update`: before/after panel opens, verdict shift `QUOTED -> CONFLICT CUE source-negates`, snapshot hash moves `e95dee77144b` to `639c34e548f0`.
- Chain #2 `r_a1af1039a12256e3`: `CONFLICT CUE`, source card shows document date `2026-07-27` and revision naming Regulation (EU) 2026/1744; `Verify locally` passes.
- `/verify`: `Load a sample receipt` -> 7 checks; a verification package with the snapshot box empty -> 7 checks; the same receipt JSON alone with no snapshot text -> 5 checks.
- `/verify` ordered JSON array of chain #1 and chain #2 (built from the engine and fixtures, `work/build-break-2027/qa/chain_array_9_0.json`): `Chain verified locally`; changing receipt #2's `prevHash` gives `Chain is broken or invalid`.
- Sample-claim button (`Load sample claim`) loads the preloaded claim and lands on the `QUOTED` receipt.
- Deployment-mode placeholder build (`VITE_CONVEX_URL` set to a placeholder, served from `dist/`): the home button becomes a recording button (`aria-label` "Record a claim, up to 15 seconds"); the footer adds the Convex backend notice; the receipt page shows the private-by-default notice, the owner controls, the `Watch this source` button, the `Curated official-source candidate` labels, and the package note; zero overflow at 1280 px.
- Mobile 390 px: home and receipt have zero horizontal overflow.
- Privacy controls check (headless Chromium, `work/build-break-2027/qa/privacy_check.py`): local mode home, the `eu-ai-act-literacy` receipt (7 checks), and `/verify` with the sample receipt (7 checks) loaded with zero page errors and zero console errors or warnings under the new Content-Security-Policy and no-referrer meta tag. The deployment-mode placeholder build (`VITE_CONVEX_URL` placeholder) shows the owner key loss notice on the home page (`.owner-key-notice`), the private-by-default receipt notice, and the owner controls panel; the share consent panel shows the bearer-credential notice and keeps the create button disabled until the checkbox is ticked; the delete confirmation panel opens. An unknown receipt id and a shared link with an unreachable token both show the same `Receipt not found` page with no script error.
- An earlier run of the same page confirmed a custom reversed claim against Article 5 lands on `CONFLICT CUE`; the engine, fixtures, and match rules are unchanged in this update.

Screenshots from the latest run are outside the repository in the workspace (`work/build-break-2027/qa/polish90/`) and are not part of the submission tree.

### Hygiene

`tests/hygiene.test.mjs` is part of `npm test` and scans repository text files for the long dash character, authoring-tool or working-note markers in prose files, disallowed place names, secret-like strings, the required affiliation line, and the `hackathon.md` header layout. A direct repository search for the prohibited place names, the tool-name marker, the long dash character, and the secret patterns returns 0 matches outside the detector patterns inside `tests/hygiene.test.mjs` itself.

## Claim-to-evidence map

| Feedback item | Where it is addressed | Evidence |
|---|---|---|
| P0 4.1 Local microphone UI must not be mistaken for voice recording | Local button labelled `Load sample claim` with `aria-label="Load a sample claim"`; always-visible note "Local demo: sample claim only ... No audio is recorded or transcribed in the local demo"; `Heard` step note under the run steps; demo script 0:00, 0:15, Q&A; README "What it does" and the local/deployment table | `src/demo/app.js`, `src/demo/styles.css`, `docs/demo-script.md`, README; local browser smoke check above |
| P0 4.2 Public receipt and deletion policy as a release blocker | `docs/privacy.md` (data inventory, current access risk, required policy, pre-launch gate table); README "Privacy and data flow" and "Deployment data policy and pre-launch privacy gate"; runbook gate 2 and Phase 3 gate check; deployment-mode share notice on the receipt page and in the footer | `docs/privacy.md`, README, `FINAL_SUBMIT_RUNBOOK.md`, `src/demo/app.js` |
| P0 4.3 Seven checks vs receipt-only five and single-receipt chain link | README "Verification scope (read this first)"; "What each check confirms" table; sequence check label says "single-receipt check: previous receipt not compared"; receipt seal note; `/verify` lead; demo script 1:05 and Q&A | `src/lib/receipt.js`, `src/demo/app.js`, README, `docs/demo-script.md`; `tests/receipt.test.mjs` asserts 5 checks standalone and 7 with snapshot |
| P1 4.4 Structured provenance in the receipt | Sealed source object fields `sourceDomain`, `provenanceType`, `documentDate`, `effectiveDate`, `revisionIdentifier`, `officialStatus {status, method, humanVerified}` plus existing fields; fixture metadata for all eight examples and the change scenario; UI source card; README provenance tables; Convex pipeline/sourceWatch tagging | `src/lib/receipt.js`, `src/lib/engine.js`, `examples/*.json`, `src/demo/app.js`, `convex/pipeline.ts`, `convex/sourceWatch.ts`; `tests/receipt.test.mjs`, `tests/examples.test.mjs`, `tests/engine.test.mjs` |
| P1 4.5 Currentness warning in the product UI | `Currentness not verified` badge with "Live page not checked"; verdict scope label; `QUOTED` card note "Text match against the captured snapshot. The live page and current legal effect have not been verified."; source card note that curated_official is an author-registered official-source candidate and that live page and current law are not checked | `src/demo/app.js`, `src/demo/styles.css`, README, `docs/demo-script.md`; browser smoke check |
| P1 4.6 Portable verification package | `buildVerificationPackage` / `unpackVerificationPackage` in `src/lib/receipt.js`; `Copy verification package` button and a package note on the receipt page stating that the full snapshot text is included; `/verify` accepts a package; README "Portable verification package"; demo script optional beat | `src/lib/receipt.js`, `src/demo/app.js`, README; `tests/receipt.test.mjs`; browser smoke check (package -> 7 checks, receipt only -> 5) |
| P1 4.7 "No analytics tracking" vs error monitoring | Footer wording "No account. No advertising analytics or behavioral tracking."; Sentry adapter redacts URLs, caps messages at 160 characters, drops string extras; privacy table and adapters doc; README quote | `src/demo/app.js`, `src/adapters/sentry.js`, README, `docs/adapters.md`, `docs/privacy.md`; `tests/adapters.test.mjs` |
| P2 4.8 README first-screen summary | README top status line "Public deployment: blocked pending privacy controls." with the four bullets Works now / Not deployed / Receipt guarantees / Privacy gate, plus the "At a glance" table | README |
| P2 4.9 Reproducible verification evidence | README "Verification record" with commands, runtime, counts, browser check summary and evidence links; this file with outputs and the evidence map; CI workflow path; honest statement that the commit SHA and remote CI run do not exist yet, plus the list of fields to add after repository creation | README, this file, `.github/workflows/ci.yml` |
| P2 4.10 Demo scoring explanation trimmed | Demo script 0:40-1:05 keeps the one-line meaning of coverage and support; formulas and thresholds moved to the Q&A backup | `docs/demo-script.md`; README "Matching method" |
| Demo script items: Heard naming, 7 vs 5, prevHash emphasis, verify scope | Demo script 0:15, 1:05, 1:45, optional `/verify` array beat, Q&A | `docs/demo-script.md` |
| README items: quick verification example, provenance fields, privacy gate, CI result distinction | README "Checking a receipt you were sent", "Sources and provenance", "Deployment data policy and pre-launch privacy gate", "Verification record" | README, `docs/privacy.md`, this file |
| 9.0 A: `curated_official` means an author-registered official-source candidate; `humanVerified: false` stays visible | README top summary, Structured provenance paragraph, Sources and provenance bullet, "How the receipt page shows it", Official sources intro; UI source card labels `Curated official-source candidate (...)` and meta-note; `docs/limitations.md`, `docs/demo-script.md`, `docs/architecture.md`; `docs/adapters.md` | README, `src/demo/app.js`, `docs/limitations.md`, `docs/demo-script.md`, `docs/architecture.md`; browser smoke check |
| 9.0 B: `QUOTED` notice repeated beside the verdict | UI `QUOTED` card note "Text match against the captured snapshot. The live page and current legal effect have not been verified."; README "What it does not guarantee", Verdicts table, "How the receipt page shows it"; `docs/demo-script.md`, `docs/architecture.md` | `src/demo/app.js`, README, `docs/demo-script.md`, `docs/architecture.md`; browser smoke check |
| 9.0 C: top summary in four lines | README status block: Public deployment blocked pending privacy controls; Works now / Not deployed / Receipt guarantees / Privacy gate; detailed content kept and linked to `docs/verification.md`, `docs/privacy.md`, `docs/architecture.md`, `docs/limitations.md` | README top section and Evidence line |
| 9.0 D: commit SHA and remote CI results stay marked pending | README "Verification record" keeps the no-git-history statement, makes no CI or production verification claim, and lists the commit SHA, workflow run URL and result, build artifact or release identifier, and submission-to-commit mapping to add after repository creation; runbook Phase 5 checklist; this file's Known limits | README, `FINAL_SUBMIT_RUNBOOK.md`, this file |
| 9.0 privacy A: owner key loss and no recovery | `docs/privacy.md` item 3 sub-bullets (key storage, loss and no recovery, browser script risk), "Owner key loss and recovery notice" text, and gate rows; README gate item 3 and current state; runbook gate 2 | `docs/privacy.md`, README, `FINAL_SUBMIT_RUNBOOK.md` |
| 9.0 privacy B: share token generation, storage, lifetime, revocation, bearer warning | `docs/privacy.md` item 1 sub-bullets (token generation and storage, lifetime and revocation, bearer credential, same rule on both routes), "Share consent and bearer credential notice", and gate rows; README gate items 1 and 2; runbook gate 2 and Phase 3 | `docs/privacy.md`, README, `FINAL_SUBMIT_RUNBOOK.md` |
| 9.0 privacy C: source, watch, orphan snapshot, shared snapshot, and failed-run retention | `docs/privacy.md` item 4 bullets and gate row; README gate item 4 and current state; runbook gate 2 and Phase 3 | `docs/privacy.md`, README, `FINAL_SUBMIT_RUNBOOK.md` |
| 9.0 privacy D: partner retention confirmation as a launch condition | `docs/privacy.md` data inventory rows (AssemblyAI, Firecrawl, Sentry), item 4 last bullet, and gate row; README gate item 5, Sentry row, and current state; runbook gate 2, Phase 3 gate check, and unverified list | `docs/privacy.md`, README, `FINAL_SUBMIT_RUNBOOK.md` |
| 9.0 privacy E: verification package includes the full snapshot text | `docs/privacy.md` "Verification package and snapshot disclosure" and gate row; README "Portable verification package" paragraph and gate current state; UI package note beside the copy buttons (`src/demo/app.js`); `docs/architecture.md`, `docs/limitations.md`, `docs/demo-script.md` | `src/demo/app.js`, README, `docs/privacy.md`; browser smoke check |
| 9.0 privacy F: Sentry minimisation test scope stated precisely | `docs/privacy.md` "Sentry data minimisation: code path and test scope" (call site, event contents, covered assertions, open inputs); item 5 and gate row; README Sentry rows; `docs/adapters.md` Sentry line; `tests/adapters.test.mjs` (4 Sentry tests: DSN parsing, envelope payload with redaction and extra filtering, percent-encoded URL and claim redaction list and nested extras and long error name, ingest failure) | `src/adapters/sentry.js`, `convex/pipeline.ts`, `tests/adapters.test.mjs`, `docs/privacy.md`, README, `docs/adapters.md` |
| 9.0 policy document fields: revision, applies-from date, change history, contact | `docs/privacy.md` header (policy revision 1.2, applies from 2026-12-28, contact line) and "Change history" section | `docs/privacy.md` |
| 9.0 privacy gate implementation (revision 1.2) | `src/lib/privacy.js` (share token and owner key generation, SHA-256 hashing, constant-time compare, `canReadSharedReceipt`, `authorizeOwner`, `planOwnerDelete`, `planRetention`, `scrubAuditEvent`, notices); `convex/receipts.ts` (gated reads, share consent, rotate, revoke, owner delete with read-back confirmation, scrubbed audit events); `convex/http.ts` (`X-Backcheck-Share-Token` header, one 404 body); `convex/retention.ts` and the 03:20 UTC cron; `convex/audit.ts`; `convex/pipeline.ts` claim redact term and owner key hash; `src/demo/backend.js` and `src/demo/app.js` (owner key notice, one-time key panel, consent checkbox, owner controls); `index.html` (no-referrer meta and Content-Security-Policy); `docs/privacy.md` gate table | `tests/privacy.test.mjs` (14 tests), `tests/backend.test.mjs`, `tests/adapters.test.mjs`, `tests/hygiene.test.mjs`; live smoke test still pending deployment |

## Known limits of this record

- Repository history: initial commit `fbf7a356eb9aacdcfc83d748d407b2e1fed5249d`, CI workflow commit `ef8f6ff`, and live smoke fix commit `65bad57599b058456bfc9e744b9b37fd3edf8ee2` on `main`; CI run 52347655005 succeeded on 2026-12-28T17:28:09Z and run 52353029610 for commit `65bad57` succeeded (https://github.com/junseongparkk/backcheck/actions/runs/52353029610). The local run of 2026-12-28 (204 tests) preceded the owner read and CSP fixes; the 2026-12-29 run has 205 tests.
- Convex functions were compiled and deployed to the production deployment `glad-grasshopper-814` (development deployment `brave-cow-978`); they are covered by the static checks in `tests/backend.test.mjs`, the pure modules in `tests/privacy.test.mjs`, and the live smoke test of 2026-12-29.
- Firecrawl and Sentry were exercised live on 2026-12-29 (a GOV.UK scrape and Sentry issue `BACKCHECK-1`). AssemblyAI is not called in this deployment because the microphone path is disabled; its adapter is covered with mocked fetch only.
- The privacy gate controls (private-by-default receipts, hashed revocable share tokens, share consent, owner key read and owner deletion, retention cleanup for runs, unshared receipts and snapshots, source and watch rows, orphan and shared snapshots, scrubbed audit events) were exercised on the live deployment on 2026-12-29; all 13 gate rows are met for this deployment, as `docs/privacy.md` records.
- Sentry minimisation tests cover a mid-message URL with a query string, the 160-character cap, dropped string extras, numeric or boolean extras only, a percent-encoded URL, a claim and quote passed in a local redact list, nested object and array extras, and a long custom error name; a live Sentry event (`BACKCHECK-1`) was inspected on 2026-12-29 and carried tags, a redacted 160-character message, and no claim text (Sentry attached the sender IP address; IP storage was not disabled).
