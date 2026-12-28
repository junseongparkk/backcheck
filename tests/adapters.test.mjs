import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssemblyAIAdapter, ASSEMBLYAI_BASE_URL, AdapterHttpError } from '../src/adapters/assemblyai.js';
import { createFirecrawlAdapter, FIRECRAWL_BASE_URL } from '../src/adapters/firecrawl.js';
import { createSentryAdapter, parseDsn } from '../src/adapters/sentry.js';

function mockFetch(responses) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error('mockFetch ran out of responses for ' + url);
    if (next instanceof Error) throw next;
    const status = next.status || 200;
    const body = next.raw !== undefined ? next.raw : JSON.stringify(next.body ?? {});
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

test('assemblyai adapter uploads, submits, polls, and returns transcript', async () => {
  const fetchImpl = mockFetch([
    { body: { upload_url: 'https://cdn.assemblyai.com/upload/abc' } },
    { body: { id: 'tr_123', status: 'queued' } },
    { body: { id: 'tr_123', status: 'processing' } },
    { body: { id: 'tr_123', status: 'completed', text: '  고려대는 모든 시험에서 AI를 금지한다  ', language_code: 'ko', audio_duration: 4.2 } }
  ]);
  const adapter = createAssemblyAIAdapter({ apiKey: 'test-key', fetchImpl, sleep: async () => {} });
  const audio = new TextEncoder().encode('fake-audio-bytes');
  const result = await adapter.transcribe(audio, {});
  assert.deepEqual(result, {
    transcriptId: 'tr_123',
    text: '고려대는 모든 시험에서 AI를 금지한다',
    language: 'ko',
    durationMs: 4200
  });
  assert.equal(fetchImpl.calls.length, 4);
  assert.equal(fetchImpl.calls[0].url, ASSEMBLYAI_BASE_URL + '/v2/upload');
  assert.equal(fetchImpl.calls[0].init.method, 'POST');
  assert.equal(fetchImpl.calls[0].init.headers.authorization, 'test-key');
  const submitBody = JSON.parse(fetchImpl.calls[1].init.body);
  assert.equal(fetchImpl.calls[1].url, ASSEMBLYAI_BASE_URL + '/v2/transcript');
  assert.equal(submitBody.audio_url, 'https://cdn.assemblyai.com/upload/abc');
  assert.equal(submitBody.speech_model, 'universal');
  assert.equal(submitBody.language_detection, true);
  assert.equal(submitBody.language_code, undefined);
  assert.equal(fetchImpl.calls[3].url, ASSEMBLYAI_BASE_URL + '/v2/transcript/tr_123');
  assert.equal(fetchImpl.calls[3].init.method, 'GET');
});

test('assemblyai adapter sends language_code when the language is fixed', async () => {
  const fetchImpl = mockFetch([
    { body: { upload_url: 'https://cdn.assemblyai.com/upload/abc' } },
    { body: { id: 'tr_1', status: 'completed', text: 'hello', language_code: 'en', audio_duration: 1.5 } }
  ]);
  const adapter = createAssemblyAIAdapter({ apiKey: 'k', fetchImpl, sleep: async () => {} });
  const result = await adapter.transcribe(new Uint8Array([1, 2, 3]), { languageCode: 'en' });
  assert.equal(result.language, 'en');
  const submitBody = JSON.parse(fetchImpl.calls[1].init.body);
  assert.equal(submitBody.language_code, 'en');
  assert.equal(submitBody.language_detection, undefined);
});

test('assemblyai adapter maps HTTP errors to AdapterHttpError', async () => {
  const fetchImpl = mockFetch([{ status: 401, body: { error: 'Authentication error' } }]);
  const adapter = createAssemblyAIAdapter({ apiKey: 'bad', fetchImpl, sleep: async () => {} });
  await assert.rejects(() => adapter.transcribe(new Uint8Array([1])), (err) => {
    assert.ok(err instanceof AdapterHttpError);
    assert.equal(err.status, 401);
    assert.equal(err.service, 'AssemblyAI');
    assert.match(err.message, /Authentication error/);
    return true;
  });
});

