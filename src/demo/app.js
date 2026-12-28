import { EXAMPLES, exampleById, changeFor, sourceCatalog } from '../../examples/index.js';
import { runBackcheck, reissueAfterChange, hostOf, STEPS } from '../lib/engine.js';
import { summarize } from '../lib/matcher.js';
import { verifyReceipt, verifyChain, buildVerificationPackage, unpackVerificationPackage } from '../lib/receipt.js';
import { assessChange, buildChangeSummary } from '../lib/diff.js';
import { CONFLICT_TEXT } from '../lib/cues.js';
import { generateOwnerKey, hashOwnerKey, OWNER_KEY_LOSS_NOTICE, SHARE_CONSENT_NOTICE } from '../lib/privacy.js';
import {
  backendConfigured, backendLabel, createBackendRun, subscribeRun, startPipeline,
  fetchReceiptWithSnapshot, fetchReceiptForOwner, watchSource, watchStatus, createShareLink, rotateShareLink,
  revokeShareLink, shareStatusForOwner, deleteReceiptByOwner
} from './backend.js';

const app = document.getElementById('app');
const STORE_KEY = 'backcheck.store';
const OWNER_KEYS_KEY = 'backcheck.ownerKeys';

const VERDICT_CLASS = {
  'QUOTED': 'QUOTED',
  'CONFLICT CUE': 'CONFLICT',
  'NO MATCHING LINE': 'NOMATCH',
  'NO SOURCE': 'NOSOURCE'
};

const VERDICT_BADGE = {
  'QUOTED': 'badge-quoted',
  'CONFLICT CUE': 'badge-conflict',
  'NO MATCHING LINE': 'badge-nomatch',
  'NO SOURCE': 'badge-nosource'
};

const VERDICT_LEGEND = [
  ['QUOTED', 'Textual support: the source line carries the claim\u2019s key terms and no cue word contradicts it.'],
  ['CONFLICT CUE', 'A rule-matched cue word flips or narrows the claim: all vs some, must vs voluntary, an exception, or a number. A textual flag, not a legal judgment.'],
  ['NO MATCHING LINE', 'No line on the page matches enough of the claim. The closest line is shown as a reference.'],
  ['NO SOURCE', 'No source page was attached. The receipt records that nothing was compared.']
];

const CURATED_URLS = new Set(sourceCatalog().map((s) => s.url));

const MIC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';
const CHECK_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5"/></svg>';

// Prebuilt receipts for the curated examples (deterministic sealedAt per example).
const fixtureRuns = new Map();
const fixtureEntries = new Map();
for (const example of EXAMPLES) {
  const run = runBackcheck({ claimText: example.claim, source: example.source, sealedAt: example.sealedAt });
  fixtureRuns.set(example.id, run);
  fixtureEntries.set(run.receipt.receiptId, {
    receipt: run.receipt,
    snapshotText: example.source.text,
    exampleId: example.id
  });
}

let pendingRun = null;
let runToken = 0;
let activeTimers = [];
let activeRunSubscription = null;
const remoteEntries = new Map();

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function pad2(n) { return String(n).padStart(2, '0'); }

function fmtTime(iso) {
  if (!iso) return 'not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ' UTC';
}

function shortHash(hash) {
  if (!hash) return 'none';
  return hash.slice(0, 12) + '...';
}

function safeUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '';
}

function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.receipts) return parsed;
  } catch (err) { /* storage unavailable or corrupted */ }
  return { receipts: {} };
}

function saveStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch (err) { /* private mode or quota */ }
}

function storeEntry(entry) {
  const store = loadStore();
  const id = entry.receipt.receiptId;
  const previous = store.receipts[id] || {};
  store.receipts[id] = { ...previous, ...entry };
  saveStore(store);
}

function markSuperseded(oldId, newId) {
  const store = loadStore();
  const previous = store.receipts[oldId] || {};
  store.receipts[oldId] = { ...previous, supersededBy: newId };
  saveStore(store);
}

function removeStoreEntry(id) {
  const store = loadStore();
  delete store.receipts[id];
  saveStore(store);
}

