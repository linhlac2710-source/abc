import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildRagContext,
  buildRagPrompt,
  RAG_SYSTEM_INSTRUCTION,
} from '../../src/server/ragChat';
import type { RagChunk } from '../../src/server/ragChat';
import type { GoldenDataset, GoldenQuestion } from './types';

const expectedDatabase = 'smart_classroom_benchmark';
const expectedRole = 'smart_classroom_benchmark_app';
const expectedSnapshot = 'pilot-primary-marketing-approved-2026-12-03-v1';
const expectedSnapshotSha256 = '8f1595a6ca42c11ff88d14763c7ca55e2ed69af12202f2564c26522070db3381';
const expectedEmbeddingModel = 'gemini-embedding-001';
const expectedGenerationModel = 'gemini-3.5-flash-lite';
const questionCount = 20;
const repeats = 3;
const topK = 6;

export const PILOT_CALL_LIMIT = 240;

export interface PilotMapping {
  snapshotVersion: string;
  snapshotSha256: string;
  documents: Array<{
    runtimeDocumentId: number;
    fileName: string;
    sha256: string;
    chunks: Array<{
      runtimeChunkId: string;
      offlineChunkId: string;
      stableChunkId: string;
      chunkIndex: number;
      textSha256: string;
    }>;
  }>;
  questions: Array<{
    questionId: string;
    expectedStableChunkIds: string[];
    runtimeChunkIds: string[];
  }>;
}

export interface PilotParaphraseDataset {
  status: string;
  pairs: Array<{
    pairId: string;
    questionId: string;
    originalQuestion: string;
    paraphrase: string;
    reviewStatus: string;
  }>;
}

export interface PilotVectorAudit {
  database: string;
  runtimeRole: string;
  snapshotVersion: string;
  snapshotSha256: string;
  embeddingModel: string;
  vectorCount: number;
  vectorDimension: number;
  uniqueVectorIds: number;
  finiteVectors: number;
  matchedContentHashes: number;
  matchedDocumentMappings: number;
  matchedFingerprints: number;
  documentCount: number;
}

export interface PilotSmokeReference {
  manifest: {
    models: { generation: string; embedding: string };
    pricingUsdPerMillionTokens: {
      generationInput: number;
      generationOutput: number;
      embeddingInput: number;
    };
    pricingSource: { checkedAt: string };
  };
  apiUsage: {
    providerCalls: number;
    retryAttempts: number;
    reportedGenerationInputTokens: number | null;
    reportedGenerationOutputTokens: number | null;
    requests: Array<{
      kind: string;
      status: string;
      reportedInputTokens: number | null;
      reportedOutputTokens: number | null;
    }>;
  };
}

export interface PilotInputs {
  dataset: GoldenDataset & { status: string };
  paraphrases: PilotParaphraseDataset;
  mapping: PilotMapping;
  inventoryChunks: Array<{
    chunkId: string;
    text: string;
    fileName: string;
    chunkIndex: number;
  }>;
  vectorAudit: PilotVectorAudit;
  smoke: PilotSmokeReference;
  generatedAt?: string;
}

export const validateBenchmarkTarget = (databaseUrl: string) => {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('Benchmark database URL is invalid.');
  }
  if (
    !['localhost', '127.0.0.1', '::1'].includes(url.hostname) ||
    (url.port && url.port !== '5432') ||
    decodeURIComponent(url.pathname.replace(/^\/+/, '')) !== expectedDatabase ||
    decodeURIComponent(url.username) !== expectedRole
  ) {
    throw new Error('Pilot requires the isolated local benchmark database and runtime role.');
  }
  return { database: expectedDatabase, runtimeRole: expectedRole };
};