test('assemblyai adapter surfaces transcription errors and timeouts', async () => {
  const failing = createAssemblyAIAdapter({
    apiKey: 'k',
    sleep: async () => {},
    fetchImpl: mockFetch([
      { body: { upload_url: 'u' } },
      { body: { id: 'tr_2', status: 'queued' } },
      { body: { id: 'tr_2', status: 'error', error: 'Audio is too long' } }
    ])
  });
  await assert.rejects(() => failing.transcribe(new Uint8Array([1])), /Audio is too long/);

  const slow = createAssemblyAIAdapter({
    apiKey: 'k', maxPolls: 2, sleep: async () => {},
    fetchImpl: mockFetch([
      { body: { upload_url: 'u' } },
      { body: { id: 'tr_3', status: 'queued' } },
      { body: { id: 'tr_3', status: 'processing' } },
      { body: { id: 'tr_3', status: 'processing' } }
    ])
  });
  await assert.rejects(() => slow.transcribe(new Uint8Array([1])), /timed out/);
});

test('assemblyai adapter requires an API key', () => {
  assert.throws(() => createAssemblyAIAdapter({ apiKey: '' }), /ASSEMBLYAI_API_KEY/);
});

test('firecrawl adapter scrapes a page to markdown with metadata', async () => {
  const fetchImpl = mockFetch([{
    body: {
      success: true,
      data: {
        markdown: '# Title\n\nBody text here.',
        metadata: { title: 'Notice title', sourceURL: 'https://example.go.kr/notice/1', siteName: 'Example Agency', statusCode: 200 }
      }
    }
  }]);
  const adapter = createFirecrawlAdapter({ apiKey: 'fc-key', fetchImpl });
  const snapshot = await adapter.scrape('https://example.go.kr/notice/1');
  assert.deepEqual(snapshot, {
    url: 'https://example.go.kr/notice/1',
    title: 'Notice title',
    publisher: 'Example Agency',
    markdown: '# Title\n\nBody text here.',
    statusCode: 200
  });
  assert.equal(fetchImpl.calls[0].url, FIRECRAWL_BASE_URL + '/v2/scrape');
  assert.equal(fetchImpl.calls[0].init.headers.authorization, 'Bearer fc-key');
  const body = JSON.parse(fetchImpl.calls[0].init.body);
  assert.equal(body.url, 'https://example.go.kr/notice/1');
  assert.deepEqual(body.formats, ['markdown']);
  assert.equal(body.onlyMainContent, true);
});

test('firecrawl adapter rejects bad URLs before calling the network', async () => {
  const fetchImpl = mockFetch([]);
  const adapter = createFirecrawlAdapter({ apiKey: 'fc-key', fetchImpl });
  await assert.rejects(() => adapter.scrape('ftp://example.org'), /http/);
  assert.equal(fetchImpl.calls.length, 0);
});

test('firecrawl adapter maps 402 to CREDITS_EXHAUSTED and reports empty markdown', async () => {
  const limited = createFirecrawlAdapter({
    apiKey: 'k',
    fetchImpl: mockFetch([{ status: 402, body: { error: 'Insufficient credits' } }])
  });
  await assert.rejects(() => limited.scrape('https://example.org/a'), (err) => {
    assert.ok(err instanceof AdapterHttpError);
    assert.equal(err.status, 402);
    assert.equal(err.code, 'CREDITS_EXHAUSTED');
    return true;
  });

  const empty = createFirecrawlAdapter({
    apiKey: 'k',
    fetchImpl: mockFetch([{ body: { success: true, data: { markdown: '', metadata: {} } } }])
  });
  await assert.rejects(() => empty.scrape('https://example.org/a'), /no markdown/);

  const failed = createFirecrawlAdapter({
    apiKey: 'k',
    fetchImpl: mockFetch([{ body: { success: false, error: 'Blocked' } }])
  });
  await assert.rejects(() => failed.scrape('https://example.org/a'), /Blocked/);
});

