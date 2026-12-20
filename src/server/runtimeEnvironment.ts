import { readFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

type Environment = Record<string, string | undefined>;

const loadValues = (filePath: string) =>
  dotenv.parse(readFileSync(filePath, 'utf8'));

const loadOptionalLocalValues = (filePath: string) => {
  try {
    return loadValues(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
};

const validateBenchmarkEnvironment = (environment: Environment) => {
  const databaseUrl = environment.BENCHMARK_DATABASE_URL;
  const fileDirectory = environment.BENCHMARK_AI_FILES_DIR;
  const generationModel = environment.GEMINI_MODEL?.trim();
  const embeddingModel = environment.GEMINI_EMBEDDING_MODEL?.trim();
  if (
    !databaseUrl ||
    !fileDirectory ||
    !environment.GEMINI_API_KEY?.trim() ||
    environment.BENCHMARK_EXPECTED_DATABASE !== 'smart_classroom_benchmark' ||
    generationModel !== 'gemini-3.5-flash-lite' ||
    embeddingModel !== 'gemini-embedding-001'
  ) {
    throw new Error('Benchmark database, model, file storage, or Gemini configuration is invalid.');
  }

  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('Benchmark database URL is invalid.');
  }
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    (url.port && url.port !== '5432') ||
    decodeURIComponent(url.pathname.replace(/^\/+/, '')) !== 'smart_classroom_benchmark' ||
    decodeURIComponent(url.username) !== 'smart_classroom_benchmark_app'
  ) {
    throw new Error('Benchmark profile must target the local smart_classroom_benchmark database and runtime role.');
  }
};

export const loadRuntimeEnvironment = (
  environment: Environment = process.env,
  rootDirectory = process.cwd(),
) => {
  const explicitProfile = environment.RAG_RUNTIME_PROFILE?.trim().toLowerCase();
  if (explicitProfile === 'benchmark') {
    const benchmarkEnvironment = loadValues(path.join(rootDirectory, '.env.benchmark'));
    validateBenchmarkEnvironment(benchmarkEnvironment);
    environment.DATABASE_URL = benchmarkEnvironment.BENCHMARK_DATABASE_URL;
    environment.AI_FILES_DIR = benchmarkEnvironment.BENCHMARK_AI_FILES_DIR;
    environment.GEMINI_API_KEY = benchmarkEnvironment.GEMINI_API_KEY;
    environment.GEMINI_MODEL = benchmarkEnvironment.GEMINI_MODEL;
    environment.GEMINI_EMBEDDING_MODEL = benchmarkEnvironment.GEMINI_EMBEDDING_MODEL;
    environment.RAG_PIPELINE =
      environment.RAG_PIPELINE?.trim() ||
      benchmarkEnvironment.RAG_PIPELINE ||
      'advanced-v1';
    environment.RAG_RUNTIME_PROFILE = 'benchmark';
    return 'benchmark' as const;
  }

  if (explicitProfile && explicitProfile !== 'local') {
    throw new Error('RAG_RUNTIME_PROFILE must be local or benchmark.');
  }

  const localEnvironment = loadOptionalLocalValues(path.join(rootDirectory, '.env'));
  for (const [key, value] of Object.entries(localEnvironment)) {
    if (environment[key] === undefined) environment[key] = value;
  }

  if (environment.RAG_RUNTIME_PROFILE?.trim().toLowerCase() === 'benchmark') {
    throw new Error('Use the isolated benchmark launcher; benchmark mode must not load the repository .env file.');
  }
  environment.RAG_RUNTIME_PROFILE = 'local';
  return 'local' as const;
};
