import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildRagContext,
  buildRagPrompt,
  createGeminiEmbeddingClient,
  createGeminiRagTextGenerator,
  documentFingerprint,
  generateRagAnswer,
  rankRagChunks,
  RAG_SYSTEM_INSTRUCTION,
} from '../../src/server/ragChat';
import type { GeminiTokenUsage, RagChunk } from '../../src/server/ragChat';
import type { GoldenDataset, GoldenQuestion } from './types';
import { evaluateAbstention, evaluateAnswer, evaluateFaithfulness } from './evaluator';

export const SMOKE_LIMITS = {
  providerCalls: 20,
  retryAttempts: 0,
  concurrency: 1,
  maxInputTokens: 100_000,
  maxOutputTokens: 20_000,
  maxEstimatedCostUsd: 1,
} as const;

const generationInputUsdPerMillion = 0.3;
const generationOutputUsdPerMillion = 2.5;
const embeddingInputUsdPerMillion = 0.15;
const estimatedOutputTokensPerGeneration = 1024;
const tokenEstimateCharsPerToken = 2;
const selectedQuestionIds = ['PILOT-001', 'PILOT-016', 'PILOT-020'];
const noAnswer = 'Tài liệu hiện tại chưa cung cấp thông tin phù hợp để trả lời câu hỏi này.';

export interface BenchmarkEnvironment {
  GEMINI_API_KEY: string;
  GEMINI_MODEL: string;
  GEMINI_EMBEDDING_MODEL: string;
  BENCHMARK_DATABASE_URL: string;
  BENCHMARK_EXPECTED_DATABASE: string;
  BENCHMARK_AI_FILES_DIR: string;
  BENCHMARK_QUOTA_VERIFIED: string;
  BENCHMARK_GENERATION_RPM: string;
  BENCHMARK_GENERATION_RPD_REMAINING: string;
  BENCHMARK_EMBEDDING_RPM: string;
  BENCHMARK_EMBEDDING_RPD_REMAINING: string;
}

export interface ProviderResult<T> {
  value: T;
  usage: GeminiTokenUsage | null;
}

export interface SmokeProvider {
  embed(
    texts: string[],
    taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT',
  ): Promise<ProviderResult<number[][]>>;
  generate(prompt: string): Promise<ProviderResult<string>>;
}

export interface SmokeChunk {
  id: string;
  index: number;
  text: string;
}

export interface SmokeDocument {
  id: number;
  lesson_id: number;
  class_id: number;
  subject_id: string;
  file_name: string;
  extracted_text: string;
  embedding_status: 'pending' | 'ready' | 'failed';
  chunks: SmokeChunk[];
}

export interface SmokeState {
  lessonDocuments: SmokeDocument[];
  aiVectors: RagChunk[];
}

export interface SmokeQuestionMapping {
  questionId: string;
  expectedStableChunkIds: string[];
  runtimeChunkIds: string[];
}

export interface SmokeDocumentMapping {
  runtimeDocumentId: number;
  fileName: string;
  chunks: Array<{
    runtimeChunkId: string;
    stableChunkId: string;
    offlineChunkId: string;
    chunkIndex: number;
    textSha256: string;
  }>;
}

export interface SmokeMapping {
  snapshotVersion: string;
  snapshotSha256: string;
  documents: SmokeDocumentMapping[];
  questions: SmokeQuestionMapping[];
}

export interface SmokeEstimate {
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
  estimatedEmbeddingCostUsd: number;
  estimatedGenerationCostUsd: number;
  estimatedEmbeddingTpmTokens: number;
  maximumEmbeddingRequestTpmTokens: number;
  estimatedGenerationTpmTokens: number;
  maximumGenerationRequestTpmTokens: number;
  method: string;
}

interface ApiCallRecord {
  callNumber: number;
  kind: string;
  status: 'started' | 'succeeded' | 'failed';
  estimatedInputTokens: number;
  rateLimitEstimatedInputTokens: number;
  estimatedOutputTokens: number;
  reportedInputTokens: number | null;
  reportedOutputTokens: number | null;
  latencyMs: number | null;
  estimatedCostUsd: number;
  error: string | null;
}

interface TokenWindowSample {
  sentAt: number;
  tokens: number;
}

const tokenWindowMs = 60_000;
const tokenWindowSafetyFraction = 0.8;

export const calculateTokenWindowWaitMs = (
  samples: TokenWindowSample[],
  nowMs: number,
  requestTokens: number,
  tokensPerMinute: number,
) => {
  if (!Number.isFinite(tokensPerMinute) || tokensPerMinute < 1) {
    throw new Error('Verified tokens-per-minute limit must be a positive number.');
  }
  const safeWindowLimit = Math.floor(tokensPerMinute * tokenWindowSafetyFraction);
  if (requestTokens > safeWindowLimit) {
    throw new Error('Estimated request size exceeds the safe per-minute token allowance.');
  }
  const activeSamples = samples
    .filter((sample) => nowMs - sample.sentAt < tokenWindowMs)
    .sort((left, right) => left.sentAt - right.sentAt);
  let usedTokens = activeSamples.reduce((total, sample) => total + sample.tokens, 0);
  if (usedTokens + requestTokens <= safeWindowLimit) return 0;
  for (const sample of activeSamples) {
    usedTokens -= sample.tokens;
    if (usedTokens + requestTokens <= safeWindowLimit) {
      return Math.max(1, sample.sentAt + tokenWindowMs - nowMs);
    }
  }
  return tokenWindowMs;
};

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const estimateTokens = (text: string) => Math.ceil(text.length / tokenEstimateCharsPerToken);
const estimateUsd = (
  embeddingInputTokens: number,
  generationInputTokens: number,
  generationOutputTokens: number,
) => (
  embeddingInputTokens * embeddingInputUsdPerMillion +
  generationInputTokens * generationInputUsdPerMillion +
  generationOutputTokens * generationOutputUsdPerMillion
) / 1_000_000;

const writeJson = async (directory: string, name: string, value: unknown) => {
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, name);
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  const { rename } = await import('node:fs/promises');
  await rename(temporary, file);
};

const sanitizeError = (error: unknown, apiKey: string) => {
  const message = error instanceof Error ? error.message : 'Provider request failed.';
  return (apiKey ? message.replaceAll(apiKey, '[redacted]') : message).slice(0, 1000);
};