test('firecrawl adapter normalizes search results from both response shapes', async () => {
  const webFetch = mockFetch([{
    body: { success: true, data: { web: [
      { title: 'A', url: 'https://a.go.kr/1', description: 'First result' },
      { title: 'B', url: 'https://b.go.kr/2', description: 'Second result' },
      { title: 'no url' }
    ] } }
  }]);
  const webShape = createFirecrawlAdapter({ apiKey: 'k', fetchImpl: webFetch });
  const rows = await webShape.search('시험 유의사항', { limit: 2 });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { title: 'A', url: 'https://a.go.kr/1', description: 'First result' });
  assert.equal(webFetch.calls[0].url, FIRECRAWL_BASE_URL + '/v2/search');
  const searchBody = JSON.parse(webFetch.calls[0].init.body);
  assert.equal(searchBody.query, '시험 유의사항');
  assert.equal(searchBody.limit, 2);
  assert.deepEqual(searchBody.sources, ['web']);

  const arrayShape = createFirecrawlAdapter({
    apiKey: 'k',
    fetchImpl: mockFetch([{ body: { success: true, data: [{ title: 'C', link: 'https://c.go.kr/3', snippet: 'Third' }] } }])
  });
  const rows2 = await arrayShape.search('notice', { limit: 9 });
  assert.deepEqual(rows2, [{ title: 'C', url: 'https://c.go.kr/3', description: 'Third' }]);
});

test('firecrawl adapter requires an API key', () => {
  assert.throws(() => createFirecrawlAdapter({ apiKey: '' }), /FIRECRAWL_API_KEY/);
});

test('parseDsn builds the Sentry envelope URL and validates input', () => {
  const parsed = parseDsn('https://abc123@o12345.ingest.sentry.io/67890');
  assert.deepEqual(parsed, {
    publicKey: 'abc123',
    host: 'o12345.ingest.sentry.io',
    projectId: '67890',
    envelopeUrl: 'https://o12345.ingest.sentry.io/api/67890/envelope/'
  });
  assert.throws(() => parseDsn('not a url'), /valid URL/);
  assert.throws(() => parseDsn('https://host/123'), /public key/);
  assert.throws(() => parseDsn('https://key@host/'), /public key and a project id/);
});

test('sentry adapter posts an envelope with auth header and event payload', async () => {
  const fetchImpl = mockFetch([{ raw: '', status: 200 }, { raw: '', status: 200 }]);
  let n = 0;
  const adapter = createSentryAdapter({
    dsn: 'https://abc123@o12345.ingest.sentry.io/67890',
    fetchImpl,
    now: () => '2026-12-28T01:00:00.000Z',
    idFactory: () => 'evt' + (++n)
  });
  const error = new TypeError('boom');
  const result = await adapter.captureError(error, {
    step: 'matching', route: 'run', extra: { assertions: 1, claim: 'secret claim text', quote: 'secret quote', url: 'https://example.org/private' }
  });
  assert.equal(result.sent, true);
  assert.equal(result.status, 200);
  assert.match(result.eventId, /^evt\d+$/);
  assert.equal(fetchImpl.calls.length, 1);
  const call = fetchImpl.calls[0];
  assert.equal(call.url, 'https://o12345.ingest.sentry.io/api/67890/envelope/');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers['content-type'], 'application/x-sentry-envelope');
  assert.ok(call.init.headers['x-sentry-auth'].includes('sentry_key=abc123'));
  const lines = call.init.body.split('\n');
  assert.equal(lines.length, 4);
  const header = JSON.parse(lines[0]);
  assert.equal(header.event_id, result.eventId);
  assert.equal(header.dsn, 'https://abc123@o12345.ingest.sentry.io/67890');
  assert.equal(header.sent_at, '2026-12-28T01:00:00.000Z');
  assert.deepEqual(JSON.parse(lines[1]), { type: 'event' });
  const event = JSON.parse(lines[2]);
  assert.equal(event.level, 'error');
  assert.equal(event.environment, 'production');
  assert.deepEqual(event.tags, { app: 'backcheck', step: 'matching', route: 'run' });
  assert.equal(event.exception.values[0].type, 'TypeError');
  assert.equal(event.exception.values[0].value, 'boom');
  assert.equal(event.claim, undefined);
  assert.deepEqual(event.extra, { assertions: 1 });
  assert.equal(event.extra.claim, undefined);
  assert.equal(event.extra.quote, undefined);
  assert.equal(event.extra.url, undefined);

  // URLs and long provider messages are redacted before leaving the process.
  const longMessage = 'Firecrawl returned no markdown for https://example.org/secret-path?token=abc ' + 'x '.repeat(200);
  const second = await adapter.captureError(new Error(longMessage), { step: 'found', route: '/run' });
  assert.equal(second.eventId, 'evt2');
  const secondEvent = JSON.parse(fetchImpl.calls[1].init.body.split('\n')[2]);
  const value = secondEvent.exception.values[0].value;
  assert.equal(value.includes('https://'), false);
  assert.equal(value.includes('secret-path'), false);
  assert.ok(value.includes('[url]'));
  assert.ok(value.length <= 160);
  assert.equal(JSON.stringify(secondEvent).includes('secret-path'), false);
});

