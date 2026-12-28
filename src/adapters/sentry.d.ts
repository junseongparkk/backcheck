export function parseDsn(dsn: string): { publicKey: string; host: string; projectId: string; envelopeUrl: string };

export function createSentryAdapter(options?: {
  dsn: string;
  fetchImpl?: typeof fetch;
  environment?: string;
  app?: string;
  now?: () => string;
  idFactory?: () => string;
}): {
  name: string;
  envelopeUrl: string;
  projectId: string;
  captureError(error: unknown, context?: { step?: string; route?: string; level?: string; extra?: Record<string, unknown> }): Promise<{ sent: boolean; eventId: string; status: number; error?: string }>;
  sendEvent(event: Record<string, unknown>): Promise<{ sent: boolean; eventId: string; status: number; error?: string }>;
};
