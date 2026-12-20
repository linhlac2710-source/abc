import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { createStableChunkId } from './create-pilot-snapshot';
import type { GoldenDataset } from './types';

const root = process.cwd();
const benchmarkDirectory = path.join(root, 'benchmarks', 'chatbot');
const envPath = path.resolve('.env.benchmark');
const expectedDatabase = 'smart_classroom_benchmark';
const expectedRole = 'smart_classroom_benchmark_app';
const snapshotVersion = 'pilot-primary-marketing-approved-2026-12-03-v1';
const snapshotDirectory = path.join(benchmarkDirectory, 'snapshots', snapshotVersion);
const mappingPath = path.join(benchmarkDirectory, 'results', 'approved-ingest-mapping.json');
const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const makePasswordHash = (password: string) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
};

interface DocumentInventory {
  documents: Array<{
    fileName: string;
    relativePath: string;
    byteSize: number;
    sha256: string;
    pageCount: number;
    chunkCount: number;
  }>;
}

interface ChunkInventory {
  chunks: Array<{
    chunkId: string;
    chunkIndex: number;
    fileName: string;
    text: string;
    expectedPageNumbers: number[];
  }>;
}

interface SnapshotManifest {
  snapshotVersion: string;
  snapshotSha256: string;
  chunkCount: number;
  documents: Array<{
    fileName: string;
    sha256: string;
    stableDocumentId: string;
    chunks: Array<{
      offlineChunkId: string;
      stableChunkId: string;
      chunkIndex: number;
      textSha256: string;
      expectedPageNumbers: number[];
    }>;
  }>;
}

interface PreparedChunk {
  runtimeChunkId: string;
  offlineChunkId: string;
  stableChunkId: string;
  chunkIndex: number;
  textSha256: string;
  expectedPageNumbers: number[];
  text: string;
}

interface PreparedDocument {
  runtimeDocumentId: number;
  offlineDocumentId: null;
  stableDocumentId: string;
  fileName: string;
  relativePath: string;
  byteSize: number;
  sha256: string;
  pageCount: number;
  runtimeLessonId: number;
  lessonTitle: string;
  storageKey: string;
  extractedText: string;
  chunks: PreparedChunk[];
}

const env = dotenv.parse(await readFile(envPath, 'utf8'));
const databaseUrl = env.BENCHMARK_DATABASE_URL;
const fileDirectory = env.BENCHMARK_AI_FILES_DIR;
const lecturerPassword = env.BENCHMARK_LECTURER_PASSWORD;
const studentPassword = env.BENCHMARK_STUDENT_PASSWORD;
if (
  !databaseUrl ||
  !fileDirectory ||
  !lecturerPassword ||
  !studentPassword ||
  env.BENCHMARK_EXPECTED_DATABASE !== expectedDatabase ||
  env.BENCHMARK_LECTURER_USERNAME !== 'demo_lecturer_82dc6c' ||
  env.BENCHMARK_STUDENT_USERNAME !== 'benchmark_student'
) {
  throw new Error('Benchmark environment is missing required isolated database/account settings.');
}

const parsedUrl = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname) ||
  (parsedUrl.port && parsedUrl.port !== '5432') ||
  decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, '')) !== expectedDatabase ||
  decodeURIComponent(parsedUrl.username) !== expectedRole
) {
  throw new Error('Benchmark URL does not match the approved local database and runtime role.');
}
const relativeDirectory = path.relative(root, path.resolve(fileDirectory));
if (
  relativeDirectory === '' ||
  (!path.isAbsolute(relativeDirectory) &&
    relativeDirectory !== '..' &&
    !relativeDirectory.startsWith(`..${path.sep}`))
) {
  throw new Error('Benchmark file storage must remain outside the application workspace.');
}
try {
  await access(fileDirectory);
  throw new Error('Benchmark file storage already exists; refusing to reuse or overwrite it.');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}
