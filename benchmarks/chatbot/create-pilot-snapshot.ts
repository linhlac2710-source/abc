import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GoldenDataset } from './types';

const root = process.cwd();
const benchmarkDirectory = path.join(root, 'benchmarks', 'chatbot');
const resultsDirectory = path.join(benchmarkDirectory, 'results');
const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');

interface DocumentInventory {
  documentCount: number;
  totalPages: number;
  totalExtractedCharacters: number;
  documents: Array<{
    fileName: string;
    relativePath: string;
    byteSize: number;
    sha256: string;
    pageCount: number;
    chunkCount: number;
    pagesWithoutExtractableText: number[];
  }>;
}

interface ChunkInventory {
  algorithm: string;
  configuration: {
    maximumCharacters: number;
    preferredBreak: string;
    preferredBreakMinimumOffset: number;
    overlap: number;
  };
  chunks: Array<{
    chunkId: string;
    chunkIndex: number;
    fileName: string;
    text: string;
    expectedPageNumbers: number[];
  }>;
}

export const createStableChunkId = (input: {
  snapshotVersion: string;
  fileName: string;
  documentSha256: string;
  chunkIndex: number;
  chunkSha256: string;
}) => `chunk-${digest(JSON.stringify([
  input.snapshotVersion,
  input.fileName,
  input.documentSha256,
  input.chunkIndex,
  input.chunkSha256,
]))}`;

const readJson = async <T>(filePath: string): Promise<T> =>
  JSON.parse(await readFile(filePath, 'utf8')) as T;

export interface PilotSnapshotOptions {
  snapshotVersion?: string;
  datasetFile?: string;
  paraphraseFile?: string;
  expectedReviewStatus?: 'PENDING_REVIEW' | 'APPROVED';
  copySourcesIntoSnapshot?: boolean;
}