export const auditReusableVectors = (
  state: {
    lessonDocuments: Array<{
      id: number;
      file_name: string;
      extracted_text: string;
      embedding_status: string;
      chunks: Array<{ id: string; index: number; text: string }>;
    }>;
    aiVectors: Array<{
      document_id: number;
      file_name: string;
      chunk_id: string;
      chunk_index: number;
      text: string;
      vector: number[];
      fingerprint: string;
      pipeline_version?: 'baseline-v0' | 'advanced-v1';
    }>;
  },
  mapping: PilotMapping,
): PilotVectorAudit => {
  if (
    mapping.snapshotVersion !== expectedSnapshot ||
    mapping.snapshotSha256 !== expectedSnapshotSha256 ||
    mapping.documents.length !== 8
  ) {
    throw new Error('Reusable vector mapping does not match the approved snapshot.');
  }
  const mappedChunks = new Map(mapping.documents.flatMap((document) =>
    document.chunks.map((chunk) => [chunk.runtimeChunkId, {
      documentId: document.runtimeDocumentId,
      fileName: document.fileName,
      chunkIndex: chunk.chunkIndex,
      textSha256: chunk.textSha256,
    }] as const)
  ));
  const documentsById = new Map(state.lessonDocuments.map((document) => [document.id, document]));
  const storedDocumentsMatch = mapping.documents.every((mappedDocument) => {
    const storedDocument = documentsById.get(mappedDocument.runtimeDocumentId);
    if (
      !storedDocument ||
      storedDocument.file_name !== mappedDocument.fileName ||
      storedDocument.embedding_status !== 'ready' ||
      storedDocument.chunks.length !== mappedDocument.chunks.length
    ) {
      return false;
    }
    return mappedDocument.chunks.every((mappedChunk) => {
      const storedChunk = storedDocument.chunks.find((chunk) => chunk.id === mappedChunk.runtimeChunkId);
      return Boolean(
        storedChunk &&
        storedChunk.index === mappedChunk.chunkIndex &&
        digest(storedChunk.text) === mappedChunk.textSha256,
      );
    });
  });
  const vectors = state.aiVectors.filter((vector) => vector.pipeline_version !== 'advanced-v1');
  const vectorIds = new Set(vectors.map((vector) => vector.chunk_id));
  const dimensions = new Set(vectors.map((vector) => vector.vector.length));
  const finiteVectors = vectors.filter((vector) =>
    vector.vector.length === 3072 && vector.vector.every(Number.isFinite)
  ).length;
  const matchedContentHashes = vectors.filter((vector) => {
    const mapped = mappedChunks.get(vector.chunk_id);
    const document = documentsById.get(vector.document_id);
    const chunk = document?.chunks.find((item) => item.id === vector.chunk_id);
    return Boolean(
      mapped &&
      chunk &&
      digest(chunk.text) === mapped.textSha256 &&
      digest(vector.text) === mapped.textSha256,
    );
  }).length;
  const matchedDocumentMappings = vectors.filter((vector) => {
    const mapped = mappedChunks.get(vector.chunk_id);
    return Boolean(
      mapped &&
      vector.document_id === mapped.documentId &&
      vector.file_name === mapped.fileName &&
      vector.chunk_index === mapped.chunkIndex,
    );
  }).length;
  const matchedFingerprints = vectors.filter((vector) => {
    const document = documentsById.get(vector.document_id);
    return Boolean(
      document &&
      vector.fingerprint === digest(document.extracted_text),
    );
  }).length;
  if (
    state.lessonDocuments.length !== 8 ||
    !storedDocumentsMatch ||
    vectors.length !== 81 ||
    vectorIds.size !== 81 ||
    dimensions.size !== 1 ||
    !dimensions.has(3072) ||
    finiteVectors !== 81 ||
    matchedContentHashes !== 81 ||
    matchedDocumentMappings !== 81 ||
    matchedFingerprints !== 81 ||
    mappedChunks.size !== 81
  ) {
    throw new Error('Benchmark vectors are incomplete or do not match approved content and mapping.');
  }
  return {
    database: expectedDatabase,
    runtimeRole: expectedRole,
    snapshotVersion: mapping.snapshotVersion,
    snapshotSha256: mapping.snapshotSha256,
    embeddingModel: expectedEmbeddingModel,
    vectorCount: vectors.length,
    vectorDimension: 3072,
    uniqueVectorIds: vectorIds.size,
    finiteVectors,
    matchedContentHashes,
    matchedDocumentMappings,
    matchedFingerprints,
    documentCount: state.lessonDocuments.length,
  };
};

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const estimateTokens = (text: string) => Math.ceil(text.length / 2);
const escapeCsv = (value: string) => `"${value.replaceAll('"', '""')}"`;