try {
  await access(mappingPath);
  throw new Error('Benchmark evidence mapping already exists; refusing to overwrite it.');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const inventory = JSON.parse(await readFile(
  path.join(benchmarkDirectory, 'results', 'document-inventory.json'),
  'utf8',
)) as DocumentInventory;
const chunksInventory = JSON.parse(await readFile(
  path.join(benchmarkDirectory, 'results', 'chunk-inventory.json'),
  'utf8',
)) as ChunkInventory;
const manifest = JSON.parse(await readFile(
  path.join(snapshotDirectory, 'manifest.json'),
  'utf8',
)) as SnapshotManifest;
const evidenceMap = JSON.parse(await readFile(
  path.join(snapshotDirectory, 'evidence-map.json'),
  'utf8',
)) as {
  snapshotSha256: string;
  questions: Array<{ questionId: string; expectedStableChunkIds: string[] }>;
};
const dataset = JSON.parse(await readFile(
  path.join(benchmarkDirectory, 'datasets', 'pilot-20.approved.json'),
  'utf8',
)) as GoldenDataset & { status: string };
if (
  manifest.snapshotVersion !== snapshotVersion ||
  manifest.snapshotSha256 !== evidenceMap.snapshotSha256 ||
  dataset.status !== 'APPROVED' ||
  dataset.questions.length !== 20 ||
  dataset.questions.some((question) => question.reviewStatus !== 'APPROVED') ||
  inventory.documents.length !== 8 ||
  chunksInventory.chunks.length !== 81 ||
  manifest.documents.length !== 8 ||
  manifest.chunkCount !== 81
) {
  throw new Error('Approved corpus, dataset, and evidence snapshot are inconsistent.');
}

process.env.AI_FILES_DIR = fileDirectory;
const { validateAndStoreLessonDocument, removeLessonDocument } = await import(
  '../../src/server/lessonDocumentStorage'
);
const runtimeDocuments: PreparedDocument[] = [];
const storedKeys: string[] = [];
const timestamp = new Date().toISOString();
const classId = 1;
const lecturerId = 1;
const studentId = 2;
const classCode = 'MKT-BENCH-2026';
const lecturerName = 'Giảng viên kiểm thử Marketing';
let databaseStateCommitted = false;

const adminProbe = new pg.Client({
  connectionString: databaseUrl,
  options: '-c default_transaction_read_only=on',
});
await adminProbe.connect();
try {
  const identity = await adminProbe.query(`
    SELECT current_database() AS database,
           current_user AS role,
           inet_server_addr()::text AS server_address,
           inet_server_port() AS server_port,
           (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
           (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS can_create_database,
           to_regclass('public.smart_classroom_state')::text AS state_table
  `);
  const row = identity.rows[0];
  if (
    row.database !== expectedDatabase ||
    row.role !== expectedRole ||
    row.is_superuser ||
    row.can_create_database ||
    Number(row.server_port) !== 5432 ||
    row.state_table
  ) {
    throw new Error('Benchmark DB target is not empty or failed the least-privilege identity check.');
  }
  const publicObjects = await adminProbe.query(`
    SELECT count(*)::integer AS count
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  `);
  if (publicObjects.rows[0].count !== 0) {
    throw new Error('Benchmark database contains unexpected existing objects; refusing to seed.');
  }
} finally {
  await adminProbe.end();
}

try {
  const { Client } = pg;
  for (const [documentIndex, document] of inventory.documents.entries()) {
    const sourcePath = path.resolve(root, document.relativePath);
    const bytes = await readFile(sourcePath);
    if (digest(bytes) !== document.sha256 || bytes.length !== document.byteSize) {
      throw new Error(`Source PDF hash or size changed: ${document.fileName}`);
    }

    const stored = await validateAndStoreLessonDocument(
      bytes,
      document.fileName,
      'application/pdf',
    );
    storedKeys.push(stored.storageKey);
    const offlineChunks = chunksInventory.chunks
      .filter((chunk) => chunk.fileName === document.fileName)
      .sort((left, right) => left.chunkIndex - right.chunkIndex);
    const snapshotDocument = manifest.documents.find((item) => item.fileName === document.fileName);
    if (
      !snapshotDocument ||
      snapshotDocument.sha256 !== document.sha256 ||
      offlineChunks.length !== document.chunkCount ||
      stored.chunks.length !== offlineChunks.length ||
      snapshotDocument.chunks.length !== offlineChunks.length
    ) {
      throw new Error(`Document/chunk counts differ from the approved snapshot: ${document.fileName}`);
    }

    const runtimeChunks = stored.chunks.map((chunk, index) => {
      const offlineChunk = offlineChunks[index];
      const snapshotChunk = snapshotDocument.chunks[index];
      const runtimeTextSha256 = digest(chunk.text);
      if (
        chunk.index !== offlineChunk.chunkIndex ||
        chunk.text !== offlineChunk.text ||
        runtimeTextSha256 !== snapshotChunk.textSha256 ||
        snapshotChunk.offlineChunkId !== offlineChunk.chunkId
      ) {
        throw new Error(
          `Runtime Baseline V0 chunk differs from the approved offline snapshot: ${document.fileName}#${index}`,
        );
      }
      const stableChunkId = createStableChunkId({
        snapshotVersion,
        fileName: document.fileName,
        documentSha256: document.sha256,
        chunkIndex: chunk.index,
        chunkSha256: runtimeTextSha256,
      });
      if (stableChunkId !== snapshotChunk.stableChunkId) {
        throw new Error(`Stable chunk ID mismatch: ${document.fileName}#${index}`);
      }
      return {
        runtimeChunkId: chunk.id,
        offlineChunkId: offlineChunk.chunkId,
        stableChunkId,
        chunkIndex: chunk.index,
        textSha256: runtimeTextSha256,
        expectedPageNumbers: snapshotChunk.expectedPageNumbers,
        text: chunk.text,
      };
    });

    const runtimeDocumentId = documentIndex + 1;
    const lessonId = documentIndex + 1;
    const title = document.fileName.replace(/^Slide Nguyên lý Marketing - /, '').replace(/ - Lê Thị Hải Hà\.pdf$/i, '');
    runtimeDocuments.push({
      runtimeDocumentId,
      offlineDocumentId: null,
      stableDocumentId: snapshotDocument.stableDocumentId,
      fileName: document.fileName,
      relativePath: document.relativePath,
      byteSize: bytes.length,
      sha256: document.sha256,
      pageCount: document.pageCount,
      runtimeLessonId: lessonId,
      lessonTitle: title,
      storageKey: stored.storageKey,
      extractedText: stored.text,
      chunks: runtimeChunks,
    });
  }

  const userState = {
    users: [
      {
        id: lecturerId,
        username: env.BENCHMARK_LECTURER_USERNAME,
        full_name: lecturerName,
        email: 'marketing-lecturer@benchmark.invalid',
        role: 'LECTURER',
        lecturer_code: 'LEC082',
        department: 'Benchmark',
        is_active: true,
        password_hash: makePasswordHash(lecturerPassword),
        created_at: timestamp,
      },
      {
        id: studentId,
        username: env.BENCHMARK_STUDENT_USERNAME,
        full_name: 'Sinh viên kiểm thử Marketing',
        email: 'marketing-student@benchmark.invalid',
        role: 'STUDENT',
        student_code: 'STU-BMK-001',
        major: 'Benchmark',
        is_active: true,
        password_hash: makePasswordHash(studentPassword),
        created_at: timestamp,
      },
    ],
    classes: [{
      id: classId,
      class_code: classCode,
      name: 'Marketing Pilot Benchmark',
      description: 'Lớp kiểm thử độc lập, chỉ phục vụ Pilot chatbot Marketing.',
      capacity: 2,
      semester: 'Pilot 2026',
      academic_year: '2026',
      lecturer_id: lecturerId,
      lecturer_name: lecturerName,
      schedule: '',
      room: 'Benchmark',
      start_date: '2026-12-03',
      duration_weeks: 1,
      status: 'active',
      credits: 0,
    }],
    enrollments: [{
      id: 1,
      class_id: classId,
      student_id: studentId,
      student_code: 'STU-BMK-001',
      student_name: 'Sinh viên kiểm thử Marketing',
      status: 'APPROVED',
      enrolled_at: timestamp,
    }],
    schedules: [],
    attendanceSessions: [],
    attendanceRecords: [],
    assignments: [],
    lessons: runtimeDocuments.map((document) => ({
      id: document.runtimeLessonId,
      class_id: classId,
      title: document.lessonTitle,
      description: `Lesson kiểm thử cho ${document.fileName}`,
      content: '',
      sort_order: document.runtimeLessonId,
      status: 'published',
      created_at: timestamp,
      updated_at: timestamp,
    })),
    lessonDocuments: runtimeDocuments.map((document) => ({
      id: document.runtimeDocumentId,
      lesson_id: document.runtimeLessonId,
      class_id: classId,
      subject_id: classCode,
      file_name: document.fileName,
      mime_type: 'application/pdf',
      file_type: 'pdf',
      file_size: document.byteSize,
      storage_key: document.storageKey,
      status: 'ready',
      uploaded_by: lecturerId,
      created_at: timestamp,
      updated_at: timestamp,
      extracted_text: document.extractedText,
      chunks: document.chunks.map((chunk) => ({
        id: chunk.runtimeChunkId,
        text: chunk.text,
        index: chunk.chunkIndex,
      })),
      embedding_status: 'pending',
    })),
    aiVectors: [],
    aiConversations: [],
    aiQuizDrafts: [],
    aiQuizGenerationJobs: [],
    submissions: [],
    answerKeys: [],
    assignmentPdfs: [],
    aiAnalyses: [],
    gradeRecords: [],
    quizzes: [],
    quizResults: [],
    notifications: [],
    learningRecommendations: [],
    curriculumCourses: [],
    studentCurricula: [],
  };
  if (
    userState.users.length !== 2 ||
    userState.enrollments.length !== 1 ||
    userState.classes.length !== 1 ||
    userState.lessons.length !== 8 ||
    userState.lessonDocuments.length !== 8 ||
    userState.aiVectors.length !== 0
  ) {
    throw new Error('Prepared benchmark state has unexpected records.');
  }

  await mkdir(path.dirname(mappingPath), { recursive: true });
  const mapping = {
    schemaVersion: 1,
    status: 'PREPARED_NO_EMBEDDINGS',
    snapshotVersion,
    snapshotSha256: manifest.snapshotSha256,
    database: {
      host: 'localhost',
      port: 5432,
      database: expectedDatabase,
      runtimeRole: expectedRole,
    },
    apiCalls: 0,
    embeddingStatus: 'PENDING_APPROVED_BUDGET',
    documents: runtimeDocuments.map((document) => ({
      runtimeDocumentId: document.runtimeDocumentId,
      offlineDocumentId: document.offlineDocumentId,
      stableDocumentId: document.stableDocumentId,
      fileName: document.fileName,
      sha256: document.sha256,
      pageCount: document.pageCount,
      runtimeLessonId: document.runtimeLessonId,
      chunks: document.chunks.map(({ text, ...chunk }) => chunk),
    })),
    questions: evidenceMap.questions.map((question) => ({
      questionId: question.questionId,
      expectedStableChunkIds: question.expectedStableChunkIds,
      runtimeChunkIds: question.expectedStableChunkIds.map((stableId) => {
        const chunk = runtimeDocuments.flatMap((document) => document.chunks)
          .find((candidate) => candidate.stableChunkId === stableId);
        if (!chunk) throw new Error(`${question.questionId}: stable evidence chunk is not ingested.`);
        return chunk.runtimeChunkId;
      }),
    })),
  };
  if (mapping.questions.length !== 20) {
    throw new Error('Runtime evidence mapping does not include all approved Pilot questions.');
  }
  await access(envPath);
  await writeFile(mappingPath, `${JSON.stringify(mapping, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const identity = await client.query(`
      SELECT current_database() AS database,
             current_user AS role,
             inet_server_addr()::text AS server_address,
             inet_server_port() AS server_port,
             (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
             to_regclass('public.smart_classroom_state')::text AS state_table
    `);
    const row = identity.rows[0];
    if (
      row.database !== expectedDatabase ||
      row.role !== expectedRole ||
      row.is_superuser ||
      Number(row.server_port) !== 5432 ||
      row.state_table
    ) {
      throw new Error('Database target changed after preflight; refusing to write benchmark state.');
    }
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE smart_classroom_state (
        id smallint PRIMARY KEY CHECK (id = 1),
        state jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(
      'INSERT INTO smart_classroom_state (id, state) VALUES (1, $1::jsonb)',
      [JSON.stringify(userState)],
    );
    await client.query('COMMIT');
    databaseStateCommitted = true;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const { unlink } = await import('node:fs/promises');
    await unlink(mappingPath).catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }

  const verify = new pg.Client({ connectionString: databaseUrl });
  await verify.connect();
  try {
    const result = await verify.query(`
      SELECT current_database() AS database,
             current_user AS role,
             jsonb_array_length(state->'users') AS users,
             jsonb_array_length(state->'classes') AS classes,
             jsonb_array_length(state->'enrollments') AS enrollments,
             jsonb_array_length(state->'lessons') AS lessons,
             jsonb_array_length(state->'lessonDocuments') AS documents,
             jsonb_array_length(state->'aiVectors') AS vectors,
             jsonb_array_length(state->'aiConversations') AS conversations
      FROM smart_classroom_state WHERE id = 1
    `);
    const row = result.rows[0];
    if (
      row.database !== expectedDatabase ||
      row.role !== expectedRole ||
      Number(row.users) !== 2 ||
      Number(row.classes) !== 1 ||
      Number(row.enrollments) !== 1 ||
      Number(row.lessons) !== 8 ||
      Number(row.documents) !== 8 ||
      Number(row.vectors) !== 0 ||
      Number(row.conversations) !== 0
    ) {
      throw new Error('Benchmark database contents failed the post-write verification.');
    }
  } finally {
    await verify.end();
  }

  console.log(JSON.stringify({
    status: 'PREPARED_NO_EMBEDDINGS',
    database: expectedDatabase,
    accounts: { lecturer: 1, student: 1 },
    classes: 1,
    lessons: 8,
    documents: runtimeDocuments.length,
    pages: inventory.documents.reduce((total, document) => total + document.pageCount, 0),
    chunks: runtimeDocuments.reduce((total, document) => total + document.chunks.length, 0),
    runtimeChunkHashesMatched: true,
    stableEvidenceMappedQuestions: mapping.questions.length,
    vectorCount: 0,
    conversationCount: 0,
    providerCalls: 0,
    runtimeIdsPersisted: true,
    credentialsPrinted: false,
    mappingPath: path.relative(root, mappingPath),
  }, null, 2));
} catch (error) {
  if (!databaseStateCommitted) {
    const { unlink } = await import('node:fs/promises');
    const { removeLessonDocument } = await import('../../src/server/lessonDocumentStorage');
    await unlink(mappingPath).catch((cleanupError) => {
      if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('Could not remove temporary benchmark evidence mapping:', cleanupError);
      }
    });
    for (const key of storedKeys) {
      await removeLessonDocument(key).catch((cleanupError) => {
        console.error('Could not remove benchmark PDF copy after failed preparation:', cleanupError);
      });
    }
  }
  throw error;
}
