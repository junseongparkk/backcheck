export interface ExampleSource {
  url: string;
  title: string;
  publisher: string;
  capturedAt: string;
  text: string;
}

export interface CuratedExample {
  id: string;
  lang: string;
  topic: string;
  claim: string;
  source: ExampleSource;
  sealedAt: string;
  note: string;
  expect: { verdict: string; quoteIncludes?: string[]; conflicts?: string[] };
  sourceHistory?: Record<string, string>;
}

export const EXAMPLES: CuratedExample[];
export const CHANGE_SCENARIOS: Record<string, {
  exampleId: string;
  capturedAt: string;
  sealedAt: string;
  buttonLabel?: string;
  description?: string;
  note?: string;
  text: string;
}>;

export function exampleById(id: string): CuratedExample | null;
export function changeFor(exampleId: string): (typeof CHANGE_SCENARIOS)[string] | null;
export function sourceCatalog(): Array<Pick<ExampleSource, 'url' | 'title' | 'publisher' | 'capturedAt' | 'text'>>;