const validateInputs = (inputs: PilotInputs) => {
  const { dataset, paraphrases, mapping, vectorAudit, smoke } = inputs;
  if (
    dataset.status !== 'APPROVED' ||
    dataset.questions.length !== questionCount ||
    dataset.questions.some((question) => question.reviewStatus !== 'APPROVED') ||
    dataset.questions.filter((question) => question.answerable).length !== 18 ||
    dataset.questions.filter((question) => !question.answerable).length !== 2
  ) {
    throw new Error('Pilot requires the approved 20-question dataset with 18 answerable and 2 unanswerable items.');
  }
  if (
    paraphrases.status !== 'APPROVED' ||
    paraphrases.pairs.length !== questionCount ||
    paraphrases.pairs.some((pair) => pair.reviewStatus !== 'APPROVED')
  ) {
    throw new Error('Pilot requires 20 approved paraphrase pairs.');
  }
  const questionIds = new Set(dataset.questions.map((question) => question.questionId));
  const paraphraseQuestionIds = new Set(paraphrases.pairs.map((pair) => pair.questionId));
  if (
    questionIds.size !== questionCount ||
    paraphraseQuestionIds.size !== questionCount ||
    [...questionIds].some((id) => !paraphraseQuestionIds.has(id))
  ) {
    throw new Error('Question and paraphrase IDs must match one-to-one.');
  }
  if (
    mapping.snapshotVersion !== expectedSnapshot ||
    mapping.snapshotSha256 !== expectedSnapshotSha256 ||
    mapping.documents.length !== 8 ||
    mapping.documents.reduce((count, document) => count + document.chunks.length, 0) !== 81 ||
    mapping.questions.length !== questionCount
  ) {
    throw new Error('Pilot evidence mapping does not match the approved 81-chunk snapshot.');
  }
  const mappedQuestions = new Map(mapping.questions.map((question) => [question.questionId, question]));
  const stableIdByOfflineId = new Map(mapping.documents.flatMap((document) =>
    document.chunks.map((chunk) => [chunk.offlineChunkId, chunk.stableChunkId] as const)
  ));
  if (dataset.questions.some((question) => {
    const mapped = mappedQuestions.get(question.questionId);
    const expectedStable = (question.expectedChunkIds ?? []).map((id) => stableIdByOfflineId.get(id));
    return !mapped ||
      expectedStable.length !== mapped.expectedStableChunkIds.length ||
      expectedStable.some((id, index) => id !== mapped.expectedStableChunkIds[index]) ||
      question.answerable !== (mapped.runtimeChunkIds.length > 0);
  })) {
    throw new Error('Approved question evidence does not match the exact runtime chunk mapping.');
  }
  if (
    vectorAudit.database !== expectedDatabase ||
    vectorAudit.runtimeRole !== expectedRole ||
    vectorAudit.snapshotVersion !== mapping.snapshotVersion ||
    vectorAudit.snapshotSha256 !== mapping.snapshotSha256 ||
    vectorAudit.embeddingModel !== expectedEmbeddingModel ||
    vectorAudit.vectorCount !== 81 ||
    vectorAudit.vectorDimension !== 3072 ||
    vectorAudit.uniqueVectorIds !== 81 ||
    vectorAudit.finiteVectors !== 81 ||
    vectorAudit.matchedContentHashes !== 81 ||
    vectorAudit.matchedDocumentMappings !== 81 ||
    vectorAudit.matchedFingerprints !== 81 ||
    vectorAudit.documentCount !== 8
  ) {
    throw new Error('Pilot cannot reuse vectors until database, model, dimension, hashes, and mapping are verified.');
  }
  if (
    smoke.manifest.models.embedding !== expectedEmbeddingModel ||
    smoke.manifest.models.generation !== expectedGenerationModel ||
    smoke.apiUsage.providerCalls !== 20 ||
    smoke.apiUsage.retryAttempts !== 0 ||
    smoke.apiUsage.requests.length !== 20 ||
    smoke.apiUsage.requests.some((request) => request.status !== 'succeeded')
  ) {
    throw new Error('Smoke artifacts do not identify the approved Baseline V0 models and completed run.');
  }
  const paraphrasesById = new Map(paraphrases.pairs.map((pair) => [pair.questionId, pair]));
  if (dataset.questions.some((question) => {
    const pair = paraphrasesById.get(question.questionId);
    return !pair || pair.originalQuestion !== question.question;
  })) {
    throw new Error('Approved paraphrase pairs do not match the original question text.');
  }
};

const makeChunk = (
  fileName: string,
  chunkId: string,
  chunkIndex: number,
  text: string,
): RagChunk => ({
  document_id: 0,
  lesson_id: 0,
  class_id: 0,
  subject_id: 'MARKETING',
  file_name: fileName,
  chunk_id: chunkId,
  chunk_index: chunkIndex,
  text,
  vector: [],
  fingerprint: '',
  updated_at: '',
});