export const validateBenchmarkEnvironment = (
  environment: Partial<BenchmarkEnvironment>,
) => {
  const errors: string[] = [];
  for (const key of [
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
    'GEMINI_EMBEDDING_MODEL',
    'BENCHMARK_DATABASE_URL',
    'BENCHMARK_EXPECTED_DATABASE',
    'BENCHMARK_AI_FILES_DIR',
    'BENCHMARK_QUOTA_VERIFIED',
    'BENCHMARK_GENERATION_RPM',
    'BENCHMARK_GENERATION_RPD_REMAINING',
    'BENCHMARK_EMBEDDING_RPM',
    'BENCHMARK_EMBEDDING_RPD_REMAINING',
  ] as const) {
    if (!environment[key]?.trim()) errors.push(`${key} is missing from .env.benchmark.`);
  }
  if (environment.BENCHMARK_QUOTA_VERIFIED !== 'true') {
    errors.push('Provider quota has not been explicitly verified for this project.');
  }
  const generationRpm = Number(environment.BENCHMARK_GENERATION_RPM);
  const generationRpd = Number(environment.BENCHMARK_GENERATION_RPD_REMAINING);
  const embeddingRpm = Number(environment.BENCHMARK_EMBEDDING_RPM);
  const embeddingRpd = Number(environment.BENCHMARK_EMBEDDING_RPD_REMAINING);
  if (
    !Number.isFinite(generationRpm) || generationRpm < 1 ||
    !Number.isFinite(generationRpd) || generationRpd < 6
  ) {
    errors.push('Verified generation quota must allow at least 1 RPM and 6 remaining daily requests.');
  }
  if (
    !Number.isFinite(embeddingRpm) || embeddingRpm < 1 ||
    !Number.isFinite(embeddingRpd) || embeddingRpd < 14
  ) {
    errors.push('Verified embedding quota must allow at least 1 RPM and 14 remaining daily requests.');
  }
  if (environment.BENCHMARK_EXPECTED_DATABASE !== 'smart_classroom_benchmark') {
    errors.push('Benchmark database name does not match the approved database.');
  }
  if (environment.GEMINI_MODEL && environment.GEMINI_MODEL !== 'gemini-3.5-flash-lite') {
    errors.push('Generation model differs from the approved Baseline V0 model.');
  }
  if (
    environment.GEMINI_EMBEDDING_MODEL &&
    environment.GEMINI_EMBEDDING_MODEL !== 'gemini-embedding-001'
  ) {
    errors.push('Embedding model differs from the approved Baseline V0 model.');
  }
  if (environment.BENCHMARK_DATABASE_URL) {
    try {
      const url = new URL(environment.BENCHMARK_DATABASE_URL);
      if (
        !['localhost', '127.0.0.1', '::1'].includes(url.hostname) ||
        decodeURIComponent(url.pathname.replace(/^\/+/, '')) !== 'smart_classroom_benchmark' ||
        decodeURIComponent(url.username) !== 'smart_classroom_benchmark_app'
      ) {
        errors.push('Database URL is not the approved local benchmark database/role.');
      }
    } catch {
      errors.push('Benchmark database URL is invalid.');
    }
  }
  return errors;
};

export const validateSmokeSnapshot = (
  dataset: GoldenDataset & { status?: string },
  mapping: SmokeMapping,
) => {
  const errors: string[] = [];
  if (
    dataset.status !== 'APPROVED' ||
    dataset.questions.length !== 20 ||
    dataset.split.development !== 20 ||
    dataset.split.test !== 0 ||
    dataset.questions.some((question) => question.reviewStatus !== 'APPROVED')
  ) {
    errors.push('Dataset must be the approved 20-question Development-only snapshot.');
  }
  const chunkIds = mapping.documents.flatMap((document) =>
    document.chunks.map((chunk) => chunk.runtimeChunkId)
  );
  if (
    mapping.snapshotVersion !== 'pilot-primary-marketing-approved-2026-12-03-v1' ||
    !/^[a-f0-9]{64}$/i.test(mapping.snapshotSha256) ||
    mapping.documents.length !== 8 ||
    chunkIds.length !== 81 ||
    new Set(chunkIds).size !== 81 ||
    mapping.questions.length !== 20
  ) {
    errors.push('Approved snapshot or runtime evidence mapping is incomplete or inconsistent.');
  }
  const knownIds = new Set(chunkIds);
  if (mapping.questions.some((question) =>
    question.expectedStableChunkIds.length !== question.runtimeChunkIds.length ||
    question.runtimeChunkIds.some((id) => !knownIds.has(id)),
  )) {
    errors.push('Runtime evidence mapping references unknown chunks.');
  }
  return errors;
};

export const createGoogleSmokeProvider = (
  environment: Pick<BenchmarkEnvironment, 'GEMINI_API_KEY' | 'GEMINI_MODEL' | 'GEMINI_EMBEDDING_MODEL'>,
  onEmbeddingUsage: (usage: GeminiTokenUsage | null) => void = () => undefined,
  onGenerationUsage: (usage: GeminiTokenUsage | null) => void = () => undefined,
): SmokeProvider => {
  let embeddingUsage: GeminiTokenUsage | null = null;
  let generationUsage: GeminiTokenUsage | null = null;
  const embed = createGeminiEmbeddingClient(
    environment.GEMINI_API_KEY,
    environment.GEMINI_EMBEDDING_MODEL,
    {
      disableRetries: true,
      onUsage: (usage) => {
        embeddingUsage = usage;
        onEmbeddingUsage(usage);
      },
    },
  );
  const generate = createGeminiRagTextGenerator(
    environment.GEMINI_API_KEY,
    environment.GEMINI_MODEL,
    {
      disableRetries: true,
      onUsage: (usage) => {
        generationUsage = usage;
        onGenerationUsage(usage);
      },
    },
  );
  return {
    async embed(texts, taskType) {
      embeddingUsage = null;
      const vectors = await embed(texts, taskType);
      return { value: vectors, usage: embeddingUsage };
    },
    async generate(prompt) {
      generationUsage = null;
      try {
        const value = await generate(prompt);
        return { value, usage: generationUsage };
      } catch (error) {
        if (!generationUsage) throw error;
        const wrapped = new Error(
          error instanceof Error ? error.message : 'Gemini generation request failed.',
        ) as Error & { providerUsage: GeminiTokenUsage };
        wrapped.providerUsage = generationUsage;
        throw wrapped;
      }
    },
  };
};