export const createPilotSnapshot = async (options: PilotSnapshotOptions = {}) => {
  const snapshotVersion = options.snapshotVersion ?? 'pilot-primary-marketing-2026-12-03-v1';
  const documentInventoryPath = path.join(resultsDirectory, 'document-inventory.json');
  const chunkInventoryPath = path.join(resultsDirectory, 'chunk-inventory.json');
  const datasetFile = options.datasetFile ?? 'pilot-20.draft.json';
  const paraphraseFile = options.paraphraseFile ?? 'pilot-paraphrase.draft.json';
  const expectedReviewStatus = options.expectedReviewStatus ?? 'PENDING_REVIEW';
  const datasetPath = path.join(benchmarkDirectory, 'datasets', datasetFile);
  const paraphrasePath = path.join(benchmarkDirectory, 'datasets', paraphraseFile);
  const snapshotDirectory = path.join(benchmarkDirectory, 'snapshots', snapshotVersion);
  const chunkerPath = path.join(root, 'src', 'server', 'lessonDocumentStorage.ts');
  const ragChatPath = path.join(root, 'src', 'server', 'ragChat.ts');
  const serverPath = path.join(root, 'server.ts');
  const extractorPath = path.join(benchmarkDirectory, 'inspect-input-documents.ts');
  const baselineConfigPath = path.join(benchmarkDirectory, 'configs', 'v0.json');
  const documentInventory = await readJson<DocumentInventory>(documentInventoryPath);
  const chunkInventory = await readJson<ChunkInventory>(chunkInventoryPath);
  const dataset = await readJson<GoldenDataset & { status?: string }>(datasetPath);
  const paraphrases = await readJson<{
    pairs: Array<{ questionId: string; reviewStatus: string }>;
    status?: string;
  }>(paraphrasePath);
  if (
    documentInventory.documents.length !== 8 ||
    documentInventory.totalPages !== 246 ||
    documentInventory.totalExtractedCharacters !== 82540 ||
    chunkInventory.chunks.length !== 81 ||
    dataset.questions.length !== 20 ||
    paraphrases.pairs.length !== 20 ||
    dataset.questions.some((question) => question.reviewStatus !== expectedReviewStatus) ||
    paraphrases.pairs.some((pair) => pair.reviewStatus !== expectedReviewStatus)
  ) {
    throw new Error(`Pilot snapshot inputs must all have status ${expectedReviewStatus}.`);
  }
  if (
    expectedReviewStatus === 'APPROVED' &&
    (dataset.status !== 'APPROVED' || paraphrases.status !== 'APPROVED')
  ) {
    throw new Error('Approved snapshot requires APPROVED status in both source datasets.');
  }

  const documentRecords = [];
  const stableChunks = new Map<string, {
    stableChunkId: string;
    fileName: string;
    chunkIndex: number;
    text: string;
    textSha256: string;
    expectedPageNumbers: number[];
  }>();

  for (const document of documentInventory.documents) {
    const sourcePath = path.resolve(root, document.relativePath);
    const sourceBytes = await readFile(sourcePath);
    const sourceSha256 = digest(sourceBytes);
    if (sourceSha256 !== document.sha256) {
      throw new Error(`Source PDF changed since inventory creation: ${document.fileName}`);
    }

    const documentChunks = chunkInventory.chunks
      .filter((chunk) => chunk.fileName === document.fileName)
      .sort((left, right) => left.chunkIndex - right.chunkIndex);
    if (documentChunks.length !== document.chunkCount) {
      throw new Error(`Chunk count changed for ${document.fileName}.`);
    }
    if (documentChunks.some((chunk, index) => chunk.chunkIndex !== index)) {
      throw new Error(`Chunk indices are not contiguous for ${document.fileName}.`);
    }

    const chunkRecords = documentChunks.map((chunk) => {
      const textSha256 = digest(chunk.text);
      const stableChunkId = createStableChunkId({
        snapshotVersion,
        fileName: document.fileName,
        documentSha256: sourceSha256,
        chunkIndex: chunk.chunkIndex,
        chunkSha256: textSha256,
      });
      if (stableChunks.has(chunk.chunkId)) {
        throw new Error(`Duplicate offline chunk ID: ${chunk.chunkId}`);
      }
      stableChunks.set(chunk.chunkId, {
        stableChunkId,
        fileName: chunk.fileName,
        chunkIndex: chunk.chunkIndex,
        text: chunk.text,
        textSha256,
        expectedPageNumbers: chunk.expectedPageNumbers,
      });
      return {
        offlineChunkId: chunk.chunkId,
        stableChunkId,
        chunkIndex: chunk.chunkIndex,
        textSha256,
        expectedPageNumbers: chunk.expectedPageNumbers,
      };
    });

    documentRecords.push({
      fileName: document.fileName,
      relativePath: document.relativePath,
      byteSize: sourceBytes.length,
      sha256: sourceSha256,
      pageCount: document.pageCount,
      chunkCount: chunkRecords.length,
      pagesWithoutExtractableText: document.pagesWithoutExtractableText,
      stableDocumentId: `document-${digest(JSON.stringify([
        snapshotVersion,
        document.fileName,
        sourceSha256,
      ]))}`,
      chunks: chunkRecords,
    });
  }

  const expectedTotalChunks = documentInventory.documents.reduce(
    (total, document) => total + document.chunkCount,
    0,
  );
  const uniqueStableIds = new Set([...stableChunks.values()].map((chunk) => chunk.stableChunkId));
  if (
    stableChunks.size !== expectedTotalChunks ||
    stableChunks.size !== chunkInventory.chunks.length ||
    uniqueStableIds.size !== stableChunks.size
  ) {
    throw new Error('Document and chunk inventories do not reconcile.');
  }

  const evidenceQuestions = dataset.questions.map((question) => {
    const questionChunks = (question.expectedChunkIds ?? []).map((offlineChunkId) => {
      const chunk = stableChunks.get(offlineChunkId);
      if (!chunk) {
        throw new Error(`${question.questionId} references missing chunk ${offlineChunkId}.`);
      }
      return { offlineChunkId, ...chunk };
    });
    const mappedPages = new Set(questionChunks.flatMap((chunk) => chunk.expectedPageNumbers));
    for (const page of question.expectedPageNumbers) {
      if (page !== null && !mappedPages.has(page)) {
        throw new Error(`${question.questionId} references page ${page} outside its expected chunks.`);
      }
    }
    const mappedDocuments = new Set(questionChunks.map((chunk) => chunk.fileName));
    for (const documentName of question.expectedSourceDocuments ?? []) {
      if (!mappedDocuments.has(documentName)) {
        throw new Error(`${question.questionId} references a source document outside its expected chunks.`);
      }
    }
    const evidence = question.expectedEvidence.map((quote) => {
      const matches = questionChunks.filter((chunk) => chunk.text.includes(quote));
      if (matches.length === 0) {
        throw new Error(`${question.questionId} evidence is missing from its referenced chunks.`);
      }
      return {
        quote,
        stableChunkIds: matches.map((chunk) => chunk.stableChunkId),
      };
    });
    return {
      questionId: question.questionId,
      answerable: question.answerable,
      expectedOfflineChunkIds: question.expectedChunkIds ?? [],
      expectedStableChunkIds: questionChunks.map((chunk) => chunk.stableChunkId),
      expectedSourceDocuments: question.expectedSourceDocuments ?? [],
      expectedPageNumbers: question.expectedPageNumbers,
      evidence,
      reviewStatus: question.reviewStatus,
    };
  });

  const chunkerBytes = await readFile(chunkerPath);
  const ragChatBytes = await readFile(ragChatPath);
  const serverBytes = await readFile(serverPath);
  const extractorBytes = await readFile(extractorPath);
  const baselineConfigBytes = await readFile(baselineConfigPath);
  const datasetBytes = await readFile(datasetPath);
  const paraphraseBytes = await readFile(paraphrasePath);
  const documentInventoryBytes = await readFile(documentInventoryPath);
  const chunkInventoryBytes = await readFile(chunkInventoryPath);
  const manifestBody = {
    schemaVersion: 1,
    snapshotVersion,
    courseScope: 'primary-course only',
    documentCount: documentRecords.length,
    totalPages: documentInventory.totalPages,
    totalExtractedCharacters: documentInventory.totalExtractedCharacters,
    chunkCount: stableChunks.size,
    chunking: {
      algorithm: chunkInventory.algorithm,
      configuration: chunkInventory.configuration,
      implementationPath: 'src/server/lessonDocumentStorage.ts',
      implementationSha256: digest(chunkerBytes),
    },
    baselineImplementation: {
      extractionPath: 'benchmarks/chatbot/inspect-input-documents.ts',
      extractionSha256: digest(extractorBytes),
      ragPath: 'src/server/ragChat.ts',
      ragSha256: digest(ragChatBytes),
      serverPath: 'server.ts',
      serverSha256: digest(serverBytes),
    },
    baselineConfig: {
      path: 'benchmarks/chatbot/configs/v0.json',
      sha256: digest(baselineConfigBytes),
    },
    sourceArtifacts: {
      documentInventorySha256: digest(documentInventoryBytes),
      chunkInventorySha256: digest(chunkInventoryBytes),
      datasetPath: `benchmarks/chatbot/datasets/${datasetFile}`,
      datasetSha256: digest(datasetBytes),
      datasetQuestionCount: dataset.questions.length,
      datasetReviewStatus: expectedReviewStatus,
      datasetReviewStatusCount: dataset.questions.filter(
        (question) => question.reviewStatus === expectedReviewStatus,
      ).length,
      paraphrasePath: `benchmarks/chatbot/datasets/${paraphraseFile}`,
      paraphraseSha256: digest(paraphraseBytes),
      paraphraseCount: paraphrases.pairs.length,
      paraphraseReviewStatus: expectedReviewStatus,
    },
    documents: documentRecords,
    productionMapping: {
      productionChunkIdsAreRandom: true,
      requiredMatchFields: ['source PDF SHA-256', 'document file name', 'chunk index', 'chunk text SHA-256'],
      mismatchAction: 'Stop mapping and investigate; do not use fuzzy matching.',
      productionDocumentIds: 'Unavailable until an approved test-database ingestion.',
    },
  };
  const manifest = {
    ...manifestBody,
    snapshotSha256: digest(JSON.stringify(manifestBody)),
  };
  const evidenceMap = {
    schemaVersion: 1,
    snapshotVersion,
    snapshotSha256: manifest.snapshotSha256,
    questions: evidenceQuestions,
  };

  for (const outputName of ['manifest.json', 'evidence-map.json']) {
    try {
      await access(path.join(snapshotDirectory, outputName));
      throw new Error(`Refusing to overwrite immutable snapshot file: ${outputName}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  await mkdir(snapshotDirectory, { recursive: true });
  if (options.copySourcesIntoSnapshot) {
    await writeFile(path.join(snapshotDirectory, datasetFile), datasetBytes, { flag: 'wx' });
    await writeFile(path.join(snapshotDirectory, paraphraseFile), paraphraseBytes, { flag: 'wx' });
  }
  await writeFile(
    path.join(snapshotDirectory, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    path.join(snapshotDirectory, 'evidence-map.json'),
    `${JSON.stringify(evidenceMap, null, 2)}\n`,
    'utf8',
  );
  return {
    snapshotVersion,
    snapshotSha256: manifest.snapshotSha256,
    documentCount: documentRecords.length,
    chunkCount: stableChunks.size,
    questionCount: dataset.questions.length,
    evidenceMapQuestionCount: evidenceQuestions.length,
  };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await createPilotSnapshot(), null, 2));
}
