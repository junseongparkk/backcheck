import euAiActLiteracy from './eu-ai-act-literacy.json' with { type: 'json' };
import euAiActEmotion from './eu-ai-act-emotion.json' with { type: 'json' };
import euAiActBiometrics from './eu-ai-act-biometrics.json' with { type: 'json' };
import koreaAiAdminTraining from './korea-ai-admin-training.json' with { type: 'json' };
import koreaAiBasicApproval from './korea-ai-basic-approval.json' with { type: 'json' };
import nistVoluntary from './nist-voluntary.json' with { type: 'json' };
import oecdDigitalInclusion from './oecd-digital-inclusion.json' with { type: 'json' };
import ukAisiBestPractices from './uk-aisi-best-practices.json' with { type: 'json' };
import euAiActLiteracyChange from './eu-ai-act-literacy.change.json' with { type: 'json' };

export const EXAMPLES = [
  euAiActLiteracy,
  euAiActEmotion,
  euAiActBiometrics,
  koreaAiAdminTraining,
  koreaAiBasicApproval,
  nistVoluntary,
  oecdDigitalInclusion,
  ukAisiBestPractices
];

export const CHANGE_SCENARIOS = {
  'eu-ai-act-literacy': euAiActLiteracyChange
};

export function exampleById(id) {
  return EXAMPLES.find((example) => example.id === id) || null;
}

export function changeFor(exampleId) {
  return CHANGE_SCENARIOS[exampleId] || null;
}

// Distinct official pages behind the examples, for the source picker.
export function sourceCatalog() {
  const seen = new Map();
  for (const example of EXAMPLES) {
    const key = example.source.url;
    if (!seen.has(key)) {
      seen.set(key, {
        url: example.source.url,
        title: example.source.title,
        publisher: example.source.publisher,
        sourceDomain: example.source.sourceDomain,
        provenanceType: example.source.provenanceType,
        documentDate: example.source.documentDate,
        effectiveDate: example.source.effectiveDate,
        revisionIdentifier: example.source.revisionIdentifier,
        capturedAt: example.source.capturedAt,
        text: example.source.text
      });
    }
  }
  return Array.from(seen.values());
}
