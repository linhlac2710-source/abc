import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertPilotBudgetApproved,
  assertPilotCallLimit,
  auditReusableVectors,
  buildPilotDryRun,
  validateBenchmarkTarget,
  writePilotArtifacts,
} from '../benchmarks/chatbot/pilot-runner';
import { calculateTokenWindowWaitMs } from '../benchmarks/chatbot/live-runner';
import { createFixtureRecord, loadDataset, persistJsonl } from '../benchmarks/chatbot/runner';
import type { PilotInputs, PilotMapping } from '../benchmarks/chatbot/pilot-runner';
import type { GoldenDataset } from '../benchmarks/chatbot/types';

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const readJson = async <T>(file: string): Promise<T> =>
  JSON.parse(await readFile(file, 'utf8')) as T;

const loadPilotInputs = async (): Promise<PilotInputs> => {
  const [dataset, paraphrases, mapping, inventory, smokeManifest, smokeApiUsage] = await Promise.all([
    readJson<GoldenDataset & { status: string }>('benchmarks/chatbot/datasets/pilot-20.approved.json'),
    readJson<PilotInputs['paraphrases']>('benchmarks/chatbot/datasets/pilot-paraphrase.approved.json'),
    readJson<PilotMapping>('benchmarks/chatbot/results/approved-ingest-mapping.json'),
    readJson<{ chunks: PilotInputs['inventoryChunks'] }>('benchmarks/chatbot/results/chunk-inventory.json'),
    readJson<PilotInputs['smoke']['manifest']>('benchmarks/chatbot/results/pilot-smoke-v0/run-manifest.json'),
    readJson<PilotInputs['smoke']['apiUsage']>('benchmarks/chatbot/results/pilot-smoke-v0/api-usage.json'),
  ]);
  return {
    dataset,
    paraphrases,
    mapping,
    inventoryChunks: inventory.chunks,
    vectorAudit: {
      database: 'smart_classroom_benchmark',
      runtimeRole: 'smart_classroom_benchmark_app',
      snapshotVersion: mapping.snapshotVersion,
      snapshotSha256: mapping.snapshotSha256,
      embeddingModel: 'gemini-embedding-001',
      vectorCount: 81,
      vectorDimension: 3072,
      uniqueVectorIds: 81,
      finiteVectors: 81,
      matchedContentHashes: 81,
      matchedDocumentMappings: 81,
      matchedFingerprints: 81,
      documentCount: 8,
    },
    smoke: { manifest: smokeManifest, apiUsage: smokeApiUsage },
    generatedAt: '2026-12-09T00:00:00.000Z',
  };
};

test('pilot dry-run plans exactly 160 evaluation runs and 240 provider calls without results', async () => {
  const { manifest, artifactFiles } = buildPilotDryRun(await loadPilotInputs());
  assert.equal(manifest.evaluationPlan.totalRuns, 160);
  assert.deepEqual(manifest.providerCalls.planned, {
    embedding: 100,
    generation: 140,
    total: 240,
    documentEmbedding: 0,
  });
  assert.equal(manifest.providerCalls.executed, 0);
  assert.equal(manifest.providerCalls.liveExecutionImplemented, false);
  const retrieval = artifactFiles['retrieval-results.json'] as { plannedRuns: unknown[]; results: unknown[] };
  const oracle = artifactFiles['oracle-results.json'] as { plannedRuns: unknown[]; results: unknown[] };
  const endToEnd = artifactFiles['end-to-end-results.json'] as {
    plannedRuns: Array<{ conversationId: string }>;
    results: unknown[];
  };
  const paraphrases = artifactFiles['paraphrase-results.json'] as { plannedRuns: unknown[]; results: unknown[] };
  assert.equal(retrieval.plannedRuns.length, 20);
  assert.equal(oracle.plannedRuns.length, 60);
  assert.equal(endToEnd.plannedRuns.length, 60);
  assert.equal(paraphrases.plannedRuns.length, 20);
  assert.equal(new Set(endToEnd.plannedRuns.map((run) => run.conversationId)).size, 60);
  assert.ok([retrieval, oracle, endToEnd, paraphrases].every((item) => item.results.length === 0));
});

test('pilot plan requires matching approved paraphrases and preserves unanswerable checks', async () => {
  const inputs = await loadPilotInputs();
  const plan = buildPilotDryRun(inputs);
  const oracle = plan.artifactFiles['oracle-results.json'] as {
    plannedRuns: Array<{ questionId: string; answerable: boolean; context: string; answer: null }>;
  };
  const unanswered = oracle.plannedRuns.filter((run) => run.questionId === 'PILOT-019' || run.questionId === 'PILOT-020');
  assert.equal(unanswered.length, 6);
  assert.ok(unanswered.every((run) => !run.answerable && run.context === '' && run.answer === null));
  assert.equal(inputs.paraphrases.pairs.length, 20);
});