export const estimateSmokeCost = (
  documents: SmokeDocument[],
  questions: GoldenQuestion[],
  mapping: SmokeMapping,
  chunks: RagChunk[],
): SmokeEstimate => {
  const documentInput = documents.flatMap((document) =>
    document.chunks.map((chunk) => `passage: ${chunk.text}`)
  );
  const embeddingRequestInputs = documents.flatMap((document) => {
    const passages = document.chunks.map((chunk) => `passage: ${chunk.text}`);
    const batches: string[] = [];
    for (let offset = 0; offset < passages.length; offset += 16) {
      batches.push(passages.slice(offset, offset + 16).join('\n'));
    }
    return batches;
  });
  const queryInput = questions.flatMap((question) => [
    `query: ${question.question}`,
    `query: ${question.question}`,
  ]);
  embeddingRequestInputs.push(...queryInput);
  const chunksById = new Map(chunks.map((chunk) => [chunk.chunk_id, chunk]));
  const oracleContexts = questions.map((question) => {
    const ids = mapping.questions.find((item) => item.questionId === question.questionId)?.runtimeChunkIds ?? [];
    return ids.map((id) => {
      const chunk = chunksById.get(id);
      return chunk ? `[Nguồn]\nTài liệu: ${chunk.file_name}\nNội dung: ${chunk.text}` : '';
    }).join('\n\n');
  });
  const longestChunks = [...chunks].sort((a, b) => b.text.length - a.text.length).slice(0, 6);
  const worstCaseEndToEndContext = longestChunks.map((chunk, index) =>
    `[Nguồn ${index + 1}]\nTài liệu: ${chunk.file_name}\nNội dung: ${chunk.text}\nĐộ liên quan: 1.000`
  ).join('\n\n');
  const generationInputs = questions.flatMap((question, index) => [
    `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question.question, oracleContexts[index])}`,
    `${RAG_SYSTEM_INSTRUCTION}\n${buildRagPrompt(question.question, worstCaseEndToEndContext)}`,
  ]);
  const embeddingInputTokens = [...documentInput, ...queryInput].reduce(
    (total, text) => total + estimateTokens(text),
    0,
  );
  const generationInputTokens = generationInputs.reduce(
    (total, text) => total + estimateTokens(text),
    0,
  );
  const generationOutputTokens = questions.length * 2 * estimatedOutputTokensPerGeneration;
  const estimatedEmbeddingTpmTokens = embeddingRequestInputs.reduce(
    (total, text) => total + Buffer.byteLength(text, 'utf8'),
    0,
  );
  const embeddingRequestTpmTokens = embeddingRequestInputs.map((text) =>
    Buffer.byteLength(text, 'utf8')
  );
  const generationRequestTpmTokens = generationInputs.map((text) =>
    Buffer.byteLength(text, 'utf8') + estimatedOutputTokensPerGeneration
  );
  const estimatedEmbeddingCostUsd = estimateUsd(embeddingInputTokens, 0, 0);
  const estimatedGenerationCostUsd = estimateUsd(
    0,
    generationInputTokens,
    generationOutputTokens,
  );
  return {
    estimatedInputTokens: embeddingInputTokens + generationInputTokens,
    estimatedOutputTokens: generationOutputTokens,
    estimatedCostUsd: estimatedEmbeddingCostUsd + estimatedGenerationCostUsd,
    estimatedEmbeddingCostUsd,
    estimatedGenerationCostUsd,
    estimatedEmbeddingTpmTokens,
    maximumEmbeddingRequestTpmTokens: Math.max(...embeddingRequestTpmTokens),
    estimatedGenerationTpmTokens: generationRequestTpmTokens.reduce(
      (total, tokens) => total + tokens,
      0,
    ),
    maximumGenerationRequestTpmTokens: Math.max(...generationRequestTpmTokens),
    method: 'Approximation: UTF-16 characters / 2; 1,024 output tokens per generation; official paid standard rates. Not billed usage or a Google spend cap.',
  };
};

export interface SmokeDependencies {
  provider: SmokeProvider;
  state: SmokeState;
  dataset: GoldenDataset & { status?: string };
  mapping: SmokeMapping;
  persistState: (state: SmokeState) => Promise<void>;
  outputDirectory: string;
  generationModel: string;
  embeddingModel: string;
  quotaVerified: boolean;
  generationRpm: number;
  generationTpm: number;
  generationRpdRemaining: number;
  embeddingRpm: number;
  embeddingTpm: number;
  embeddingRpdRemaining: number;
  apiKeyToRedact?: string;
  maxCalls?: number;
  now?: () => number;
}

