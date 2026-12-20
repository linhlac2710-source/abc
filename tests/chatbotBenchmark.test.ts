import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  buildDryRunPlan,
  createFixtureRecord,
  estimateCalls,
  estimatePilotCalls,
  loadDataset,
  validateDataset,
} from '../benchmarks/chatbot/runner';
import { createStableChunkId } from '../benchmarks/chatbot/create-pilot-snapshot';
import {
  evaluateAbstention,
  evaluateAnswer,
  evaluateAnswerCorrectness,
  evaluateConsistency,
  evaluateFaithfulness,
  evaluateCitationCoverage,
} from '../benchmarks/chatbot/evaluator';
import type { BenchmarkConfig, GoldenQuestion } from '../benchmarks/chatbot/types';

const gold: GoldenQuestion = {
  questionId: 'fixture-1',
  courseId: 'MATH1001',
  question: 'Hàm số bậc nhất có dạng nào?',
  questionType: 'definition',
  difficulty: 'easy',
  expectedAnswer: 'Hàm số bậc nhất có dạng y = ax + b, với a khác 0.',
  expectedKeyPoints: ['y = ax + b', 'a khác 0'],
  expectedDocumentIds: [1],
  expectedEvidence: ['Hàm số bậc nhất có dạng y = ax + b, với a khác 0.'],
  expectedPageNumbers: [null],
  answerable: true,
  reviewStatus: 'APPROVED',
  datasetSplit: 'development',
};

test('golden dataset is parseable and reports pending-review entries', async () => {
  const dataset = await loadDataset('benchmarks/chatbot/datasets/golden-dataset.json');
  assert.equal(dataset.datasetId, 'smart-classroom-chatbot-golden-v0');
  assert.equal(dataset.questions.length, 10);
  assert.ok(dataset.questions.every((question) => question.reviewStatus === 'PENDING_REVIEW'));
  const errors = validateDataset(dataset);
  assert.ok(errors.some((error) => error.includes('reviewStatus must be APPROVED')));
});

test('dataset schema is valid JSON', async () => {
  const schema = JSON.parse(await readFile('benchmarks/chatbot/datasets/golden-dataset.schema.json', 'utf8'));
  assert.equal(schema.type, 'object');
  assert.ok(Array.isArray(schema.required));
});

test('dry-run plan contains no live AI calls', async () => {
  const dataset = await loadDataset('benchmarks/chatbot/datasets/golden-dataset.json');
  const config: BenchmarkConfig = {
    dataset: 'benchmarks/chatbot/datasets/golden-dataset.json',
    mode: 'end-to-end',
    repeats: 3,
    concurrency: 2,
    maxCalls: 10,
    maxTokens: 1000,
    maxBudgetUsd: 0,
    dryRun: true,
    resume: false,
    outputDir: 'benchmarks/chatbot/results',
    baseUrl: 'http://localhost:3000',
  };
  const plan = buildDryRunPlan(config, dataset);
  assert.equal(plan.aiCallsAllowed, false);
  assert.equal(plan.validQuestions, 0);
  assert.equal(plan.selectedQuestions, 0);
  assert.equal(plan.estimatedCalls.totalLiveCalls, 0);
});

test('pilot and official call estimates are explicit', () => {
  assert.deepEqual(estimateCalls(10, 3), {
    embeddingCalls: 30,
    generationCalls: 30,
    evaluationCalls: 0,
    totalLiveCalls: 60,
  });
  assert.deepEqual(estimateCalls(100, 5), {
    embeddingCalls: 500,
    generationCalls: 500,
    evaluationCalls: 0,
    totalLiveCalls: 1000,
  });
});

test('pilot call plan includes all provider call categories', () => {
  const plan = estimatePilotCalls([5, 7, 10, 14, 10, 11, 10, 14]);
  assert.equal(plan.retrievalOnlyEmbeddingQueries, 20);
  assert.equal(plan.oracleContextGenerationCalls, 60);
  assert.equal(plan.endToEndEmbeddingQueries, 60);
  assert.equal(plan.endToEndGenerationCalls, 60);
  assert.equal(plan.paraphraseEmbeddingQueries, 20);
  assert.equal(plan.paraphraseGenerationCalls, 20);
  assert.equal(plan.documentEmbeddingCalls.count, 8);
  assert.equal(plan.evaluationCalls, 0);
  assert.equal(plan.retryCalls, 0);
  assert.equal(plan.providerCallsWithoutRetries, 248);
  assert.equal(plan.providerCallsIncludingRetries, 248);
});