const makeOracleContext = (
  question: GoldenQuestion,
  mapping: PilotMapping,
  chunksByOfflineId: Map<string, PilotInputs['inventoryChunks'][number]>,
) => {
  const questionMapping = mapping.questions.find((item) => item.questionId === question.questionId);
  if (!questionMapping) throw new Error(`Missing evidence mapping for ${question.questionId}.`);
  const allMappingChunks = new Map(mapping.documents.flatMap((document) =>
    document.chunks.map((chunk) => [chunk.runtimeChunkId, {
      ...chunk,
      fileName: document.fileName,
    }] as const)
  ));
  return questionMapping.runtimeChunkIds.map((id) => {
    const mapped = allMappingChunks.get(id);
    const chunk = mapped ? chunksByOfflineId.get(mapped.offlineChunkId) : undefined;
    if (!mapped || !chunk || chunk.chunkIndex !== mapped.chunkIndex || chunk.fileName !== mapped.fileName) {
      throw new Error(`Missing or mismatched offline text for evidence chunk ${id}.`);
    }
    return {
      chunkId: id,
      offlineChunkId: mapped.offlineChunkId,
      stableChunkId: mapped.stableChunkId,
      fileName: mapped.fileName,
      chunkIndex: mapped.chunkIndex,
      text: chunk.text,
      contextChunk: makeChunk(mapped.fileName, id, mapped.chunkIndex, chunk.text),
    };
  });
};