export const runSmokeBenchmark = async ({
  provider,
  state,
  dataset,
  mapping,
  persistState,
  outputDirectory,
  generationModel,
  embeddingModel,
  quotaVerified,
  generationRpm,
  generationTpm,
  generationRpdRemaining,
  embeddingRpm,
  embeddingTpm,
  embeddingRpdRemaining,
  apiKeyToRedact = '',
  maxCalls = SMOKE_LIMITS.providerCalls,
  now = Date.now,
}: SmokeDependencies) => {
  if (
    !quotaVerified ||
    !Number.isFinite(generationRpm) || generationRpm < 1 ||
    !Number.isFinite(generationTpm) || generationTpm < 1 ||
    !Number.isFinite(generationRpdRemaining) || generationRpdRemaining < 6 ||
    !Number.isFinite(embeddingRpm) || embeddingRpm < 1 ||
    !Number.isFinite(embeddingTpm) || embeddingTpm < 1 ||
    !Number.isFinite(embeddingRpdRemaining) || embeddingRpdRemaining < 14
  ) {
    throw new Error('Verified provider quota is missing or insufficient for the planned Smoke calls.');
  }
  if (
    generationModel !== 'gemini-3.5-flash-lite' ||
    embeddingModel !== 'gemini-embedding-001'
  ) {
    throw new Error('Smoke execution requires the approved Baseline V0 Gemini models.');
  }
  if (maxCalls !== SMOKE_LIMITS.providerCalls) {
    throw new Error('Smoke execution requires the approved hard cap of exactly 20 provider calls.');
  }
  const snapshotErrors = validateSmokeSnapshot(dataset, mapping);
  if (snapshotErrors.length) throw new Error(snapshotErrors.join('; '));
  const questions = selectedQuestionIds.map((id) => {
    const question = dataset.questions.find((item) => item.questionId === id);
    if (!question || question.reviewStatus !== 'APPROVED') {
      throw new Error(`Approved Smoke Test question is missing: ${id}`);
    }
    return question;
  });
  if (
    questions[0].questionType !== 'definition' ||
    questions[1].questionType !== 'multi_source' ||
    questions[2].answerable
  ) {
    throw new Error('Smoke Test question selection does not match the approved question categories.');
  }
  if (state.lessonDocuments.length !== 8 || mapping.documents.length !== 8) {
    throw new Error('Smoke Test requires the verified eight-document benchmark corpus.');
  }
  const chunkCount = state.lessonDocuments.reduce((total, document) => total + document.chunks.length, 0);
  const mappedChunkCount = mapping.documents.reduce((total, document) => total + document.chunks.length, 0);
  const documentEmbeddingCalls = state.lessonDocuments.reduce(
    (total, document) => total + Math.ceil(document.chunks.length / 16),
    0,
  );
  const plannedMaxCalls = documentEmbeddingCalls + questions.length * 4;
  if (
    chunkCount !== 81 ||
    mappedChunkCount !== 81 ||
    documentEmbeddingCalls !== 8 ||
    plannedMaxCalls !== SMOKE_LIMITS.providerCalls
  ) {
    throw new Error('Smoke Test call plan or 81-chunk runtime mapping differs from the approved plan.');
  }
  if (state.lessonDocuments.some((document) => !document.chunks.length)) {
    throw new Error('A benchmark document has no chunks.');
  }

  const runId = randomUUID();
  await mkdir(outputDirectory, { recursive: true });
  const chunkVectors = new Map<string, number[]>();
  const callRecords: ApiCallRecord[] = [];
  let actualInputTokens = 0;
  let actualOutputTokens = 0;
  let generationRequestsWithoutUsage = 0;
  let settledGenerationRequestCount = 0;
  let actualGenerationCostUsd = 0;
  let reportedGenerationEstimateCostUsd = 0;
  let plannedCostEstimate: SmokeEstimate | null = null;
  let inputEstimateTotal = 0;
  let outputEstimateTotal = 0;
  let estimatedCostTotal = 0;
  let activeRequests = 0;
  const lastRequestAt = new Map<'embedding' | 'generation', number>();
  const tokenWindowSamples = new Map<'embedding' | 'generation', TokenWindowSample[]>();
  const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const saveUsage = async () => writeJson(outputDirectory, 'api-usage.json', {
    runId,
    limits: SMOKE_LIMITS,
    tokenPerMinuteLimits: {
      generation: generationTpm,
      embedding: embeddingTpm,
      rateLimitEstimate: 'UTF-8 request bytes plus 1,024 estimated generation output tokens',
      safetyFraction: tokenWindowSafetyFraction,
    },
    concurrency: 1,
    retryAttempts: SMOKE_LIMITS.retryAttempts,
    providerCalls: callRecords.length,
    requests: callRecords,
    estimatedInputTokens: inputEstimateTotal,
    estimatedOutputTokens: outputEstimateTotal,
    reportedGenerationInputTokens: settledGenerationRequestCount === 0 || generationRequestsWithoutUsage
      ? null
      : actualInputTokens,
    reportedGenerationOutputTokens: settledGenerationRequestCount === 0 || generationRequestsWithoutUsage
      ? null
      : actualOutputTokens,
    embeddingInputTokens: null,
    embeddingUsage: 'UNKNOWN: Gemini embedding response does not expose usageMetadata.',
    reportedGenerationCostUsd: settledGenerationRequestCount === 0 || generationRequestsWithoutUsage
      ? null
      : actualGenerationCostUsd,
    usageStatus: settledGenerationRequestCount === 0
      ? 'PENDING'
      : generationRequestsWithoutUsage
        ? 'PARTIAL_OR_UNAVAILABLE'
        : 'AVAILABLE',
    estimatedCostUsd: estimatedCostTotal,
    projectedTotalCostUsd: plannedCostEstimate
      ? plannedCostEstimate.estimatedCostUsd +
        Math.max(0, actualGenerationCostUsd - reportedGenerationEstimateCostUsd)
      : estimatedCostTotal,
    costIsEstimate: true,
    note: 'Runner estimates do not enforce Google billing. Embedding usage is not reported by the Gemini Developer API response used here.',
  });

  const request = async <T>(
    kind: string,
    model: 'embedding' | 'generation',
    inputText: string,
    action: () => Promise<ProviderResult<T>>,
  ): Promise<ProviderResult<T> & { latencyMs: number }> => {
    if (activeRequests !== 0) throw new Error('Concurrent provider requests are disabled.');
    if (callRecords.length >= SMOKE_LIMITS.providerCalls) {
      throw new Error('Provider-call hard cap reached; no further request was sent.');
    }
    const estimatedInputTokens = estimateTokens(inputText);
    const rateLimitEstimatedInputTokens = Buffer.byteLength(inputText, 'utf8');
    const estimatedOutputTokens = model === 'generation' ? estimatedOutputTokensPerGeneration : 0;
    const rateLimitEstimatedTokens = rateLimitEstimatedInputTokens + estimatedOutputTokens;
    if (inputEstimateTotal + estimatedInputTokens > SMOKE_LIMITS.maxInputTokens) {
      throw new Error('Input token target reached; no further request was sent.');
    }
    if (outputEstimateTotal + estimatedOutputTokens > SMOKE_LIMITS.maxOutputTokens) {
      throw new Error('Output token target estimate reached; no further request was sent.');
    }
    const estimatedCostUsd = model === 'embedding'
      ? estimateUsd(estimatedInputTokens, 0, 0)
      : estimateUsd(0, estimatedInputTokens, estimatedOutputTokens);
    if (estimatedCostTotal + estimatedCostUsd > SMOKE_LIMITS.maxEstimatedCostUsd) {
      throw new Error('Estimated cost would exceed the approved USD 1 budget.');
    }
    const rpm = model === 'embedding'
      ? embeddingRpm
      : generationRpm;
    const tpm = model === 'embedding'
      ? embeddingTpm
      : generationTpm;
    const intervalMs = Math.ceil(60_000 / rpm);
    const samples = tokenWindowSamples.get(model) ?? [];
    while (true) {
      const currentTime = now();
      const previousRequestAt = lastRequestAt.get(model);
      const rpmDelayMs = previousRequestAt === undefined
        ? 0
        : Math.max(0, intervalMs - (currentTime - previousRequestAt));
      const tpmDelayMs = calculateTokenWindowWaitMs(
        samples,
        currentTime,
        rateLimitEstimatedTokens,
        tpm,
      );
      const waitMs = Math.max(rpmDelayMs, tpmDelayMs);
      if (waitMs === 0) break;
      await sleep(waitMs);
    }
    const record: ApiCallRecord = {
      callNumber: callRecords.length + 1,
      kind,
      status: 'started',
      estimatedInputTokens,
      rateLimitEstimatedInputTokens,
      estimatedOutputTokens,
      reportedInputTokens: null,
      reportedOutputTokens: null,
      latencyMs: null,
      estimatedCostUsd,
      error: null,
    };
    callRecords.push(record);
    inputEstimateTotal += estimatedInputTokens;
    outputEstimateTotal += estimatedOutputTokens;
    estimatedCostTotal += estimatedCostUsd;
    await saveUsage();
    activeRequests += 1;
    const started = now();
    lastRequestAt.set(model, started);
    samples.push({ sentAt: started, tokens: rateLimitEstimatedTokens });
    tokenWindowSamples.set(model, samples);
    let response: ProviderResult<T> & { latencyMs: number };
    let exceededTokenTarget = false;
    let exceededCostTarget = false;
    try {
      const result = await action();
      record.status = 'succeeded';
      record.latencyMs = Math.max(0, now() - started);
      record.reportedInputTokens = result.usage?.inputTokens ?? null;
      record.reportedOutputTokens = result.usage?.outputTokens ?? null;
      if (model === 'generation') {
        settledGenerationRequestCount += 1;
        if (result.usage?.inputTokens == null || result.usage.outputTokens == null) {
          generationRequestsWithoutUsage += 1;
        }
        if (result.usage?.inputTokens != null) actualInputTokens += result.usage.inputTokens;
        if (result.usage?.outputTokens != null) actualOutputTokens += result.usage.outputTokens;
        if (result.usage?.inputTokens != null && result.usage.outputTokens != null) {
          reportedGenerationEstimateCostUsd += estimatedCostUsd;
          actualGenerationCostUsd += estimateUsd(
            0,
            result.usage.inputTokens,
            result.usage.outputTokens,
          );
        }
      }
      await saveUsage();
      exceededTokenTarget = (
        actualInputTokens > SMOKE_LIMITS.maxInputTokens ||
        actualOutputTokens > SMOKE_LIMITS.maxOutputTokens
      );
      exceededCostTarget = Boolean(
        plannedCostEstimate &&
        plannedCostEstimate.estimatedCostUsd +
          Math.max(0, actualGenerationCostUsd - reportedGenerationEstimateCostUsd) >
          SMOKE_LIMITS.maxEstimatedCostUsd,
      );
      response = { ...result, latencyMs: record.latencyMs };
    } catch (error) {
      record.status = 'failed';
      const failedUsage = (error as Error & {
        providerUsage?: GeminiTokenUsage | null;
      }).providerUsage;
      record.reportedInputTokens = failedUsage?.inputTokens ?? null;
      record.reportedOutputTokens = failedUsage?.outputTokens ?? null;
      if (model === 'generation') {
        if (failedUsage?.inputTokens == null || failedUsage.outputTokens == null) {
          generationRequestsWithoutUsage += 1;
        }
        if (failedUsage?.inputTokens != null) actualInputTokens += failedUsage.inputTokens;
        if (failedUsage?.outputTokens != null) actualOutputTokens += failedUsage.outputTokens;
        if (failedUsage?.inputTokens != null && failedUsage.outputTokens != null) {
          reportedGenerationEstimateCostUsd += estimatedCostUsd;
          actualGenerationCostUsd += estimateUsd(
            0,
            failedUsage.inputTokens,
            failedUsage.outputTokens,
          );
        }
        settledGenerationRequestCount += 1;
      }
      record.latencyMs = Math.max(0, now() - started);
      record.error = sanitizeError(error, apiKeyToRedact);
      await saveUsage();
      throw new Error(record.error);
    } finally {
      activeRequests -= 1;
    }
    if (exceededTokenTarget) {
      throw new Error('Reported provider token usage exceeded the approved target; stopping.');
    }
    if (exceededCostTarget) {
      throw new Error('Reported usage projects total benchmark cost above USD 1; stopping.');
    }
    return response;
  };

  const initialManifest = {
    runId,
    status: 'PREPARING',
    createdAt: new Date().toISOString(),
    datasetId: dataset.datasetId,
    datasetVersion: dataset.version,
    snapshotVersion: mapping.snapshotVersion,
    snapshotSha256: mapping.snapshotSha256,
    questionIds: selectedQuestionIds,
    models: { generation: generationModel, embedding: embeddingModel },
    baseline: {
      retrieval: 'production rankRagChunks: cosine, topK=6, minimumSimilarity=0.45',
      contextBuilder: 'production buildRagContext',
      promptVersion: 'V0-RAGCHAT-1',
      systemInstructionSha256: hash(RAG_SYSTEM_INSTRUCTION),
      generationParametersChanged: false,
    },
    limits: SMOKE_LIMITS,
    plannedMaximumProviderCalls: plannedMaxCalls,
    plannedCalls: {
      documentEmbedding: documentEmbeddingCalls,
      retrievalOnlyQueryEmbedding: questions.length,
      oracleGeneration: questions.length,
      endToEndQueryEmbedding: questions.length,
      endToEndGenerationMaximum: questions.length,
    },
    retryAttempts: SMOKE_LIMITS.retryAttempts,
    concurrency: 1,
    providerQuota: {
      verified: quotaVerified,
      generationRpm,
      generationTpm,
      generationRequestsRemainingToday: generationRpdRemaining,
      embeddingRpm,
      embeddingTpm,
      embeddingRequestsRemainingToday: embeddingRpdRemaining,
      tokenWindowSafetyFraction,
      tokenRateEstimate: 'UTF-8 request bytes plus 1,024 estimated generation output tokens',
    },
    pricingUsdPerMillionTokens: {
      generationInput: generationInputUsdPerMillion,
      generationOutput: generationOutputUsdPerMillion,
      embeddingInput: embeddingInputUsdPerMillion,
    },
    pricingSource: {
      generation: 'https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite',
      embedding: 'https://ai.google.dev/gemini-api/docs/models/gemini-embedding-001',
      checkedAt: '2026-12-03',
    },
    estimate: null as SmokeEstimate | null,
  };
  await writeJson(outputDirectory, 'run-manifest.json', initialManifest);
  await writeJson(outputDirectory, 'embedding-results.json', { status: 'PENDING', documents: [], vectors: 0 });
  await writeJson(outputDirectory, 'retrieval-results.json', []);
  await writeJson(outputDirectory, 'oracle-results.json', []);
  await writeJson(outputDirectory, 'end-to-end-results.json', []);
  await writeJson(outputDirectory, 'evidence-mapping.json', mapping);
  await writeJson(outputDirectory, 'evaluation.json', { status: 'PENDING_HUMAN_REVIEW', questions: [] });
  await writeJson(outputDirectory, 'summary.json', { status: 'RUNNING', providerCalls: 0 });

  const allChunks = state.lessonDocuments.flatMap((document) =>
    document.chunks.map((chunk) => ({
      document,
      chunk,
      text: `passage: ${chunk.text}`,
    }))
  );
  const estimationChunks = state.lessonDocuments.flatMap((document) =>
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
      fingerprint: documentFingerprint(document.extracted_text),
      updated_at: '',
    }))
  );
  const initialEstimate = estimateSmokeCost(
    state.lessonDocuments,
    questions,
    mapping,
    estimationChunks,
  );
  plannedCostEstimate = initialEstimate;
  initialManifest.estimate = initialEstimate;
  const blockPreRun = async (error: string) => {
    await writeJson(outputDirectory, 'run-manifest.json', {
      ...initialManifest,
      estimate: initialEstimate,
      status: 'BLOCKED',
      completedAt: new Date().toISOString(),
      error,
    });
    await writeJson(outputDirectory, 'embedding-results.json', {
      status: 'BLOCKED',
      expectedChunks: 81,
      vectors: 0,
      documents: [],
      error,
    });
    await writeJson(outputDirectory, 'summary.json', { status: 'BLOCKED', providerCalls: 0, error });
    await saveUsage();
    throw new Error(error);
  };
  if (initialEstimate.estimatedCostUsd > SMOKE_LIMITS.maxEstimatedCostUsd) {
    await blockPreRun('Pre-run cost estimate exceeds USD 1; provider execution was not started.');
  }
  if (initialEstimate.estimatedInputTokens > SMOKE_LIMITS.maxInputTokens) {
    await blockPreRun('Pre-run input-token estimate exceeds the approved target.');
  }
  if (
    initialEstimate.maximumEmbeddingRequestTpmTokens > embeddingTpm * tokenWindowSafetyFraction
  ) {
    await blockPreRun('An embedding request exceeds the conservative TPM-safe window; no provider call was made.');
  }
  if (
    initialEstimate.maximumGenerationRequestTpmTokens > generationTpm * tokenWindowSafetyFraction
  ) {
    await blockPreRun('A generation request exceeds the conservative TPM-safe window; no provider call was made.');
  }
  initialManifest.status = 'RUNNING';
  await writeJson(outputDirectory, 'run-manifest.json', initialManifest);
  await saveUsage();

  const vectorIds = new Set(state.aiVectors.map((vector) => vector.chunk_id));
  let dimension: number | null = state.aiVectors[0]?.vector.length ?? null;
  const embeddingResults: Array<Record<string, unknown>> = [];
  const validateQueryVector = (vectors: number[][]) => {
    if (
      vectors.length !== 1 ||
      vectors[0].length === 0 ||
      vectors[0].some((value) => !Number.isFinite(value)) ||
      (dimension !== null && vectors[0].length !== dimension)
    ) {
      throw new Error('Query embedding is empty, non-finite, or dimensionally inconsistent.');
    }
    return vectors[0];
  };
  try {
    for (const document of state.lessonDocuments) {
      const snapshotDocument = mapping.documents.find((item) => item.runtimeDocumentId === document.id);
      if (!snapshotDocument || snapshotDocument.fileName !== document.file_name) {
        throw new Error(`Runtime document does not match the approved mapping: ${document.id}`);
      }
      let inserted = 0;
      for (let offset = 0; offset < document.chunks.length; offset += 16) {
        const batch = document.chunks.slice(offset, offset + 16);
        const passages = batch.map((chunk) => `passage: ${chunk.text}`);
        const response = await request(
          `document-embedding:${document.id}:${Math.floor(offset / 16)}`,
          'embedding',
          passages.join('\n'),
          () => provider.embed(passages, 'RETRIEVAL_DOCUMENT'),
        );
        if (
          response.value.length !== batch.length ||
          response.value.some((vector) =>
            vector.length === 0 || vector.some((value) => !Number.isFinite(value))
          )
        ) {
          throw new Error(`Invalid embedding response for document ${document.id}.`);
        }
        for (let index = 0; index < batch.length; index += 1) {
          const vector = response.value[index];
          if (dimension === null) dimension = vector.length;
          if (vector.length !== dimension) throw new Error('Embedding dimensions are inconsistent.');
          const chunk = batch[index];
          if (vectorIds.has(chunk.id)) throw new Error(`Duplicate embedding vector ID: ${chunk.id}`);
          vectorIds.add(chunk.id);
          state.aiVectors.push({
            document_id: document.id,
            lesson_id: document.lesson_id,
            class_id: document.class_id,
            subject_id: document.subject_id,
            file_name: document.file_name,
            chunk_id: chunk.id,
            chunk_index: chunk.index,
            text: chunk.text,
            vector,
            fingerprint: documentFingerprint(document.extracted_text),
            updated_at: new Date().toISOString(),
          });
          inserted += 1;
        }
        await persistState(state);
        embeddingResults.push({
          documentId: document.id,
          fileName: document.file_name,
          batchStart: offset,
          batchSize: batch.length,
          status: 'SUCCEEDED',
          latencyMs: response.latencyMs,
          usage: response.usage,
          vectorsStored: inserted,
        });
        await writeJson(outputDirectory, 'embedding-results.json', {
          status: 'RUNNING',
          expectedChunks: allChunks.length,
          vectors: state.aiVectors.length,
          vectorDimension: dimension,
          documents: embeddingResults,
        });
      }
      document.embedding_status = 'ready';
      await persistState(state);
    }
    if (
      state.aiVectors.length !== 81 ||
      vectorIds.size !== 81 ||
      state.aiVectors.some((item) =>
        item.vector.length !== dimension || item.vector.some((value) => !Number.isFinite(value))
      )
    ) {
      throw new Error('Final embedding validation failed: expected 81 unique, finite, equal-dimension vectors.');
    }
    await writeJson(outputDirectory, 'embedding-results.json', {
      status: 'SUCCEEDED',
      expectedChunks: 81,
      vectors: state.aiVectors.length,
      vectorDimension: dimension,
      documents: embeddingResults,
    });

    const vectorsById = new Map(state.aiVectors.map((vector) => [vector.chunk_id, vector]));
    const retrievalResults = [];
    const oracleResults = [];
    const endToEndResults = [];
    const evaluations = [];
    for (const question of questions) {
      const retrievalStart = now();
      const retrievalCall = await request(
        `retrieval-query:${question.questionId}`,
        'embedding',
        `query: ${question.question}`,
        () => provider.embed([`query: ${question.question}`], 'RETRIEVAL_QUERY'),
      );
      const retrievalVector = validateQueryVector(retrievalCall.value);
      const matches = rankRagChunks(state.aiVectors, retrievalVector, 6, 0.45);
      const retrieved = matches.map(({ chunk }) => chunk);
      const actualIds = retrieved.map((chunk) => chunk.chunk_id);
      const relevantIds = mapping.questions.find((item) => item.questionId === question.questionId)?.runtimeChunkIds ?? [];
      const rank = actualIds.findIndex((id) => relevantIds.includes(id));
      const metrics = relevantIds.length === 0
        ? { hitRateAtK: null, recallAtK: null, precisionAtK: null, mrr: null, note: 'N/A: no answerable ground-truth evidence.' }
        : {
          hitRateAtK: rank >= 0 ? 1 : 0,
          recallAtK: actualIds.filter((id) => relevantIds.includes(id)).length / relevantIds.length,
          precisionAtK: actualIds.length
            ? actualIds.filter((id) => relevantIds.includes(id)).length / actualIds.length
            : 0,
          mrr: rank >= 0 ? 1 / (rank + 1) : 0,
          note: null,
        };
      const retrievalRecord = {
        questionId: question.questionId,
        question: question.question,
        retrievedChunks: matches.map(({ chunk, similarity }, index) => ({
          rank: index + 1,
          chunkId: chunk.chunk_id,
          documentId: chunk.document_id,
          documentName: chunk.file_name,
          chunkIndex: chunk.chunk_index,
          similarity,
          text: chunk.text,
        })),
        expectedEvidenceChunkIds: relevantIds,
        metrics,
        embeddingLatencyMs: retrievalCall.latencyMs,
        retrievalLatencyMs: Math.max(0, now() - retrievalStart - retrievalCall.latencyMs),
      };
      retrievalResults.push(retrievalRecord);
      await writeJson(outputDirectory, 'retrieval-results.json', retrievalResults);

      const evidenceIds = mapping.questions.find((item) => item.questionId === question.questionId)?.runtimeChunkIds ?? [];
      const oracleChunks = evidenceIds.map((id) => vectorsById.get(id)).filter((item): item is RagChunk => Boolean(item));
      const oracleContext = oracleChunks.map((chunk, index) =>
        `[Nguồn ${index + 1}]\nTài liệu: ${chunk.file_name}\nNội dung: ${chunk.text}`
      ).join('\n\n');
      let oracleLatencyMs = 0;
      const oracleUsageRef: { value: GeminiTokenUsage | null } = { value: null };
      const oracleAnswer = await generateRagAnswer(question.question, oracleContext, async (prompt) => {
        const response = await request(
          `oracle-generation:${question.questionId}`,
          'generation',
          `${RAG_SYSTEM_INSTRUCTION}\n${prompt}`,
          () => provider.generate(prompt),
        );
        oracleLatencyMs = response.latencyMs;
        oracleUsageRef.value = response.usage;
        return response.value;
      });
      const oracleResult = {
        questionId: question.questionId,
        question: question.question,
        context: oracleContext,
        contextChunkIds: evidenceIds,
        answer: oracleAnswer,
        latencyMs: oracleLatencyMs,
        usage: oracleUsageRef.value,
        abstained: evaluateAbstention(oracleAnswer, question),
        faithfulness: evaluateFaithfulness(oracleAnswer, oracleChunks.map((chunk) => chunk.text)),
        reviewStatus: 'PENDING_HUMAN_REVIEW',
      };
      oracleResults.push(oracleResult);
      await writeJson(outputDirectory, 'oracle-results.json', oracleResults);

      const endToEndStarted = now();
      const endToEndQuery = await request(
        `end-to-end-query:${question.questionId}`,
        'embedding',
        `query: ${question.question}`,
        () => provider.embed([`query: ${question.question}`], 'RETRIEVAL_QUERY'),
      );
      const endToEndVector = validateQueryVector(endToEndQuery.value);
      const endToEndMatches = rankRagChunks(state.aiVectors, endToEndVector, 6, 0.45);
      const endToEndRetrieved = endToEndMatches.map(({ chunk }) => chunk);
      const endToEndContext = buildRagContext(endToEndMatches);
      let endToEndAnswer = noAnswer;
      let generationLatencyMs = 0;
      const usageRef: { value: GeminiTokenUsage | null } = { value: null };
      if (endToEndMatches.length > 0) {
        endToEndAnswer = await generateRagAnswer(question.question, endToEndContext, async (prompt) => {
          const response = await request(
            `end-to-end-generation:${question.questionId}`,
            'generation',
            `${RAG_SYSTEM_INSTRUCTION}\n${prompt}`,
            () => provider.generate(prompt),
          );
          generationLatencyMs = response.latencyMs;
          usageRef.value = response.usage;
          return response.value;
        });
      }
      const endToEndRecord = {
        runId,
        conversationId: randomUUID(),
        questionId: question.questionId,
        question: question.question,
        answer: endToEndAnswer,
        retrievedChunks: endToEndMatches.map(({ chunk, similarity }, index) => ({
          rank: index + 1,
          chunkId: chunk.chunk_id,
          documentId: chunk.document_id,
          documentName: chunk.file_name,
          chunkIndex: chunk.chunk_index,
          similarity,
          text: chunk.text,
        })),
        context: endToEndContext,
        references: endToEndMatches.map(({ chunk }) => ({
          documentId: chunk.document_id,
          documentName: chunk.file_name,
          chunkIndex: chunk.chunk_index,
        })),
        similarityScores: endToEndMatches.map(({ similarity }) => similarity),
        queryEmbeddingLatencyMs: endToEndQuery.latencyMs,
        generationLatencyMs,
        totalLatencyMs: Math.max(0, now() - endToEndStarted),
        usage: usageRef.value,
        queryEmbeddingUsage: endToEndQuery.usage,
      };
      endToEndResults.push(endToEndRecord);
      await writeJson(outputDirectory, 'end-to-end-results.json', endToEndResults);
      evaluations.push({
        questionId: question.questionId,
        oracle: {
          correctness: evaluateAnswer({
            runId,
            questionId: question.questionId,
            repeatIndex: 1,
            question: question.question,
            mode: 'oracle-context',
            generatedAnswer: oracleAnswer,
            retrievedChunks: oracleChunks.map((chunk) => ({
              chunkId: chunk.chunk_id,
              documentId: chunk.document_id,
              documentName: chunk.file_name,
              lessonId: chunk.lesson_id,
              chunkIndex: chunk.chunk_index,
              text: chunk.text,
              similarity: 1,
            })),
            retrievedChunkIds: evidenceIds,
            similarityScores: [],
            contextSentToLLM: oracleContext,
            actualReferences: oracleChunks.map((chunk) => ({
              documentId: chunk.document_id,
              documentName: chunk.file_name,
              chunkIndex: chunk.chunk_index,
            })),
            modelName: generationModel,
            embeddingModel,
            promptVersion: 'V0-RAGCHAT-1',
            promptHash: hash('V0-RAGCHAT-1'),
            retrievalConfig: { topK: 6, minimumSimilarity: 0.45 },
            retrievalLatencyMs: 0,
            generationLatencyMs: 0,
            totalLatencyMs: 0,
            inputTokens: null,
            outputTokens: null,
            estimatedCostUsd: null,
            errorStatus: null,
            timestamp: new Date().toISOString(),
          }, question).correctness,
          abstention: oracleResult.abstained,
          faithfulness: oracleResult.faithfulness,
        },
        endToEnd: {
          correctness: evaluateAnswer({
            runId,
            questionId: question.questionId,
            repeatIndex: 1,
            question: question.question,
            mode: 'end-to-end',
            generatedAnswer: endToEndAnswer,
            retrievedChunks: endToEndRetrieved.map((chunk, index) => ({
              chunkId: chunk.chunk_id,
              documentId: chunk.document_id,
              documentName: chunk.file_name,
              lessonId: chunk.lesson_id,
              chunkIndex: chunk.chunk_index,
              text: chunk.text,
              similarity: endToEndMatches[index].similarity,
            })),
            retrievedChunkIds: endToEndRetrieved.map((chunk) => chunk.chunk_id),
            similarityScores: endToEndMatches.map(({ similarity }) => similarity),
            contextSentToLLM: endToEndContext,
            actualReferences: endToEndMatches.map(({ chunk }) => ({
              documentId: chunk.document_id,
              documentName: chunk.file_name,
              chunkIndex: chunk.chunk_index,
            })),
            modelName: generationModel,
            embeddingModel,
            promptVersion: 'V0-RAGCHAT-1',
            promptHash: hash('V0-RAGCHAT-1'),
            retrievalConfig: { topK: 6, minimumSimilarity: 0.45 },
            retrievalLatencyMs: 0,
            generationLatencyMs,
            totalLatencyMs: 0,
            inputTokens: usageRef.value?.inputTokens ?? null,
            outputTokens: usageRef.value?.outputTokens ?? null,
            estimatedCostUsd: null,
            errorStatus: null,
            timestamp: new Date().toISOString(),
          }, question),
          abstention: evaluateAbstention(endToEndAnswer, question),
          faithfulness: evaluateFaithfulness(endToEndAnswer, endToEndRetrieved.map((chunk) => chunk.text)),
        },
        causalLabels: ['PENDING_HUMAN_REVIEW'],
      });
      await writeJson(outputDirectory, 'evaluation.json', {
        status: 'PENDING_HUMAN_REVIEW',
        judge: 'local deterministic evaluator; no LLM judge calls',
        questions: evaluations,
      });
    }
    const summary = {
      status: 'COMPLETED_NEEDS_HUMAN_REVIEW',
      runId,
      selectedQuestions: selectedQuestionIds,
      providerCalls: callRecords.length,
      failedProviderCalls: callRecords.filter((call) => call.status === 'failed').length,
      vectors: state.aiVectors.length,
      vectorDimension: dimension,
      estimate: initialEstimate,
      reportedUsage: {
        generationInputTokens: generationRequestsWithoutUsage ? null : actualInputTokens,
        generationOutputTokens: generationRequestsWithoutUsage ? null : actualOutputTokens,
        embeddingTokens: null,
        generationCostUsd: generationRequestsWithoutUsage ? null : actualGenerationCostUsd,
        status: generationRequestsWithoutUsage ? 'UNKNOWN_OR_PARTIAL' : 'AVAILABLE',
      },
      costIsEstimate: true,
      qualityConclusion: 'PENDING_HUMAN_REVIEW',
    };
    await writeJson(outputDirectory, 'summary.json', summary);
    await writeJson(outputDirectory, 'run-manifest.json', {
      ...initialManifest,
      status: 'COMPLETED_NEEDS_HUMAN_REVIEW',
      completedAt: new Date().toISOString(),
      providerCalls: callRecords.length,
    });
    return summary;
  } catch (error) {
    const safeError = sanitizeError(error, apiKeyToRedact);
    await writeJson(outputDirectory, 'embedding-results.json', {
      status: 'FAILED_STOPPED',
      expectedChunks: 81,
      vectors: state.aiVectors.length,
      vectorDimension: dimension,
      documents: embeddingResults,
      error: safeError,
    });
    await writeJson(outputDirectory, 'summary.json', {
      status: 'FAILED_STOPPED',
      runId,
      providerCalls: callRecords.length,
      failedProviderCalls: callRecords.filter((call) => call.status === 'failed').length,
      vectorsStored: state.aiVectors.length,
      error: safeError,
    });
    await writeJson(outputDirectory, 'run-manifest.json', {
      ...initialManifest,
      status: 'FAILED_STOPPED',
      completedAt: new Date().toISOString(),
      providerCalls: callRecords.length,
    });
    throw new Error(safeError);
  }
};
