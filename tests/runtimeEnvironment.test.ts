import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('local runtime preserves an explicitly empty database URL', async () => {
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'smart-classroom-env-'));
  try {
    await writeFile(path.join(rootDirectory, '.env'), 'DATABASE_URL=postgres://production/db\n');
    const environment: Record<string, string | undefined> = {
      DATABASE_URL: '',
      RAG_RUNTIME_PROFILE: 'local',
    };
    const { loadRuntimeEnvironment } = await import('../src/server/runtimeEnvironment.ts');
    assert.equal(loadRuntimeEnvironment(environment, rootDirectory), 'local');
    assert.equal(environment.DATABASE_URL, '');
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});

test('local runtime starts without a repository env file', async () => {
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'smart-classroom-env-'));
  try {
    const environment: Record<string, string | undefined> = {};
    const { loadRuntimeEnvironment } = await import('../src/server/runtimeEnvironment.ts');
    assert.equal(loadRuntimeEnvironment(environment, rootDirectory), 'local');
    assert.equal(environment.DATABASE_URL, undefined);
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});

test('benchmark runtime loads only the expected local database and defaults to Advanced RAG', async () => {
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'smart-classroom-env-'));
  try {
    const benchmarkDirectory = path.join(rootDirectory, 'benchmark-files');
    await mkdir(benchmarkDirectory);
    await writeFile(path.join(rootDirectory, '.env'), 'DATABASE_URL=postgres://production/db\n');
    await writeFile(path.join(rootDirectory, '.env.benchmark'), [
      'BENCHMARK_DATABASE_URL=postgres://smart_classroom_benchmark_app:secret@localhost:5432/smart_classroom_benchmark',
      'BENCHMARK_AI_FILES_DIR=' + benchmarkDirectory,
      'BENCHMARK_EXPECTED_DATABASE=smart_classroom_benchmark',
      'GEMINI_API_KEY=benchmark-secret',
      'GEMINI_MODEL=gemini-3.5-flash-lite',
      'GEMINI_EMBEDDING_MODEL=gemini-embedding-001',
    ].join('\n'));
    const environment: Record<string, string | undefined> = {
      RAG_RUNTIME_PROFILE: 'benchmark',
      DATABASE_URL: 'postgres://production/db',
    };
    const { loadRuntimeEnvironment } = await import('../src/server/runtimeEnvironment.ts');
    assert.equal(loadRuntimeEnvironment(environment, rootDirectory), 'benchmark');
    assert.equal(new URL(environment.DATABASE_URL!).pathname, '/smart_classroom_benchmark');
    assert.equal(environment.AI_FILES_DIR, benchmarkDirectory);
    assert.equal(environment.RAG_PIPELINE, 'advanced-v1');
    assert.equal(environment.GEMINI_API_KEY, 'benchmark-secret');
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});

test('benchmark runtime preserves the explicit Baseline V0 rollback switch', async () => {
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'smart-classroom-env-'));
  try {
    const benchmarkDirectory = path.join(rootDirectory, 'benchmark-files');
    await mkdir(benchmarkDirectory);
    await writeFile(path.join(rootDirectory, '.env.benchmark'), [
      'BENCHMARK_DATABASE_URL=postgres://smart_classroom_benchmark_app:secret@localhost:5432/smart_classroom_benchmark',
      'BENCHMARK_AI_FILES_DIR=' + benchmarkDirectory,
      'BENCHMARK_EXPECTED_DATABASE=smart_classroom_benchmark',
      'GEMINI_API_KEY=benchmark-secret',
      'GEMINI_MODEL=gemini-3.5-flash-lite',
      'GEMINI_EMBEDDING_MODEL=gemini-embedding-001',
    ].join('\n'));
    const environment: Record<string, string | undefined> = {
      RAG_RUNTIME_PROFILE: 'benchmark',
      RAG_PIPELINE: 'baseline-v0',
    };
    const { loadRuntimeEnvironment } = await import('../src/server/runtimeEnvironment.ts');
    loadRuntimeEnvironment(environment, rootDirectory);
    assert.equal(environment.RAG_PIPELINE, 'baseline-v0');
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});

test('benchmark runtime rejects a database outside the local benchmark allowlist', async () => {
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'smart-classroom-env-'));
  try {
    const benchmarkDirectory = path.join(rootDirectory, 'benchmark-files');
    await mkdir(benchmarkDirectory);
    await writeFile(path.join(rootDirectory, '.env.benchmark'), [
      'BENCHMARK_DATABASE_URL=postgres://user:secret@localhost:5432/smart_classroom',
      'BENCHMARK_AI_FILES_DIR=' + benchmarkDirectory,
      'BENCHMARK_EXPECTED_DATABASE=smart_classroom_benchmark',
      'GEMINI_API_KEY=benchmark-secret',
      'GEMINI_MODEL=gemini-3.5-flash-lite',
      'GEMINI_EMBEDDING_MODEL=gemini-embedding-001',
    ].join('\n'));
    const environment: Record<string, string | undefined> = { RAG_RUNTIME_PROFILE: 'benchmark' };
    const { loadRuntimeEnvironment } = await import('../src/server/runtimeEnvironment.ts');
    assert.throws(
      () => loadRuntimeEnvironment(environment, rootDirectory),
      /local smart_classroom_benchmark database/,
    );
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});
