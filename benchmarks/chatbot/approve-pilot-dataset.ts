import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const directory = path.resolve('benchmarks/chatbot/datasets');
const draftDatasetPath = path.join(directory, 'pilot-20.draft.json');
const draftParaphrasePath = path.join(directory, 'pilot-paraphrase.draft.json');
const approvedDatasetPath = path.join(directory, 'pilot-20.approved.json');
const approvedParaphrasePath = path.join(directory, 'pilot-paraphrase.approved.json');
const approvalNote = 'Được người dùng phê duyệt trong yêu cầu Giai đoạn 2J ngày 2026-12-03.';

const ensureAbsent = async (filePath: string) => {
  try {
    await access(filePath);
    throw new Error(`Refusing to overwrite existing approved artifact: ${filePath}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
};

const dataset = JSON.parse(await readFile(draftDatasetPath, 'utf8')) as {
  datasetId: string;
  version: string;
  status: string;
  split: { development: number; test: number };
  questions: Array<{
    questionId: string;
    reviewStatus: string;
    expectedEvidence: string[];
    answerable: boolean;
  }>;
  [key: string]: unknown;
};
const paraphrase = JSON.parse(await readFile(draftParaphrasePath, 'utf8')) as {
  version: string;
  status: string;
  pairs: Array<{
    questionId: string;
    reviewStatus: string;
    reviewerNote: string;
  }>;
  [key: string]: unknown;
};

if (
  dataset.questions.length !== 20 ||
  dataset.split.development !== 20 ||
  dataset.split.test !== 0 ||
  dataset.questions.some((question) => question.reviewStatus !== 'PENDING_REVIEW') ||
  dataset.questions.filter((question) => question.answerable).length !== 18 ||
  dataset.questions.filter((question) => !question.answerable).length !== 2 ||
  dataset.questions.some((question) => question.answerable && question.expectedEvidence.length === 0) ||
  paraphrase.pairs.length !== 20 ||
  paraphrase.pairs.some((pair) => pair.reviewStatus !== 'PENDING_REVIEW') ||
  new Set(paraphrase.pairs.map((pair) => pair.questionId)).size !== 20 ||
  paraphrase.pairs.some((pair) => !dataset.questions.some((question) => question.questionId === pair.questionId))
) {
  throw new Error('Draft dataset or paraphrases do not satisfy the approved Pilot requirements.');
}

await ensureAbsent(approvedDatasetPath);
await ensureAbsent(approvedParaphrasePath);

const approvedDataset = {
  ...dataset,
  version: '1.0.0-approved',
  status: 'APPROVED',
  approvedAt: '2026-12-03',
  approvalNote,
  questions: dataset.questions.map((question) => ({
    ...question,
    reviewStatus: 'APPROVED',
    reviewerNote: approvalNote,
  })),
};
const approvedParaphrase = {
  ...paraphrase,
  version: '1.0.0-approved',
  status: 'APPROVED',
  approvedAt: '2026-12-03',
  approvalNote,
  sourceDataset: 'pilot-20.approved.json',
  pairs: paraphrase.pairs.map((pair) => ({
    ...pair,
    reviewStatus: 'APPROVED',
    reviewerNote: approvalNote,
  })),
};

await writeFile(approvedDatasetPath, `${JSON.stringify(approvedDataset, null, 2)}\n`, {
  encoding: 'utf8',
  flag: 'wx',
});
try {
  await writeFile(approvedParaphrasePath, `${JSON.stringify(approvedParaphrase, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });
} catch (error) {
  const { unlink } = await import('node:fs/promises');
  await unlink(approvedDatasetPath);
  throw error;
}

console.log(JSON.stringify({
  status: 'APPROVED',
  questions: approvedDataset.questions.length,
  answerable: approvedDataset.questions.filter((question) => question.answerable).length,
  unanswerable: approvedDataset.questions.filter((question) => !question.answerable).length,
  paraphrases: approvedParaphrase.pairs.length,
  development: approvedDataset.split.development,
  test: approvedDataset.split.test,
  draftArtifactsPreserved: true,
}, null, 2));