const buildUsageEstimate = (inputs: PilotInputs) => {
  const { dataset, paraphrases, inventoryChunks, mapping, smoke } = inputs;
  const chunksByOfflineId = new Map(inventoryChunks.map((chunk) => [chunk.chunkId, chunk]));
  const paraphrasesById = new Map(paraphrases.pairs.map((pair) => [pair.questionId, pair]));
  const embeddingQueries = [
    ...dataset.questions.map((question) => question.question),
    ...dataset.questions.flatMap((question) => [question.question, question.question]),
    ...paraphrases.pairs.map((pair) => pair.paraphrase),
  ];
  const embeddingInputTokens = embeddingQueries.reduce(
    (total, question) => total + estimateTokens(`query: ${question}`),
    0,
  );
  const maximumEmbeddingRequestBytes = Math.max(...embeddingQueries.map((question) =>
    Buffer.byteLength(`query: ${question}`, 'utf8')
  ));
  const chunksByLength = [...inventoryChunks]
    .sort((left, right) => right.text.length - left.text.length)
    .slice(0, topK)
    .map((chunk, index) => ({
      chunk: makeChunk(chunk.fileName, `estimate-${index}`, chunk.chunkIndex, chunk.text),
      similarity: 1,
    }));
  const maximumContext = buildRagContext(chunksByLength);
  const noContextInput = (question: string) =>
    estimateTokens(`${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question, '')}`);
  const maximumContextInput = (question: string) =>
    estimateTokens(`${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question, maximumContext)}`);
  const generationInputRanges = dataset.questions.map((question) => {
    const pair = paraphrasesById.get(question.questionId);
    if (!pair) throw new Error(`Missing paraphrase for ${question.questionId}.`);
    const oracleChunks = makeOracleContext(question, mapping, chunksByOfflineId);
    const oracleContext = oracleChunks.map((chunk, index) =>
      `[Nguồn ${index + 1}]\nTài liệu: ${chunk.fileName}\nNội dung: ${chunk.text}`
    ).join('\n\n');
    const oraclePrompt = `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question.question, oracleContext)}`;
    const e2eMinimumPrompt = `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question.question, '')}`;
    const e2eMaximumPrompt = `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question.question, maximumContext)}`;
    const paraphraseMinimumPrompt = `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(pair.paraphrase, '')}`;
    const paraphraseMaximumPrompt = `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(pair.paraphrase, maximumContext)}`;
    return {
      oracle: estimateTokens(oraclePrompt),
      oracleRequestBytes: Buffer.byteLength(oraclePrompt, 'utf8'),
      endToEndMin: noContextInput(question.question),
      endToEndMax: maximumContextInput(question.question),
      endToEndMaximumRequestBytes: Buffer.byteLength(e2eMaximumPrompt, 'utf8') + 1024,
      paraphraseMin: noContextInput(pair.paraphrase),
      paraphraseMax: maximumContextInput(pair.paraphrase),
      paraphraseMaximumRequestBytes: Buffer.byteLength(paraphraseMaximumPrompt, 'utf8') + 1024,
      endToEndMinimumRequestBytes: Buffer.byteLength(e2eMinimumPrompt, 'utf8') + 1024,
      paraphraseMinimumRequestBytes: Buffer.byteLength(paraphraseMinimumPrompt, 'utf8') + 1024,
    };
  });
  const oracleInputTokens = generationInputRanges.reduce((total, range) => total + range.oracle * repeats, 0);
  const endToEndInputTokensMin = generationInputRanges.reduce((total, range) => total + range.endToEndMin * repeats, 0);
  const endToEndInputTokensMax = generationInputRanges.reduce((total, range) => total + range.endToEndMax * repeats, 0);
  const paraphraseInputTokensMin = generationInputRanges.reduce((total, range) => total + range.paraphraseMin, 0);
  const paraphraseInputTokensMax = generationInputRanges.reduce((total, range) => total + range.paraphraseMax, 0);
  const generationInputTokens = {
    minimum: oracleInputTokens + endToEndInputTokensMin + paraphraseInputTokensMin,
    maximum: oracleInputTokens + endToEndInputTokensMax + paraphraseInputTokensMax,
  };
  const maximumGenerationRequestBytes = Math.max(
    ...generationInputRanges.flatMap((range) => [
      range.oracleRequestBytes + 1024,
      range.endToEndMaximumRequestBytes,
      range.paraphraseMaximumRequestBytes,
    ]),
  );
  const successfulGenerationCalls = smoke.apiUsage.requests.filter((request) =>
    request.kind.includes('generation') &&
    request.status === 'succeeded' &&
    request.reportedInputTokens !== null &&
    request.reportedOutputTokens !== null
  );
  const smokeEndToEndCalls = successfulGenerationCalls.filter((request) =>
    request.kind.startsWith('end-to-end-generation:'),
  );
  const smokeEndToEndMeanInputTokens = smokeEndToEndCalls.length
    ? smokeEndToEndCalls.reduce((total, request) => total + (request.reportedInputTokens ?? 0), 0) /
      smokeEndToEndCalls.length
    : null;
  const smokeContextInputProjection = smokeEndToEndMeanInputTokens === null
    ? null
    : oracleInputTokens + Math.ceil(smokeEndToEndMeanInputTokens * 80);
  const projectedInputTokensAtSmokeContext = smokeContextInputProjection ??
    Math.ceil((generationInputTokens.minimum + generationInputTokens.maximum) / 2);
  const smokeOracleCalls = successfulGenerationCalls.filter((request) =>
    request.kind.startsWith('oracle-generation:'),
  );
  const observedOutputTokens = successfulGenerationCalls.reduce(
    (total, request) => total + (request.reportedOutputTokens ?? 0),
    0,
  );
  const observedMeanOutputTokens = successfulGenerationCalls.length
    ? observedOutputTokens / successfulGenerationCalls.length
    : null;
  const projectedOutputTokensAtSmokeMean = observedMeanOutputTokens === null
    ? null
    : Math.ceil(observedMeanOutputTokens * 140);
  const projectedOutputTokensAtExistingReserve = 140 * 1024;
  const pricing = smoke.manifest.pricingUsdPerMillionTokens;
  const estimatedCostUsd = {
    minimum: (
      embeddingInputTokens * pricing.embeddingInput +
      generationInputTokens.minimum * pricing.generationInput +
      (projectedOutputTokensAtSmokeMean ?? 0) * pricing.generationOutput
    ) / 1_000_000,
    representativeAtSmokeOutputMean: projectedOutputTokensAtSmokeMean === null
      ? null
      : (
        embeddingInputTokens * pricing.embeddingInput +
        projectedInputTokensAtSmokeContext * pricing.generationInput +
        projectedOutputTokensAtSmokeMean * pricing.generationOutput
      ) / 1_000_000,
    conservative: (
      embeddingInputTokens * pricing.embeddingInput +
      generationInputTokens.maximum * pricing.generationInput +
      projectedOutputTokensAtExistingReserve * pricing.generationOutput
    ) / 1_000_000,
  };
  return {
    method: {
      inputTokens: 'Approximation using UTF-16 character count / 2, the unchanged Baseline V0 prompt, exact approved Oracle evidence text, empty-context lower bound, and six longest corpus chunks as a conservative E2E/paraphrase context bound.',
      outputTokens: 'Smoke mean is projected from the 6 successful Smoke generation responses (actual usage metadata); conservative reserve uses the Smoke runner allowance of 1,024 output tokens per generation.',
      cost: 'Estimated only using Smoke manifest rates checked 2026-12-03; not a current price quote, invoice, or enforceable provider budget.',
    },
    providerCalls: {
      embedding: 100,
      generation: 140,
      total: 240,
      documentEmbedding: 0,
    },
    embeddingQueryInputTokens: embeddingInputTokens,
    rateLimitProxy: {
      method: 'UTF-8 request bytes plus 1,024 estimated output tokens per generation; preserve the Smoke rolling-window 80% safety fraction.',
      embeddingMaximumRequestBytes: maximumEmbeddingRequestBytes,
      minimumEmbeddingTpmForOneMaximumRequest: Math.ceil(maximumEmbeddingRequestBytes / 0.8),
      generationMaximumRequestBytes: maximumGenerationRequestBytes,
      minimumGenerationTpmForOneMaximumRequest: Math.ceil(maximumGenerationRequestBytes / 0.8),
      minimumRpmForSerialExecution: { embedding: 1, generation: 1 },
      dailyRequestsRequired: { embedding: 100, generation: 140 },
    },
    generationInputTokens,
    smokeObservedGeneration: {
      successfulCalls: successfulGenerationCalls.length,
      oracleCallsWithInputUsage: smokeOracleCalls.length,
      endToEndCallsWithInputUsage: smokeEndToEndCalls.length,
      inputTokens: smoke.apiUsage.reportedGenerationInputTokens,
      outputTokens: smoke.apiUsage.reportedGenerationOutputTokens,
      endToEndInputTokensPerCallMean: smokeEndToEndMeanInputTokens,
      projectedInputTokensAtSmokeContext,
      outputTokensPerCallMean: observedMeanOutputTokens,
      projectedOutputTokensAtSmokeMean,
      projectedOutputTokensAtExistingReserve,
    },
    estimatedCostUsd,
    pricingUsdPerMillionTokens: pricing,
    pricingCheckedAt: smoke.manifest.pricingSource.checkedAt,
    reuseDocumentVectors: true,
    documentEmbeddingCalls: 0,
  };
};