// Owner keys stay in this browser only; the server receives the SHA-256 hash.
function loadOwnerKeys() {
  try {
    const raw = localStorage.getItem(OWNER_KEYS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (err) { /* storage unavailable or corrupted */ }
  return {};
}

function saveOwnerKey(receiptId, ownerKey) {
  const keys = loadOwnerKeys();
  keys[receiptId] = ownerKey;
  try { localStorage.setItem(OWNER_KEYS_KEY, JSON.stringify(keys)); } catch (err) { /* private mode or quota */ }
}

function getOwnerKey(receiptId) {
  const keys = loadOwnerKeys();
  return typeof keys[receiptId] === 'string' ? keys[receiptId] : '';
}

function removeOwnerKey(receiptId) {
  const keys = loadOwnerKeys();
  delete keys[receiptId];
  try { localStorage.setItem(OWNER_KEYS_KEY, JSON.stringify(keys)); } catch (err) { /* ignore */ }
}

let pendingOwnerKey = null;
let pendingKeyReveal = null;
const shareTokens = new Map();

function shareTokenFromHash() {
  const match = String(location.hash || '').match(/[#&]t=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function beginBackendRun({ claimText, sourceUrl }) {
  const ownerKey = generateOwnerKey();
  const ownerKeyHash = hashOwnerKey(ownerKey);
  const created = await createBackendRun({ claimText, sourceUrl, ownerKeyHash });
  if (!created) return null;
  pendingOwnerKey = { runId: created.runId, ownerKey };
  return created;
}

function claimPendingOwnerKey(runId, receiptId) {
  if (!pendingOwnerKey || pendingOwnerKey.runId !== runId) return;
  saveOwnerKey(receiptId, pendingOwnerKey.ownerKey);
  pendingKeyReveal = { receiptId, ownerKey: pendingOwnerKey.ownerKey };
  pendingOwnerKey = null;
}

function getEntry(id) {
  const store = loadStore();
  const stored = store.receipts[id] || null;
  const home = fixtureEntries.get(id);
  if (home) return { ...home, supersededBy: stored && stored.supersededBy ? stored.supersededBy : null };
  if (stored && stored.receipt) return stored;
  if (remoteEntries.has(id)) {
    const remote = remoteEntries.get(id);
    const local = stored && stored.supersededBy ? { ...remote, supersededBy: stored.supersededBy } : remote;
    return local;
  }
  return null;
}

function findByHash(hash) {
  const store = loadStore();
  for (const [id, entry] of fixtureEntries) {
    if (entry.receipt.hash === hash) return { ...entry, supersededBy: (store.receipts[id] || {}).supersededBy || null };
  }
  for (const entry of Object.values(store.receipts)) {
    if (entry.receipt && entry.receipt.hash === hash) return entry;
  }
  for (const entry of remoteEntries.values()) {
    if (entry.receipt && entry.receipt.hash === hash) return entry;
  }
  return null;
}

function clearTimers() {
  activeTimers.forEach((timer) => clearTimeout(timer));
  activeTimers = [];
}

function topbar(active) {
  return '<header class="topbar">'
    + '<a class="brand" href="/" data-link><span class="brand-mark" aria-hidden="true">' + CHECK_ICON + '</span>Backcheck</a>'
    + '<nav class="topnav" aria-label="Main">'
    + '<a href="/" data-link' + (active === 'home' ? ' aria-current="page"' : '') + '>Check a claim</a>'
    + '<a href="/verify" data-link' + (active === 'verify' ? ' aria-current="page"' : '') + '>Verify a receipt</a>'
    + '</nav></header>';
}

function footer() {
  const backend = backendConfigured()
    ? ' Live backend: Convex (' + esc(backendLabel()) + '). Receipts are private by default: a receipt opens only in the browser that created it or with a share link token. Share links are bearer credentials the owner can revoke or rotate, and the owner key in this browser authorizes deletion. Microphone recording is disabled in this deployment, so no audio is recorded or sent to AssemblyAI. Firecrawl receives non-curated URLs, and Sentry receives diagnostic error events without claim text (URLs redacted).'
    : '';
  return '<footer class="footer">'
    + '<p class="oath">Backcheck compares the exact characters on the selected source page. It does not interpret the law or decide what a rule means. Read the quoted line yourself.</p>'
    + '<p class="fine">No account. No advertising analytics or behavioral tracking. Receipts verify in your browser. Demo sources are frozen excerpts of curated pages.' + backend + '</p>'
    + '</footer>';
}

/* ------------------------------------------------------------------ Home */

function exampleCard(example) {
  const domain = hostOf(example.source.url);
  return '<button type="button" class="example-card" data-example="' + esc(example.id) + '">'
    + '<span class="card-top"><span class="chip chip-' + esc(example.lang) + '">' + (example.lang === 'ko' ? 'Korean' : 'English') + '</span>'
    + '<span class="chip">' + esc(domain) + '</span></span>'
    + '<span class="example-topic">' + esc(example.topic) + '</span>'
    + '<span class="example-claim">&ldquo;' + esc(example.claim) + '&rdquo;</span>'
    + '<span class="example-source">' + esc(example.source.publisher) + '</span>'
    + '</button>';
}

function renderHome() {
  document.title = 'Backcheck: find the source line that supports or flags a conflict';
  const catalog = sourceCatalog();
  const options = catalog.map((s) => '<option value="' + esc(s.url) + '">' + esc(s.publisher) + ' · ' + esc(s.title) + '</option>').join('');
  const localMode = !backendConfigured();
  // The microphone and audio upload path is disabled in this build (local demo
  // and public deployment alike). The button loads a preloaded example claim.
  const micButton = '<button type="button" class="sample-btn" id="mic-btn" aria-label="Load a sample claim">' + MIC_ICON + '<span>Load sample claim</span></button>';
  const micCopy = localMode
    ? '<strong>Local demo: sample claim only</strong><span>Loads a preloaded example claim into the box. No audio is recorded or transcribed in the local demo. Microphone recording and transcription (AssemblyAI) are disabled in this public deployment as well.</span>'
    : '<strong>Sample claim only</strong><span>Loads a preloaded example claim into the box. Microphone recording and audio upload are disabled in this public deployment, so no audio is recorded or sent to AssemblyAI.</span>';
  app.innerHTML = topbar('home')
    + '<section class="hero">'
    + '<h1>Say a claim out loud.<br><span class="hl-line">Find the source line</span> that supports it, or flags a conflict.</h1>'
    + '<p class="lead">Backcheck matches what you heard to the text of a selected source page, highlights the quoted line with its character offsets, and seals it into a receipt anyone can verify in the browser. It shows textual support and conflict cues, not a legal conclusion.</p>'
    + '</section>'
    + '<section class="composer" aria-label="Check a claim">'
    + '<div class="mic-row">'
    + micButton
    + '<div class="mic-copy">' + micCopy
    + '<div class="listen-caption" id="listen-caption" aria-live="polite"></div></div>'
    + '</div>'
    + '<label class="field-label" for="claim-input">Or paste a claim</label>'
    + '<textarea id="claim-input" class="claim-input" placeholder="e.g. The EU AI Act requires a sufficient level of AI literacy."></textarea>'
    + '<div class="form-row">'
    + '<label class="sr-only" for="source-select">Source page</label>'
    + '<select id="source-select"><option value="">No source page (check without one)</option>' + options + '</select>'
    + '<button type="button" class="btn btn-primary" id="check-btn">Check this claim</button>'
    + '</div>'
    + (localMode ? '' : '<p class="meta-note owner-key-notice">' + esc(OWNER_KEY_LOSS_NOTICE) + '</p>')
    + '</section>'
    + '<section class="legend" aria-label="What the verdicts mean">'
    + VERDICT_LEGEND.map(([verdict, text]) => '<div class="legend-item"><span class="badge ' + VERDICT_BADGE[verdict] + '"><span class="dot"></span>' + esc(verdict) + '</span><p>' + esc(text) + '</p></div>').join('')
    + '</section>'
    + '<div class="section-head"><h2>Try an example</h2><span class="eyebrow">' + EXAMPLES.length + ' curated claims · ' + catalog.length + ' curated pages</span></div>'
    + '<div class="example-grid">' + EXAMPLES.map(exampleCard).join('') + '</div>'
    + footer();

  const input = document.getElementById('claim-input');
  const select = document.getElementById('source-select');
  const mic = document.getElementById('mic-btn');
  const caption = document.getElementById('listen-caption');

  document.getElementById('check-btn').addEventListener('click', () => {
    const claim = input.value.trim();
    if (!claim || !/[a-z0-9\uac00-\ud7a3]/i.test(claim)) { input.focus(); return; }
    const url = select.value;
    const source = url ? catalog.find((s) => s.url === url) || null : null;
    const example = EXAMPLES.find((e) => e.claim === claim && e.source.url === url) || null;
    startRun({ claimText: claim, source, example });
  });

  document.querySelectorAll('[data-example]').forEach((button) => {
    button.addEventListener('click', () => {
      const example = exampleById(button.dataset.example);
      input.value = example.claim;
      select.value = example.source.url;
      startRun({ claimText: example.claim, source: example.source, example });
    });
  });

  const playSample = () => {
    if (mic.dataset.busy === '1') return;
    mic.dataset.busy = '1';
    mic.classList.add('is-listening');
    const example = EXAMPLES.find((e) => e.claim === input.value.trim()) || exampleById('eu-ai-act-literacy');
    caption.textContent = 'Loading sample claim...';
    activeTimers.push(setTimeout(() => {
      caption.textContent = 'Heard: \u201c' + example.claim + '\u201d';
      input.value = example.claim;
      select.value = example.source.url;
      mic.classList.remove('is-listening');
      mic.dataset.busy = '0';
    }, 850));
    activeTimers.push(setTimeout(() => {
      startRun({ claimText: example.claim, source: example.source, example });
    }, 1400));
  };

  mic.addEventListener('click', () => {
    playSample();
  });
}

/* -------------------------------------------------------------- Live run */

function startRun({ claimText, source, example }) {
  clearTimers();
  if (activeRunSubscription) {
    try { activeRunSubscription(); } catch (err) { /* already closed */ }
    activeRunSubscription = null;
  }
  runToken++;
  const token = runToken;
  if (example && claimText.trim() === example.claim) {
    runLocal({ token, claimText, source, example, run: fixtureRuns.get(example.id) });
    return;
  }
  if (backendConfigured()) {
    runBackend({ token, claimText, source });
    return;
  }
  let run;
  try {
    run = runBackcheck({ claimText, source, sealedAt: new Date().toISOString() });
  } catch (err) {
    showHomeError(err);
    return;
  }
  runLocal({ token, claimText, source, example, run });
}

function showHomeError(err) {
  pendingRun = null;
  pendingOwnerKey = null;
  history.replaceState({}, '', '/');
  renderHome();
  const caption = document.getElementById('listen-caption');
  if (caption) caption.textContent = err && err.message ? err.message : 'Enter a claim to check.';
}

function runLocal({ token, claimText, source, example, run }) {
  if (token !== runToken) return;
  const id = run.receipt.receiptId;
  if (!fixtureEntries.has(id)) {
    storeEntry({
      receipt: run.receipt,
      snapshotText: source && source.text ? source.text : null,
      exampleId: example ? example.id : null,
      createdAt: run.receipt.sealedAt
    });
  }
  pendingRun = { run, source, example };
  history.pushState({}, '', '/run');
  window.scrollTo(0, 0);
  renderRun();
}

async function runBackend({ token, claimText, source }) {
  let created = null;
  try {
    created = await beginBackendRun({ claimText, sourceUrl: source ? source.url : '' });
  } catch (err) {
    created = null;
  }
  if (token !== runToken) return;
  if (!created) {
    pendingOwnerKey = null;
    // Backend unreachable: fall back to the deterministic local engine.
    try {
      const run = runBackcheck({ claimText, source, sealedAt: new Date().toISOString() });
      runLocal({ token, claimText, source, example: null, run });
    } catch (err) {
      showHomeError(err);
    }
    return;
  }
  pendingRun = { backend: created, claimText, source };
  history.pushState({}, '', '/run');
  window.scrollTo(0, 0);
  renderBackendRun(token, pendingRun);
}

function renderBackendRun(token, state) {
  const { client, runId } = state.backend;
  document.title = 'Checking a claim · Backcheck';
  app.innerHTML = topbar('home')
    + '<section class="run-shell" aria-live="polite">'
    + '<span class="eyebrow">Checking your claim · live backend</span>'
    + '<h1 class="run-claim">&ldquo;' + esc(state.claimText) + '&rdquo;</h1>'
    + '<ol class="steps" id="steps">'
    + STEPS.map((step, index) =>
      '<li class="step" data-step="' + index + '">'
      + '<span class="step-marker" aria-hidden="true">' + (index + 1) + '</span>'
      + '<div class="step-body"><span class="step-label">' + esc(step.label) + '</span>'
      + '<span class="step-detail"></span></div></li>').join('')
    + '</ol></section>'
    + footer();

  const stepEls = Array.from(document.querySelectorAll('#steps .step'));
  const order = STEPS.map((s) => s.id);
  const details = new Array(STEPS.length).fill('');
  let finished = false;
  const closeSubscription = () => {
    if (activeRunSubscription) {
      try { activeRunSubscription(); } catch (err) { /* closed */ }
      activeRunSubscription = null;
    }
  };
  const fallback = () => {
    if (finished || token !== runToken) return;
    finished = true;
    pendingOwnerKey = null;
    closeSubscription();
    try {
      const run = runBackcheck({ claimText: state.claimText, source: state.source, sealedAt: new Date().toISOString() });
      storeEntry({ receipt: run.receipt, snapshotText: state.source && state.source.text ? state.source.text : null, exampleId: null, createdAt: run.receipt.sealedAt });
      pendingRun = { run, source: state.source, example: null };
      renderRun();
    } catch (err) {
      showHomeError(err);
    }
  };
  activeRunSubscription = subscribeRun(client, runId, (row) => {
    if (token !== runToken || finished) return;
    if (row.claimText && row.claimText !== state.claimText) {
      state.claimText = row.claimText;
      const headline = document.querySelector('.run-claim');
      if (headline) headline.innerHTML = '&ldquo;' + esc(row.claimText) + '&rdquo;';
    }
    if (row.step === 'failed') {
      const active = stepEls.find((el) => el.classList.contains('is-active'));
      if (active) {
        active.classList.remove('is-active');
        active.classList.add('is-failed');
        active.querySelector('.step-marker').textContent = '!';
        active.querySelector('.step-detail').textContent = row.error || 'The backend run failed.';
      }
      activeTimers.push(setTimeout(fallback, 1400));
      return;
    }
    const current = row.step === 'receipt' ? order.length : order.indexOf(row.step);
    const detailIndex = row.step === 'receipt' ? order.length - 1 : current;
    if (detailIndex >= 0 && row.stepDetail) details[detailIndex] = row.stepDetail;
    stepEls.forEach((el, i) => {
      el.classList.remove('is-active', 'is-done');
      const marker = el.querySelector('.step-marker');
      el.querySelector('.step-detail').textContent = details[i] || '';
      if (i < current) {
        el.classList.add('is-done');
        marker.textContent = '\u2713';
      } else if (i === current && row.step !== 'receipt') {
        el.classList.add('is-active');
        marker.textContent = String(i + 1);
      }
    });
    if (row.step === 'receipt' && row.receiptId) {
      finished = true;
      closeSubscription();
      pendingRun = null;
      claimPendingOwnerKey(runId, row.receiptId);
      history.replaceState({}, '', '/r/' + encodeURIComponent(row.receiptId));
      renderReceiptRoute(row.receiptId);
      window.scrollTo(0, 0);
    }
  });
  startPipeline(client, runId).catch(() => { /* the run row records the failure */ });
}

function renderRun() {
  if (!pendingRun) {
    history.replaceState({}, '', '/');
    render();
    return;
  }
  const run = pendingRun.run;
  const myToken = runToken;
  document.title = 'Checking a claim · Backcheck';
  app.innerHTML = topbar('home')
    + '<section class="run-shell" aria-live="polite">'
    + '<span class="eyebrow">Checking your claim</span>'
    + '<h1 class="run-claim">&ldquo;' + esc(run.claim) + '&rdquo;</h1>'
    + '<ol class="steps" id="steps">'
    + run.steps.map((step, index) =>
      '<li class="step" data-step="' + index + '">'
      + '<span class="step-marker" aria-hidden="true">' + (index + 1) + '</span>'
      + '<div class="step-body"><span class="step-label">' + esc(step.label) + '</span>'
      + '<span class="step-detail"></span></div></li>').join('')
    + '</ol>'
    + '<p class="steps-note">Local demo: no speech recognition runs. The Heard step is text normalization and assertion parsing of the claim in the box.</p>'
    + '</section>'
    + footer();

  const stepEls = Array.from(document.querySelectorAll('#steps .step'));
  const reduced = (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    || new URLSearchParams(location.search).has('fast');
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, reduced ? 12 : ms));

  (async () => {
    for (let i = 0; i < run.steps.length; i++) {
      if (myToken !== runToken) return;
      const el = stepEls[i];
      const step = run.steps[i];
      el.classList.add('is-active');
      el.querySelector('.step-detail').textContent = step.detail;
      await delay(i === 0 ? 480 : 600);
      if (myToken !== runToken) return;
      el.classList.remove('is-active');
      if (step.status === 'skipped') {
        el.classList.add('is-skipped');
        el.querySelector('.step-marker').textContent = '\u2013';
      } else {
        el.classList.add('is-done');
        el.querySelector('.step-marker').textContent = '\u2713';
      }
      await delay(120);
    }
    await delay(380);
    if (myToken !== runToken) return;
    const id = pendingRun.run.receipt.receiptId;
    pendingRun = null;
    history.replaceState({}, '', '/r/' + encodeURIComponent(id));
    renderReceipt(id);
    window.scrollTo(0, 0);
  })();
}

/* ---------------------------------------------------------------- Receipt */

function contextDetails(assertion, snapshotText) {
  const beforeStart = Math.max(0, assertion.quoteStart - 700);
  const afterEnd = Math.min(snapshotText.length, assertion.quoteEnd + 700);
  const before = (beforeStart > 0 ? '... ' : '') + snapshotText.slice(beforeStart, assertion.quoteStart);
  const after = snapshotText.slice(assertion.quoteEnd, afterEnd) + (afterEnd < snapshotText.length ? ' ...' : '');
  return '<details class="context"><summary>Show this line in the page text</summary>'
    + '<pre class="snapshot">' + esc(before) + '<mark>' + esc(assertion.quote) + '</mark>' + esc(after) + '</pre></details>';
}

function assertionCard(assertion, index, total, snapshotText, changeCheck) {
  const verdict = assertion.verdict;
  const pct = Math.round((assertion.coverage || 0) / 10) + '%';
  let why = '';
  if (verdict === 'QUOTED') {
    why = esc(pct + ' of the key terms in this claim appear on the line below, and no cue word in the line contradicts it.')
      + ' <span class="cue-note">Text match against the captured snapshot. The live page and current legal effect have not been verified.</span>';
  } else if (verdict === 'CONFLICT CUE') {
    why = esc(CONFLICT_TEXT[assertion.conflict] || 'The source line uses different cue words from the claim.');
    if (assertion.conflicts && assertion.conflicts.length > 1) {
      why += ' <span class="conflict-chips">' + assertion.conflicts.map((kind) => '<span class="conflict-chip">' + esc(kind) + '</span>').join('') + '</span>';
    }
    why += ' <span class="cue-note">(Flagged by cue words, not a legal conclusion.)</span>';
  } else if (verdict === 'NO MATCHING LINE') {
    why = esc('No line on this page matches enough of this claim (best coverage ' + pct + '). The closest line is shown below as a reference, not as support.');
  } else if (verdict === 'NO SOURCE') {
    why = esc('No source page was attached to this check. Add a source page to compare the claim with its text.');
  }

  let quoteHtml = '';
  if (assertion.quote !== null && assertion.quote !== undefined) {
    const label = verdict === 'NO MATCHING LINE'
      ? 'Closest line on the page (not a match)'
      : (verdict === 'CONFLICT CUE' ? 'Line on the page that contradicts the claim' : 'Line on the page');
    const cls = verdict === 'NO MATCHING LINE' ? 'quote quote-closest' : 'quote quote-match';
    quoteHtml = '<p class="quote-label">' + label + '</p><blockquote class="' + cls + '">' + esc(assertion.quote) + '</blockquote>';
    if (snapshotText && Number.isInteger(assertion.quoteStart)) quoteHtml += contextDetails(assertion, snapshotText);
  }

  let changeNote = '';
  if (changeCheck && changeCheck.status === 'gone') {
    changeNote = '<p class="change-note">The quoted line is no longer on the current page text.</p>';
  } else if (changeCheck && changeCheck.status === 'shifted') {
    changeNote = '<p class="change-note">The quoted line moved to character offsets [' + changeCheck.newStart + ', ' + changeCheck.newEnd + ').</p>';
  }

  let meta = '';
  if (assertion.quote !== null && assertion.quote !== undefined) {
    meta = '<div class="assertion-meta"><span class="mono" title="UTF-16 character offsets into the snapshot: start inclusive, end exclusive">character offsets [' + assertion.quoteStart + ', ' + assertion.quoteEnd + ')</span>'
      + '<span>key-term coverage ' + assertion.coverage + '/1000 · support ' + assertion.support + '/1000</span></div>'
      + '<p class="score-note">Coverage is the share of the claim\u2019s key terms found on this line (' + assertion.coverage + '/1000 = ' + pct + '). Support is a combined score: 0.55 × coverage + 0.25 × longest common substring + 0.20 × character trigrams. Both run from 0 to 1000 and are not probabilities.</p>';
  }

  return '<article class="assertion v-' + VERDICT_CLASS[verdict] + '">'
    + '<div class="assertion-head"><span class="eyebrow">Assertion ' + (index + 1) + ' of ' + total + '</span>'
    + '<span class="badge ' + VERDICT_BADGE[verdict] + '"><span class="dot"></span>' + esc(verdict) + '</span></div>'
    + '<p class="assertion-text">' + esc(assertion.text) + '</p>'
    + '<p class="why">' + why + '</p>'
    + changeNote + quoteHtml + meta + '</article>';
}

function sourceCard(receipt, snapshotText) {
  const s = receipt.source;
  if (!s || (!s.url && !s.snapshotHash)) {
    return '<section class="card source-card"><div class="eyebrow">Source</div>'
      + '<h2>No source page attached</h2>'
      + '<p class="source-pub">A claim can be checked without a source page, but the receipt then records NO SOURCE for every assertion.</p></section>';
  }
  const href = safeUrl(s.url);
  const provType = s.provenanceType || (CURATED_URLS.has(s.url) ? 'curated_official' : 'user_provided');
  const isCurated = provType === 'curated_official';
  const sourceType = isCurated ? 'Curated official-source candidate (frozen excerpt)' : 'User-provided URL (fetched snapshot)';
  const off = s.officialStatus && typeof s.officialStatus === 'object'
    ? s.officialStatus
    : (isCurated
      ? { status: 'curated_official', method: 'curated_library_membership', humanVerified: false }
      : { status: 'unverified', method: 'none', humanVerified: false });
  const officialStatusText = (isCurated || off.status === 'curated_official')
    ? 'Curated official-source candidate (' + (off.method || 'curated_library_membership') + '; ' + (off.humanVerified ? 'human-verified' : 'not human-verified at seal time') + ')'
    : 'Not verified (' + (off.humanVerified ? 'human-verified' : 'no official-status check') + ')';
  const docDate = s.documentDate || 'Not stated in the snapshot';
  const effDate = s.effectiveDate || 'Not stated in the snapshot';
  const revision = s.revisionIdentifier || 'Not stated in the snapshot';
  const domain = s.sourceDomain || hostOf(href);
  const watchRow = backendConfigured() && href
    ? '<div class="source-watch-row"><button type="button" class="btn btn-ghost btn-small" id="watch-btn">Watch this source</button>'
      + '<span class="watch-status" id="watch-status">The daily cron re-checks this page and issues a chained receipt if it changes.</span></div>'
    : '';
  return '<section class="card source-card"><div class="eyebrow">Source</div>'
    + '<h2>' + esc(s.title || hostOf(href) || 'Source page') + '</h2>'
    + '<p class="source-pub">' + esc(s.publisher || hostOf(href)) + '</p>'
    + (href ? '<a class="source-url" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(href) + '</a>' : '')
    + '<p class="currentness"><span class="badge badge-nomatch"><span class="dot"></span>Currentness not verified</span>'
    + '<span>Live page not checked. This records what the snapshot said when it was captured.</span></p>'
    + '<dl class="meta-grid">'
    + '<div><dt>Source type</dt><dd>' + esc(sourceType) + '</dd></div>'
    + '<div><dt>Official status</dt><dd>' + esc(officialStatusText) + '</dd></div>'
    + '<div><dt>Source domain</dt><dd>' + esc(domain || 'none') + '</dd></div>'
    + '<div><dt>Document date</dt><dd>' + esc(docDate) + '</dd></div>'
    + '<div><dt>Effective date</dt><dd>' + esc(effDate) + '</dd></div>'
    + '<div><dt>Revision</dt><dd>' + esc(revision) + '</dd></div>'
    + '<div><dt>Captured snapshot</dt><dd>' + esc(fmtTime(s.capturedAt)) + '</dd></div>'
    + '<div><dt>Snapshot SHA-256</dt><dd class="mono">' + esc(s.snapshotHash || 'none') + '</dd></div>'
    + '</dl>'
    + '<p class="meta-note">Document date is the publication, consolidation, or amendment date this text states; effective date is when the rule takes effect when the snapshot states it; captured snapshot is when this demo excerpt was taken. These provenance fields are sealed inside the receipt source object and covered by the receipt hash. curated_official is an author-registered official-source candidate in the curated library, not a live or independent confirmation, and humanVerified is false. The live page and current law are not checked.</p>'
    + watchRow + '</section>';
}

function chainCard(receipt, snapshotText) {
  const rows = [
    ['Sequence', '#' + receipt.sequence, false],
    ['Schema', receipt.schema, true],
    ['Sealed at', fmtTime(receipt.sealedAt), false],
    ['Receipt id', receipt.receiptId, true]
  ];
  if (receipt.supersedes) rows.push(['Supersedes', receipt.supersedes, true]);
  rows.push(['Previous hash', receipt.prevHash, true]);
  rows.push(['Receipt hash', receipt.hash, true]);
  return '<section class="card chain-card" id="seal"><div class="eyebrow">Receipt seal</div>'
    + '<dl class="chain-grid">' + rows.map((row) => '<dt>' + row[0] + '</dt><dd class="' + (row[2] ? 'mono' : '') + '">' + esc(row[1]) + '</dd>').join('') + '</dl>'
    + '<div class="chain-actions">'
    + '<button type="button" class="btn btn-on-dark" id="verify-btn">Verify locally</button>'
    + '<button type="button" class="btn btn-on-dark" id="copy-link-btn">Copy link</button>'
    + '<button type="button" class="btn btn-on-dark" id="copy-json-btn">Copy receipt JSON</button>'
    + (snapshotText ? '<button type="button" class="btn btn-on-dark" id="copy-package-btn">Copy verification package</button>' : '')
    + '</div>'
    + (snapshotText ? '<p class="chain-note package-note">' + esc('The verification package includes the receipt and the full snapshot text required to reproduce the snapshot hash and quote offsets. Review the snapshot before copying or sharing the package.') + '</p>' : '')
    + '<p class="chain-note">Seven checks run on this page because the snapshot text is loaded here. A standalone receipt JSON runs five checks (shape, chain link form, verdicts, canonical hash, receipt id); the snapshot hash and quote offsets need the snapshot text. Copy verification package puts both in one file for /verify, and the single-receipt chain link check compares field form only.</p>'
    + (backendConfigured() ? '<div class="privacy-controls" id="privacy-controls"></div>' : '')
    + '<div class="verify-panel" id="verify-panel" hidden></div>'
    + '</section>';
}

function koreanDate(y, m, d) {
  return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

// Reads a document date from the snapshot text itself. Returns '' when the
// text states no date. Capture time and seal time are shown separately.
function documentDateLabel(text) {
  const source = String(text || '');
  const pub = source.match(/as published in the Official Journal on ([^.]+)\./);
  if (pub) return 'Official Journal, ' + pub[1].trim();
  const cons = source.match(/as consolidated on ([^.]+)\./);
  if (cons) return 'Consolidated as at ' + cons[1].trim();
  const ko = source.match(/\[시행\s*([^\]]+)\]\s*\[([^\]]+)\]/);
  if (ko) {
    const force = ko[1].match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\./);
    const amended = ko[2].match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\./);
    const act = ko[2].match(/제(\d+)호/);
    if (force) {
      return 'In force ' + koreanDate(force[1], force[2], force[3])
        + (amended ? '; amended ' + koreanDate(amended[1], amended[2], amended[3]) + (act ? ' (Act No. ' + act[1] + ')' : '') : '');
    }
  }
  const oecd = source.match(/Adopted on (\d{2})\/(\d{2})\/(\d{4})\.(?:\s*Amended on (\d{2})\/(\d{2})\/(\d{4})\.)?/);
  if (oecd) {
    return 'Adopted ' + oecd[3] + '-' + oecd[2] + '-' + oecd[1]
      + (oecd[4] ? '; amended ' + oecd[6] + '-' + oecd[5] + '-' + oecd[4] : '');
  }
  const uk = source.match(/Published (\d{1,2} [A-Za-z]+ \d{4})\./);
  if (uk) return 'Published ' + uk[1];
  const nist = source.match(/published[^\n]{0,200}?in early (\d{4})/i);
  if (nist) return 'Published early ' + nist[1] + ' (as stated in the text)';
  return '';
}

function snapshotDateLabel(text, fallbackIso) {
  const label = documentDateLabel(text);
  if (label) return label;
  if (fallbackIso) {
    const d = new Date(fallbackIso);
    if (!Number.isNaN(d.getTime())) return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  return '';
}

function keepDiffIndexes(ops) {
  const keep = new Set();
  ops.forEach((op, i) => {
    if (op.type !== 'same') {
      keep.add(i);
      if (i > 0 && ops[i - 1].type === 'same') keep.add(i - 1);
      if (i < ops.length - 1 && ops[i + 1].type === 'same') keep.add(i + 1);
    }
  });
  return keep;
}

function baColumn(ops, keep, side) {
  const lines = [];
  ops.forEach((op, i) => {
    if (!keep.has(i)) return;
    if (side === 'before' && op.type === 'added') return;
    if (side === 'after' && op.type === 'removed') return;
    const sign = op.type === 'removed' ? '\u2212' : (op.type === 'added' ? '+' : ' ');
    lines.push('<div class="ba-line diff-' + op.type + '"><span class="diff-sign">' + sign + '</span><span class="diff-text">' + esc(op.text) + '</span></div>');
  });
  if (!lines.length) {
    lines.push('<div class="ba-line empty"><span class="diff-sign"> </span><span class="diff-text">No lines shown on this side.</span></div>');
  }
  return lines.join('');
}

function changeBanner(info) {
  const change = info.change;
  const summary = info.summary;
  const next = info.nextReceipt;
  const ops = change.diff;
  const keep = keepDiffIndexes(ops);
  const beforeLabel = snapshotDateLabel(info.oldText, info.oldCapturedAt);
  const afterLabel = snapshotDateLabel(info.newText, next.sealedAt);
  const oldAssertion = info.oldReceipt && info.oldReceipt.assertions && info.oldReceipt.assertions[0] ? info.oldReceipt.assertions[0] : null;
  const nextAssertion = next.assertions && next.assertions[0] ? next.assertions[0] : null;
  let shift = '';
  if (oldAssertion && nextAssertion) {
    shift = '<span class="verdict-shift">'
      + '<span class="badge ' + VERDICT_BADGE[oldAssertion.verdict] + '"><span class="dot"></span>' + esc(oldAssertion.verdict) + '</span>'
      + '<span class="arrow" aria-hidden="true">&rarr;</span>'
      + '<span class="badge ' + VERDICT_BADGE[nextAssertion.verdict] + '"><span class="dot"></span>' + esc(nextAssertion.verdict) + '</span>'
      + (nextAssertion.conflict ? '<span class="shift-note">' + esc(nextAssertion.conflict) + '</span>' : '')
      + '</span>';
  }
  return '<section class="change-panel change-banner" role="status">'
    + '<div class="change-head"><span class="change-icon" aria-hidden="true">!</span>'
    + '<div><strong>' + esc(summary.headline) + '</strong>'
    + '<p>' + esc(summary.detail) + '. The page snapshot hash changed from <code>' + esc(shortHash(change.oldHash)) + '</code> to <code>' + esc(shortHash(change.newHash)) + '</code>. '
    + 'This receipt keeps its seal and records what the snapshot text said when it was sealed.</p></div></div>'
    + '<div class="change-summary"><span class="diffstat"><span class="stat-del">&minus;' + change.removedCount + ' lines removed</span><span class="stat-add">+' + change.addedCount + ' lines added</span></span>' + shift + '</div>'
    + '<div class="ba-grid" aria-label="Before and after the page changed">'
    + '<div class="ba-col ba-before"><div class="ba-head"><span>Before</span><span class="ba-date">' + esc(beforeLabel) + '</span></div><div class="ba-body">' + baColumn(ops, keep, 'before') + '</div></div>'
    + '<div class="ba-col ba-after"><div class="ba-head"><span>After</span><span class="ba-date">' + esc(afterLabel) + '</span></div><div class="ba-body">' + baColumn(ops, keep, 'after') + '</div></div>'
    + '</div>'
    + '<div class="change-foot"><span class="verdict-count">For this claim the new snapshot gives a different result.</span>'
    + '<a class="button-link" href="/r/' + encodeURIComponent(next.receiptId) + '" data-link>Open the new receipt (chain #' + next.sequence + ') &rarr;</a></div>'
    + '</section>';
}

function verifyResultHtml(result, okTitle, badTitle) {
  const ok = Boolean(result.ok);
  const checks = (result.checks || []).map((c) =>
    '<li><span class="' + (c.ok ? 'ok-mark' : 'bad-mark') + '">' + (c.ok ? '\u2713' : '\u2717') + '</span>'
    + '<span>' + esc(c.label) + '</span>'
    + (c.detail ? '<span class="check-detail">' + esc(c.detail) + '</span>' : '') + '</li>').join('');
  return '<div class="verify-result ' + (ok ? 'ok' : 'bad') + '"><span class="big-mark" aria-hidden="true">' + (ok ? '\u2713' : '\u2717') + '</span>'
    + '<div><strong>' + esc(ok ? okTitle : badTitle) + '</strong>'
    + '<p>' + esc(ok ? 'Every check passed in this browser. No server was contacted. These checks confirm data integrity and quote offsets; they do not authenticate the publisher or provide a trusted timestamp.' : 'At least one check failed. The receipt has been changed or is not a Backcheck receipt.') + '</p></div></div>'
    + '<ul class="check-list">' + checks + '</ul>';
}

function renderReceipt(id) {
  const entry = getEntry(id);
  if (!entry) { renderMissing(id); return; }
  const receipt = entry.receipt;
  const snapshotText = entry.snapshotText || '';
  const entryShareToken = entry.shareToken || shareTokenFromHash();
  const isSharedEntry = Boolean(entry.sharedLink);
  if (entryShareToken) shareTokens.set(receipt.receiptId, entryShareToken);
  const ownerKey = backendConfigured() && !isSharedEntry ? getOwnerKey(receipt.receiptId) : '';
  document.title = 'Receipt ' + receipt.receiptId + ' · Backcheck';
  const privacyNotice = !backendConfigured() ? ''
    : (isSharedEntry
      ? '<p class="share-notice">Shared link: anyone with this link can read the claim, receipt, and the full snapshot text. The link is a bearer credential; revoking or deleting the shared receipt ends access.</p>'
      : '<p class="share-notice">Private by default: this receipt is readable only in the browser that created it. Creating a share link is a separate step with a consent notice.</p>');
  const keyReveal = backendConfigured() && pendingKeyReveal && pendingKeyReveal.receiptId === receipt.receiptId
    ? '<div class="card owner-key-reveal" id="owner-key-reveal">'
      + '<div class="eyebrow">Deletion key shown once at creation</div>'
      + '<p class="meta-note">' + esc(OWNER_KEY_LOSS_NOTICE) + '</p>'
      + '<p class="mono owner-key-value">' + esc(pendingKeyReveal.ownerKey) + '</p>'
      + '<div class="chain-actions"><button type="button" class="btn btn-ghost btn-small" id="download-key-btn">Download key</button>'
      + '<button type="button" class="btn btn-ghost btn-small" id="dismiss-key-btn">I saved the key</button></div></div>'
    : '';

  let changeInfo = null;
  if (entry.supersededBy) {
    const nextEntry = getEntry(entry.supersededBy);
    if (nextEntry && nextEntry.snapshotText && snapshotText) {
      const change = assessChange({ receipt, oldText: snapshotText, newText: nextEntry.snapshotText });
      changeInfo = {
        change,
        summary: buildChangeSummary(change),
        nextReceipt: nextEntry.receipt,
        oldReceipt: receipt,
        oldText: snapshotText,
        newText: nextEntry.snapshotText,
        oldCapturedAt: receipt.source ? receipt.source.capturedAt : null
      };
    }
  }
  const previousEntry = receipt.supersedes ? findByHash(receipt.supersedes) : null;
  const changeByIndex = changeInfo ? new Map(changeInfo.change.quoteChecks.map((q) => [q.index, q])) : null;
  const overall = summarize(receipt.assertions);
  const changeScenario = entry.exampleId ? changeFor(entry.exampleId) : null;
  const showDemoChange = Boolean(changeScenario) && !entry.supersededBy && !receipt.supersedes;

  app.innerHTML = topbar('home')
    + '<section class="receipt-top">'
    + '<div class="receipt-meta-row"><span class="eyebrow">Evidence receipt</span><span class="chain-chip">Chain #' + receipt.sequence + ' · sealed ' + esc(fmtTime(receipt.sealedAt)) + '</span></div>'
    + '<div style="margin-top:6px"><span class="receipt-id">' + esc(receipt.receiptId) + '</span></div>'
    + privacyNotice
    + keyReveal
    + (changeInfo ? changeBanner(changeInfo) : '')
    + (previousEntry ? '<p class="prev-strip">This receipt replaces <a href="/r/' + encodeURIComponent(previousEntry.receipt.receiptId) + '" data-link>' + esc(previousEntry.receipt.receiptId) + '</a> after the source page changed.</p>' : '')
    + '<h1 class="claim-headline">' + esc(receipt.claim) + '</h1>'
    + '<div class="verdict-row"><span class="badge ' + VERDICT_BADGE[overall] + '"><span class="dot"></span>' + esc(overall) + '</span>'
    + '<span class="verdict-count">' + receipt.assertions.length + ' assertion' + (receipt.assertions.length === 1 ? '' : 's') + ' checked against the source text</span>'
    + '<span class="verdict-scope">Snapshot-based result · live page and current law not verified</span></div>'
    + receipt.assertions.map((a, i) => assertionCard(a, i, receipt.assertions.length, snapshotText, changeByIndex ? changeByIndex.get(i) : null)).join('')
    + '</section>'
    + sourceCard(receipt, snapshotText)
    + chainCard(receipt, snapshotText)
    + (showDemoChange ? '<section class="demo-panel"><div><strong>Source change demo</strong>'
      + '<p>' + esc(changeScenario.description || 'Simulate the source page being updated. The old receipt keeps its seal, shows a red change banner with a sentence diff, and a new receipt is chained to it.') + '</p></div>'
      + '<button type="button" class="btn btn-ghost btn-small" id="simulate-btn">' + esc(changeScenario.buttonLabel || 'Simulate a source update') + '</button></section>' : '')
    + footer();

  document.getElementById('verify-btn').addEventListener('click', () => {
    const result = verifyReceipt(receipt, snapshotText ? { snapshotText } : {});
    const panel = document.getElementById('verify-panel');
    panel.hidden = false;
    panel.innerHTML = verifyResultHtml(result, 'Verified locally', 'Tampered or invalid');
  });

  const copyLinkBtn = document.getElementById('copy-link-btn');
  copyLinkBtn.addEventListener('click', async () => {
    if (backendConfigured()) {
      const token = shareTokens.get(receipt.receiptId) || entryShareToken;
      if (!token) {
        copyLinkBtn.textContent = 'Create a share link first';
        activeTimers.push(setTimeout(() => { if (copyLinkBtn.isConnected) copyLinkBtn.textContent = 'Copy link'; }, 1900));
        return;
      }
      const url = location.origin + '/r/' + encodeURIComponent(receipt.receiptId) + '#t=' + token;
      const ok = await copyText(url);
      copyLinkBtn.textContent = ok ? 'Share link copied' : 'Copy failed';
      activeTimers.push(setTimeout(() => { if (copyLinkBtn.isConnected) copyLinkBtn.textContent = 'Copy link'; }, 1500));
      return;
    }
    const url = location.origin + '/r/' + encodeURIComponent(receipt.receiptId);
    const ok = await copyText(url);
    copyLinkBtn.textContent = ok ? 'Link copied' : 'Copy failed';
    activeTimers.push(setTimeout(() => { if (copyLinkBtn.isConnected) copyLinkBtn.textContent = 'Copy link'; }, 1500));
  });

  const copyJsonBtn = document.getElementById('copy-json-btn');
  copyJsonBtn.addEventListener('click', async () => {
    const ok = await copyText(JSON.stringify(receipt, null, 2));
    copyJsonBtn.textContent = ok ? 'JSON copied' : 'Copy failed';
    activeTimers.push(setTimeout(() => { if (copyJsonBtn.isConnected) copyJsonBtn.textContent = 'Copy receipt JSON'; }, 1500));
  });

  const copyPackageBtn = document.getElementById('copy-package-btn');
  if (copyPackageBtn) {
    copyPackageBtn.addEventListener('click', async () => {
      const ok = await copyText(JSON.stringify(buildVerificationPackage(receipt, snapshotText), null, 2));
      copyPackageBtn.textContent = ok ? 'Package copied' : 'Copy failed';
      activeTimers.push(setTimeout(() => { if (copyPackageBtn.isConnected) copyPackageBtn.textContent = 'Copy verification package'; }, 1500));
    });
  }

  const simulateBtn = document.getElementById('simulate-btn');
  if (simulateBtn) {
    simulateBtn.addEventListener('click', () => {
      const example = exampleById(entry.exampleId);
      const change = changeFor(entry.exampleId);
      const next = reissueAfterChange({
        previousReceipt: receipt,
        oldText: snapshotText,
        newText: change.text,
        source: {
          url: example.source.url, title: example.source.title, publisher: example.source.publisher,
          sourceDomain: change.sourceDomain ?? example.source.sourceDomain,
          provenanceType: change.provenanceType ?? example.source.provenanceType,
          documentDate: change.documentDate, effectiveDate: change.effectiveDate,
          revisionIdentifier: change.revisionIdentifier,
          capturedAt: change.capturedAt
        },
        sealedAt: change.sealedAt
      });
      storeEntry({ receipt: next.receipt, snapshotText: change.text, exampleId: entry.exampleId, createdAt: change.sealedAt });
      markSuperseded(receipt.receiptId, next.receipt.receiptId);
      renderReceipt(receipt.receiptId);
    });
  }

  const watchBtn = document.getElementById('watch-btn');
  if (watchBtn && receipt.source && receipt.source.url) {
    watchBtn.addEventListener('click', async () => {
      const statusEl = document.getElementById('watch-status');
      try {
        await watchSource({
          sourceUrl: receipt.source.url,
          receiptHash: receipt.hash,
          title: receipt.source.title || '',
          publisher: receipt.source.publisher || ''
        });
        watchBtn.textContent = 'Watching';
        watchBtn.disabled = true;
        if (statusEl) statusEl.textContent = 'This page will be re-checked daily. A changed page issues a chained receipt.';
      } catch (err) {
        if (statusEl) statusEl.textContent = 'Could not watch this source right now.';
      }
    });
    watchStatus(receipt.source.url).then((st) => {
      if (st && st.watching && watchBtn.isConnected) {
        watchBtn.textContent = 'Watching';
        watchBtn.disabled = true;
      }
    });
  }

  const downloadKeyBtn = document.getElementById('download-key-btn');
  if (downloadKeyBtn && pendingKeyReveal) {
    downloadKeyBtn.addEventListener('click', () => {
      downloadTextFile('backcheck-owner-key-' + receipt.receiptId + '.txt', pendingKeyReveal.ownerKey + '\n\n' + OWNER_KEY_LOSS_NOTICE + '\n');
    });
  }
  const dismissKeyBtn = document.getElementById('dismiss-key-btn');
  if (dismissKeyBtn) {
    dismissKeyBtn.addEventListener('click', () => {
      pendingKeyReveal = null;
      renderReceipt(receipt.receiptId);
    });
  }
  if (backendConfigured() && ownerKey) {
    setupOwnerControls(receipt, ownerKey, entryShareToken);
  }
}

function downloadTextFile(filename, text) {
  try {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) { /* download unavailable */ }
}

async function setupOwnerControls(receipt, ownerKey, entryShareToken) {
  const panel = document.getElementById('privacy-controls');
  if (!panel) return;
  let status = null;
  try {
    status = await shareStatusForOwner({ receiptId: receipt.receiptId, ownerKey });
  } catch (err) {
    status = null;
  }
  if (!document.body.contains(panel)) return;
  renderOwnerControls(panel, receipt, ownerKey, status, entryShareToken);
}

function renderOwnerControls(panel, receipt, ownerKey, status, entryShareToken) {
  const token = shareTokens.get(receipt.receiptId) || entryShareToken || '';
  const shared = Boolean(status && status.shared);
  const link = token ? location.origin + '/r/' + encodeURIComponent(receipt.receiptId) + '#t=' + token : '';
  let html = '<div class="owner-panel"><div class="eyebrow">Owner controls</div>'
    + '<p class="meta-note">Only the owner key stored in this browser can share, rotate, revoke, or delete this receipt.</p>';
  if (shared) {
    html += '<p class="watch-status">Share link active. Anyone with the link can read the claim, receipt, and full snapshot text.</p>';
    if (link) html += '<p class="mono share-link-value" id="share-link-value">' + esc(link) + '</p>';
    html += '<div class="chain-actions">'
      + (link ? '<button type="button" class="btn btn-ghost btn-small" id="copy-share-link-btn">Copy share link</button>' : '')
      + '<button type="button" class="btn btn-ghost btn-small" id="rotate-share-btn">Rotate link</button>'
      + '<button type="button" class="btn btn-ghost btn-small" id="revoke-share-btn">Revoke share link</button>'
      + '</div>';
  } else {
    html += '<div class="chain-actions"><button type="button" class="btn btn-ghost btn-small" id="share-start-btn">Create share link</button></div>'
      + '<div id="share-consent" hidden>'
      + '<p class="meta-note">' + esc(SHARE_CONSENT_NOTICE) + '</p>'
      + '<label class="consent-row"><input type="checkbox" id="share-consent-check"> I understand who can read the content if I share this link.</label>'
      + '<div class="chain-actions"><button type="button" class="btn btn-primary btn-small" id="share-consent-btn" disabled>Create share link</button></div>'
      + '</div>';
  }
  html += '<div class="chain-actions"><button type="button" class="btn btn-ghost btn-small" id="delete-start-btn">Delete receipt</button></div>'
    + '<div id="delete-confirm" hidden>'
    + '<p class="meta-note">Delete this receipt, its run rows, and its snapshot when no other receipt references it. This cannot be undone.</p>'
    + '<div class="chain-actions"><button type="button" class="btn btn-primary btn-small" id="delete-confirm-btn">Confirm delete</button></div>'
    + '</div>'
    + '<p class="listen-caption" id="privacy-status" aria-live="polite"></p>'
    + '</div>';
  panel.innerHTML = html;

  const setStatus = (text) => {
    const el = document.getElementById('privacy-status');
    if (el) el.textContent = text;
  };

  const copyShareBtn = document.getElementById('copy-share-link-btn');
  if (copyShareBtn && link) {
    copyShareBtn.addEventListener('click', async () => {
      const ok = await copyText(link);
      setStatus(ok ? 'Share link copied.' : 'Copy failed.');
    });
  }

  const shareStart = document.getElementById('share-start-btn');
  if (shareStart) {
    shareStart.addEventListener('click', () => {
      const box = document.getElementById('share-consent');
      if (box) box.hidden = false;
    });
  }
  const consentCheck = document.getElementById('share-consent-check');
  const consentBtn = document.getElementById('share-consent-btn');
  if (consentCheck && consentBtn) {
    consentCheck.addEventListener('change', () => { consentBtn.disabled = !consentCheck.checked; });
  }
  if (consentBtn) {
    consentBtn.addEventListener('click', async () => {
      if (!consentCheck || !consentCheck.checked) return;
      consentBtn.disabled = true;
      try {
        const result = await createShareLink({ receiptId: receipt.receiptId, ownerKey, consent: true });
        if (result && result.token) {
          shareTokens.set(receipt.receiptId, result.token);
          renderOwnerControls(panel, receipt, ownerKey, { shared: true }, result.token);
          const next = document.getElementById('privacy-status');
          if (next) next.textContent = 'Share link created. Copy it from here; it is not shown again.';
        }
      } catch (err) {
        setStatus('Could not create a share link right now.');
        consentBtn.disabled = false;
      }
    });
  }

  const rotateBtn = document.getElementById('rotate-share-btn');
  if (rotateBtn) {
    rotateBtn.addEventListener('click', async () => {
      try {
        const result = await rotateShareLink({ receiptId: receipt.receiptId, ownerKey });
        if (result && result.token) {
          shareTokens.set(receipt.receiptId, result.token);
          renderOwnerControls(panel, receipt, ownerKey, { shared: true }, result.token);
          const next = document.getElementById('privacy-status');
          if (next) next.textContent = 'Share link rotated. The previous link no longer works.';
        }
      } catch (err) {
        setStatus('Could not rotate the share link right now.');
      }
    });
  }

  const revokeBtn = document.getElementById('revoke-share-btn');
  if (revokeBtn) {
    revokeBtn.addEventListener('click', async () => {
      try {
        await revokeShareLink({ receiptId: receipt.receiptId, ownerKey });
        shareTokens.delete(receipt.receiptId);
        renderOwnerControls(panel, receipt, ownerKey, { shared: false }, '');
        const next = document.getElementById('privacy-status');
        if (next) next.textContent = 'Share link revoked. The old link now returns not found.';
      } catch (err) {
        setStatus('Could not revoke the share link right now.');
      }
    });
  }

  const deleteStart = document.getElementById('delete-start-btn');
  if (deleteStart) {
    deleteStart.addEventListener('click', () => {
      const box = document.getElementById('delete-confirm');
      if (box) box.hidden = false;
    });
  }
  const deleteBtn = document.getElementById('delete-confirm-btn');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      deleteBtn.disabled = true;
      try {
        const result = await deleteReceiptByOwner({ receiptId: receipt.receiptId, ownerKey });
        if (result && result.ok && result.deleted) {
          removeStoreEntry(receipt.receiptId);
          removeOwnerKey(receipt.receiptId);
          remoteEntries.delete(receipt.receiptId);
          shareTokens.delete(receipt.receiptId);
          pendingKeyReveal = null;
          navigate('/');
        } else {
          setStatus('Deletion was not confirmed. Nothing was removed.');
          deleteBtn.disabled = false;
        }
      } catch (err) {
        setStatus('Could not delete this receipt right now.');
        deleteBtn.disabled = false;
      }
    });
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fall through */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch (err) {
    return false;
  }
}

