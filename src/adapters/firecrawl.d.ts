export const FIRECRAWL_BASE_URL: string;

export function createFirecrawlAdapter(options?: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}): {
  name: string;
  scrape(url: string): Promise<{
    url: string;
    title: string;
    publisher: string;
    markdown: string;
    statusCode: number;
  }>;
  search(query: string, options?: { limit?: number }): Promise<Array<{ title: string; url: string; description: string }>>;
};