const plannedEntries = (inputs: PilotInputs) => {
  const { dataset, paraphrases, mapping, inventoryChunks } = inputs;
  const chunksByOfflineId = new Map(inventoryChunks.map((chunk) => [chunk.chunkId, chunk]));
  const retrieval = dataset.questions.map((question) => ({
    questionId: question.questionId,
    question: question.question,
    status: 'NOT_RUN',
    expectedEvidenceChunkIds: mapping.questions.find((item) => item.questionId === question.questionId)?.runtimeChunkIds ?? [],
    retrievedChunks: null,
    metrics: {
      recallAtK: null,
      precisionAtK: null,
      hitRateAtK: null,
      mrr: null,
      latencyMs: null,
    },
  }));
  const oracle = dataset.questions.flatMap((question) => {
    const contextChunks = makeOracleContext(question, mapping, chunksByOfflineId);
    const context = contextChunks.map((chunk, index) =>
      `[Nguồn ${index + 1}]\nTài liệu: ${chunk.fileName}\nNội dung: ${chunk.text}`
    ).join('\n\n');
    return Array.from({ length: repeats }, (_, index) => ({
      questionId: question.questionId,
      repeatIndex: index + 1,
      question: question.question,
      status: 'NOT_RUN',
      contextChunkIds: contextChunks.map((chunk) => chunk.chunkId),
      context,
      answer: null,
      answerable: question.answerable,
      conversationId: null,
    }));
  });
  const endToEnd = dataset.questions.flatMap((question) =>
    Array.from({ length: repeats }, (_, index) => ({
      questionId: question.questionId,
      repeatIndex: index + 1,
      question: question.question,
      status: 'NOT_RUN',
      conversationId: `planned-e2e-${question.questionId}-${index + 1}-${randomUUID()}`,
      retrievedChunks: null,
      answer: null,
    }))
  );
  const paraphraseById = new Map(paraphrases.pairs.map((pair) => [pair.questionId, pair]));
  const paraphraseRuns = dataset.questions.map((question) => {
    const pair = paraphraseById.get(question.questionId);
    if (!pair) throw new Error(`Missing paraphrase for ${question.questionId}.`);
    return {
      pairId: pair.pairId,
      questionId: question.questionId,
      originalQuestion: question.question,
      paraphrase: pair.paraphrase,
      status: 'NOT_RUN',
      retrievedChunks: null,
      answer: null,
      conversationId: `planned-paraphrase-${question.questionId}-${randomUUID()}`,
    };
  });
  return { retrieval, oracle, endToEnd, paraphraseRuns };
};

