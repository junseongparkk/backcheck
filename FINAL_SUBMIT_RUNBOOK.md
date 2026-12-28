# Backcheck: deploy and submission runbook (Build Break)

This runbook lists the deployment and submission steps and the gates for each. Phases 0 to 5 were executed on 2026-12-29 with the user's explicit approval; the remaining step is Phase 6, filling the Build Break submission form.

## Execution status (2026-12-29)

- **Repository:** public at https://github.com/junseongparkk/backcheck, default branch `main`; initial commit `fbf7a35` (code, tests, docs, microphone-disabled safe mode), CI workflow commit `ef8f6ff` added through the GitHub web editor; CI run https://github.com/junseongparkk/backcheck/actions/runs/52347655005 succeeded.
- **Convex:** project `backcheck` in team `junseong-park`; development deployment `brave-cow-978`; production deployment `glad-grasshopper-814` (US East, free plan) with `FIRECRAWL_API_KEY` and `SENTRY_DSN` set and `BACKCHECK_ENABLE_MIC` / `ASSEMBLYAI_API_KEY` unset. Examples seeded (8 rows).
- **Static site:** https://glad-grasshopper-814.convex.site, deployed with `@convex-dev/static-hosting` and `CONVEX_DEPLOYMENT=prod:glad-grasshopper-814`.
- **Live smoke test:** passed on 2026-12-29 (details in `docs/verification.md` and the gate table in `docs/privacy.md`); the two defects it found (Content-Security-Policy missing `wss://*.convex.cloud`, and the missing owner read `receipts.getForOwner`) were fixed and redeployed.
- **Accounts created during execution:** Convex account via GitHub OAuth `@junseongparkk`; Firecrawl free account via the user's Google account, API key saved in the vault as `FIRECRAWL_API_KEY`; Sentry project `backcheck` under the existing `junseong-park` organization. No payment card was entered and no paid plan was started.
- **Submitted:** Phase 6 completed on 2026-12-29 at 03:01 KST (2026-12-28 13:01 EST) through https://buildbreak.sh/submit (signed in with GitHub `@junseongparkk`). Week 3 form (closes 2027-01-03 23:59 PT, 2027-01-04 16:59 KST): app name `Backcheck: find the source line that supports or flags a conflict`, the summary from Phase 6, Live URL https://glad-grasshopper-814.convex.site, repo https://github.com/junseongparkk/backcheck, stack Convex + Firecrawl + Sentry; optional fields left empty. Status: in review; the entry is visible in the Week 3 gallery with the Convex, Firecrawl, and Sentry chips.

## Preparation status (2026-12-28)

- **External review:** the documentation and privacy review scored 9.0/10, and its recommendations are reflected in `README.md` and `docs/privacy.md` (top status line, `curated_official` definition, `QUOTED` notice, owner key loss notice, share token rules, source/watch/orphan snapshot retention, partner retention gate, verification package snapshot notice, Sentry test scope, policy revision 1.2).
- **Local checks:** `npm test` passes 205 of 205 tests, `npm run check` passes all eight examples and the source-change scenario, and the hygiene scan finds no long dash, disallowed place name, or authoring marker. The local browser smoke check passes at 1280 px and 390 px.
- **Updated 2026-12-29:** the privacy gate's 13 rows are met for the live deployment (microphone path disabled, live smoke test passed, provider account settings recorded in `docs/privacy.md`).

## Gates (do not skip)