test('benchmark target validation rejects non-isolated databases', () => {
  assert.deepEqual(
    validateBenchmarkTarget('postgres://smart_classroom_benchmark_app:test@localhost:5432/smart_classroom_benchmark'),
    { database: 'smart_classroom_benchmark', runtimeRole: 'smart_classroom_benchmark_app' },
  );
  assert.throws(
    () => validateBenchmarkTarget('postgres://app:test@localhost:5432/smart_classroom'),
    /isolated local benchmark database/,
  );
  assert.throws(
    () => validateBenchmarkTarget('postgres://smart_classroom_benchmark_app:test@remote.example:5432/smart_classroom_benchmark'),
    /isolated local benchmark database/,
  );
});

test('vector reuse rejects corrupt, unmapped, and wrong-dimension vectors', async () => {
  const { mapping, inventoryChunks } = await loadPilotInputs();
  const chunksByOfflineId = new Map(inventoryChunks.map((chunk) => [chunk.chunkId, chunk]));
  const documents = mapping.documents.map((document) => {
    const chunks = document.chunks.map((mapped) => {
      const source = chunksByOfflineId.get(mapped.offlineChunkId);
      if (!source) throw new Error('Missing fixture chunk.');
      return { id: mapped.runtimeChunkId, index: mapped.chunkIndex, text: source.text };
    });
    const extractedText = chunks.map((chunk) => chunk.text).join('\n');
    return {
      id: document.runtimeDocumentId,
      file_name: document.fileName,
      extracted_text: extractedText,
      embedding_status: 'ready',
      chunks,
    };
  });
  const documentById = new Map(documents.map((document) => [document.id, document]));
  const vectors = mapping.documents.flatMap((document) => document.chunks.map((mapped) => {
    const stored = documentById.get(document.runtimeDocumentId);
    if (!stored) throw new Error('Missing fixture document.');
    const chunk = stored.chunks.find((item) => item.id === mapped.runtimeChunkId);
    if (!chunk) throw new Error('Missing fixture runtime chunk.');
    return {
      document_id: document.runtimeDocumentId,
      file_name: document.fileName,
      chunk_id: mapped.runtimeChunkId,
      chunk_index: mapped.chunkIndex,
      text: chunk.text,
      vector: new Array(3072).fill(0.25),
      fingerprint: digest(stored.extracted_text),
    };
  }));
  const audit = auditReusableVectors({ lessonDocuments: documents, aiVectors: vectors }, mapping);
  assert.equal(audit.vectorCount, 81);
  assert.equal(audit.matchedContentHashes, 81);
  const advancedVector = {
    ...vectors[0],
    chunk_id: 'advanced-index-fixture',
    pipeline_version: 'advanced-v1' as const,
  };
  const auditWithAdvancedIndex = auditReusableVectors({
    lessonDocuments: documents,
    aiVectors: [...vectors, advancedVector],
  }, mapping);
  assert.equal(auditWithAdvancedIndex.vectorCount, 81);
  assert.throws(
    () => auditReusableVectors({
      lessonDocuments: documents,
      aiVectors: vectors.map((vector, index) => index === 0
        ? { ...vector, vector: [Number.NaN] }
        : vector),
    }, mapping),
    /do not match approved content and mapping/,
  );
});

test('hard call limit and budget guards fail closed', () => {
  assertPilotCallLimit(240);
  assert.throws(() => assertPilotCallLimit(241), /hard limit of 240/);
  assert.throws(() => assertPilotCallLimit(20, 20), /hard limit of 240/);
  assertPilotBudgetApproved(0.5, 1);
  assert.throws(() => assertPilotBudgetApproved(0.5, null), /not approved/);
  assert.throws(() => assertPilotBudgetApproved(1.1, 1), /exceeds the approved budget/);
});

test('rolling token-rate guard waits for capacity and rejects an oversized request', () => {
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

test('dry-run artifacts persist incrementally and refuse to overwrite existing files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'pilot-artifact-test-'));
  const outputDirectory = path.join(directory, 'pilot-v0');
  try {
    await writePilotArtifacts(outputDirectory, { 'run-manifest.json': { status: 'DRY_RUN' } });
    await assert.rejects(
      writePilotArtifacts(outputDirectory, { 'run-manifest.json': { status: 'OVERWRITE' } }),
    );
    const manifest = await readJson<{ status: string }>(path.join(outputDirectory, 'run-manifest.json'));
    assert.equal(manifest.status, 'DRY_RUN');

    const dataset = await loadDataset('benchmarks/chatbot/datasets/pilot-20.approved.json');
    const record = createFixtureRecord(dataset.questions[0], 1, 'end-to-end');
    await persistJsonl(outputDirectory, 'incremental-test', [record]);
    await persistJsonl(outputDirectory, 'incremental-test', [
      record,
      createFixtureRecord(dataset.questions[0], 2, 'end-to-end'),
    ], true);
    const lines = (await readFile(path.join(outputDirectory, 'incremental-test.jsonl'), 'utf8'))
      .trim()
      .split(/\r?\n/);
    assert.equal(lines.length, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