export const buildPilotDryRun = (inputs: PilotInputs) => {
  validateInputs(inputs);
  const runId = randomUUID();
  const generatedAt = inputs.generatedAt ?? new Date().toISOString();
  const planned = plannedEntries(inputs);
  const estimates = buildUsageEstimate(inputs);
  assertPilotCallLimit(estimates.providerCalls.total);
  const evaluationRows = inputs.dataset.questions.map((question) => ({
    questionId: question.questionId,
    answerCorrectness: null,
    keyPointCoverage: null,
    faithfulness: null,
    unsupportedClaimRate: null,
    hallucinationRate: null,
    citationAccuracy: null,
    abstentionAccuracy: null,
    evaluatorStatus: 'PENDING_HUMAN_REVIEW',
  }));
  const manifest = {
    runId,
    status: 'DRY_RUN_READY_BLOCKED_BUDGET_APPROVAL',
    generatedAt,
    datasetId: inputs.dataset.datasetId,
    datasetVersion: inputs.dataset.version,
    questionCount,
    approvedParaphraseCount: inputs.paraphrases.pairs.length,
    answerableQuestions: inputs.dataset.questions.filter((question) => question.answerable).length,
    unanswerableQuestions: inputs.dataset.questions.filter((question) => !question.answerable).length,
    snapshotVersion: inputs.mapping.snapshotVersion,
    snapshotSha256: inputs.mapping.snapshotSha256,
    models: {
      generation: expectedGenerationModel,
      embedding: expectedEmbeddingModel,
    },
    baseline: {
      promptVersion: 'V0-RAGCHAT-1',
      retrieval: { type: 'cosine', topK, minimumSimilarity: 0.45 },
      chunkingChanged: false,
      promptChanged: false,
      chatbotProductionChanged: false,
      advancedRagImplemented: false,
    },
    vectorReuse: {
      verified: true,
      vectorCount: inputs.vectorAudit.vectorCount,
      vectorDimension: inputs.vectorAudit.vectorDimension,
      contentHashesMatched: inputs.vectorAudit.matchedContentHashes,
      documentMappingMatched: inputs.vectorAudit.matchedDocumentMappings,
      vectorModelProvenance: 'Smoke run manifest; model identity is not stored per vector in the benchmark database.',
      documentEmbeddingCalls: 0,
    },
    evaluationPlan: {
      retrievalOnly: { questions: 20, repeats: 1, runs: planned.retrieval.length },
      oracleContext: { questions: 20, repeats: 3, runs: planned.oracle.length },
      endToEnd: { questions: 20, repeats: 3, runs: planned.endToEnd.length, independentConversations: true },
      paraphrase: { pairs: 20, repeats: 1, runs: planned.paraphraseRuns.length },
      totalRuns: 160,
    },
    providerCalls: {
      planned: estimates.providerCalls,
      executed: 0,
      hardCallLimit: PILOT_CALL_LIMIT,
      retryAttempts: 0,
      concurrency: 1,
      approval: 'NOT_APPROVED',
      liveExecutionImplemented: false,
    },
    providerQuota: {
      status: 'NOT_RECHECKED_NO_PROVIDER_CALLS',
      previousSmokeValuesAreHistoricalOnly: true,
    },
    budget: {
      status: 'NOT_APPROVED',
      userMustApproveBeforeAnyProviderCall: true,
    },
    estimates,
  };
  const artifactFiles: Record<string, unknown> = {
    'run-manifest.json': manifest,
    'retrieval-results.json': {
      status: 'NOT_RUN',
      plannedRuns: planned.retrieval,
      results: [],
    },
    'oracle-results.json': {
      status: 'NOT_RUN',
      plannedRuns: planned.oracle,
      results: [],
    },
    'end-to-end-results.json': {
      status: 'NOT_RUN',
      plannedRuns: planned.endToEnd,
      results: [],
    },
    'paraphrase-results.json': {
      status: 'NOT_RUN',
      plannedRuns: planned.paraphraseRuns,
      results: [],
    },
    'evaluation.json': {
      status: 'NOT_RUN',
      judge: 'NONE; no LLM-as-a-Judge',
      reviewStatus: 'PENDING_HUMAN_REVIEW',
      plannedResults: evaluationRows,
      results: [],
    },
    'consistency-results.json': {
      status: 'NOT_RUN',
      comparisonMethod: 'Compare key points, factual claims, conclusions, citations, and retrieved evidence; wording variation alone is not an error.',
      plannedQuestionGroups: inputs.dataset.questions.map((question) => ({
        questionId: question.questionId,
        repeatedAnswers: 3,
        compareOriginalWithParaphrase: true,
        status: 'NOT_RUN',
      })),
      results: [],
    },
    'error-analysis.json': {
      status: 'NOT_RUN',
      categories: [
        'EXTRACTION_ERROR',
        'CHUNKING_ERROR',
        'RETRIEVAL_MISS',
        'RANKING_ERROR',
        'CONTEXT_INSUFFICIENT',
        'GENERATION_ERROR',
        'UNSUPPORTED_CLAIM',
        'INCORRECT_REFERENCE',
        'ABSTENTION_FAILURE',
        'INCONSISTENT_ANSWER',
        'NO_ERROR',
        'UNDETERMINED',
      ],
      cases: [],
    },
    'api-usage.json': {
      status: 'DRY_RUN_ONLY',
      providerCallsExecuted: 0,
      plannedCalls: estimates.providerCalls,
      retries: 0,
      concurrency: 1,
      quotaStatus: 'NOT_RECHECKED_NO_PROVIDER_CALLS',
      usageEstimate: estimates,
    },
    'summary.json': {
      status: manifest.status,
      providerCallsExecuted: 0,
      providerCallsPlanned: estimates.providerCalls,
      evaluationRunsPlanned: 160,
      measuredMetrics: null,
      qualityConclusion: 'NOT_EVALUATED',
      pilotReadiness: 'BLOCKED',
      blockers: [
        'Pilot provider-call budget has not been approved.',
        'Current provider quota has not been checked; no live quota values are assumed.',
        'A full Pilot live executor with 240-call hard cap is not implemented; no provider call is possible from this dry-run.',
        'Smoke answer semantics remain PENDING_HUMAN_REVIEW.',
      ],
    },
    'human-review.csv': makeHumanReviewCsv(inputs.dataset, inputs.paraphrases),
  };
  return { manifest, artifactFiles };
};

