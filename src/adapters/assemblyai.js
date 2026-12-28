// AssemblyAI speech-to-text adapter (pre-recorded upload + polling).
// The API key stays in Convex environment variables; this module only runs
// inside a Convex action, never in the browser.

export const ASSEMBLYAI_BASE_URL = 'https://api.assemblyai.com';

export class AdapterHttpError extends Error {
  constructor(service, status, message, body) {
    super(service + ' HTTP ' + status + ': ' + message);
    this.name = 'AdapterHttpError';
    this.service = service;
    this.status = status;
    this.body = body;
  }
}

export function createAssemblyAIAdapter({
  apiKey,
  fetchImpl = globalThis.fetch,
  baseUrl = ASSEMBLYAI_BASE_URL,
  pollIntervalMs = 1500,
  maxPolls = 60,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  if (!apiKey) throw new Error('ASSEMBLYAI_API_KEY is missing');

  async function call(path, init) {
    const response = await fetchImpl(baseUrl + path, init);
    const raw = await response.text();
    let parsed = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch (err) {
      parsed = null;
    }
    if (!response.ok) {
      const message = (parsed && (parsed.error || parsed.message)) || raw || response.statusText || 'request failed';
      throw new AdapterHttpError('AssemblyAI', response.status, message, parsed);
    }
    return parsed;
  }

  async function upload(audio) {
    if (!audio) throw new Error('Audio payload is required');
    const body = audio instanceof Uint8Array ? audio : new Uint8Array(audio);
    const uploaded = await call('/v2/upload', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'content-type': 'application/octet-stream'
      },
      body
    });
    if (!uploaded || !uploaded.upload_url) throw new Error('AssemblyAI upload returned no upload_url');
    return uploaded.upload_url;
  }

  async function transcribe(audio, options = {}) {
    const uploadUrl = await upload(audio);
    const body = {
      audio_url: uploadUrl,
      speech_model: options.speechModel || 'universal'
    };
    if (options.languageCode) body.language_code = options.languageCode;
    else body.language_detection = true;

    let transcript = await call('/v2/transcript', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    if (!transcript || !transcript.id) throw new Error('AssemblyAI transcript creation returned no id');

    let polls = 0;
    while (transcript.status !== 'completed' && transcript.status !== 'error') {
      if (polls >= maxPolls) throw new Error('AssemblyAI transcription timed out after ' + maxPolls + ' polls');
      polls++;
      await sleep(pollIntervalMs);
      transcript = await call('/v2/transcript/' + encodeURIComponent(transcript.id), {
        method: 'GET',
        headers: { authorization: apiKey }
      });
    }
    if (transcript.status === 'error') {
      throw new Error('AssemblyAI transcription failed: ' + (transcript.error || 'unknown error'));
    }
    return {
      transcriptId: transcript.id,
      text: String(transcript.text || '').trim(),
      language: transcript.language_code || options.languageCode || null,
      durationMs: typeof transcript.audio_duration === 'number' ? Math.round(transcript.audio_duration * 1000) : null
    };
  }

  return { name: 'assemblyai', transcribe, upload };
}
