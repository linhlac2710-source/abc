import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { executeSmokeFromCli } from './execute-smoke';
import { estimateSmokeCost } from './live-runner';
import { loadDataset, buildDryRunPlan, estimatePilotCalls, validateDataset } from './runner';
import type { SmokeDocument, SmokeMapping } from './live-runner';
import type { BenchmarkConfig, EvaluationMode, GoldenQuestion } from './types';
import type { RagChunk } from '../../src/server/ragChat';

const args = new Map<string, string>();
const booleanFlags = new Set(['--execute', '--resume']);
for (let index = 2; index < process.argv.length;) {
  const argument = process.argv[index];
  const separator = argument.indexOf('=');
  if (separator > 0) {
    args.set(argument.slice(0, separator), argument.slice(separator + 1));
    index += 1;
  } else if (booleanFlags.has(argument)) {
    args.set(argument, 'true');
    index += 1;
  } else {
    args.set(argument, process.argv[index + 1] || '');
    index += 2;
  }
}

const mode = (args.get('--mode') || 'end-to-end') as EvaluationMode;
const allowedModes: EvaluationMode[] = ['retrieval-only', 'oracle-context', 'end-to-end'];
if (!allowedModes.includes(mode)) throw new Error(`Invalid mode: ${mode}`);

const execute = args.get('--execute') === 'true';
if (execute) {
  const summary = await executeSmokeFromCli(args);
  console.log(JSON.stringify(summary, null, 2));
  process.exit(0);
}

const config: BenchmarkConfig = {
  dataset: args.get('--dataset') || path.resolve('benchmarks/chatbot/datasets/pilot-20.approved.json'),
  mode,
  repeats: Number(args.get('--repeats') || 1),
  courseId: args.get('--course') || undefined,
  questionIds: args.get('--questions')?.split(',').filter(Boolean),
  concurrency: Number(args.get('--concurrency') || 1),
  maxCalls: Number(args.get('--max-calls') || 100),
  maxTokens: Number(args.get('--max-tokens') || 100000),
  maxBudgetUsd: Number(args.get('--max-budget') || 0),
  dryRun: !execute,
  resume: args.has('--resume'),
  outputDir: args.get('--output') || path.resolve('benchmarks/chatbot/results'),
  baseUrl: args.get('--base-url') || 'http://localhost:3000',
};

const dataset = await loadDataset(config.dataset);
const validationErrors = validateDataset(dataset);
const environmentConfirmed = args.get('--environment-confirmed') === 'true';
if (!environmentConfirmed) {
  validationErrors.push('Benchmark environment is not confirmed.');
}
const budgetApproved = args.get('--budget-approved') === 'true';
if (!budgetApproved) {
  validationErrors.push('Provider-call budget is not approved.');
}
const plan = buildDryRunPlan(config, dataset);
const inventoryDir = path.resolve('benchmarks/chatbot/results');
const documentInventory = JSON.parse(await readFile(
  path.join(inventoryDir, 'document-inventory.json'),
  'utf8',
)) as { documents: Array<{ fileName: string }>; totalExtractedCharacters: number };
const chunkInventory = JSON.parse(await readFile(
  path.join(inventoryDir, 'chunk-inventory.json'),
  'utf8',
)) as { chunks: Array<{ chunkId: string; text: string; chunkIndex: number; fileName: string }> };
const documentChunkCounts = documentInventory.documents.map((document) =>
  chunkInventory.chunks.filter((chunk) => chunk.fileName === document.fileName).length
);
const approvedMapping = JSON.parse(await readFile(
  path.join(inventoryDir, 'approved-ingest-mapping.json'),
  'utf8',
)) as SmokeMapping;
const offlineChunks = new Map(chunkInventory.chunks.map((chunk) => [chunk.chunkId, chunk]));
const estimationDocuments: SmokeDocument[] = approvedMapping.documents.map((document) => {
  const chunks = document.chunks.map((mappingChunk) => {
    const inventoryChunk = offlineChunks.get(mappingChunk.offlineChunkId);
    if (!inventoryChunk) {
      throw new Error(`Missing offline text for mapped chunk ${mappingChunk.offlineChunkId}`);
    }
    return {
      id: mappingChunk.runtimeChunkId,
      index: mappingChunk.chunkIndex,
      text: inventoryChunk.text,
    };
  });
  return {
    id: document.runtimeDocumentId,
    lesson_id: document.runtimeDocumentId,
    class_id: 1,
    subject_id: 'MARKETING',
    file_name: document.fileName,
    extracted_text: chunks.map((chunk) => chunk.text).join('\n'),
    embedding_status: 'pending',
    chunks,
  };
});
const estimationRagChunks: RagChunk[] = estimationDocuments.flatMap((document) =>
  document.chunks.map((chunk) => ({
    document_id: document.id,
    lesson_id: document.lesson_id,
    class_id: document.class_id,
    subject_id: document.subject_id,
    file_name: document.file_name,
    chunk_id: chunk.id,
    chunk_index: chunk.index,
    text: chunk.text,
    vector: [1],
    fingerprint: '',
    updated_at: '',
  }))
);
const smokeQuestions = dataset.questions.filter((question) =>
  ['PILOT-001', 'PILOT-016', 'PILOT-020'].includes(question.questionId)
) as GoldenQuestion[];
const smokeCostEstimate = estimateSmokeCost(
  estimationDocuments,
  smokeQuestions,
  approvedMapping,
  estimationRagChunks,
);
const pilotCallPlan = estimatePilotCalls(documentChunkCounts, {
  oracleRepeats: 3,
  includeParaphrases: true,
});
console.log(JSON.stringify({
  status: validationErrors.length === 0 ? 'READY' : 'BLOCKED',
  validationErrors,
  plan,
  smoke: {
    questionIds: ['PILOT-001', 'PILOT-016', 'PILOT-020'],
    maximumProviderCalls: 20,
    expectedDocumentEmbeddingCalls: 8,
    expectedQueryEmbeddingCalls: 6,
    expectedGenerationCalls: 6,
    costEstimate: smokeCostEstimate,
    providerCallsAllowed: false,
  },
  environment: {
    status: environmentConfirmed ? 'CONFIRMED' : 'NOT_CONFIRMED',
    crossCourseAuthorizationChecks: 'NOT_EVALUATED',
  },
  budget: {
    status: budgetApproved ? 'APPROVED' : 'NOT_APPROVED',
    providerCallsAllowed: false,
  },
  pilot: {
    questions: 20,
    repeats: 3,
    estimatedEndToEndRuns: 60,
    documentChunks: documentChunkCounts,
    documentCount: documentChunkCounts.length,
    totalExtractedCharacters: documentInventory.totalExtractedCharacters,
    callPlan: pilotCallPlan,
    aiCallsAllowed: false,
  },
  official: {
    questions: 100,
    repeats: 5,
    estimatedEndToEndRuns: 500,
    estimatedEmbeddingCalls: 500,
    estimatedGenerationCalls: 500,
  },
}, null, 2));
