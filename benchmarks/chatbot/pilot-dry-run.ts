import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { auditReusableVectors, buildPilotDryRun, validateBenchmarkTarget, writePilotArtifacts } from './pilot-runner';
import type {
  PilotMapping,
  PilotParaphraseDataset,
  PilotSmokeReference,
  PilotVectorAudit,
} from './pilot-runner';
import type { GoldenDataset } from './types';

const root = process.cwd();
const benchmarkDirectory = path.join(root, 'benchmarks', 'chatbot');
const resultDirectory = path.join(benchmarkDirectory, 'results', 'pilot-v0');
const snapshotDirectory = path.join(
  benchmarkDirectory,
  'snapshots',
  'pilot-primary-marketing-approved-2026-12-03-v1',
);
const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const readJson = async <T>(file: string): Promise<T> =>
  JSON.parse(await readFile(file, 'utf8')) as T;
const env = dotenv.parse(await readFile(path.resolve('.env.benchmark'), 'utf8'));
const databaseUrl = env.BENCHMARK_DATABASE_URL;
const fileDirectory = env.BENCHMARK_AI_FILES_DIR;
const generationModel = env.GEMINI_MODEL?.trim();
const embeddingModel = env.GEMINI_EMBEDDING_MODEL?.trim();
if (!databaseUrl || !fileDirectory || !generationModel || !embeddingModel) {
  throw new Error('Pilot dry-run requires benchmark database, document storage, and model configuration.');
}
validateBenchmarkTarget(databaseUrl);
if (
  generationModel !== 'gemini-3.5-flash-lite' ||
  embeddingModel !== 'gemini-embedding-001'
) {
  throw new Error('Pilot dry-run model configuration differs from approved Baseline V0.');
}
try {
  await stat(resultDirectory);
  throw new Error('Pilot result directory already exists; refusing to overwrite artifacts or human review.');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const dataset = await readJson<GoldenDataset & { status: string }>(
  path.join(benchmarkDirectory, 'datasets', 'pilot-20.approved.json'),
);
const paraphrases = await readJson<PilotParaphraseDataset>(
  path.join(benchmarkDirectory, 'datasets', 'pilot-paraphrase.approved.json'),
);
const mapping = await readJson<PilotMapping>(
  path.join(benchmarkDirectory, 'results', 'approved-ingest-mapping.json'),
);
const snapshot = await readJson<{
  snapshotVersion: string;
  snapshotSha256: string;
  documents: Array<{ fileName: string; sha256: string }>;
}>(path.join(snapshotDirectory, 'manifest.json'));
const evidence = await readJson<{
  snapshotSha256: string;
  questions: Array<{ questionId: string; expectedStableChunkIds: string[] }>;
}>(path.join(snapshotDirectory, 'evidence-map.json'));
const inventory = await readJson<{
  chunks: Array<{ chunkId: string; text: string; fileName: string; chunkIndex: number }>;
}>(path.join(benchmarkDirectory, 'results', 'chunk-inventory.json'));
const smokeManifest = await readJson<PilotSmokeReference['manifest']>(
  path.join(benchmarkDirectory, 'results', 'pilot-smoke-v0', 'run-manifest.json'),
);
const smokeApiUsage = await readJson<PilotSmokeReference['apiUsage']>(
  path.join(benchmarkDirectory, 'results', 'pilot-smoke-v0', 'api-usage.json'),
);
const smokeEmbeddingResults = await readJson<{
  status: string;
  vectors: number;
  vectorDimension: number;
}>(path.join(benchmarkDirectory, 'results', 'pilot-smoke-v0', 'embedding-results.json'));
if (
  snapshot.snapshotVersion !== mapping.snapshotVersion ||
  snapshot.snapshotSha256 !== mapping.snapshotSha256 ||
  evidence.snapshotSha256 !== snapshot.snapshotSha256 ||
  evidence.questions.length !== 20 ||
  snapshot.documents.length !== 8 ||
  mapping.questions.length !== 20 ||
  mapping.questions.some((question) =>
    !evidence.questions.some((item) =>
      item.questionId === question.questionId &&
      JSON.stringify(item.expectedStableChunkIds) === JSON.stringify(question.expectedStableChunkIds),
    ),
  ) ||
  smokeEmbeddingResults.status !== 'SUCCEEDED' ||
  smokeEmbeddingResults.vectors !== 81 ||
  smokeEmbeddingResults.vectorDimension !== 3072
) {
  throw new Error('Approved dataset, snapshot, evidence map, and ingestion mapping do not match.');
}

const client = new pg.Client({
  connectionString: databaseUrl,
  options: '-c default_transaction_read_only=on',
});
let vectorAudit: PilotVectorAudit;
await client.connect();
try {
  await client.query('BEGIN READ ONLY');
  const identity = await client.query(`
    SELECT current_database() AS database,
           current_user AS role,
           inet_server_port() AS server_port,
           (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
           (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS can_create_database,
           state
    FROM smart_classroom_state WHERE id = 1
  `);
  const row = identity.rows[0];
  if (
    row.database !== 'smart_classroom_benchmark' ||
    row.role !== 'smart_classroom_benchmark_app' ||
    Number(row.server_port) !== 5432 ||
    row.is_superuser ||
    row.can_create_database
  ) {
    throw new Error('Pilot dry-run is not connected to the isolated benchmark database with the restricted runtime role.');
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
    throw new Error('Benchmark database contains unexpected data or conversations.');
  }
  vectorAudit = auditReusableVectors(state, mapping);
  for (const document of mapping.documents) {
    const snapshotDocument = snapshot.documents.find((item) =>
      item.fileName === document.fileName && item.sha256 === document.sha256,
    );
    const storedDocument = state.lessonDocuments.find((item: { id: number }) =>
      item.id === document.runtimeDocumentId,
    );
    if (!snapshotDocument || !storedDocument?.storage_key) {
      throw new Error(`Missing approved snapshot or stored PDF: ${document.fileName}`);
    }
    const storedPdf = await readFile(path.join(fileDirectory, storedDocument.storage_key));
    if (digest(storedPdf) !== document.sha256) {
      throw new Error(`Stored PDF hash differs from approved snapshot: ${document.fileName}`);
    }
  }
  await client.query('ROLLBACK');
} finally {
  await client.end();
}

const { manifest, artifactFiles } = buildPilotDryRun({
  dataset,
  paraphrases,
  mapping,
  inventoryChunks: inventory.chunks,
  vectorAudit,
  smoke: { manifest: smokeManifest, apiUsage: smokeApiUsage },
});
await writePilotArtifacts(resultDirectory, artifactFiles);
console.log(JSON.stringify({
  status: manifest.status,
  outputDirectory: path.relative(root, resultDirectory),
  evaluationRunsPlanned: manifest.evaluationPlan.totalRuns,
  providerCallsPlanned: manifest.providerCalls.planned.total,
  providerCallsExecuted: 0,
  vectorsReused: manifest.vectorReuse.vectorCount,
  pilotReadiness: 'BLOCKED',
}, null, 2));
