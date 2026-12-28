// Sentry envelope sender (no SDK dependency): turns a DSN into the ingest URL
// and posts one error event with pipeline tags. Runs in a Convex action or in
// the browser. SENTRY_DSN stays in environment variables.

export function parseDsn(dsn) {
  let parsed;
  try {
    parsed = new URL(String(dsn));
  } catch (err) {
    throw new Error('SENTRY_DSN is not a valid URL');
  }
  if (!parsed.username || !parsed.pathname || parsed.pathname === '/' || parsed.pathname.replace(/\/+$/, '') === '') {
    throw new Error('SENTRY_DSN must include a public key and a project id');
  }
  const rawPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
  const segments = rawPath.split('/').filter(Boolean);
  if (!segments.length) {
    throw new Error('SENTRY_DSN must include a public key and a project id');
  }
  const projectId = segments[segments.length - 1];
  const prefix = segments.length > 1 ? '/' + segments.slice(0, -1).join('/') : '';
  return {
    publicKey: parsed.username,
    host: parsed.host,
    projectId,
    envelopeUrl: parsed.protocol + '//' + parsed.host + prefix + '/api/' + projectId + '/envelope/'
  };
}

function randomEventId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '');
  }
  let id = '';
  while (id.length < 32) id += Math.floor(Math.random() * 16).toString(16);
  return id;
}

// Error messages can echo a URL (for example a failed Firecrawl scrape), carry
// a percent-encoded URL, or spill over into long provider text. A call site can
// also pass sensitive strings (the claim text) so any echo of them is replaced
// before anything leaves the process. Then collapse whitespace and cap length.
export function redactSentryText(value, maxLength = 160, sensitive = []) {
  let text = String(value ?? '');
  const terms = Array.isArray(sensitive) ? sensitive : [sensitive];
  for (const term of terms) {
    if (typeof term !== 'string' || term.length < 3) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(escaped, 'gi'), '[redacted]');
  }
  text = text.replace(/https?%3A%2F%2F[^\s"'<>]+/gi, '[url]');
  text = text.replace(/https?:\/\/[^\s"'<>]+/gi, '[url]');
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > maxLength) text = text.slice(0, maxLength - 3) + '...';
  return text;
}

// Only numbers and booleans are allowed in extra; strings (claim text, quotes,
// URLs) are dropped.
function numericExtras(extra) {
  const out = {};
  if (!extra || typeof extra !== 'object') return out;
  for (const [key, value] of Object.entries(extra)) {
    const safeKey = String(key).slice(0, 40);
    if (typeof value === 'number' && Number.isFinite(value)) out[safeKey] = value;
    else if (typeof value === 'boolean') out[safeKey] = value;
  }
  return out;
}

export function createSentryAdapter({
  dsn,
  fetchImpl = globalThis.fetch,
  environment = 'production',
  app = 'backcheck',
  now = () => new Date().toISOString(),
  idFactory = randomEventId
} = {}) {
  const parsed = parseDsn(dsn);

  async function sendEvent(event) {
    const eventId = event.event_id || idFactory();
    const body = [
      JSON.stringify({ event_id: eventId, dsn, sent_at: now() }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify({ ...event, event_id: eventId })
    ].join('\n') + '\n';
    try {
      const response = await fetchImpl(parsed.envelopeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-sentry-envelope',
          'x-sentry-auth': 'Sentry sentry_version=7, sentry_client=backcheck, sentry_key=' + parsed.publicKey
        },
        body
      });
      return { sent: Boolean(response && response.ok), eventId, status: response ? response.status : 0 };
    } catch (err) {
      return { sent: false, eventId, status: 0, error: err && err.message ? err.message : String(err) };
    }
  }

  // Never attach claim text, quotes, audio, URLs, or user identifiers; tags,
  // step names, redacted messages and numeric extras only. context.redact may
  // list strings (for example the claim text) that are replaced locally with
  // [redacted]; the strings themselves are never attached to the event.
  function captureError(error, context = {}) {
    const sensitive = Array.isArray(context.redact) ? context.redact : (context.redact ? [context.redact] : []);
    const event = {
      event_id: idFactory(),
      timestamp: now(),
      platform: 'javascript',
      level: context.level || 'error',
      environment,
      tags: {
        app,
        step: redactSentryText(context.step || 'unknown', 40, sensitive),
        route: redactSentryText(context.route || 'unknown', 40, sensitive)
      },
      exception: {
        values: [{
          type: redactSentryText((error && error.name) || 'Error', 60, sensitive),
          value: redactSentryText((error && error.message) || String(error), 160, sensitive)
        }]
      },
      extra: numericExtras(context.extra)
    };
    return sendEvent(event);
  }

  return { name: 'sentry', envelopeUrl: parsed.envelopeUrl, projectId: parsed.projectId, captureError, sendEvent };
}
