export const ASSEMBLYAI_BASE_URL: string;

export class AdapterHttpError extends Error {
  service: string;
  status: number;
  body: unknown;
  code?: string;
}

export function createAssemblyAIAdapter(options?: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxPolls?: number;
  sleep?: (ms: number) => Promise<void>;
}): {
  name: string;
  transcribe(audio: Uint8Array | ArrayBuffer, options?: { languageCode?: string; speechModel?: string }): Promise<{
    transcriptId: string;
    text: string;
    language: string | null;
    durationMs: number | null;
  }>;
  upload(audio: Uint8Array | ArrayBuffer): Promise<string>;
};
