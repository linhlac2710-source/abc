import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  BenchmarkConfig,
  BenchmarkRunRecord,
  GoldenDataset,
  GoldenQuestion,
  RetrievedChunk,
} from './types';

const promptVersion = 'V0-RAGCHAT-1';

export const loadDataset = async (filePath: string): Promise<GoldenDataset> =>
  JSON.parse(await readFile(filePath, 'utf8')) as GoldenDataset;

export const validateDataset = (dataset: GoldenDataset) => {
  const errors: string[] = [];
  if (dataset.questions.length === 0) errors.push('Dataset has no questions.');
  if (dataset.split.development + dataset.split.test !== dataset.questions.length) {
    errors.push('Development/Test split totals do not equal the question count.');
  }
  const ids = new Set<string>();
  for (const question of dataset.questions) {
    if (ids.has(question.questionId)) errors.push(`Duplicate questionId: ${question.questionId}`);
    ids.add(question.questionId);
    if (question.reviewStatus !== 'APPROVED') {
      errors.push(`${question.questionId}: reviewStatus must be APPROVED before an official run.`);
    }
  }
  return errors;
};

export const estimateCalls = (questionCount: number, repeats: number) => ({
  embeddingCalls: questionCount * repeats,
  generationCalls: questionCount * repeats,
  evaluationCalls: 0,
  totalLiveCalls: questionCount * repeats * 2,
});

export interface PilotCallPlan {
  documentEmbeddingCalls: { formula: string; count: number | null };
  retrievalOnlyEmbeddingQueries: number;
  oracleContextGenerationCalls: number;
  endToEndEmbeddingQueries: number;
  endToEndGenerationCalls: number;
  paraphraseEmbeddingQueries: number;
  paraphraseGenerationCalls: number;
  evaluationCalls: number;
  retryCalls: number;
  providerCallsWithoutRetries: number | null;
  providerCallsIncludingRetries: number | null;
}

export const estimatePilotCalls = (
  documentChunkCounts: number[] | null,
  options: { oracleRepeats?: number; includeParaphrases?: boolean } = {},
): PilotCallPlan => {
  const oracleRepeats = options.oracleRepeats ?? 3;
  const includeParaphrases = options.includeParaphrases ?? true;
  const documentEmbeddingCalls = documentChunkCounts === null
    ? null
    : documentChunkCounts.reduce((total, chunkCount) => total + Math.ceil(chunkCount / 16), 0);
  const oracle = 20 * oracleRepeats;
  const paraphrases = includeParaphrases ? 20 : 0;
  const providerCallsWithoutRetries = documentEmbeddingCalls === null
    ? null
    : documentEmbeddingCalls +
    20 +
    oracle +
    120 +
    paraphrases * 2;
  const retryCalls = 0;
  return {
    documentEmbeddingCalls: {
      formula: 'sum over documents: ceil(chunksInDocument / 16)',
      count: documentEmbeddingCalls,
    },
    retrievalOnlyEmbeddingQueries: 20,
    oracleContextGenerationCalls: oracle,
    endToEndEmbeddingQueries: 60,
    endToEndGenerationCalls: 60,
    paraphraseEmbeddingQueries: paraphrases,
    paraphraseGenerationCalls: paraphrases,
    evaluationCalls: 0,
    retryCalls,
    providerCallsWithoutRetries,
    providerCallsIncludingRetries: providerCallsWithoutRetries,
  };
};

export interface DryRunPlan {
  runId: string;
  config: BenchmarkConfig;
  validQuestions: number;
  selectedQuestions: number;
  repeats: number;
  estimatedCalls: ReturnType<typeof estimateCalls>;
  independentConversation: true;
  aiCallsAllowed: false;
}

export const buildDryRunPlan = (
  config: BenchmarkConfig,
  dataset: GoldenDataset,
): DryRunPlan => {
  let selected = dataset.questions.filter((question) => question.reviewStatus === 'APPROVED');
  if (config.courseId) selected = selected.filter((question) => question.courseId === config.courseId);
  if (config.questionIds?.length) selected = selected.filter((question) => config.questionIds!.includes(question.questionId));
  selected = selected.slice(0, config.maxCalls);
  return {
    runId: randomUUID(),
    config,
    validQuestions: dataset.questions.filter((question) => question.reviewStatus === 'APPROVED').length,
    selectedQuestions: selected.length,
    repeats: config.repeats,
    estimatedCalls: estimateCalls(selected.length, config.repeats),
    independentConversation: true,
    aiCallsAllowed: false,
  };
};

export const createFixtureRecord = (
  question: GoldenQuestion,
  repeatIndex: number,
  mode: BenchmarkConfig['mode'],
  generatedAnswer = '',
): BenchmarkRunRecord => ({
  runId: 'dry-run',
  questionId: question.questionId,
  repeatIndex,
  question: question.question,
  mode,
  generatedAnswer,
  retrievedChunks: [],
  retrievedChunkIds: [],
  similarityScores: [],
  contextSentToLLM: '',
  actualReferences: [],
  modelName: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  embeddingModel: process.env.GEMINI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-001',
  promptVersion,
  promptHash: createHash('sha256').update(promptVersion).digest('hex'),
  retrievalConfig: { topK: 6, minimumSimilarity: 0.45 },
  retrievalLatencyMs: 0,
  generationLatencyMs: 0,
  totalLatencyMs: 0,
  inputTokens: null,
  outputTokens: null,
  estimatedCostUsd: null,
  errorStatus: null,
  timestamp: new Date().toISOString(),
});

export const persistJsonl = async (
  outputDir: string,
  runId: string,
  records: BenchmarkRunRecord[],
  resume = false,
) => {
  await mkdir(outputDir, { recursive: true });
  const file = path.join(outputDir, `${runId}.jsonl`);
  const existingKeys = new Set<string>();
  let prefix = '';
  if (resume) {
    try {
      prefix = await readFile(file, 'utf8');
      for (const line of prefix.split(/\r?\n/).filter(Boolean)) {
        const record = JSON.parse(line) as BenchmarkRunRecord;
        existingKeys.add(`${record.questionId}:${record.repeatIndex}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  const lines = records
    .filter((record) => !existingKeys.has(`${record.questionId}:${record.repeatIndex}`))
    .map((record) => JSON.stringify(record));
  if (lines.length > 0) {
    await writeFile(file, `${prefix ? `${prefix.trimEnd()}\n` : ''}${lines.join('\n')}\n`, 'utf8');
  }
};