/* ----------------------------------------------------------------- Verify */

function renderVerify() {
  document.title = 'Verify a receipt · Backcheck';
  app.innerHTML = topbar('verify')
    + '<section class="verify-shell">'
    + '<span class="eyebrow">Offline check</span>'
    + '<h1>Verify a receipt</h1>'
    + '<p class="lead">Paste a receipt JSON, a verification package (receipt plus snapshot text), or an ordered array of receipts. Your browser recomputes the SHA-256 hash with the same code that sealed it. Nothing is sent anywhere. A standalone receipt JSON runs five checks; adding snapshot text adds the snapshot hash and quote offset checks (seven checks for a one-assertion receipt). An ordered array also compares each prevHash with the previous receipt. These checks confirm integrity and offsets, not who published the page or whether it is current.</p>'
    + '<div class="card">'
    + '<label class="field-label" for="verify-json">Receipt JSON or verification package</label>'
    + '<textarea id="verify-json" class="json-area" spellcheck="false" placeholder=\'{"schema":"backcheck.receipt", ...}\'></textarea>'
    + '<label class="field-label" for="verify-snapshot" style="margin-top:14px">Source snapshot text (optional; needed for the snapshot hash and quote offset checks)</label>'
    + '<textarea id="verify-snapshot" class="json-area snapshot-area" spellcheck="false" placeholder="Paste the page text that was checked"></textarea>'
    + '<div class="verify-actions">'
    + '<button type="button" class="btn btn-primary" id="verify-paste-btn">Verify receipt</button>'
    + '<button type="button" class="btn btn-ghost" id="load-sample-btn">Load a sample receipt</button>'
    + '</div></div>'
    + '<div class="verify-output" id="verify-output" aria-live="polite"></div>'
    + '</section>'
    + footer();

  document.getElementById('verify-paste-btn').addEventListener('click', runVerifyPaste);
  document.getElementById('load-sample-btn').addEventListener('click', () => {
    const example = exampleById('eu-ai-act-literacy');
    const run = fixtureRuns.get(example.id);
    document.getElementById('verify-json').value = JSON.stringify(run.receipt, null, 2);
    document.getElementById('verify-snapshot').value = example.source.text;
    runVerifyPaste();
  });
}