test('pilot draft has 20 grounded pending-review questions and matching paraphrases', async () => {
  const dataset = await loadDataset('benchmarks/chatbot/datasets/pilot-20.draft.json');
  const paraphrases = JSON.parse(await readFile(
    'benchmarks/chatbot/datasets/pilot-paraphrase.draft.json',
    'utf8',
  )) as { pairs: Array<{ questionId: string; reviewStatus: string }> };
  const inventory = JSON.parse(await readFile(
    'benchmarks/chatbot/results/chunk-inventory.json',
    'utf8',
  )) as { chunks: Array<{ chunkId: string; text: string }> };
  const chunksById = new Map(inventory.chunks.map((chunk) => [chunk.chunkId, chunk.text]));
  const counts = dataset.questions.reduce<Record<string, number>>((accumulator, question) => {
    accumulator[question.questionType] = (accumulator[question.questionType] || 0) + 1;
    return accumulator;
  }, {});

  assert.equal(dataset.questions.length, 20);
  assert.deepEqual(dataset.split, { development: 20, test: 0 });
  assert.deepEqual(counts, {
    definition: 4,
    explanation: 4,
    comparison: 3,
    application: 3,
    multi_source: 2,
    formula_table: 2,
    out_of_scope: 2,
  });
  assert.ok(dataset.questions.every((question) => question.reviewStatus === 'PENDING_REVIEW'));
  assert.equal(paraphrases.pairs.length, 20);
  assert.ok(paraphrases.pairs.every((pair) => pair.reviewStatus === 'PENDING_REVIEW'));
  for (const question of dataset.questions) {
    for (const chunkId of question.expectedChunkIds || []) {
      assert.ok(chunksById.has(chunkId), `${question.questionId} references missing chunk ${chunkId}`);
    }
    for (const evidence of question.expectedEvidence) {
      assert.ok(
        (question.expectedChunkIds || []).some((chunkId) => chunksById.get(chunkId)?.includes(evidence)),
        `${question.questionId} evidence is not present in its referenced chunks`,
      );
    }
  }
});

test('approved pilot dataset conforms to schema and stays Development-only', async () => {
  const dataset = await loadDataset('benchmarks/chatbot/datasets/pilot-20.approved.json');
  const schema = JSON.parse(await readFile(
    'benchmarks/chatbot/datasets/pilot-20.schema.json',
    'utf8',
  )) as {
    required: string[];
    properties: {
      datasetId: { const: string };
      split: { properties: { development: { const: number }; test: { const: number } } };
      questions: {
        minItems: number;
        maxItems: number;
        items: { required: string[]; properties: { questionType: { enum: string[] }; reviewStatus: { enum: string[] } } };
      };
    };
  };
  const approved = JSON.parse(await readFile(
    'benchmarks/chatbot/datasets/pilot-20.approved.json',
    'utf8',
  )) as {
    status: string;
    questions: Array<Record<string, unknown> & { answerable: boolean; datasetSplit: string }>;
  };

  assert.equal(approved.status, 'APPROVED');
  assert.equal(dataset.datasetId, schema.properties.datasetId.const);
  assert.equal(dataset.questions.length, schema.properties.questions.minItems);
  assert.equal(dataset.questions.length, schema.properties.questions.maxItems);
  assert.deepEqual(dataset.split, {
    development: schema.properties.split.properties.development.const,
    test: schema.properties.split.properties.test.const,
  });
  assert.deepEqual(validateDataset(dataset), []);
  assert.equal(approved.questions.filter((question) => question.answerable).length, 18);
  assert.equal(approved.questions.filter((question) => !question.answerable).length, 2);
  for (const question of approved.questions) {
    for (const field of schema.properties.questions.items.required) {
      assert.ok(Object.hasOwn(question, field), `${String(question.questionId)} is missing ${field}`);
    }
    assert.ok(schema.properties.questions.items.properties.questionType.enum.includes(
      String(question.questionType),
    ));
    assert.ok(schema.properties.questions.items.properties.reviewStatus.enum.includes(
      String(question.reviewStatus),
    ));
    assert.equal(question.reviewStatus, 'APPROVED');
    assert.equal(question.datasetSplit, 'development');
  }

  const runtimeMapping = JSON.parse(await readFile(
    'benchmarks/chatbot/results/approved-ingest-mapping.json',
    'utf8',
  )) as {
    status: string;
    snapshotVersion: string;
    documents: Array<{ chunks: Array<{ runtimeChunkId: string; stableChunkId: string }> }>;
    questions: Array<{ questionId: string; expectedStableChunkIds: string[]; runtimeChunkIds: string[] }>;
  };
  const runtimeChunkIds = new Set(runtimeMapping.documents.flatMap(
    (document) => document.chunks.map((chunk) => chunk.runtimeChunkId),
  ));
  const stableChunkIds = new Set(runtimeMapping.documents.flatMap(
    (document) => document.chunks.map((chunk) => chunk.stableChunkId),
  ));
  assert.equal(runtimeMapping.status, 'PREPARED_NO_EMBEDDINGS');
  assert.equal(runtimeMapping.snapshotVersion, 'pilot-primary-marketing-approved-2026-12-03-v1');
  assert.equal(runtimeMapping.documents.length, 8);
  assert.equal(runtimeChunkIds.size, 81);
  assert.equal(stableChunkIds.size, 81);
  assert.equal(runtimeMapping.questions.length, 20);
  assert.ok(runtimeMapping.questions.every((question) =>
    question.expectedStableChunkIds.every((id) => stableChunkIds.has(id)) &&
    question.runtimeChunkIds.every((id) => runtimeChunkIds.has(id))
  ));
});

