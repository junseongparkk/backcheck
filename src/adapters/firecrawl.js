// Firecrawl adapter: search for a source page and scrape it to markdown. A URL
// fetched this way is not verified as an official source.
// Runs inside a Convex action. The key lives in FIRECRAWL_API_KEY.

import { AdapterHttpError } from './assemblyai.js';

export const FIRECRAWL_BASE_URL = 'https://api.firecrawl.dev';

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export function createFirecrawlAdapter({
  apiKey,
  fetchImpl = globalThis.fetch,
  baseUrl = FIRECRAWL_BASE_URL
} = {}) {
  if (!apiKey) throw new Error('FIRECRAWL_API_KEY is missing');

  async function post(path, payload) {
    const response = await fetchImpl(baseUrl + path, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + apiKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const raw = await response.text();
    let parsed = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch (err) {
      parsed = null;
    }
    if (!response.ok) {
      const message = (parsed && (parsed.error || parsed.message)) || raw || response.statusText || 'request failed';
      const error = new AdapterHttpError('Firecrawl', response.status, message, parsed);
      if (response.status === 402) error.code = 'CREDITS_EXHAUSTED';
      throw error;
    }
    if (parsed && parsed.success === false) {
      throw new AdapterHttpError('Firecrawl', response.status, parsed.error || 'Firecrawl reported failure', parsed);
    }
    return parsed;
  }

  async function scrape(url) {
    if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('A valid http(s) URL is required');
    const result = await post('/v2/scrape', {
      url,
      formats: ['markdown'],
      onlyMainContent: true,
      timeout: 20000
    });
    const data = result?.data || result || {};
    const markdown = firstString(data.markdown);
    if (!markdown) throw new Error('Firecrawl returned no markdown for ' + url);
    const meta = data.metadata || {};
    return {
      url: firstString(meta.sourceURL, meta.url, url),
      title: firstString(meta.title, meta.ogTitle, ''),
      publisher: firstString(meta.siteName, meta.publisher, ''),
      markdown,
      statusCode: typeof meta.statusCode === 'number' ? meta.statusCode : 200
    };
  }

  async function search(query, options = {}) {
    const limit = Math.max(1, Math.min(5, options.limit || 3));
    const result = await post('/v2/search', {
      query,
      limit,
      sources: ['web']
    });
    const data = result?.data;
    const rows = Array.isArray(data) ? data : (Array.isArray(data?.web) ? data.web : []);
    return rows.slice(0, limit).map((row) => ({
      title: firstString(row.title, ''),
      url: firstString(row.url, row.link, ''),
      description: firstString(row.description, row.snippet, '')
    })).filter((row) => row.url);
  }

  return { name: 'firecrawl', scrape, search };
}
