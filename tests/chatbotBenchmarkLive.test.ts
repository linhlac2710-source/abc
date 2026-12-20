import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadDataset } from '../benchmarks/chatbot/runner';
import {
  calculateTokenWindowWaitMs,
  runSmokeBenchmark,
  validateBenchmarkEnvironment,
} from '../benchmarks/chatbot/live-runner';
import type {
  SmokeDocument,
  SmokeMapping,
  SmokeProvider,
  SmokeState,
} from '../benchmarks/chatbot/live-runner';
import type { GoldenDataset } from '../benchmarks/chatbot/types';

const loadFixtures = async () => {
  const dataset = await loadDataset('benchmarks/chatbot/datasets/pilot-20.approved.json') as
    GoldenDataset & { status: string };
  const mapping = JSON.parse(await readFile(
    'benchmarks/chatbot/results/approved-ingest-mapping.json',
    'utf8',
  )) as SmokeMapping;
  const inventory = JSON.parse(await readFile(
    'benchmarks/chatbot/results/chunk-inventory.json',
    'utf8',
  )) as { chunks: Array<{ chunkId: string; text: string }> };
  const chunksById = new Map(inventory.chunks.map((chunk) => [chunk.chunkId, chunk.text]));
  const documents: SmokeDocument[] = mapping.documents.map((document) => {
    const chunks = document.chunks.map((chunk, index) => {
      const actualText = chunksById.get(chunk.offlineChunkId);
      if (!actualText) throw new Error(`Missing offline text for chunk ${chunk.runtimeChunkId}`);
      return {
        id: chunk.runtimeChunkId,
        index: chunk.chunkIndex ?? index,
        text: actualText,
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
  return {
    dataset,
    mapping,
    state: { lessonDocuments: documents, aiVectors: [] } satisfies SmokeState,
  };
};

const mockProvider = (options: { failAt?: number; withoutUsage?: boolean } = {}) => {
  let requests = 0;
  let activeRequests = 0;
  let maxConcurrency = 0;
  const enter = () => {
    activeRequests += 1;
    maxConcurrency = Math.max(maxConcurrency, activeRequests);
  };
  const leave = () => { activeRequests -= 1; };
  const provider: SmokeProvider = {
    async embed(texts) {
      enter();
      requests += 1;
      try {
        if (requests === options.failAt) throw new Error('mock provider failure');
        return {
          value: texts.map(() => [1, 0]),
          usage: null,
        };
      } finally {
        leave();
      }
    },
    async generate() {
      enter();
      requests += 1;
      try {
        if (requests === options.failAt) throw new Error('mock provider failure');
        return {
          value: 'Marketing là hoạt động tạo ra và thúc đẩy trao đổi nhằm thỏa mãn nhu cầu và mong muốn.',
          usage: options.withoutUsage ? null : { inputTokens: 200, outputTokens: 30 },
        };
      } finally {
        leave();
      }
    },
  };
  return { provider, requestCount: () => requests, maxConcurrency: () => maxConcurrency };
};

const runFixture = async (
  options: {
    failAt?: number;
    withoutUsage?: boolean;
    datasetStatus?: string;
    snapshotVersion?: string;
    maxCalls?: number;
    quotaVerified?: boolean;
    embeddingTpm?: number;
  } = {},
) => {
  const { dataset, mapping, state } = await loadFixtures();
  if (options.datasetStatus) dataset.status = options.datasetStatus;
  if (options.snapshotVersion) mapping.snapshotVersion = options.snapshotVersion;
  const { provider, requestCount, maxConcurrency } = mockProvider(options);
  const outputDirectory = await mkdtemp(path.join(os.tmpdir(), 'benchmark-smoke-'));
  let persistedWrites = 0;
  try {
    const result = await runSmokeBenchmark({
      provider,
      state,
      dataset,
      mapping,
      persistState: async () => { persistedWrites += 1; },
      outputDirectory,
      generationModel: 'gemini-3.5-flash-lite',
      embeddingModel: 'gemini-embedding-001',
      quotaVerified: options.quotaVerified ?? true,
      generationRpm: 60_000,
      generationTpm: 1_000_000,
      generationRpdRemaining: 6,
      embeddingRpm: 60_000,
      embeddingTpm: options.embeddingTpm ?? 1_000_000,
      embeddingRpdRemaining: 14,
      apiKeyToRedact: 'mock-present',
      maxCalls: options.maxCalls ?? 20,
    });
    return { result, requestCount, maxConcurrency, persistedWrites, outputDirectory };
  } catch (error) {
    return { error, requestCount, maxConcurrency, persistedWrites, outputDirectory };
  }
};

test('benchmark environment rejects missing key and non-benchmark DB targets', () => {
  const errors = validateBenchmarkEnvironment({
    GEMINI_MODEL: 'gemini-3.5-flash-lite',
    GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
    BENCHMARK_DATABASE_URL: 'postgres://smart_classroom_benchmark_app@localhost:5432/smart_classroom',
    BENCHMARK_EXPECTED_DATABASE: 'smart_classroom_benchmark',
    BENCHMARK_AI_FILES_DIR: 'test',
  });
  assert.ok(errors.some((error) => error.includes('GEMINI_API_KEY')));
  assert.ok(errors.some((error) => error.includes('approved local benchmark database')));
  assert.ok(errors.some((error) => error.includes('quota has not been explicitly verified')));
});

test('mock Smoke run is serial, capped at 20 calls, persists each embedding batch and records usage', async () => {
  const run = await runFixture();
  try {
    assert.ok('result' in run);
    assert.ok(run.result);
    assert.equal(run.result.providerCalls, 20);
    assert.equal(run.requestCount(), 20);
    assert.equal(run.maxConcurrency(), 1);
    assert.equal(run.persistedWrites, 16);
    const embedding = JSON.parse(await readFile(
      path.join(run.outputDirectory, 'embedding-results.json'),
      'utf8',
    )) as { status: string; vectors: number; vectorDimension: number };
    assert.equal(embedding.status, 'SUCCEEDED');
    assert.equal(embedding.vectors, 81);
    assert.equal(embedding.vectorDimension, 2);
    const usage = JSON.parse(await readFile(
      path.join(run.outputDirectory, 'api-usage.json'),
      'utf8',
    )) as {
      providerCalls: number;
      retryAttempts: number;
      reportedGenerationOutputTokens: number;
      embeddingUsage: string;
    };
    assert.equal(usage.providerCalls, 20);
    assert.equal(usage.retryAttempts, 0);
    assert.equal(usage.reportedGenerationOutputTokens, 180);
    assert.match(usage.embeddingUsage, /UNKNOWN/);
    const manifest = JSON.parse(await readFile(
      path.join(run.outputDirectory, 'run-manifest.json'),
      'utf8',
    )) as { estimate: { estimatedCostUsd: number; estimatedInputTokens: number; estimatedOutputTokens: number } };
    assert.ok(manifest.estimate.estimatedCostUsd < 1);
    assert.ok(manifest.estimate.estimatedInputTokens < 100_000);
    assert.ok(manifest.estimate.estimatedOutputTokens < 20_000);
  } finally {
    await rm(run.outputDirectory, { recursive: true, force: true });
  }
});

test('missing provider usage metadata stays UNKNOWN instead of using estimates as actual', async () => {
  const run = await runFixture({ withoutUsage: true });
  try {
    assert.ok('result' in run);
    const usage = JSON.parse(await readFile(
      path.join(run.outputDirectory, 'api-usage.json'),
      'utf8',
    )) as {
      reportedGenerationInputTokens: number | null;
      reportedGenerationOutputTokens: number | null;
      usageStatus: string;
      estimatedInputTokens: number;
    };
    assert.equal(usage.reportedGenerationInputTokens, null);
    assert.equal(usage.reportedGenerationOutputTokens, null);
    assert.equal(usage.usageStatus, 'PARTIAL_OR_UNAVAILABLE');
    assert.ok(usage.estimatedInputTokens > 0);
  } finally {
    await rm(run.outputDirectory, { recursive: true, force: true });
  }
});

test('unapproved dataset, wrong snapshot and wrong call cap fail before provider calls', async () => {
  const unapproved = await runFixture({ datasetStatus: 'DRAFT' });
  try {
    assert.ok('error' in unapproved);
    assert.equal(unapproved.requestCount(), 0);
  } finally {
    await rm(unapproved.outputDirectory, { recursive: true, force: true });
  }

  const wrongSnapshot = await runFixture({ snapshotVersion: 'draft-snapshot' });
  try {
    assert.ok('error' in wrongSnapshot);
    assert.equal(wrongSnapshot.requestCount(), 0);
  } finally {
    await rm(wrongSnapshot.outputDirectory, { recursive: true, force: true });
  }

  const wrongCap = await runFixture({ maxCalls: 19 });
  try {
    assert.ok('error' in wrongCap);
    assert.equal(wrongCap.requestCount(), 0);
  } finally {
    await rm(wrongCap.outputDirectory, { recursive: true, force: true });
  }
});

test('unverified or insufficient provider quota fails before any provider call', async () => {
  const unverified = await runFixture({ quotaVerified: false });
  try {
    assert.ok('error' in unverified);
    assert.match((unverified.error as Error).message, /quota is missing or insufficient/);
    assert.equal(unverified.requestCount(), 0);
  } finally {
    await rm(unverified.outputDirectory, { recursive: true, force: true });
  }
});

test('token-per-minute guard computes rolling-window waits and rejects oversized requests', () => {
  const wait = calculateTokenWindowWaitMs([
    { sentAt: 0, tokens: 30_000 },
    { sentAt: 30_000, tokens: 30_000 },
  ], 30_000, 30_000, 100_000);
  assert.equal(wait, 30_000);
  assert.throws(
    () => calculateTokenWindowWaitMs([], 0, 81, 100),
    /exceeds the safe per-minute token allowance/,
  );
});

test('embedding TPM guard blocks a request whose conservative size exceeds its safe window', async () => {
  const run = await runFixture({ embeddingTpm: 1_000 });
  try {
    assert.ok('error' in run);
    assert.match((run.error as Error).message, /exceeds the conservative TPM-safe window/);
    assert.equal(run.requestCount(), 0);
  } finally {
    await rm(run.outputDirectory, { recursive: true, force: true });
  }
});

test('provider failure is counted once, persisted, and stops all later phases without retry', async () => {
  const run = await runFixture({ failAt: 9 });
  try {
    assert.ok('error' in run);
    assert.equal(run.requestCount(), 9);
    assert.match((run.error as Error).message, /mock provider failure/);
    const usage = JSON.parse(await readFile(
      path.join(run.outputDirectory, 'api-usage.json'),
      'utf8',
    )) as { providerCalls: number; requests: Array<{ status: string }> };
    assert.equal(usage.providerCalls, 9);
    assert.equal(usage.requests.at(-1)?.status, 'failed');
    const summary = JSON.parse(await readFile(
      path.join(run.outputDirectory, 'summary.json'),
      'utf8',
    )) as { status: string; providerCalls: number };
    assert.equal(summary.status, 'FAILED_STOPPED');
    assert.equal(summary.providerCalls, 9);
  } finally {
    await rm(run.outputDirectory, { recursive: true, force: true });
  }
});
