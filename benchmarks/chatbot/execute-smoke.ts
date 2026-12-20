import { spawnSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { loadDataset } from './runner';
import {
  createGoogleSmokeProvider,
  runSmokeBenchmark,
  validateBenchmarkEnvironment,
} from './live-runner';
import type {
  BenchmarkEnvironment,
  SmokeMapping,
  SmokeState,
} from './live-runner';
import type { GoldenDataset } from './types';

const expectedDatabase = 'smart_classroom_benchmark';
const expectedRole = 'smart_classroom_benchmark_app';
const isLoopbackAddress = (address: unknown) =>
  typeof address === 'string' &&
  ['127.0.0.1', '::1'].includes(address.split('/')[0]);
const confirmedTokensPerMinute = {
  generation: 250_000,
  embedding: 30_000,
};

export const executeSmokeFromCli = async (args: Map<string, string>) => {
  const envFile = path.resolve('.env.benchmark');
  const environment = dotenv.parse(await readFile(envFile, 'utf8')) as Partial<BenchmarkEnvironment>;
  const configurationErrors = validateBenchmarkEnvironment(environment);
  if (configurationErrors.length) {
    throw new Error(`Live benchmark configuration is blocked: ${configurationErrors.join(' ')}`);
  }
  if (args.get('--concurrency') && Number(args.get('--concurrency')) !== 1) {
    throw new Error('Smoke execution requires --concurrency 1.');
  }
  if (args.get('--max-calls') && Number(args.get('--max-calls')) !== 20) {
    throw new Error('Smoke execution requires --max-calls 20.');
  }

  const verifier = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
  const preflight = spawnSync(process.execPath, [
    verifier,
    path.resolve('benchmarks', 'chatbot', 'verify-benchmark-environment.ts'),
  ], { encoding: 'utf8', windowsHide: true });
  if (preflight.error || preflight.status !== 0) {
    throw new Error('Benchmark environment preflight failed; no provider request was sent.');
  }

  const dataset = await loadDataset(path.resolve(
    'benchmarks', 'chatbot', 'datasets', 'pilot-20.approved.json',
  )) as GoldenDataset & { status: string };
  const mapping = JSON.parse(await readFile(path.resolve(
    'benchmarks', 'chatbot', 'results', 'approved-ingest-mapping.json',
  ), 'utf8')) as SmokeMapping & { status: string };
  if (mapping.status !== 'PREPARED_NO_EMBEDDINGS') {
    throw new Error('Approved ingest mapping is not in the expected initial state.');
  }
  const outputDirectory = path.resolve('benchmarks', 'chatbot', 'results', 'pilot-smoke-v0');
  try {
    await access(outputDirectory);
    throw new Error('Smoke output directory already exists; refusing to overwrite prior results.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const client = new pg.Client({
    connectionString: environment.BENCHMARK_DATABASE_URL,
  });
  await client.connect();
  try {
    const identity = await client.query(`
      SELECT current_database() AS database, current_user AS role,
             inet_server_addr()::text AS server_address, inet_server_port() AS server_port
    `);
    const row = identity.rows[0];
    if (
      row.database !== expectedDatabase ||
      row.role !== expectedRole ||
      Number(row.server_port) !== 5432 ||
      !isLoopbackAddress(row.server_address)
    ) {
      throw new Error('Connected database is not the approved local benchmark database.');
    }
    const result = await client.query(
      'SELECT state FROM smart_classroom_state WHERE id = 1',
    );
    const state = (typeof result.rows[0]?.state === 'string'
      ? JSON.parse(result.rows[0].state)
      : result.rows[0]?.state) as SmokeState | undefined;
    if (!state || state.aiVectors?.length !== 0) {
      throw new Error('Benchmark database must be in the verified, not-yet-embedded state.');
    }
    const provider = createGoogleSmokeProvider({
      GEMINI_API_KEY: environment.GEMINI_API_KEY!,
      GEMINI_MODEL: environment.GEMINI_MODEL!,
      GEMINI_EMBEDDING_MODEL: environment.GEMINI_EMBEDDING_MODEL!,
    });
    const summary = await runSmokeBenchmark({
      provider,
      state,
      dataset,
      mapping,
      outputDirectory,
      generationModel: environment.GEMINI_MODEL!,
      embeddingModel: environment.GEMINI_EMBEDDING_MODEL!,
      quotaVerified: environment.BENCHMARK_QUOTA_VERIFIED === 'true',
      generationRpm: Number(environment.BENCHMARK_GENERATION_RPM),
      generationTpm: confirmedTokensPerMinute.generation,
      generationRpdRemaining: Number(environment.BENCHMARK_GENERATION_RPD_REMAINING),
      embeddingRpm: Number(environment.BENCHMARK_EMBEDDING_RPM),
      embeddingTpm: confirmedTokensPerMinute.embedding,
      embeddingRpdRemaining: Number(environment.BENCHMARK_EMBEDDING_RPD_REMAINING),
      apiKeyToRedact: environment.GEMINI_API_KEY!,
      persistState: async (updatedState) => {
        await client.query('BEGIN');
        try {
          await client.query('SELECT pg_advisory_xact_lock($1)', [714032026]);
          const currentIdentity = await client.query(
            'SELECT current_database() AS database, current_user AS role',
          );
          if (
            currentIdentity.rows[0]?.database !== expectedDatabase ||
            currentIdentity.rows[0]?.role !== expectedRole
          ) {
            throw new Error('Database identity changed; refusing to persist benchmark vectors.');
          }
          await client.query(
            'UPDATE smart_classroom_state SET state = $1::jsonb, updated_at = now() WHERE id = 1',
            [JSON.stringify(updatedState)],
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      },
    });
    return summary;
  } finally {
    await client.end();
  }
};