function runVerifyPaste() {
  const raw = document.getElementById('verify-json').value.trim();
  let snapshot = document.getElementById('verify-snapshot').value;
  const out = document.getElementById('verify-output');
  if (!raw) {
    out.innerHTML = '<div class="card"><p class="why">Paste a receipt JSON first, or load the sample receipt.</p></div>';
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    out.innerHTML = '<div class="card"><div class="verify-result bad"><span class="big-mark" aria-hidden="true">\u2717</span>'
      + '<div><strong>Not valid JSON</strong><p>' + esc(err.message) + '</p></div></div></div>';
    return;
  }
  const pack = unpackVerificationPackage(parsed);
  if (pack) {
    parsed = pack.receipt;
    if (!snapshot && typeof pack.snapshotText === 'string') snapshot = pack.snapshotText;
  }
  if (Array.isArray(parsed)) {
    const chainResult = verifyChain(parsed, snapshot ? { snapshots: parsed.map(() => snapshot) } : {});
    const items = chainResult.results.map((r) =>
      '<li><span class="' + (r.ok ? 'ok-mark' : 'bad-mark') + '">' + (r.ok ? '\u2713' : '\u2717') + '</span>'
      + '<span>Receipt #' + (r.index + 1) + ' <span class="mono">' + esc(r.receiptId || 'unknown') + '</span>'
      + (r.linkOk ? '' : ' (broken chain link)') + '</span></li>').join('');
    out.innerHTML = '<div class="card"><div class="verify-result ' + (chainResult.ok ? 'ok' : 'bad') + '">'
      + '<span class="big-mark" aria-hidden="true">' + (chainResult.ok ? '\u2713' : '\u2717') + '</span>'
      + '<div><strong>' + (chainResult.ok ? 'Chain verified locally' : 'Chain is broken or invalid') + '</strong>'
      + '<p>' + parsed.length + ' receipts checked in order.</p></div></div>'
      + '<ul class="check-list">' + items + '</ul></div>';
    return;
  }
  const result = verifyReceipt(parsed, snapshot ? { snapshotText: snapshot } : {});
  out.innerHTML = '<div class="card">' + verifyResultHtml(result, 'Verified locally', 'Tampered or invalid') + '</div>';
}

