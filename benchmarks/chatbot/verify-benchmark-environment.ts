import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { auditReusableVectors } from './pilot-runner';
import type { GoldenDataset } from './types';

const root = process.cwd();
const benchmarkDirectory = path.join(root, 'benchmarks', 'chatbot');
const expectedDatabase = 'smart_classroom_benchmark';
const expectedRole = 'smart_classroom_benchmark_app';
const snapshotVersion = 'pilot-primary-marketing-approved-2026-12-03-v1';
const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const env = dotenv.parse(await readFile(path.resolve('.env.benchmark'), 'utf8'));
const databaseUrl = env.BENCHMARK_DATABASE_URL;
const fileDirectory = env.BENCHMARK_AI_FILES_DIR;
const generationModel = env.GEMINI_MODEL?.trim();
const embeddingModel = env.GEMINI_EMBEDDING_MODEL?.trim();
if (
  !databaseUrl ||
  !fileDirectory ||
  env.BENCHMARK_EXPECTED_DATABASE !== expectedDatabase ||
  !generationModel ||
  !embeddingModel
) {
  throw new Error('Benchmark database, model, or file-storage configuration is missing.');
}
if (generationModel !== 'gemini-3.5-flash-lite' || embeddingModel !== 'gemini-embedding-001') {
  throw new Error('Benchmark Gemini model configuration differs from approved Baseline V0.');
}

const parsedUrl = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname) ||
  (parsedUrl.port && parsedUrl.port !== '5432') ||
  decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, '')) !== expectedDatabase ||
  decodeURIComponent(parsedUrl.username) !== expectedRole
) {
  throw new Error('Benchmark environment is not connected to the expected local test database.');
}