test('pilot call plan remains unknown until document chunk count is available', () => {
  const plan = estimatePilotCalls(null);
  assert.equal(plan.documentEmbeddingCalls.count, null);
  assert.equal(plan.providerCallsWithoutRetries, null);
  assert.equal(plan.providerCallsIncludingRetries, null);
});

test('stable pilot chunk references are deterministic and versioned by source identity', () => {
  const identity = {
    snapshotVersion: 'pilot-primary-v1',
    fileName: 'chapter.pdf',
    documentSha256: 'document-hash',
    chunkIndex: 2,
    chunkSha256: 'chunk-hash',
  };
  const first = createStableChunkId(identity);
  assert.equal(createStableChunkId(identity), first);
  assert.notEqual(createStableChunkId({ ...identity, chunkIndex: 3 }), first);
  assert.notEqual(createStableChunkId({ ...identity, chunkSha256: 'changed-chunk' }), first);
  assert.notEqual(createStableChunkId({ ...identity, snapshotVersion: 'pilot-primary-v2' }), first);
});

test('answer correctness scores complete key points', () => {
  assert.equal(evaluateAnswerCorrectness(
    'Hàm số bậc nhất có dạng y = ax + b, với a khác 0.',
    gold,
  ), 1);
  assert.equal(evaluateAnswerCorrectness('Hàm số có dạng y = ax + b.', gold), 0.5);
});

test('faithfulness distinguishes supported and unsupported claims', () => {
  const supported = evaluateFaithfulness(
    'Hàm số bậc nhất có dạng y = ax + b, với a khác 0.',
    ['Hàm số bậc nhất có dạng y = ax + b, với a khác 0.'],
  );
  assert.equal(supported.supported >= 1, true);
  assert.equal(supported.unsupportedRate, 0);

  const unsupported = evaluateFaithfulness(
    'Hàm số luôn có hai cực trị.',
    ['Hàm số bậc nhất có dạng y = ax + b, với a khác 0.'],
  );
  assert.ok(unsupported.unsupportedRate > 0);
});

test('consistency is based on conclusions and key points, not text similarity', () => {
  assert.equal(evaluateConsistency([
    'Hàm số bậc nhất là y = ax + b với a khác 0.',
  ], gold), 1);
});

test('abstention accuracy handles answerable and out-of-scope questions', () => {
  assert.equal(evaluateAbstention(
    'Tài liệu hiện tại chưa cung cấp thông tin phù hợp để trả lời câu hỏi này.',
    gold,
  ), false);
  assert.equal(evaluateAbstention(
    'Tài liệu hiện tại chưa cung cấp thông tin phù hợp để trả lời câu hỏi này.',
    { ...gold, answerable: false },
  ), true);
});

test('citation coverage is zero without actual references', () => {
  const record = createFixtureRecord(
    gold,
    1,
    'end-to-end',
    'Hàm số luôn có hai cực trị.',
  );
  assert.equal(evaluateCitationCoverage(record), 0);
  assert.equal(evaluateAnswer(record, gold).hallucinated, true);
});