/* ------------------------------------------------------------------ Misc */

function renderMissing(id) {
  document.title = 'Not found · Backcheck';
  const detail = backendConfigured()
    ? 'No receipt with id <span class="mono">' + esc(id) + '</span> is readable. In deployment mode a receipt is private by default and opens only in the browser that created it or with a valid share link; a revoked link returns this same answer.'
    : 'No receipt with id <span class="mono">' + esc(id) + '</span> is stored in this browser. Receipts are kept locally in this demo, so open shared links on the same browser or run the claim again.';
  app.innerHTML = topbar('')
    + '<section class="missing"><h1>Receipt not found</h1>'
    + '<p>' + detail + '</p>'
    + '<a class="btn btn-primary" href="/" data-link>Check a claim</a></section>'
    + footer();
}

async function renderReceiptRoute(id) {
  const shareToken = shareTokenFromHash();
  if (!getEntry(id) && backendConfigured()) {
    let remote = null;
    if (shareToken) remote = await fetchReceiptWithSnapshot(id, shareToken);
    if (!remote || !remote.receipt) {
      const ownerKey = getOwnerKey(id);
      if (ownerKey) remote = await fetchReceiptForOwner(id, ownerKey);
    }
    if (remote && remote.receipt) {
      remoteEntries.set(id, {
        receipt: remote.receipt,
        snapshotText: remote.snapshotText || '',
        supersededBy: remote.supersededBy || null,
        exampleId: null,
        sharedLink: Boolean(shareToken),
        shareToken
      });
    }
  }
  if (!location.pathname.includes(encodeURIComponent(id)) && !location.pathname.includes(id)) return;
  renderReceipt(id);
}

function render() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/index.html') return renderHome();
  if (path === '/run') return renderRun();
  if (path.startsWith('/r/')) return renderReceiptRoute(decodeURIComponent(path.slice(3)));
  if (path === '/verify') return renderVerify();
  return renderMissing(path);
}

function navigate(path) {
  clearTimers();
  if (activeRunSubscription) {
    try { activeRunSubscription(); } catch (err) { /* already closed */ }
    activeRunSubscription = null;
  }
  runToken++;
  pendingRun = null;
  history.pushState({}, '', path);
  render();
  window.scrollTo(0, 0);
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-link]');
  if (!link) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.getAttribute('href'));
});

window.addEventListener('popstate', () => {
  clearTimers();
  runToken++;
  pendingRun = null;
  render();
});

render();