const makeHumanReviewCsv = (
  dataset: GoldenDataset,
  paraphrases: PilotParaphraseDataset,
) => {
  const header = [
    'question_id',
    'question',
    'approved_answer',
    'required_key_points',
    'approved_evidence',
    'source_documents',
    'source_pages',
    'paraphrase',
    'oracle_repeat_1',
    'oracle_repeat_2',
    'oracle_repeat_3',
    'end_to_end_repeat_1',
    'end_to_end_repeat_2',
    'end_to_end_repeat_3',
    'paraphrase_answer',
    'content_correctness',
    'key_point_coverage',
    'faithfulness',
    'unsupported_claims',
    'citation_accuracy',
    'abstention_accuracy',
    'consistency',
    'error_category',
    'review_status',
    'reviewer_notes',
  ];
  const paraphraseById = new Map(paraphrases.pairs.map((pair) => [pair.questionId, pair]));
  const rows = dataset.questions.map((question) => {
    const pair = paraphraseById.get(question.questionId);
    if (!pair) throw new Error(`Missing paraphrase for ${question.questionId}.`);
    return [
      question.questionId,
      question.question,
      question.expectedAnswer,
      question.expectedKeyPoints.join(' | '),
      question.expectedEvidence.join(' | '),
      (question.expectedSourceDocuments ?? []).join(' | '),
      question.expectedPageNumbers.map((page) => page ?? '').join(' | '),
      pair.paraphrase,
      '', '', '', '', '', '', '',
      '', '', '', '', '', '', '', '',
      'PENDING_HUMAN_REVIEW',
      '',
    ];
  });
  return [header, ...rows]
    .map((row) => row.map((field) => escapeCsv(String(field))).join(','))
    .join('\r\n') + '\r\n';
};

export const writePilotArtifacts = async (
  outputDirectory: string,
  artifactFiles: Record<string, unknown>,
) => {
  await mkdir(outputDirectory, { recursive: false });
  for (const [name, content] of Object.entries(artifactFiles)) {
    const file = path.join(outputDirectory, name);
    const temporary = `${file}.${randomUUID()}.tmp`;
    const body = typeof content === 'string'
      ? content
      : `${JSON.stringify(content, null, 2)}\n`;
    await writeFile(temporary, body, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, file);
  }
};

export const assertPilotCallLimit = (plannedCalls: number, hardLimit = PILOT_CALL_LIMIT) => {
  if (
    !Number.isSafeInteger(plannedCalls) ||
    plannedCalls < 0 ||
    !Number.isSafeInteger(hardLimit) ||
    hardLimit !== PILOT_CALL_LIMIT ||
    plannedCalls > hardLimit
  ) {
    throw new Error(`Pilot provider-call plan must not exceed the hard limit of ${PILOT_CALL_LIMIT}.`);
  }
};

export const assertPilotBudgetApproved = (
  estimatedCostUsd: number,
  approvedBudgetUsd: number | null,
) => {
  if (
    approvedBudgetUsd === null ||
    !Number.isFinite(approvedBudgetUsd) ||
    approvedBudgetUsd <= 0 ||
    !Number.isFinite(estimatedCostUsd) ||
    estimatedCostUsd > approvedBudgetUsd
  ) {
    throw new Error('Pilot budget is not approved or the estimate exceeds the approved budget.');
  }
};

export const validatePilotDataset = (dataset: GoldenDataset) => {
  if (dataset.questions.length !== questionCount || dataset.split.test !== 0) {
    throw new Error('Pilot dataset must contain 20 Development questions and no Test questions.');
  }
};
