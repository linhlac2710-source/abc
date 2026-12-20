import { createPilotSnapshot } from './create-pilot-snapshot';

const result = await createPilotSnapshot({
  snapshotVersion: 'pilot-primary-marketing-approved-2026-12-03-v1',
  datasetFile: 'pilot-20.approved.json',
  paraphraseFile: 'pilot-paraphrase.approved.json',
  expectedReviewStatus: 'APPROVED',
  copySourcesIntoSnapshot: true,
});

console.log(JSON.stringify(result, null, 2));