const snapshotDirectory = path.join(benchmarkDirectory, 'snapshots', snapshotVersion);
const manifest = JSON.parse(await readFile(
  path.join(snapshotDirectory, 'manifest.json'),
  'utf8',
)) as {
  snapshotVersion: string;
  snapshotSha256: string;
  documents: Array<{ fileName: string; sha256: string; stableDocumentId: string }>;
};
const evidence = JSON.parse(await readFile(
  path.join(snapshotDirectory, 'evidence-map.json'),
  'utf8',
)) as {
  snapshotSha256: string;
  questions: Array<{ questionId: string; expectedStableChunkIds: string[] }>;
};
const mapping = JSON.parse(await readFile(
  path.join(benchmarkDirectory, 'results', 'approved-ingest-mapping.json'),
  'utf8',
)) as {
  status: string;
  snapshotVersion: string;
  snapshotSha256: string;
  documents: Array<{
    runtimeDocumentId: number;
    stableDocumentId: string;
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
};
const smokeManifest = JSON.parse(await readFile(
  path.join(benchmarkDirectory, 'results', 'pilot-smoke-v0', 'run-manifest.json'),
  'utf8',
)) as {
  status: string;
  models: { generation: string; embedding: string };
};
const dataset = JSON.parse(await readFile(
  path.join(benchmarkDirectory, 'datasets', 'pilot-20.approved.json'),
  'utf8',
)) as GoldenDataset & { status: string };
if (
  manifest.snapshotVersion !== snapshotVersion ||
  evidence.snapshotSha256 !== manifest.snapshotSha256 ||
  mapping.snapshotVersion !== snapshotVersion ||
  mapping.snapshotSha256 !== manifest.snapshotSha256 ||
  dataset.status !== 'APPROVED' ||
  dataset.questions.length !== 20 ||
  dataset.questions.some((question) => question.reviewStatus !== 'APPROVED') ||
  evidence.questions.length !== 20 ||
  mapping.questions.length !== 20 ||
  smokeManifest.status !== 'COMPLETED_NEEDS_HUMAN_REVIEW' ||
  smokeManifest.models.generation !== generationModel ||
  smokeManifest.models.embedding !== embeddingModel
) {
  throw new Error('Approved dataset, snapshot, and runtime mapping are inconsistent.');
}

const client = new pg.Client({
  connectionString: databaseUrl,
  options: '-c default_transaction_read_only=on',
});
let vectorAudit: ReturnType<typeof auditReusableVectors>;
await client.connect();
try {
  await client.query('BEGIN READ ONLY');
  const identity = await client.query(`
    SELECT current_database() AS database,
           current_user AS role,
           inet_server_addr()::text AS server_address,
           inet_server_port() AS server_port,
           (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
           (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS can_create_database,
           state
    FROM smart_classroom_state WHERE id = 1
  `);
  const row = identity.rows[0];
  if (
    row.database !== expectedDatabase ||
    row.role !== expectedRole ||
    row.is_superuser ||
    row.can_create_database ||
    Number(row.server_port) !== 5432
  ) {
    throw new Error('Connected database identity or runtime-role privileges do not match the benchmark environment.');
  }
  const state = typeof row.state === 'string' ? JSON.parse(row.state) : row.state;
  if (
    state.users?.length !== 2 ||
    state.classes?.length !== 1 ||
    state.enrollments?.length !== 1 ||
    state.lessons?.length !== 8 ||
    state.lessonDocuments?.length !== 8 ||
    state.aiConversations?.length !== 0
  ) {
    throw new Error('Benchmark state includes missing or unexpected accounts, classes, documents, vectors, or conversations.');
  }
  vectorAudit = auditReusableVectors(state, mapping);

  const runtimeChunks = new Map<string, {
    stableChunkId: string;
    offlineChunkId: string;
  }>();
  const lessonDocumentIds = new Set<number>();
  for (const document of mapping.documents) {
    const snapshotDocument = manifest.documents.find((item) =>
      item.fileName === document.fileName && item.sha256 === document.sha256,
    );
    const storedDocument = state.lessonDocuments.find((item: { id: number }) =>
      item.id === document.runtimeDocumentId,
    );
    if (
      !snapshotDocument ||
      snapshotDocument.stableDocumentId !== document.stableDocumentId ||
      !storedDocument ||
      storedDocument.file_name !== document.fileName ||
      storedDocument.embedding_status !== 'ready' ||
      storedDocument.embedding_error ||
      !storedDocument.storage_key
    ) {
      throw new Error(`Runtime document does not match the approved snapshot: ${document.fileName}`);
    }
    const storedPdf = await readFile(path.join(fileDirectory, storedDocument.storage_key));
    if (digest(storedPdf) !== document.sha256) {
      throw new Error(`Stored benchmark PDF hash differs from snapshot: ${document.fileName}`);
    }
    if (storedDocument.chunks.length !== document.chunks.length) {
      throw new Error(`Stored runtime chunk count differs from mapping: ${document.fileName}`);
    }
    for (const chunk of document.chunks) {
      const storedChunk = storedDocument.chunks.find((item: { id: string }) =>
        item.id === chunk.runtimeChunkId,
      );
      if (
        !storedChunk ||
        storedChunk.index !== chunk.chunkIndex ||
        digest(storedChunk.text) !== chunk.textSha256
      ) {
        throw new Error(`Runtime chunk does not match its saved mapping: ${document.fileName}#${chunk.chunkIndex}`);
      }
      runtimeChunks.set(chunk.runtimeChunkId, {
        stableChunkId: chunk.stableChunkId,
        offlineChunkId: chunk.offlineChunkId,
      });
    }
    lessonDocumentIds.add(document.runtimeDocumentId);
  }
  if (
    runtimeChunks.size !== 81 ||
    lessonDocumentIds.size !== 8 ||
    mapping.questions.some((question) =>
      question.expectedStableChunkIds.length !== question.runtimeChunkIds.length ||
      question.runtimeChunkIds.some((id, index) =>
        runtimeChunks.get(id)?.stableChunkId !== question.expectedStableChunkIds[index],
      ),
    ) ||
    evidence.questions.some((question) =>
      !mapping.questions.some((runtimeQuestion) =>
        runtimeQuestion.questionId === question.questionId &&
        JSON.stringify(runtimeQuestion.expectedStableChunkIds) === JSON.stringify(question.expectedStableChunkIds),
      ),
    )
  ) {
    throw new Error('Runtime evidence mapping does not exactly match approved question evidence.');
  }
  await client.query('ROLLBACK');
} finally {
  await client.end();
}
if (!vectorAudit) throw new Error('Benchmark vector audit did not complete.');

const sourceDatabaseUrl = new URL(databaseUrl);
sourceDatabaseUrl.pathname = '/smart_classroom';
const sourceProbe = new pg.Client({
  connectionString: sourceDatabaseUrl.toString(),
  options: '-c default_transaction_read_only=on',
});
let sourceDatabaseConnection = 'DENIED';
try {
  await sourceProbe.connect();
  sourceDatabaseConnection = 'CONNECTED_READ_ONLY';
  await sourceProbe.query('BEGIN READ ONLY');
  const permissions = await sourceProbe.query(`
    SELECT has_table_privilege(current_user, 'public.smart_classroom_state', 'SELECT') AS can_read,
           has_table_privilege(current_user, 'public.smart_classroom_state', 'INSERT')
             OR has_table_privilege(current_user, 'public.smart_classroom_state', 'UPDATE')
             OR has_table_privilege(current_user, 'public.smart_classroom_state', 'DELETE') AS can_write
  `);
  if (permissions.rows[0].can_read || permissions.rows[0].can_write) {
    throw new Error('Benchmark runtime role has read/write privileges in the source application database.');
  }
  try {
    await sourceProbe.query(
      'SELECT state FROM public.smart_classroom_state WHERE false LIMIT 0',
    );
    throw new Error('Benchmark runtime role can SELECT the source application state table.');
  } catch (error) {
    if ((error as pg.DatabaseError).code !== '42501') throw error;
  }
  await sourceProbe.query('ROLLBACK');
} catch (error) {
  if ((error as pg.DatabaseError).code !== '42501') throw error;
} finally {
  await sourceProbe.end();
}

console.log(JSON.stringify({
  status: 'VERIFIED_NO_PROVIDER_CALLS',
  database: expectedDatabase,
  runtimeRole: expectedRole,
  documents: 8,
  pages: 246,
  chunks: 81,
  approvedQuestions: 20,
  answerableQuestions: dataset.questions.filter((question) => question.answerable).length,
  unanswerableQuestions: dataset.questions.filter((question) => !question.answerable).length,
  runtimeHashesMatched: true,
  vectors: vectorAudit.vectorCount,
  vectorDimension: vectorAudit.vectorDimension,
  embeddingModel: vectorAudit.embeddingModel,
  conversations: 0,
  sourceDatabaseAccess: sourceDatabaseConnection,
  sourceStateReadWritePrivileges: false,
  gemini: {
    generationModel,
    embeddingModel,
  },
  providerQuota: {
    status: 'NOT_RECHECKED_NO_PROVIDER_CALLS',
    configuredQuotaValuesAreHistoricalOnly: true,
  },
  providerCalls: 0,
}, null, 2));