1. **Quality gate**: `npm test` passes (205 tests, 0 failures), `npm run check` passes (8 examples), and the hygiene test passes.
2. **Privacy gate**: the pre-launch gate in `docs/privacy.md` is met, or any public deployment is restricted to curated examples only (no custom claims stored). Met on 2026-12-29: all 13 rows of the gate table record the implemented control, the provider account setting, and the live smoke check.
3. **External review**: the user's outside review (90 or higher) and last feedback are recorded in the conversation before any account, push, deploy, or submission action.
4. **Explicit approval**: the user says to go ahead with accounts, repository creation, deployment, and submission. Until then, this runbook is a plan only.
5. **Time window (KST)**: Week 3 opens 2026-12-29 02:00 and closes 2027-01-04 16:59. Week 4 opens 2027-01-05 02:00 and closes 2027-01-11 16:59. Week 5 opens 2027-01-12 02:00 and closes 2027-01-16 10:00. Submit at least 3 hours before the weekly close.
6. **No secrets in git**: keys live only in Convex environment variables (or the user's vault). `.env*` stays ignored.

## Phase 0: local preflight (no outside action)

```bash
node -v                   # 20 or newer (verified locally on Node v22.24.0)
npm test                  # 205 tests, 0 failures
npm run check             # 8 examples + change scenario
npm run build             # dist/ built in local mode
node --check src/demo/app.js && node --check src/demo/backend.js
```

Expected hygiene result: no em dash in repository text, no authoring-tool or working-note markers in prose, no disallowed location names in prose or examples, README carries the single affiliation line `Junseong Park · Independent researcher · B.B.A., Korea University`, `hackathon.md` header labels in order and no email address. The local verification record and the claim-to-evidence map are in `docs/verification.md`.

## Phase 1: accounts and keys (needs approval)

Use the user's Google account or GitHub `@junseongparkk`. No payment card should be needed on any of these; stop if a card is requested.

- [ ] **Convex** (host): sign in at https://dashboard.convex.dev with GitHub `@junseongparkk` or the user's Google account. Free plan, no card. Create a project named `backcheck`.
- [ ] **Firecrawl** (free, 1,000 credits per month, no card): sign in at https://www.firecrawl.dev, copy the API key.
- [ ] **AssemblyAI** (not needed in the microphone-disabled safe mode): the deployment keeps `BACKCHECK_ENABLE_MIC` unset, so no audio is recorded or uploaded and AssemblyAI is never called. Sign in and copy the key only if the operator later enables the microphone path on a paid plan with a training opt-out and TTL.
- [ ] **Sentry** (already held): open the existing `junseong-park` organization, add a JavaScript project named `backcheck` (or reuse the existing project), and copy the DSN. The adapter posts envelopes directly, so no npm package is needed.
- [ ] **GitHub**: create a new public repository `junseongparkk/backcheck` (empty, no README, no template). It must stay empty until the first push in Phase 4 so the commit history starts after 2026-12-14 Pacific.
- [ ] **Build Break**: sign in at https://buildbreak.sh with GitHub or Google (Convex Auth). Do not submit yet.

Key handling: put each key straight into Convex env (Phase 2) or the vault; never paste keys into files, shell history, logs, or the repository.

## Phase 2: backend deploy (needs approval)

```bash
npm install                                   # installs convex and @convex-dev/static-hosting
npx convex login                              # first time only
npx convex dev --once                         # creates the deployment, generates convex/_generated
npx convex env set FIRECRAWL_API_KEY
npx convex env set SENTRY_DSN
# Do not set ASSEMBLYAI_API_KEY or BACKCHECK_ENABLE_MIC: the microphone path stays disabled.
npx convex env list                           # confirm the two names are present (values stay hidden)
npx convex run examples:seed '{}'             # idempotent: writes the 8 curated example rows
```

Checks:

- [ ] `convex/_generated/` now exists locally (generated by `convex dev --once`; commit it with the repo if the CLI created it).
- [ ] `npx convex run examples:list '{}'` returns 8 curated examples with source URLs.
- [ ] The Convex dashboard shows the tables from `convex/schema.ts`: runs, receipts, sources, snapshots, watches, examples.

For the production deployment (the one that `npx @convex-dev/static-hosting deploy` targets), set the same two variables on production as well:

```bash
npx convex env set FIRECRAWL_API_KEY --prod
npx convex env set SENTRY_DSN --prod
npx convex env list --prod
```

## Phase 3: build and static hosting (needs approval and an open privacy gate)

**Privacy gate check before this command:** the URL this command creates is public. Do not run it until the `docs/privacy.md` gate is met: the controls are implemented offline (receipts private by default with a hashed revocable share token, pre-share consent notice, owner-authenticated delete and owner key loss notice, retention cleanup for runs, unshared receipts, source and watch rows, and orphan and shared snapshots), and what remains is the live smoke test of each plus confirmed partner retention terms. The alternative is a deployment restricted to curated examples only (no custom claims stored); that restriction is not implemented in the current build either. Record which option was chosen in the log.

```bash
npx @convex-dev/static-hosting deploy
```

The command runs `npm run build` with `VITE_CONVEX_URL` set (the build script writes the URL into `<meta name="backcheck-convex-url">`), deploys the Convex backend, and uploads `dist/` to `https://<deployment>.convex.site`.

Checks on the live URL:

- [ ] `https://<deployment>.convex.site` returns 200 with the home screen (no login wall).
- [ ] `https://<deployment>.convex.site/api/health` returns `{"ok":true,"app":"backcheck"}`.
- [ ] `https://<deployment>.convex.site/verify` opens directly (SPA fallback works).
- [ ] Footer shows `Live backend: Convex (<deployment>)` and the private-by-default notice text.
- [ ] A curated example card still produces `QUOTED` with receipt `r_b5542111ac8c8ec7`.
- [ ] Privacy gate smoke test: `/r/<receiptId>` without a share token reveals nothing; a share link works only with the `#t=` token; the share consent checkbox gates link creation; rotate and revoke stop the old link; owner delete removes receipt, run rows, and unreferenced snapshot; `/api/receipt/<id>` without the `X-Backcheck-Share-Token` header returns the same 404 body; the retention job runs.

## Phase 4: live smoke and partner evidence (needs approval)

Run these in the live site, then capture evidence in the Convex, Firecrawl, AssemblyAI, and Sentry dashboards.

1. **Convex pipeline**: on the home page enter a custom claim, pick `Article 5: Prohibited AI practices`, press `Check this claim`. Expected: the run view shows `Checking your claim · live backend`, the five steps update from the `runs:get` subscription, and the page lands on `/r/<receiptId>` with `CONFLICT CUE` and the one-time owner key panel. Reload the receipt page: it loads from `receipts:getWithSnapshot` with the share token after sharing, or from this browser's local copy in the owning browser, and `Verify locally` passes. Evidence: the `runs`, `receipts`, and `auditEvents` tables in the Convex dashboard.
2. **Firecrawl**: repeat with a URL outside the curated library (for example a GOV.UK page). Expected: `Found source` takes longer (a scrape), the stored snapshot markdown is new, and the Firecrawl dashboard shows one scrape. If the 1,000 monthly credits are exhausted, the run fails with `FIRECRAWL_API_KEY` or credit errors and the UI falls back to the local engine for curated sources. Evidence: Firecrawl usage page and Convex action logs.
3. **Microphone safe mode**: confirm the deployed app has no recorder (the button is `Load sample claim` and loads a preloaded example claim) and that `runs.generateUploadUrl` and `runs.attachAudio` fail with `Microphone recording is disabled in this deployment.` while `BACKCHECK_ENABLE_MIC` is unset. Evidence: the two rejected calls in the Convex dashboard and the footer notice `Microphone recording is disabled in this deployment`.
4. **Sentry**: trigger one failure (for example a run with a URL that Firecrawl cannot reach). Expected: one error event with tags `app=backcheck`, `step=<step>`, `route=/run`, a URL-redacted message capped at 160 characters (no URL, no claim text), and only numeric or boolean extras. Evidence: Sentry issue list and the event payload.
5. **Source watch**: on a live receipt press `Watch this source`. Expected: `Watching`, and a `watches` row with the receipt hash. The daily cron (`sourceWatch.checkAll`, 04:00 UTC) re-scrapes watched pages; if the text changed it inserts a new snapshot and a chained receipt, and the old receipt shows the Before and After panel. To test immediately, run `npx convex run sourceWatch:reconcile` is not exposed on purpose; instead wait for the cron or call `checkAll` from the dashboard test runner on a source whose text changed.
6. **No audio path**: the deployment has no microphone recorder and rejects audio upload; AssemblyAI stays in the code behind `BACKCHECK_ENABLE_MIC` and is not called in this deployment.

## Phase 5: GitHub repository and push (needs approval)

```bash
git init
git config user.name "Junseong Park"
git config user.email "<the user's email>"
git add .
git status                     # confirm no .env, no node_modules, no dist, no secrets
git commit -m "Backcheck: claim checker with verifiable evidence receipts"
gh repo create junseongparkk/backcheck --public --source=. --remote=origin --push
```

Checks after push:

- [ ] Every commit is dated after 2026-12-14 Pacific (new repository, no imported history).
- [ ] Commit author is `Junseong Park` only; no co-author lines, no tool names, no internal markers in commit messages.
- [ ] `convex/`, `src/`, `examples/`, `tests/`, `docs/`, `hackathon.md`, `README.md`, `FINAL_SUBMIT_RUNBOOK.md`, `LICENSE`, `package.json`, `package-lock.json` are present.
- [ ] Repository is public and the default branch is `main`.
- [ ] `npm test` passes on a fresh clone (CI workflow `.github/workflows/ci.yml` runs it on push).
- [ ] Record the commit SHA and the first CI run link in the README `Verification record` and `docs/verification.md` (replace the sentence that says there is no commit identifier yet).

## Phase 6: hackathon.md and submission (needs approval)

1. Update the header fields in `hackathon.md` with the live values: `Live app` (the `*.convex.site` URL), `Repo` (`https://github.com/junseongparkk/backcheck`), `Convex deployment` (`https://<deployment>.convex.cloud`), and `Last updated` (UTC ISO 8601). Keep the label order, the partner order `convex, firecrawl, assemblyai, sentry`, and one evidence line per partner.
2. Add one log entry dated the commit day with the short commit SHA. Push the update.
3. Re-run `npm test` (the hygiene test checks `hackathon.md`).
4. On https://buildbreak.sh open the submission form for the open week and fill:
   - **Title** (65 characters; form limit is 80): `Backcheck: find the source line that supports or flags a conflict`
   - **Summary** (form limit is 280; the 234-character text below does not claim AssemblyAI, which is disabled in this deployment): `Say a claim out loud. Backcheck matches it against a curated source page, quotes the exact line with character offsets, flags cue conflicts, and seals a SHA-256 receipt that verifies offline. Built on Convex with Firecrawl and Sentry.`
   - **Demo URL**: the `https://<deployment>.convex.site` URL
   - **Repo URL**: `https://github.com/junseongparkk/backcheck`
   - **Stack**: convex, firecrawl, sentry
   - **Optional fields**: leave empty (xHandle, LinkedIn, teammate, video) unless the user asks to add a screenshot.
5. Submit, then open the gallery entry and confirm the title, summary, author `Junseong Park`, stack chips, and both links work.
6. Do not edit the submission after submitting unless the user asks (editing resets the review status).

## Phase 7: after submission

- Watch for partner contact mail about prizes (partners contact winners directly).
- Week 5 (opens 2027-01-12 02:00 KST, closes 2027-01-16 10:00 KST): the same app may be entered again; a weekly prize cannot be won twice for the same app, the Grand Prize stays open.
- If anything in the live deployment breaks, the local demo (`npm run demo`) and the public repository stay usable evidence.

## Costs and guardrails

- Convex Free: 1M function calls, 20 GB-h actions, 0.5 GB database per month. Expected demo usage is tiny. No payment card is on file; hitting a limit returns errors rather than charging.
- Firecrawl Free: 1,000 credits per month. Curated pages use frozen snapshots (zero credits). One scrape per non-curated URL; the daily source watch uses one scrape per watched URL.
- AssemblyAI: not called in this deployment (microphone path disabled; `BACKCHECK_ENABLE_MIC` unset). Free plan: 50 USD credit, no card, no model-training opt-out and no TTL.
- Sentry Developer: 5,000 errors per month, no card.

## Still unverified (honest list)

- The cash part of the prize pool, the Grand Prize item, and the payment method are not published in the Build Break FAQ or repository. Weekly boxes open at 02:00 KST on Tuesdays; check the Week 3 to 5 boxes before submitting.
- Tax rules and W-8/W-9 handling are not published. Any prize may need income reporting in Korea.
- Convex Free "no credit card" is confirmed by third-party tests, not by a direct Convex statement.
- The live deployment and its smoke test, the Firecrawl scrape, and one Sentry event (`BACKCHECK-1`) were exercised on 2026-12-29; AssemblyAI was not called because the microphone path is disabled. The daily source-watch cron had not run yet at that time (it first fires at 04:00 UTC).
- A receipt confirms integrity and well-formed chain links, not issuer identity (no signing keys), not who published the page, not that a URL outside the curated library is an official source, and not a trusted timestamp (`sealedAt` is the sealing machine's clock). A standalone receipt JSON runs five checks; the snapshot hash and quote offsets need the snapshot text (or a verification package); the chain link in a single receipt is a form check, and the ordered array on `/verify` compares prevHash with the previous receipt.
- The privacy gate's 13 rows were met on 2026-12-29; the live smoke results and provider account settings are recorded in `docs/privacy.md` and `docs/verification.md`.