test('sentry redaction covers percent-encoded URLs, claim lists, nested extras, and long error names', async () => {
  const fetchImpl = mockFetch([{ raw: '', status: 200 }, { raw: '', status: 200 }, { raw: '', status: 200 }, { raw: '', status: 200 }]);
  let n = 0;
  const adapter = createSentryAdapter({
    dsn: 'https://abc123@o12345.ingest.sentry.io/67890',
    fetchImpl,
    idFactory: () => 'evt' + (++n)
  });

  await adapter.captureError(new Error('fetch failed for https%3A%2F%2Fexample.org%2Fsecret-path%3Ftoken%3Dabc now'));
  const encoded = JSON.parse(fetchImpl.calls[0].init.body.split('\n')[2]);
  const encodedValue = encoded.exception.values[0].value;
  assert.equal(encodedValue.includes('secret-path'), false);
  assert.equal(encodedValue.includes('token%3Dabc'), false);
  assert.ok(encodedValue.includes('[url]'));

  const claim = 'The Act bans all real-time biometric surveillance';
  const quote = 'prohibits the placing on the market';
  await adapter.captureError(new Error('matching failed for claim: ' + claim + ' with quote "' + quote + '"'), {
    step: 'matching', route: '/run', redact: [claim, quote]
  });
  const redacted = JSON.parse(fetchImpl.calls[1].init.body.split('\n')[2]);
  const redactedValue = redacted.exception.values[0].value;
  assert.equal(redactedValue.includes('real-time biometric'), false);
  assert.equal(redactedValue.includes('placing on the market'), false);
  assert.ok(redactedValue.includes('[redacted]'));
  assert.equal(JSON.stringify(redacted).includes('biometric surveillance'), false);
  assert.equal(JSON.stringify(redacted).includes('placing on the market'), false);

  await adapter.captureError(new Error('boom'), {
    step: 'found', route: '/run', extra: { assertions: 2, ok: false, nested: { claim: 'x' }, list: ['y'], nan: NaN }
  });
  const nested = JSON.parse(fetchImpl.calls[2].init.body.split('\n')[2]);
  assert.deepEqual(nested.extra, { assertions: 2, ok: false });
  assert.equal(nested.extra.nested, undefined);
  assert.equal(nested.extra.list, undefined);
  assert.equal(nested.extra.nan, undefined);

  const longNamed = new Error('boom');
  longNamed.name = 'VeryLongCustomErrorNameForTestingTheExceptionTypeCapAndNothingElse';
  await adapter.captureError(longNamed);
  const named = JSON.parse(fetchImpl.calls[3].init.body.split('\n')[2]);
  assert.ok(named.exception.values[0].type.length <= 60);
  assert.ok(named.exception.values[0].type.endsWith('...'));
});

test('sentry adapter never throws when ingest fails', async () => {
  const offline = createSentryAdapter({
    dsn: 'https://key@o1.ingest.sentry.io/2',
    fetchImpl: async () => { throw new Error('network down'); }
  });
  const result = await offline.captureError(new Error('x'));
  assert.equal(result.sent, false);
  assert.match(result.error, /network down/);

  const serverError = createSentryAdapter({
    dsn: 'https://key@o1.ingest.sentry.io/2',
    fetchImpl: async () => new Response('nope', { status: 500 })
  });
  const failed = await serverError.captureError(new Error('x'));
  assert.equal(failed.sent, false);
  assert.equal(failed.status, 500);
});
