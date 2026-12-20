import './src/server/runtimeEnvironmentBootstrap';
import express from 'express';
import type { Request, Response } from 'express';
import { Pool } from 'pg';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import path from 'path';
import { fileURLToPath } from 'url';
import { analyzeSubmissionPdfs, type AIGradingResult } from './src/server/geminiGrading';
import {
  MAX_AI_PDF_BYTES,
  readStoredPdf,
  removeStoredPdf,
  validateAndStorePdf,
} from './src/server/pdfStorage';
import {
  calculateAssignmentAverage,
  calculateGradeDistributionScore,
  calculateWeightedGrade,
  DEFAULT_GRADE_WEIGHTS,
  getLetterGrade,
  isAttendanceBelowMinimum,
  normalizeGradeComponentKey,
  normalizeGradeScore,
} from './src/utils/gradeCalculations';
import { calculateStudentRisk } from './src/utils/learningRisk';
import { syncLatestApprovedAnalysisGrade } from './src/server/aiGradeSync';
import {
  searchSemanticReference,
  type SemanticReferenceMatch,
  type SemanticReferenceOcrPage,
} from './src/server/semanticReferenceSearch';
import {
  MAX_LESSON_DOCUMENT_BYTES,
  readLessonDocument,
  removeLessonDocument,
  splitTextIntoChunks,
  splitTextIntoAdvancedChunks,
  documentContentFingerprint,
  validateAndStoreLessonDocument,
} from './src/server/lessonDocumentStorage';
import {
  buildRagContext,
  cosineSimilarity,
  createGeminiEmbeddingClient,
  documentFingerprint,
  generateRagAnswer,
  isGeminiQuotaError,
  rankRagChunks,
  ragServiceError,
  RAG_EMBEDDING_DIMENSION,
  createGeminiRagTextGenerator,
  type RagChunk,
} from './src/server/ragChat';
import {
  ADVANCED_RAG_ABSTENTION,
  ADVANCED_RAG_SYSTEM_INSTRUCTION,
  assessAnswerEvidenceConsistency,
  buildAdvancedRagContext,
  buildAdvancedRagPrompt,
  detectRagIntent,
  normalizeRagQuery,
  rankAdvancedRagChunks,
  selectMissingAdvancedChunks,
  selectAdvancedRagChunks,
  selectComparisonMatches,
  selectSummaryChunks,
  type AdvancedRagMatch,
} from './src/server/advancedRag';
import {
  generateAIQuizQuestions,
  normalizeAIQuizQuestions,
  type AIQuizDraftItem,
  type AIQuizQuestion,
} from './src/server/aiQuiz';
import {
  createAIQuizPdfs,
  createAIQuizSubmissionPdf,
  createAssignmentReferencePdf,
} from './src/server/aiQuizPdf';

// Normalize VITE_API_BASE_URL so Vite client builds use relative /api
process.env.VITE_API_BASE_URL = '/api';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', true);
const PORT = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}
const configuredRagPipeline = process.env.RAG_PIPELINE?.trim().toLowerCase();
if (configuredRagPipeline && !['baseline-v0', 'advanced-v1'].includes(configuredRagPipeline)) {
  throw new Error('RAG_PIPELINE must be baseline-v0 or advanced-v1.');
}
const ragPipelineMode = configuredRagPipeline || 'baseline-v0';
const MAX_ADVANCED_INDEX_BATCHES = 100;
const demoSchema = process.env.SC_DEMO_SCHEMA;
const HOST = demoSchema ? '127.0.0.1' : '0.0.0.0';
const benchmarkRuntime = process.env.RAG_RUNTIME_PROFILE === 'benchmark';
const DATABASE_URL = process.env.DATABASE_URL;
let pool: Pool | null = null;
let isDbConnected = false;
let connectedDatabaseName: string | null = null;

if (DATABASE_URL) {
  pool = new Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 3000 });
}

if (demoSchema) {
  if (!pool || !/^sc_demo_[a-f0-9]{24}$/.test(demoSchema) || benchmarkRuntime ||
      process.env.NODE_ENV !== 'production' || (process.env.GEMINI_API_KEY && process.env.SC_FREE_AI !== '1') ||
      (await pool.query('SELECT current_schema() AS name')).rows[0].name !== demoSchema)
    throw new Error('Unsafe demo configuration');
  const { protectDemo } = await import('./scripts/protectDemo');
  protectDemo(app, (username, password, role) => {
    const queryUser = username.trim().toLowerCase();
    const user = users.find((candidate) =>
      candidate.username.toLowerCase() === queryUser ||
      candidate.email.toLowerCase() === queryUser ||
      candidate.student_code?.toLowerCase() === queryUser ||
      candidate.lecturer_code?.toLowerCase() === queryUser
    );
    if (!user || !verifyPassword(password, user.password_hash) ||
        (role && user.role !== role)) {
      return null;
    }
    return { id: user.id, role: user.role };
  });
}
app.use(express.json({ limit: '2mb' }));

// In-Memory Data Store
interface UserItem {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: 'STUDENT' | 'LECTURER' | 'ADMIN';
  student_code?: string;
  lecturer_code?: string;
  major?: string;
  department?: string;
  is_active: boolean;
  password_hash?: string;
  created_at: string;
}

const ADMIN_CREATED_USER_DEFAULT_PASSWORD = '12345678';

const users: UserItem[] = [];
let nextUserId = 1;

interface ClassItem {
  id: number;
  class_code: string;
  name: string;
  description: string;
  capacity: number;
  semester: string;
  academic_year: string;
  lecturer_id: number;
  lecturer_name: string;
  schedule: string;
  room: string;
  start_date: string;
  duration_weeks: number;
  status: 'active' | 'upcoming' | 'completed' | 'archived';
  credits: number;
}

let classes: ClassItem[] = [];

interface CurriculumCourseRecord {
  course_code: string;
  course_name: string;
  semester: number;
  credits: number;
  prerequisites: string[];
  course_group: string;
  related_courses: string[];
}

let curriculumCourses: CurriculumCourseRecord[] = [];

interface StudentCurriculumRecord {
  student_id: number;
  courses: CurriculumCourseRecord[];
}

let studentCurricula: StudentCurriculumRecord[] = [];

interface EnrollmentItem {
  id: number;
  class_id: number;
  student_id: number;
  student_code: string;
  student_name: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED';
  enrolled_at: string;
}

let enrollments: EnrollmentItem[] = [];

interface ScheduleItemRecord {
  id: number;
  class_id: number;
  class_code: string;
  class_name: string;
  lecturer_name: string;
  room: string;
  building: string;
  start_time: string;
  end_time: string;
  date: string;
  class_start_date: string;
  class_duration_weeks: number;
  day_of_week?: string;
  type: 'Lecture' | 'Lab' | 'Seminar';
  status: 'upcoming' | 'in-progress' | 'completed';
  topic: string;
  check_in_code: string;
}

let schedules: ScheduleItemRecord[] = [];

interface AttendanceSessionItem {
  id: number;
  class_id: number;
  title: string;
  start_time: string;
  expires_at: string;
  active: boolean;
  is_active: boolean;
  qr_token: string;
  session_code?: string;
  attendance_method?: 'MANUAL' | 'QR';
  status?: 'UPCOMING' | 'ACTIVE' | 'LOCKED';
  lecturer_id?: number;
  lecturer_ip?: string;
  locked_at?: string;
  radius_meters: number;
  room?: string;
  allow_late_minutes: number;
  created_at: string;
}

let attendanceSessions: AttendanceSessionItem[] = [];

interface AttendanceRecordItem {
  id: number;
  session_id: number;
  student_id: number;
  student_code: string;
  student_name: string;
  check_in_time: string;
  status: 'present' | 'late' | 'absent' | 'excused';
  is_anomaly: boolean;
  anomaly_flag: boolean;
  anomaly_score: number;
  attendance_method?: 'MANUAL' | 'QR';
  attendance_time?: string;
  student_ip?: string;
  warning?: string | null;
}

let attendanceRecords: AttendanceRecordItem[] = [];

interface AssignmentItem {
  id: number;
  class_id: number;
  lesson_id?: number;
  class_code?: string;
  class_name?: string;
  title: string;
  description: string;
  deadline: string;
  max_score: number;
  weight: number;
  status: string;
  ai_quiz?: {
    draft_id: string;
    questions: AIQuizQuestion[];
  };
}

let assignments: AssignmentItem[] = [];

interface LessonItem {
  id: number;
  class_id: number;
  title: string;
  description: string;
  content: string;
  sort_order: number;
  status: 'draft' | 'published';
  created_at: string;
  updated_at: string;
}

let lessons: LessonItem[] = [];

interface LessonDocumentItem {
  id: number;
  lesson_id: number;
  class_id: number;
  subject_id: string;
  file_name: string;
  mime_type: string;
  file_type: 'pdf' | 'docx' | 'pptx';
  file_size: number;
  storage_key?: string;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  uploaded_by: number;
  created_at: string;
  updated_at: string;
  error?: string;
  extracted_text?: string;
  chunks?: { id: string; text: string; index: number }[];
  advanced_chunks?: { id: string; text: string; index: number; page_numbers?: number[] }[];
  advanced_chunk_fingerprint?: string;
  embedding_status?: 'pending' | 'ready' | 'failed' | 'not_required';
  embedding_error?: string;
  advanced_embedding_status?: 'pending' | 'ready' | 'failed' | 'not_required';
  advanced_embedding_error?: string;
}

let lessonDocuments: LessonDocumentItem[] = [];
let nextLessonDocumentId = 1;

interface AIVectorItem extends RagChunk {}

let aiVectors: AIVectorItem[] = [];
const isBaselinePipelineVersion = (version: AIVectorItem['pipeline_version']) =>
  version === undefined || version === 'baseline-v0';

interface AIChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  sources?: RagSourceMetadata[];
  verificationStatus?: 'PENDING_HUMAN_REVIEW' | 'REJECTED' | 'NOT_APPLICABLE';
}

interface RagSourceMetadata {
  documentId: number;
  documentName: string;
  sourceIndex?: number;
  lessonId: number;
  lessonTitle: string;
  chunkIndex: number;
  text: string;
  similarity: number;
  pageNumbers?: number[];
}

interface AIConversationItem {
  id: string;
  user_id: number;
  scope_type: 'lesson' | 'subject';
  lesson_id?: number;
  class_id: number;
  subject_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: AIChatMessage[];
}

let aiConversations: AIConversationItem[] = [];

let aiQuizDrafts: AIQuizDraftItem[] = [];

interface AIQuizGenerationJob {
  id: string;
  user_id: number;
  lesson_id: number;
  class_id: number;
  status: 'processing' | 'completed' | 'failed';
  draft_id?: string;
  error?: string;
  created_at: string;
  updated_at: string;
}

let aiQuizGenerationJobs: AIQuizGenerationJob[] = [];

interface AnswerKeyItem {
  assignment_id: number;
  storage_key: string;
  file_name: string;
  page_count: number;
  uploaded_by: number;
  updated_at: string;
}

interface AssignmentPdfItem {
  assignment_id: number;
  storage_key: string;
  file_name: string;
  page_count: number;
  uploaded_by: number;
  updated_at: string;
}

interface SubmissionItem {
  id: number;
  assignment_id: number;
  student_id: number;
  student_code: string;
  student_name: string;
  content: string;
  submitted_at: string;
  status: 'SUBMITTED' | 'GRADED' | 'LATE' | 'MISSING';
  score?: number;
  feedback?: string;
  pdf_file_id?: string;
  answers?: { question_id: string; answer: string | number }[];
}

let submissions: SubmissionItem[] = [];
const getNextSubmissionId = () =>
  submissions.reduce((maxId, submission) => Math.max(maxId, submission.id), 0) + 1;

interface AIAnalysisItem {
  id: string;
  assignment_id: number;
  submission_id: number;
  requested_by: number;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'needs_review' | 'approved';
  result?: AIGradingResult;
  error?: string;
  created_at: string;
  updated_at: string;
  approved_at?: string;
  approved_by?: number;
  official_score?: number;
  official_feedback?: string;
}

interface AIAnalysisJob {
  analysisId: string;
  assignmentId: number;
  submissionId: number;
  answerKey: { storageKey?: string; fileName: string };
  submission:
    | { kind: 'pdf'; storageKey: string; fileName: string }
    | {
        kind: 'quiz';
        fileName: string;
        questions: AIQuizQuestion[];
        answers: { question_id: string; answer: string | number }[];
      };
  assignmentTitle: string;
  assignmentDescription: string;
  maxScore: number;
}

let answerKeys: AnswerKeyItem[] = [];
let assignmentPdfs: AssignmentPdfItem[] = [];
let aiAnalyses: AIAnalysisItem[] = [];
const activeAIStorageKeys = new Map<string, number>();
const getAIAnalysisJobStorageKeys = (job: AIAnalysisJob) =>
  [...new Set([
    job.answerKey.storageKey,
    job.submission.kind === 'pdf' ? job.submission.storageKey : undefined,
  ].filter((key): key is string => Boolean(key)))];

interface SemanticReferenceSearchJob {
  id: string;
  assignment_id: number;
  requested_by: number;
  storage_key: string;
  excerpt: string;
  ocr_pages?: SemanticReferenceOcrPage[];
  status: 'processing' | 'completed' | 'failed';
  result?: SemanticReferenceMatch | null;
  error?: string;
  created_at: string;
  updated_at: string;
}

const semanticReferenceSearchJobs = new Map<string, SemanticReferenceSearchJob>();

interface GradeItemRecord {
  id: number;
  class_id: number;
  student_id: number;
  student_code: string;
  student_name: string;
  component: string;
  score: number;
  weight: number;
  created_at: string;
  updated_at?: string;
}

let gradeRecords: GradeItemRecord[] = [];

interface QuizItem {
  id: number;
  class_id: number;
  title: string;
  description?: string;
  total_points: number;
  available_from?: string;
  due_at?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

let quizzes: QuizItem[] = [];

interface QuizResultItem {
  id: number;
  quiz_id?: number | null;
  class_id: number;
  student_id: number;
  student_code?: string;
  student_name?: string;
  topic: string;
  score: number;
  max_score: number;
  percentage: number;
  attempt_number: number;
  created_at: string;
}

let quizResults: QuizResultItem[] = [];

interface NotificationItem {
  id: number;
  class_id: number;
  lecturer_user_id: number;
  status: 'pending' | 'approved' | 'rejected';
  title: string;
  message: string;
  created_at: string;
  responded_at: string | null;
  class_code: string;
  class_name: string;
}

let notifications: NotificationItem[] = [];

interface LearningRecommendationRecord {
  id: number;
  student_id: number;
  class_id: number;
  recommendation_type: string;
  title: string;
  description: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  reason: string;
  target_topic: string | null;
  recommended_order: number;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
  created_at: string;
}

let learningRecommendations: LearningRecommendationRecord[] = [];

type DatabaseState = {
  users: UserItem[];
  nextUserId: number;
  classes: ClassItem[];
  enrollments: EnrollmentItem[];
  schedules: ScheduleItemRecord[];
  attendanceSessions: AttendanceSessionItem[];
  attendanceRecords: AttendanceRecordItem[];
  assignments: AssignmentItem[];
  lessons: LessonItem[];
  lessonDocuments: LessonDocumentItem[];
  nextLessonDocumentId: number;
  aiVectors: AIVectorItem[];
  aiConversations: AIConversationItem[];
  aiQuizDrafts: AIQuizDraftItem[];
  aiQuizGenerationJobs: AIQuizGenerationJob[];
  submissions: SubmissionItem[];
  answerKeys: AnswerKeyItem[];
  assignmentPdfs: AssignmentPdfItem[];
  aiAnalyses: AIAnalysisItem[];
  gradeRecords: GradeItemRecord[];
  quizzes: QuizItem[];
  quizResults: QuizResultItem[];
  notifications: NotificationItem[];
  learningRecommendations: LearningRecommendationRecord[];
  curriculumCourses: CurriculumCourseRecord[];
  studentCurricula: StudentCurriculumRecord[];
};

const emptyDatabaseState = (): DatabaseState => ({
  users: [],
  nextUserId: 1,
  classes: [],
  enrollments: [],
  schedules: [],
  attendanceSessions: [],
  attendanceRecords: [],
  assignments: [],
  lessons: [],
  lessonDocuments: [],
  nextLessonDocumentId: 1,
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
});

const currentDatabaseState = (): DatabaseState => ({
  users,
  nextUserId,
  classes,
  enrollments,
  schedules,
  attendanceSessions,
  attendanceRecords,
  assignments,
  lessons,
  lessonDocuments,
  nextLessonDocumentId,
  aiVectors,
  aiConversations,
  aiQuizDrafts,
  aiQuizGenerationJobs,
  submissions,
  answerKeys,
  assignmentPdfs,
  aiAnalyses,
  gradeRecords,
  quizzes,
  quizResults,
  notifications,
  learningRecommendations,
  curriculumCourses,
  studentCurricula,
});

const hashPassword = (password: string) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
};

const verifyPassword = (password: string, storedHash?: string) => {
  if (!storedHash) return false;
  const raw = String(password || '').trim();
  const [salt, hash] = storedHash.split(':');
  if (salt && hash) {
    try {
      const expected = Buffer.from(hash, 'hex');
      if (expected.length === 64) {
        if (timingSafeEqual(expected, scryptSync(raw, salt, expected.length))) {
          return true;
        }
      }
    } catch {
      // Fall through
    }
  }
  return false;
};

const initialSeedPassword = (
  role: UserItem['role'],
  fallback: string,
) => {
  if (!demoSchema) return fallback;
  const password = role === 'ADMIN'
    ? process.env.SC_ADMIN
    : role === 'LECTURER'
      ? process.env.SC_TEACHER
      : process.env.SC_STUDENT;
  if (!password) throw new Error(`Missing initial demo password for ${role}.`);
  return password;
};

const loadDatabaseState = (storedState: unknown) => {
  const state = (typeof storedState === 'string' ? JSON.parse(storedState) : storedState || {}) as Partial<DatabaseState>;
  users.splice(0, users.length, ...(Array.isArray(state.users) ? state.users : []));
  const highestUserId = users.reduce((maximum, user) => Math.max(maximum, user.id), 0);
  nextUserId = Math.max(
    Number.isSafeInteger(state.nextUserId) ? state.nextUserId! : 1,
    highestUserId + 1,
  );
  classes = Array.isArray(state.classes) ? state.classes : [];
  enrollments = Array.isArray(state.enrollments) ? state.enrollments : [];
  schedules = Array.isArray(state.schedules) ? state.schedules : [];
  attendanceSessions = Array.isArray(state.attendanceSessions) ? state.attendanceSessions : [];
  attendanceRecords = Array.isArray(state.attendanceRecords) ? state.attendanceRecords : [];
  assignments = Array.isArray(state.assignments) ? state.assignments : [];
  lessons = Array.isArray(state.lessons) ? state.lessons : [];
  lessonDocuments = (Array.isArray(state.lessonDocuments) ? state.lessonDocuments : []).map((document) => {
    const lesson = lessons.find((item) => item.id === document.lesson_id);
    return {
      ...document,
      class_id: Number.isFinite(Number(document.class_id))
        ? Number(document.class_id)
        : lesson?.class_id || 0,
      subject_id: String(document.subject_id || ''),
      file_size: Number.isFinite(Number(document.file_size)) ? Number(document.file_size) : 0,
      file_type: document.file_type || (
        String(document.file_name || '').toLowerCase().endsWith('.pptx') ? 'pptx'
          : String(document.file_name || '').toLowerCase().endsWith('.docx') ? 'docx'
            : 'pdf'
      ),
      status: document.status || 'ready',
      chunks: Array.isArray(document.chunks) ? document.chunks : [],
      advanced_chunks: Array.isArray(document.advanced_chunks) ? document.advanced_chunks : [],
      embedding_status: document.embedding_status || 'pending',
      embedding_error: document.embedding_error,
      advanced_embedding_status: document.advanced_embedding_status || 'pending',
      advanced_embedding_error: document.advanced_embedding_error,
    };
  });
  const firstUnusedDocumentId = lessonDocuments.reduce(
    (maxId, document) => Math.max(maxId, document.id + 1),
    1,
  );
  const storedNextDocumentId = Number(state.nextLessonDocumentId);
  nextLessonDocumentId = Number.isSafeInteger(storedNextDocumentId) && storedNextDocumentId > 0
    ? Math.max(storedNextDocumentId, firstUnusedDocumentId)
    : firstUnusedDocumentId;
  aiVectors = Array.isArray(state.aiVectors) ? state.aiVectors : [];
  aiConversations = (Array.isArray(state.aiConversations) ? state.aiConversations : [])
    .filter((conversation) => conversation && typeof conversation.id === 'string')
    .map((conversation) => ({
      ...conversation,
      messages: Array.isArray(conversation.messages)
        ? conversation.messages.slice(-40)
        : [],
    }));
  aiQuizDrafts = (Array.isArray(state.aiQuizDrafts) ? state.aiQuizDrafts : [])
    .filter((draft) => draft && typeof draft.id === 'string')
    .map((draft) => ({
      ...draft,
      questions: Array.isArray(draft.questions) ? draft.questions : [],
      status: 'draft',
    }));
  aiQuizGenerationJobs = (Array.isArray(state.aiQuizGenerationJobs) ? state.aiQuizGenerationJobs : [])
    .filter((job) => job && typeof job.id === 'string')
    .map((job) => ({
      ...job,
      status: job.status === 'completed' || job.status === 'failed' ? job.status : 'processing',
    }));
  submissions = Array.isArray(state.submissions) ? state.submissions : [];
  answerKeys = Array.isArray(state.answerKeys) ? state.answerKeys : [];
  assignmentPdfs = Array.isArray(state.assignmentPdfs) ? state.assignmentPdfs : [];
  aiAnalyses = Array.isArray(state.aiAnalyses) ? state.aiAnalyses : [];
  gradeRecords = Array.isArray(state.gradeRecords) ? state.gradeRecords : [];
  quizzes = Array.isArray(state.quizzes) ? state.quizzes : [];
  quizResults = Array.isArray(state.quizResults) ? state.quizResults : [];
  notifications = Array.isArray(state.notifications) ? state.notifications : [];
  learningRecommendations = Array.isArray(state.learningRecommendations) ? state.learningRecommendations : [];
  curriculumCourses = Array.isArray(state.curriculumCourses) ? state.curriculumCourses : [];
  studentCurricula = Array.isArray(state.studentCurricula) ? state.studentCurricula : [];
};

const allocateUserId = () => {
  if (!Number.isSafeInteger(nextUserId) || nextUserId < 1 || nextUserId >= Number.MAX_SAFE_INTEGER) {
    throw new Error('Unable to allocate a unique user ID.');
  }
  return nextUserId++;
};

const parseCurriculumCsv = (input: string): CurriculumCourseRecord[] => {
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (inQuotes) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      inQuotes = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
      if (character === '\r' && input[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }
  if (inQuotes) throw new Error('CSV có dấu ngoặc kép chưa được đóng.');
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  const nonEmptyRecords = records.filter((record) => record.some((value) => value.trim() !== ''));
  if (nonEmptyRecords.length < 2) throw new Error('CSV phải có hàng tiêu đề và ít nhất một môn học.');
  const headers = nonEmptyRecords[0].map((value, index) =>
    (index === 0 ? value.replace(/^\uFEFF/, '') : value).trim().toLowerCase()
  );
  const requiredHeaders = [
    'course_code',
    'course_name',
    'semester',
    'credits',
    'prerequisites',
    'course_group',
    'related_courses',
  ];
  const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
  if (missingHeaders.length > 0) {
    throw new Error(`Thiếu cột bắt buộc: ${missingHeaders.join(', ')}.`);
  }
  if (new Set(headers).size !== headers.length) throw new Error('CSV có tên cột bị lặp.');

  const column = Object.fromEntries(requiredHeaders.map((header) => [header, headers.indexOf(header)])) as Record<string, number>;
  const splitCourseCodes = (value: string) =>
    value.split(';').map((code) => code.trim()).filter(Boolean);
  const imported: CurriculumCourseRecord[] = [];
  const seenCodes = new Set<string>();

  nonEmptyRecords.slice(1).forEach((values, index) => {
    const rowNumber = index + 2;
    if (values.length !== headers.length) {
      throw new Error(`Hàng ${rowNumber}: số cột không khớp với hàng tiêu đề.`);
    }
    const courseCode = values[column.course_code].trim();
    const courseName = values[column.course_name].trim();
    const semester = Number(values[column.semester].trim());
    const credits = Number(values[column.credits].trim());
    const courseGroup = values[column.course_group].trim();
    if (!courseCode || !courseName || !courseGroup) {
      throw new Error(`Hàng ${rowNumber}: course_code, course_name và course_group không được để trống.`);
    }
    if (!Number.isSafeInteger(semester) || semester < 1 || !Number.isFinite(credits) || credits <= 0) {
      throw new Error(`Hàng ${rowNumber}: semester phải là số nguyên dương và credits phải lớn hơn 0.`);
    }
    const normalizedCode = courseCode.toUpperCase();
    if (seenCodes.has(normalizedCode)) {
      throw new Error(`Hàng ${rowNumber}: mã môn "${courseCode}" bị trùng.`);
    }
    seenCodes.add(normalizedCode);
    imported.push({
      course_code: courseCode,
      course_name: courseName,
      semester,
      credits,
      prerequisites: splitCourseCodes(values[column.prerequisites]),
      course_group: courseGroup,
      related_courses: splitCourseCodes(values[column.related_courses]),
    });
  });

  return imported;
};

const seedDefaultDataIfNeeded = () => {
  if (users.length === 0) {
    const adminUser: UserItem = {
      id: 1,
      username: 'admin',
      full_name: 'Quản trị viên Hệ thống',
      email: 'admin@smartclassroom.edu',
      role: 'ADMIN',
      is_active: true,
      password_hash: hashPassword(initialSeedPassword('ADMIN', 'admin123')),
      created_at: new Date().toISOString(),
    };
    const lecturerUser: UserItem = {
      id: 2,
      username: 'robert',
      full_name: 'TS. Robert Smith',
      email: 'robert@smartclassroom.edu',
      role: 'LECTURER',
      lecturer_code: 'LEC001',
      department: 'Khoa Công nghệ Thông tin',
      is_active: true,
      password_hash: hashPassword(initialSeedPassword('LECTURER', 'robert123')),
      created_at: new Date().toISOString(),
    };
    const studentUser: UserItem = {
      id: 3,
      username: 'student',
      full_name: 'Nguyễn Văn An',
      email: 'student@smartclassroom.edu',
      role: 'STUDENT',
      student_code: 'STU001',
      major: 'Kỹ thuật Phần mềm',
      is_active: true,
      password_hash: hashPassword(initialSeedPassword('STUDENT', 'student123')),
      created_at: new Date().toISOString(),
    };
    users.push(adminUser, lecturerUser, studentUser);
  }

  if (!users.some((user) =>
    user.username.toLowerCase() === 'demo_lecturer_82dc6c' ||
    user.lecturer_code?.toLowerCase() === 'lec082'
  )) {
    const nextId = users.reduce((maxId, user) => Math.max(maxId, user.id), 0) + 1;
    users.push({
      id: nextId,
      username: 'demo_lecturer_82dc6c',
      full_name: 'Giảng viên Demo 82DC6C',
      email: 'demo_lecturer_82dc6c@smartclassroom.edu',
      role: 'LECTURER',
      lecturer_code: 'LEC082',
      department: 'Khoa Công nghệ Thông tin',
      is_active: true,
      password_hash: hashPassword('robert123'),
      created_at: new Date().toISOString(),
    });
  }

  if (classes.length === 0) {
    const class1: ClassItem = {
      id: 1,
      class_code: 'CS101',
      name: 'Nhập môn Lập trình',
      description: 'Kiến thức cơ bản về lập trình cấu trúc dữ liệu và giải thuật',
      capacity: 45,
      semester: 'Fall 2026',
      academic_year: '2026-2027',
      lecturer_id: 2,
      lecturer_name: 'TS. Robert Smith',
      schedule: 'Mon, Wed 09:00 - 10:30',
      room: 'A-201',
      start_date: '2026-09-01',
      duration_weeks: 15,
      status: 'active',
      credits: 3,
    };
    const class2: ClassItem = {
      id: 2,
      class_code: 'CS202',
      name: 'Cấu trúc Dữ liệu & Giải thuật',
      description: 'Cây, đồ thị, thuật toán sắp xếp và tìm kiếm nâng cao',
      capacity: 40,
      semester: 'Fall 2026',
      academic_year: '2026-2027',
      lecturer_id: 2,
      lecturer_name: 'TS. Robert Smith',
      schedule: 'Tue, Thu 13:30 - 15:00',
      room: 'B-105',
      start_date: '2026-09-01',
      duration_weeks: 15,
      status: 'active',
      credits: 4,
    };
    classes.push(class1, class2);
    addWeeklyClassSchedules(class1, parseWeeklyClassSchedule(class1.schedule));
    addWeeklyClassSchedules(class2, parseWeeklyClassSchedule(class2.schedule));

    enrollments.push(
      {
        id: 1,
        class_id: 1,
        student_id: 3,
        student_code: 'STU001',
        student_name: 'Nguyễn Văn An',
        status: 'APPROVED',
        enrolled_at: new Date().toISOString(),
      },
      {
        id: 2,
        class_id: 2,
        student_id: 3,
        student_code: 'STU001',
        student_name: 'Nguyễn Văn An',
        status: 'APPROVED',
        enrolled_at: new Date().toISOString(),
      }
    );

    lessons.push(
      {
        id: 1,
        class_id: 1,
        title: 'Bài 1: Cấu trúc điều khiển',
        description: 'Điều kiện, vòng lặp và luồng thực thi.',
        content: 'Nội dung mẫu: câu lệnh if/else, switch, vòng lặp for và while.',
        sort_order: 1,
        status: 'published',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 2,
        class_id: 1,
        title: 'Bài 2: Con trỏ và cấp phát động',
        description: 'Khái niệm bộ nhớ và con trỏ trong C++.',
        content: 'Nội dung mẫu: địa chỉ, con trỏ, new/delete và danh sách liên kết.',
        sort_order: 2,
        status: 'published',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
    );

    assignments.push(
      {
        id: 1,
        class_id: 1,
        lesson_id: 1,
        class_code: 'CS101',
        class_name: 'Nhập môn Lập trình',
        title: 'Bài tập 1: Cấu trúc điều khiển & Vòng lặp',
        description: 'Cài đặt các bài toán tính toán cơ bản và xử lý mảng trong C++',
        deadline: new Date(Date.now() + 86400000 * 7).toISOString(),
        max_score: 10,
        weight: 20,
        status: 'published',
      },
      {
        id: 2,
        class_id: 1,
        lesson_id: 2,
        class_code: 'CS101',
        class_name: 'Nhập môn Lập trình',
        title: 'Bài tập 2: Con trỏ và Cấp phát động',
        description: 'Thao tác bộ nhớ động và danh sách liên kết đơn',
        deadline: new Date(Date.now() + 86400000 * 14).toISOString(),
        max_score: 10,
        weight: 20,
        status: 'published',
      }
    );

    attendanceSessions.push({
      id: 1,
      class_id: 1,
      title: 'Buổi 1: Giới thiệu môn học & Công cụ',
      start_time: new Date(Date.now() - 86400000 * 2).toISOString(),
      expires_at: new Date(Date.now() - 86400000 * 2 + 5400000).toISOString(),
      active: false,
      is_active: false,
      qr_token: 'PIN1001',
      attendance_method: 'MANUAL',
      lecturer_id: 2,
      radius_meters: 50,
      room: 'A-201',
      allow_late_minutes: 15,
      created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    });

    attendanceRecords.push({
      id: 1,
      session_id: 1,
      student_id: 3,
      student_code: 'STU001',
      student_name: 'Nguyễn Văn An',
      check_in_time: new Date(Date.now() - 86400000 * 2 + 300000).toISOString(),
      status: 'present',
      is_anomaly: false,
      anomaly_flag: false,
      anomaly_score: 0,
    });

    gradeRecords.push(
      {
        id: 1,
        class_id: 1,
        student_id: 3,
        student_code: 'STU001',
        student_name: 'Nguyễn Văn An',
        component: 'Chuyên cần',
        score: 10,
        weight: 0,
        created_at: new Date().toISOString(),
      },
      {
        id: 2,
        class_id: 1,
        student_id: 3,
        student_code: 'STU001',
        student_name: 'Nguyễn Văn An',
        component: 'Giữa kỳ',
        score: 8.5,
        weight: 30,
        created_at: new Date().toISOString(),
      }
    );
  }
  nextUserId = Math.max(nextUserId, users.reduce((maximum, user) => Math.max(maximum, user.id), 0) + 1);
};

const initializeDatabase = async () => {
  if (!DATABASE_URL || !pool) {
    if (benchmarkRuntime) {
      throw new Error('Benchmark runtime requires its configured PostgreSQL database.');
    }
    console.warn('[AI Studio] DATABASE_URL not set — using in-memory mock store');
    isDbConnected = false;
    seedDefaultDataIfNeeded();
    return;
  }

  const client = await pool.connect();
  try {
    if (benchmarkRuntime) {
      await client.query('BEGIN READ ONLY');
      const identity = await client.query(`
        SELECT current_database() AS database,
               current_user AS role,
               inet_server_port() AS server_port,
               (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
      `);
      const row = identity.rows[0];
      if (
        row?.database !== 'smart_classroom_benchmark' ||
        row?.role !== 'smart_classroom_benchmark_app' ||
        Number(row?.server_port) !== 5432 ||
        row?.is_superuser
      ) {
        throw new Error('Connected database identity does not match the benchmark allowlist.');
      }
      const stateResult = await client.query(
        'SELECT state FROM smart_classroom_state WHERE id = 1'
      );
      if (!stateResult.rows[0]?.state) {
        throw new Error('Benchmark database does not contain its initialized application state.');
      }
      loadDatabaseState(stateResult.rows[0].state);
      await client.query('COMMIT');
      connectedDatabaseName = row.database;
      isDbConnected = true;
      console.log('[AI Studio] Connected to the verified benchmark database.');
      return;
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS smart_classroom_state (
        id smallint PRIMARY KEY CHECK (id = 1),
        state jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(
      'INSERT INTO smart_classroom_state (id, state) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING',
      [JSON.stringify(demoSchema ? currentDatabaseState() : emptyDatabaseState())]
    );
    const result = await client.query('SELECT state FROM smart_classroom_state WHERE id = 1');
    if (result.rows[0]?.state) {
      loadDatabaseState(result.rows[0].state);
    }
    isDbConnected = true;
    console.log('[AI Studio] PostgreSQL database connected successfully');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw new Error(
      benchmarkRuntime
        ? 'Benchmark database preflight failed; refusing startup.'
        : 'Configured PostgreSQL connection failed; refusing in-memory fallback.',
      { cause: err },
    );
  } finally {
    client.release();
  }
  if (!benchmarkRuntime) seedDefaultDataIfNeeded();
};

// Serialize API transactions so the process cache cannot overwrite concurrent database updates.
app.use('/api', async (req: Request, res: Response, next) => {
  if (!isDbConnected || !pool) {
    ensureLegacyClassSchedules();
    return next();
  }

  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [714032026]);
    const result = await client.query('SELECT state FROM smart_classroom_state WHERE id = 1');
    loadDatabaseState(result.rows[0]?.state);
    if (!benchmarkRuntime) ensureLegacyClassSchedules();
    const originalState = JSON.stringify(currentDatabaseState());

    const send = res.send.bind(res);
    let responseStarted = false;
    res.send = ((...args: any[]) => {
      if (responseStarted) return send(...args);
      responseStarted = true;

      void (async () => {
        try {
          if (res.statusCode >= 400) {
            await client!.query('ROLLBACK');
          } else {
            const updatedState = JSON.stringify(currentDatabaseState());
            if (updatedState !== originalState) {
              await client!.query(
                'UPDATE smart_classroom_state SET state = $1::jsonb, updated_at = now() WHERE id = 1',
                [updatedState]
              );
            }
            await client!.query('COMMIT');
          }
          client!.release();
          send(...args);
        } catch (error) {
          await client!.query('ROLLBACK').catch(() => undefined);
          client!.release();
          console.error('Database transaction failed:', error);
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          send(JSON.stringify({ detail: 'Database transaction failed' }));
        }
      })();
      return res;
    }) as typeof res.send;

    next();
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
    console.error('[AI Studio] Database request failed:', error);
    res.status(503).json({ detail: 'Database request failed.' });
  }
});

const withLockedDatabaseState = async <T>(operation: () => T | Promise<T>): Promise<T> => {
  if (!isDbConnected || !pool) return operation();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [714032026]);
    const stored = await client.query('SELECT state FROM smart_classroom_state WHERE id = 1');
    loadDatabaseState(stored.rows[0]?.state);
    if (!benchmarkRuntime) ensureLegacyClassSchedules();
    const result = await operation();
    await client.query(
      'UPDATE smart_classroom_state SET state = $1::jsonb, updated_at = now() WHERE id = 1',
      [JSON.stringify(currentDatabaseState())]
    );
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

// Resolve the authenticated user; never silently substitute a demo account.
const getCurrentUser = (req: Request): UserItem => {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token.startsWith('user-')) {
      const id = Number(token.replace('user-', ''));
      const found = users.find((u) => u.id === id);
      if (found) return found;
    }
    const num = Number(token);
    if (!isNaN(num) && num > 0) {
      const found = users.find((u) => u.id === num);
      if (found) return found;
    }
    const foundByName = users.find((u) => u.username.toLowerCase() === token.toLowerCase());
    if (foundByName) return foundByName;
  }
  const error = new Error('Authentication required') as Error & { status: number };
  error.status = 401;
  throw error;
};

const getLecturerUser = (req: Request) => {
  const user = getCurrentUser(req);
  if (user.role !== 'LECTURER') {
    const error = new Error('Lecturer access required.') as Error & { status: number };
    error.status = 403;
    throw error;
  }
  return user;
};

const getLecturerOwnedClass = (req: Request, classId: number) => {
  const user = getLecturerUser(req);
  const cls = classes.find((item) => item.id === classId);
  if (!cls) {
    const error = new Error('Class not found.') as Error & { status: number };
    error.status = 404;
    throw error;
  }
  if (cls.lecturer_id !== user.id) {
    const error = new Error('You do not have permission to manage this class.') as Error & { status: number };
    error.status = 403;
    throw error;
  }
  return { user, cls };
};

const canReadClass = (req: Request, classId: number) => {
  const user = getCurrentUser(req);
  if (user.role === 'ADMIN') return user;
  if (user.role === 'LECTURER') {
    const cls = classes.find((item) => item.id === classId);
    if (cls?.lecturer_id === user.id) return user;
  }
  if (user.role === 'STUDENT' && isApprovedClassStudent(classId, user)) return user;
  const error = new Error('You do not have permission to access this class.') as Error & { status: number };
  error.status = 403;
  throw error;
};

const getLecturerOwnedAssignment = (req: Request, assignmentId: number) => {
  const user = getLecturerUser(req);
  const assignment = assignments.find((item) => item.id === assignmentId);
  if (!assignment) {
    const error = new Error('Assignment not found.') as Error & { status: number };
    error.status = 404;
    throw error;
  }
  const cls = classes.find((item) => item.id === assignment.class_id);
  if (!cls || cls.lecturer_id !== user.id) {
    const error = new Error('You do not have permission to manage this assignment.') as Error & { status: number };
    error.status = 403;
    throw error;
  }
  return { user, assignment };
};

const respondWithApiError = (res: Response, error: unknown, fallback: string) => {
  const typedError = error as Error & { status?: number };
  const status = Number.isInteger(typedError.status) ? typedError.status! : 500;
  if (status >= 500) console.error(fallback, typedError.message || error);
  const detail = status === 502 || status === 503
    ? typedError.message || fallback
    : status < 500
      ? typedError.message
      : fallback;
  res.status(status).json({
    detail,
  });
};

// ==================== Health ====================
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    service: 'Smart Classroom Management System',
    version: '2.4.0',
    database: isDbConnected ? 'PostgreSQL' : 'In-Memory (Mock)',
    ...(connectedDatabaseName ? { databaseName: connectedDatabaseName } : {}),
    ragPipeline: ragPipelineMode,
    runtimeProfile: process.env.RAG_RUNTIME_PROFILE,
  });
});

// ==================== Auth ====================
app.post('/api/auth/login', (req: Request, res: Response) => {
  const { username, password, role } = req.body || {};
  const queryUser = String(username || '').trim().toLowerCase();
  const normalizedRole = role ? String(role).toUpperCase() : undefined;

  const user = users.find((u) => {
    return (
      u.username.toLowerCase() === queryUser ||
      u.email.toLowerCase() === queryUser ||
      (u.student_code && u.student_code.toLowerCase() === queryUser) ||
      (u.lecturer_code && u.lecturer_code.toLowerCase() === queryUser)
    );
  });
  if (!user || !verifyPassword(String(password || ''), user.password_hash) || (normalizedRole && user.role !== normalizedRole)) {
    return res.status(401).json({ detail: 'Invalid username, password, or role.' });
  }

  res.json({
    access_token: `user-${user.id}`,
    token_type: 'bearer',
  });
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  res.json({
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    student_code: user.student_code,
    major: user.major,
    lecturer_code: user.lecturer_code,
    department: user.department,
    is_active: user.is_active,
  });
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const { username, email, full_name, password, role, student_code, lecturer_code, major, department } = req.body || {};
  const queryUser = String(username || '').trim();
  if (!queryUser || !email || !full_name || !password) {
    return res.status(400).json({ detail: 'Username, email, full name, and password are required.' });
  }
  const existing = users.find((u) => u.username.toLowerCase() === queryUser.toLowerCase());
  if (existing) {
    return res.status(409).json({ detail: 'Username already exists.' });
  }

  const targetRole: 'STUDENT' | 'LECTURER' | 'ADMIN' =
    String(role || '').toUpperCase() === 'LECTURER' ? 'LECTURER' :
    String(role || '').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'STUDENT';

  const newUser: UserItem = {
    id: allocateUserId(),
    username: queryUser,
    email,
    full_name,
    role: targetRole,
    student_code: student_code || undefined,
    lecturer_code: lecturer_code || undefined,
    major: major || '',
    department: department || '',
    is_active: true,
    password_hash: hashPassword(String(password)),
    created_at: new Date().toISOString(),
  };
  users.push(newUser);
  const { password_hash: _passwordHash, ...publicUser } = newUser;

  res.status(201).json({
    ...publicUser,
    access_token: `user-${newUser.id}`,
    token_type: 'bearer',
  });
});

app.post('/api/auth/change-password', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const { current_password: currentPassword, new_password: newPasswordValue } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPasswordValue !== 'string') {
    return res.status(400).json({ detail: 'Current and new passwords are required.' });
  }
  const newPassword = newPasswordValue.trim();
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ detail: 'New password must be between 8 and 128 characters.' });
  }
  if (!verifyPassword(currentPassword, user.password_hash)) {
    return res.status(400).json({ detail: 'Current password is incorrect.' });
  }
  if (verifyPassword(newPassword, user.password_hash)) {
    return res.status(400).json({ detail: 'New password must be different from the current password.' });
  }
  user.password_hash = hashPassword(newPassword);
  res.json({ message: 'Password updated successfully' });
});

app.get('/api/auth/student-test', (_req: Request, res: Response) => res.json({ status: 'ok' }));
app.get('/api/auth/lecturer-test', (_req: Request, res: Response) => res.json({ status: 'ok' }));
app.get('/api/auth/admin-test', (_req: Request, res: Response) => res.json({ status: 'ok' }));

// ==================== Users ====================
app.get('/api/users', (_req: Request, res: Response) => {
  res.json(users.map(({ password_hash: _passwordHash, ...user }) => user));
});

app.post('/api/users', (req: Request, res: Response) => {
  const body = req.body || {};
  const role = String(body.role || 'STUDENT').toUpperCase() as UserItem['role'];
  let uploadedCurriculum: CurriculumCourseRecord[] | undefined;
  if (body.learning_path_csv !== undefined) {
    if (role !== 'STUDENT') {
      return res.status(400).json({ detail: 'Learning-path CSV can only be attached to a student account.' });
    }
    if (typeof body.learning_path_csv !== 'string' || !body.learning_path_csv.trim()) {
      return res.status(400).json({ detail: 'Learning-path CSV content is required.' });
    }
    try {
      uploadedCurriculum = parseCurriculumCsv(body.learning_path_csv);
    } catch (error) {
      return res.status(400).json({
        detail: error instanceof Error ? error.message : 'CSV không hợp lệ.',
      });
    }
  }
  const newUser: UserItem = {
    id: allocateUserId(),
    username: body.username || body.email?.split('@')[0] || `user_${Date.now()}`,
    email: body.email || '',
    full_name: body.full_name || body.name || 'User',
    role,
    student_code: body.student_code,
    lecturer_code: body.lecturer_code,
    major: body.major,
    department: body.department,
    is_active: true,
    password_hash: hashPassword(ADMIN_CREATED_USER_DEFAULT_PASSWORD),
    created_at: new Date().toISOString(),
  };
  users.unshift(newUser);
  if (uploadedCurriculum) {
    studentCurricula = [
      ...studentCurricula.filter((record) => record.student_id !== newUser.id),
      { student_id: newUser.id, courses: uploadedCurriculum },
    ];
  }
  const { password_hash: _passwordHash, ...publicUser } = newUser;
  res.status(201).json(publicUser);
});

app.delete('/api/users/:id', (req: Request, res: Response) => {
  let actor: UserItem;
  try {
    actor = getCurrentUser(req);
  } catch (error) {
    const status = (error as Error & { status?: number }).status || 401;
    return res.status(status).json({ detail: error instanceof Error ? error.message : 'Authentication required.' });
  }
  if (actor.role !== 'ADMIN') {
    return res.status(403).json({ detail: 'Administrator access required.' });
  }

  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ detail: 'Invalid user ID.' });
  }
  const targetIndex = users.findIndex((user) => user.id === userId);
  if (targetIndex === -1) {
    return res.status(404).json({ detail: 'User not found.' });
  }
  if (actor.id === userId) {
    return res.status(409).json({ detail: 'Administrators cannot delete their own account.' });
  }
  const target = users[targetIndex];
  if (target.role === 'ADMIN' && users.filter((user) => user.role === 'ADMIN').length <= 1) {
    return res.status(409).json({ detail: 'The last administrator account cannot be deleted.' });
  }

  users.splice(targetIndex, 1);
  res.status(204).send();
});

// ==================== Classes ====================
app.get('/api/classes', (req: Request, res: Response) => {
  const lecturerId = req.query.lecturer_id;
  if (lecturerId) {
    const filtered = classes.filter((c) => String(c.lecturer_id) === String(lecturerId));
    return res.json(filtered);
  }
  res.json(classes);
});

app.get('/api/classes/lecturers', (_req: Request, res: Response) => {
  const lecturers = users
    .filter((u) => u.role === 'LECTURER')
    .map((u) => ({
      id: u.id,
      username: u.username,
      full_name: u.full_name,
      email: u.email,
    }));
  res.json(lecturers);
});

const parseWeeklyClassSchedule = (value: string) => {
  const text = String(value || '').trim();
  const timeRange = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(text);
  if (!timeRange || timeRange.index === undefined) return [];

  const dayNames: Record<string, string> = {
    mon: 'MONDAY',
    tue: 'TUESDAY',
    wed: 'WEDNESDAY',
    thu: 'THURSDAY',
    fri: 'FRIDAY',
    sat: 'SATURDAY',
    sun: 'SUNDAY',
  };
  const days = Array.from(text.slice(0, timeRange.index).matchAll(/\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi))
    .map((match) => dayNames[match[0].slice(0, 3).toLowerCase()]);

  return Array.from(new Set(days)).map((day) => ({
    day_of_week: day,
    start_time: timeRange[1].padStart(5, '0'),
    end_time: timeRange[2].padStart(5, '0'),
  }));
};

const addWeeklyClassSchedules = (cls: ClassItem, meetings: ReturnType<typeof parseWeeklyClassSchedule>) => {
  meetings.forEach((meeting) => {
    const id = schedules.reduce((maximum, item) => Math.max(maximum, item.id), 0) + 1;
    schedules.push({
      id,
      class_id: cls.id,
      class_code: cls.class_code,
      class_name: cls.name,
      lecturer_name: cls.lecturer_name,
      room: cls.room || '',
      building: '',
      start_time: meeting.start_time,
      end_time: meeting.end_time,
      date: '',
      class_start_date: cls.start_date,
      class_duration_weeks: cls.duration_weeks,
      day_of_week: meeting.day_of_week,
      type: 'Lecture',
      status: 'upcoming',
      topic: '',
      check_in_code: `CODE${Math.floor(1000 + Math.random() * 9000)}`,
    });
  });
};

const ensureLegacyClassSchedules = () => {
  classes.forEach((cls) => {
    const hasRecurringSchedules = schedules.some((schedule) => schedule.class_id === cls.id && !schedule.date);
    if (hasRecurringSchedules) return;
    addWeeklyClassSchedules(cls, parseWeeklyClassSchedule(cls.schedule));
  });
};

app.post('/api/classes', (req: Request, res: Response) => {
  const body = req.body || {};
  const newClass: ClassItem = {
    id: classes.length + 1,
    class_code: (body.class_code || `CLS${classes.length + 1}`).toUpperCase(),
    name: body.name || '',
    description: body.description || '',
    capacity: Number(body.capacity || 0),
    semester: body.semester || '',
    academic_year: body.academic_year || '',
    lecturer_id: Number(body.lecturer_id || 0),
    lecturer_name: body.lecturer_name || '',
    schedule: body.schedule || '',
    room: body.room || '',
    start_date: body.start_date || '',
    duration_weeks: Number(body.duration_weeks || 0),
    status: 'active',
    credits: Number(body.credits || 0),
  };
  classes.unshift(newClass);
  addWeeklyClassSchedules(newClass, parseWeeklyClassSchedule(newClass.schedule));
  if (schedules.some((schedule) => schedule.class_id === newClass.id)) syncClassSchedule(newClass.id);
  res.status(201).json(newClass);
});

app.get('/api/classes/:id', (req: Request, res: Response) => {
  const cls = classes.find((c) => c.id === Number(req.params.id));
  if (!cls) return res.status(404).json({ detail: 'Class not found' });
  res.json(cls);
});

app.put('/api/classes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = classes.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Class not found' });
  const previousClass = classes[idx];
  const previousRoom = previousClass.room;
  const scheduleChanged = req.body.schedule !== undefined && req.body.schedule !== previousClass.schedule;
  const meetings = scheduleChanged ? parseWeeklyClassSchedule(req.body.schedule) : [];
  const hasRecurringSchedules = schedules.some((schedule) => schedule.class_id === id && !schedule.date);
  if (scheduleChanged && req.body.schedule && hasRecurringSchedules && meetings.length === 0) {
    return res.status(400).json({ detail: 'Use a schedule such as "Mon, Wed 09:00 - 10:30" to keep recurring sessions synchronized.' });
  }
  classes[idx] = { ...classes[idx], ...req.body, id };
  if (scheduleChanged) {
    if (meetings.length > 0) {
      schedules = schedules.filter((schedule) => schedule.class_id !== id || Boolean(schedule.date));
      addWeeklyClassSchedules(classes[idx], meetings);
    } else if (!classes[idx].schedule) {
      schedules = schedules.filter((schedule) => schedule.class_id !== id || Boolean(schedule.date));
    }
  }
  schedules
    .filter((schedule) => schedule.class_id === id)
    .forEach((schedule) => {
      schedule.class_code = classes[idx].class_code;
      schedule.class_name = classes[idx].name;
      schedule.lecturer_name = classes[idx].lecturer_name;
      schedule.class_start_date = classes[idx].start_date;
      schedule.class_duration_weeks = classes[idx].duration_weeks;
      if (req.body.room !== undefined && schedule.room === previousRoom) schedule.room = classes[idx].room;
    });
  if (schedules.some((schedule) => schedule.class_id === id)) syncClassSchedule(id);
  res.json(classes[idx]);
});

app.patch('/api/classes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = classes.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Class not found' });
  classes[idx] = { ...classes[idx], ...req.body, id };
  res.json(classes[idx]);
});

app.patch('/api/classes/:id/status', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = classes.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Class not found' });
  classes[idx].status = req.body.status || classes[idx].status;
  res.json(classes[idx]);
});

app.delete('/api/classes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  classes = classes.filter((c) => c.id !== id);
  schedules = schedules.filter((schedule) => schedule.class_id !== id);
  res.status(204).send();
});

app.post('/api/classes/join', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const { class_code } = req.body || {};
  const targetClass = classes.find((c) => c.class_code.toLowerCase() === String(class_code || '').toLowerCase());
  if (!targetClass) return res.status(404).json({ detail: 'Class code not found' });

  const existing = enrollments.find((e) => e.class_id === targetClass.id && e.student_id === user.id);
  if (existing) return res.json(existing);

  const newEnrollment: EnrollmentItem = {
    id: enrollments.length + 1,
    class_id: targetClass.id,
    student_id: user.id,
    student_code: user.student_code || '',
    student_name: user.full_name,
    status: 'APPROVED',
    enrolled_at: new Date().toISOString(),
  };
  enrollments.push(newEnrollment);
  res.json(newEnrollment);
});

app.get('/api/classes/:id/enrollments', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const list = enrollments
    .filter((e) => e.class_id === classId)
    .map((e) => ({
      id: e.id,
      enrollment_id: e.id,
      class_id: e.class_id,
      student_id: e.student_id,
      student_code: e.student_code,
      student_name: e.student_name,
      status: e.status,
      enrolled_at: e.enrolled_at,
    }));
  res.json(list);
});

// ==================== Enrollments ====================
app.get('/api/enrollments/my', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const myEnrolls = enrollments.filter(
    (e) => e.student_id === user.id || (user.student_code && e.student_code === user.student_code)
  );
  const populated = myEnrolls.map((e) => {
    const cls = classes.find((c) => c.id === e.class_id);
    return {
      id: e.id,
      enrollment_id: e.id,
      class_id: e.class_id,
      classId: e.class_id,
      student_id: e.student_id,
      student_code: e.student_code,
      student_name: e.student_name,
      status: e.status.toLowerCase(),
      enrolled_at: e.enrolled_at,
      class: cls,
    };
  });
  res.json(populated);
});

app.patch('/api/enrollments/:id/approve', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const entry = enrollments.find((e) => e.id === id);
  if (entry) entry.status = 'APPROVED';
  res.json(entry || {});
});

app.patch('/api/enrollments/:id/reject', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const entry = enrollments.find((e) => e.id === id);
  if (entry) entry.status = 'REJECTED';
  res.json(entry || {});
});

app.patch('/api/enrollments/:id/cancel', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  enrollments = enrollments.filter((e) => e.id !== id);
  res.json({ message: 'Enrollment cancelled', success: true });
});

app.delete('/api/enrollments/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  enrollments = enrollments.filter((e) => e.id !== id);
  res.json({ message: 'Enrollment cancelled', success: true });
});

// Endpoint to cancel/unenroll directly by class ID for the current student
app.post('/api/classes/:id/unenroll', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const classId = Number(req.params.id);
  enrollments = enrollments.filter(
    (e) => !(e.class_id === classId && (e.student_id === user.id || (user.student_code && e.student_code === user.student_code)))
  );
  res.json({ message: 'Unenrolled successfully', success: true });
});

app.delete('/api/classes/:id/unenroll', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const classId = Number(req.params.id);
  enrollments = enrollments.filter(
    (e) => !(e.class_id === classId && (e.student_id === user.id || (user.student_code && e.student_code === user.student_code)))
  );
  res.json({ message: 'Unenrolled successfully', success: true });
});

// ==================== Schedules ====================
app.get('/api/schedules/my', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (user && user.role === 'STUDENT') {
    const myEnrolls = enrollments.filter(
      (e) => (e.student_id === user.id || (user.student_code && e.student_code === user.student_code)) &&
             (e.status === 'APPROVED' || (e.status as any) === 'ENROLLED')
    );
    const myClassIds = new Set(myEnrolls.map((e) => e.class_id));
    const mySchedules = schedules.filter((s) => myClassIds.has(s.class_id));
    return res.json(mySchedules);
  }
  if (user && user.role === 'LECTURER') {
    const myClassIds = new Set(classes.filter((c) => c.lecturer_id === user.id).map((c) => c.id));
    return res.json(schedules.filter((s) => myClassIds.has(s.class_id)));
  }
  res.json(schedules);
});

const syncClassSchedule = (classId: number) => {
  const cls = classes.find((item) => item.id === classId);
  if (!cls) return;

  const classSchedules = schedules.filter((item) => item.class_id === classId);
  classSchedules.forEach((item) => {
    item.class_code = cls.class_code;
    item.class_name = cls.name;
    item.lecturer_name = cls.lecturer_name;
    item.class_start_date = cls.start_date;
    item.class_duration_weeks = cls.duration_weeks;
  });
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const entries = new Set(
    classSchedules.map((item) => {
      const day = item.day_of_week ||
        (item.date ? weekdayNames[new Date(`${item.date}T00:00:00Z`).getUTCDay()] : '');
      const time = [item.start_time, item.end_time].filter(Boolean).join('-');
      return [day, time].filter(Boolean).join(' ');
    }).filter(Boolean)
  );
  cls.schedule = Array.from(entries).join(', ');

  const rooms = Array.from(new Set(classSchedules.map((item) => String(item.room || '').trim()).filter(Boolean)));
  if (rooms.length === 1) cls.room = rooms[0];
};

app.get('/api/classes/:id/schedules', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const list = schedules.filter((s) => s.class_id === classId);
  res.json(list);
});

app.post('/api/classes/:id/schedules', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const cls = classes.find((c) => c.id === classId);
  if (!cls) return res.status(404).json({ detail: 'Class not found' });
  const body = req.body || {};
  const newSchedule: ScheduleItemRecord = {
    id: schedules.length + 1,
    class_id: classId,
    class_code: cls.class_code,
    class_name: cls.name,
    lecturer_name: cls.lecturer_name,
    room: body.room || cls.room || '',
    building: body.building || '',
    start_time: body.start_time || '',
    end_time: body.end_time || '',
    date: body.date || '',
    class_start_date: cls.start_date,
    class_duration_weeks: cls.duration_weeks,
    day_of_week: body.day_of_week || '',
    type: body.type || 'Lecture',
    status: 'upcoming',
    topic: body.topic || '',
    check_in_code: `CODE${Math.floor(1000 + Math.random() * 9000)}`,
  };
  schedules.push(newSchedule);
  syncClassSchedule(classId);
  res.status(201).json(newSchedule);
});

app.put('/api/schedules/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = schedules.findIndex((s) => s.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Schedule not found' });
  if (req.body.class_id !== undefined && !classes.some((cls) => cls.id === Number(req.body.class_id))) {
    return res.status(404).json({ detail: 'Class not found' });
  }
  const previousClassId = schedules[idx].class_id;
  schedules[idx] = { ...schedules[idx], ...req.body, id };
  syncClassSchedule(previousClassId);
  syncClassSchedule(schedules[idx].class_id);
  res.json(schedules[idx]);
});

app.patch('/api/schedules/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = schedules.findIndex((s) => s.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Schedule not found' });
  if (req.body.class_id !== undefined && !classes.some((cls) => cls.id === Number(req.body.class_id))) {
    return res.status(404).json({ detail: 'Class not found' });
  }
  const previousClassId = schedules[idx].class_id;
  schedules[idx] = { ...schedules[idx], ...req.body, id };
  syncClassSchedule(previousClassId);
  syncClassSchedule(schedules[idx].class_id);
  res.json(schedules[idx]);
});

app.delete('/api/schedules/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const schedule = schedules.find((item) => item.id === id);
  schedules = schedules.filter((s) => s.id !== id);
  if (schedule) syncClassSchedule(schedule.class_id);
  res.status(204).send();
});

// ==================== Live Attendance & Grade Sync Helpers ====================
const computeStudentClassAttendanceStats = (classId: number, studentId: number, studentCode?: string) => {
  const sid = Number(studentId);
  const scode = String(studentCode || '').trim().toLowerCase();
  const studentUser = users.find(
    (u) => u.id === sid || (scode && String(u.student_code || '').trim().toLowerCase() === scode)
  );
  const userSid = studentUser?.id || sid;
  const userScode = String(studentUser?.student_code || scode || '').trim().toLowerCase();

  const uniqueSessions = new Map<string, AttendanceSessionItem>();
  attendanceSessions
    .filter((session) => session.class_id === classId)
    .forEach((session) => {
      const start = Date.parse(session.start_time);
      const end = Date.parse(session.expires_at);
      const key = `${Number.isFinite(start) ? new Date(start).toISOString().slice(0, 16) : session.start_time}|${Number.isFinite(end) ? new Date(end).toISOString().slice(0, 16) : session.expires_at}`;
      if (!uniqueSessions.has(key)) uniqueSessions.set(key, session);
    });
  const classSessions = Array.from(uniqueSessions.values()).flatMap((session) => {
    const record = attendanceRecords.find((r) => {
      if (r.session_id !== session.id) return false;
      const rId = Number(r.student_id);
      const rCode = String(r.student_code || '').trim().toLowerCase();
      return (
        (userSid && rId === userSid) ||
        (userScode && rCode === userScode) ||
        (scode && rCode === scode) ||
        (sid && rId === sid)
      );
    });
    return record || session.is_active === false || session.active === false
      ? [{ session, record }]
      : [];
  });

  let present = 0;
  let late = 0;
  let excused = 0;

  classSessions.forEach(({ record: rec }) => {
    if (rec) {
      const st = String(rec.status || '').toLowerCase();
      if (st === 'present') present++;
      else if (st === 'late') late++;
      else if (st === 'excused') {
        present++;
        excused++;
      }
    }
  });

  const total = classSessions.length;
  const attendanceRate = total > 0 ? Number((((present + late) / total) * 100).toFixed(1)) : 100;
  const absenceCount = total > 0 ? Math.max(0, total - present - late) : 0;
  const absenceRate = total > 0 ? Number(((absenceCount / total) * 100).toFixed(1)) : 0;
  const attendanceExceeded = isAttendanceBelowMinimum(present + late, total);
  const attendanceScore = attendanceExceeded ? 0 : Math.round(attendanceRate * 10) / 10;

  return {
    total,
    present,
    late,
    absent: absenceCount,
    excused,
    attendanceRate,
    absenceRate,
    attendanceExceeded,
    attendanceScore,
  };
};

const isAttendanceGrade = (component: string) =>
  normalizeGradeComponentKey(component) === 'attendance';

const deduplicateGradeComponents = <T extends GradeItemRecord>(grades: T[]): T[] => {
  const grouped = new Map<string, T>();
  grades.forEach((grade) => {
    const key = normalizeGradeComponentKey(grade.component);
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, grade);
      return;
    }

    const canonicalName = (name: string) => {
      const normalized = name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
      const canonicalNames: Record<string, string> = {
        attendance: 'attendance',
        assignment: 'assignment',
        midterm: 'midterm',
        finalExam: 'final exam',
        quiz: 'quiz',
      };
      return normalized === canonicalNames[key];
    };
    const currentTime = Date.parse(current.updated_at || current.created_at);
    const gradeTime = Date.parse(grade.updated_at || grade.created_at);
    const preferGrade =
      (Number.isFinite(gradeTime) && (!Number.isFinite(currentTime) || gradeTime > currentTime)) ||
      (gradeTime === currentTime && canonicalName(grade.component) && !canonicalName(current.component));
    if (preferGrade) grouped.set(key, grade);
  });

  return Array.from(grouped.values()).sort((left, right) => left.id - right.id);
};

const deduplicateClassGradeComponents = (classId: number): GradeItemRecord[] => {
  const studentIds = new Set(
    gradeRecords.filter((grade) => grade.class_id === classId).map((grade) => grade.student_id)
  );
  return Array.from(studentIds).flatMap((studentId) =>
    deduplicateGradeComponents(
      gradeRecords.filter((grade) => grade.class_id === classId && grade.student_id === studentId)
    )
  );
};

const syncStudentClassAttendanceGrade = (classId: number, studentId: number, studentCode?: string) => {
  const stats = computeStudentClassAttendanceStats(classId, studentId, studentCode);
  const student = users.find((u) => u.id === studentId || (studentCode && u.student_code === studentCode));
  const effectiveId = student?.id || studentId;
  const effectiveCode = student?.student_code || String(studentCode || studentId);
  const existingGrades = gradeRecords.filter(
    (g) =>
      g.class_id === classId &&
      (g.student_id === effectiveId || (studentCode && g.student_code === studentCode)) &&
      isAttendanceGrade(g.component)
  );
  existingGrades.forEach((grade) => {
    grade.score = stats.attendanceScore;
    grade.weight = 0;
    grade.updated_at = new Date().toISOString();
  });
  const existing = gradeRecords.find(
    (g) =>
      g.class_id === classId &&
      (g.student_id === effectiveId || (studentCode && g.student_code === studentCode)) &&
      isAttendanceGrade(g.component)
  );
  if (!existing) {
    gradeRecords.push({
      id: gradeRecords.length + 1,
      class_id: classId,
      student_id: effectiveId,
      student_code: effectiveCode,
      student_name: student?.full_name || 'Student',
      component: 'Attendance',
      score: stats.attendanceScore,
      weight: 0,
      created_at: new Date().toISOString(),
    });
  }
  return stats;
};

// ==================== Attendance ====================
const isApprovedClassStudent = (classId: number, user: UserItem) =>
  enrollments.some((enrollment) =>
    enrollment.class_id === classId &&
    enrollment.status === 'APPROVED' &&
    (enrollment.student_id === user.id ||
      Boolean(user.student_code && enrollment.student_code === user.student_code))
  );

const canManageClassAttendance = (classId: number, user: UserItem) =>
  user.role === 'ADMIN' ||
  (user.role === 'LECTURER' && classes.some((classItem) =>
    classItem.id === classId && classItem.lecturer_id === user.id
  ));

const normalizeIpAddress = (address: string): string => {
  let cleaned = String(address || '').trim().replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.split(':')[0];
  }
  return cleaned.split('%')[0].toLowerCase();
};

const getRequestIp = (req: Request): string => {
  // Check if client explicitly sent custom client IP (e.g. for testing/debugging)
  if (req.body?.client_ip && typeof req.body.client_ip === 'string') {
    return normalizeIpAddress(req.body.client_ip);
  }
  if (req.query?.client_ip && typeof req.query.client_ip === 'string') {
    return normalizeIpAddress(String(req.query.client_ip));
  }

  // 1. Google Cloud Run, Cloudflare, Nginx forward client IP in x-forwarded-for
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const rawList = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
    const firstIp = rawList.split(',')[0].trim();
    if (firstIp) return normalizeIpAddress(firstIp);
  }

  // 2. Additional common reverse-proxy headers
  const checkHeaders = ['x-real-ip', 'x-client-ip', 'cf-connecting-ip', 'fastly-client-ip', 'true-client-ip'];
  for (const h of checkHeaders) {
    const val = req.headers[h];
    if (val) {
      const raw = Array.isArray(val) ? val.join(',') : val;
      const ip = raw.split(',')[0].trim();
      if (ip) return normalizeIpAddress(ip);
    }
  }

  // 3. Fallback to Express req.ip (with trust proxy enabled) or socket remoteAddress
  return normalizeIpAddress(String(req.ip || req.socket.remoteAddress || ''));
};

const isLoopbackIp = (address: string): boolean =>
  !address || address === '::1' || address === '::' || address.startsWith('127.');

const getQrSessionStatus = (session: AttendanceSessionItem, now = Date.now()) => {
  if (session.status === 'LOCKED') {
    session.active = false;
    session.is_active = false;
    return 'LOCKED' as const;
  }
  const start = Date.parse(session.start_time);
  const end = Date.parse(session.expires_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || now > end) {
    session.status = 'LOCKED';
    session.active = false;
    session.is_active = false;
    session.locked_at ||= new Date(now).toISOString();
    return 'LOCKED' as const;
  }
  if (now < start) {
    session.status = 'UPCOMING';
    session.active = false;
    session.is_active = false;
    return 'UPCOMING' as const;
  }
  session.status = 'ACTIVE';
  session.active = true;
  session.is_active = true;
  return 'ACTIVE' as const;
};

app.get('/api/classes/:id/attendance/sessions', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (!Number.isSafeInteger(classId) || classId <= 0) {
    return res.status(400).json({ detail: 'Invalid class id' });
  }
  if (!canManageClassAttendance(classId, user) && !(user.role === 'STUDENT' && isApprovedClassStudent(classId, user))) {
    return res.status(403).json({ detail: 'You are not enrolled in this class.' });
  }
  if (user.role === 'LECTURER' || user.role === 'ADMIN') {
    const currentLecturerIp = getRequestIp(req);
    if (currentLecturerIp) {
      attendanceSessions
        .filter((session) => session.class_id === classId && session.attendance_method === 'QR')
        .forEach((session) => {
          session.lecturer_ip = currentLecturerIp;
        });
    }
  }

  const list = attendanceSessions
    .filter((session) => session.class_id === classId)
    .map((session) => {
      const status = session.attendance_method === 'QR' ? getQrSessionStatus(session) : undefined;
      if (user.role !== 'STUDENT') return status ? { ...session, status } : session;
      const {
        qr_token: _qrToken,
        lecturer_ip: _lecturerIp,
        session_code: _sessionCode,
        ...studentSession
      } = session;
      return { ...studentSession, ...(status ? { status } : {}) };
    });
  res.json(list);
});

app.post('/api/classes/:id/attendance/sessions', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (!Number.isSafeInteger(classId) || classId <= 0) {
    return res.status(400).json({ detail: 'Invalid class id' });
  }
  if (!canManageClassAttendance(classId, user)) {
    return res.status(403).json({ detail: 'You are not authorized to create attendance sessions for this class.' });
  }
  const body = req.body || {};
  const startTime = String(body.start_time || new Date().toISOString());
  const expiresAt = String(body.expires_at || new Date(Date.now() + 3600000).toISOString());
  if (!Number.isFinite(Date.parse(startTime)) || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.parse(startTime)) {
    return res.status(400).json({ detail: 'A valid attendance time range is required.' });
  }
  const newSession: AttendanceSessionItem = {
    id: attendanceSessions.reduce((maxId, item) => Math.max(maxId, item.id), 0) + 1,
    class_id: classId,
    title: String(body.title || '').trim(),
    start_time: startTime,
    expires_at: expiresAt,
    active: true,
    is_active: true,
    qr_token: String(body.qr_token || `PIN${Math.floor(1000 + Math.random() * 9000)}`),
    attendance_method: 'MANUAL',
    lecturer_id: user.id,
    radius_meters: Number(body.radius_meters || 50),
    room: String(body.room || ''),
    allow_late_minutes: Number(body.allow_late_minutes || 15),
    created_at: new Date().toISOString(),
  };
  attendanceSessions.unshift(newSession);
  res.status(201).json(newSession);
});

app.post('/api/classes/:id/attendance/qr-sessions', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (!Number.isSafeInteger(classId) || classId <= 0) {
    return res.status(400).json({ detail: 'Invalid class id' });
  }
  if (user.role !== 'LECTURER' || !canManageClassAttendance(classId, user)) {
    return res.status(403).json({ detail: 'Only the class lecturer can create a QR attendance session.' });
  }

  const title = String(req.body?.title || '').trim();
  const startTime = String(req.body?.start_time || '');
  const expiresAt = String(req.body?.expires_at || '');
  const start = Date.parse(startTime);
  const end = Date.parse(expiresAt);
  if (!title || title.length > 120 || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return res.status(400).json({ detail: 'Enter a session name and a valid start/end time range.' });
  }

  const now = Date.now();
  let sessionCode = randomBytes(6).toString('hex').toUpperCase();
  while (attendanceSessions.some((item) => item.session_code === sessionCode)) {
    sessionCode = randomBytes(6).toString('hex').toUpperCase();
  }
  let qrToken = randomBytes(32).toString('hex');
  while (attendanceSessions.some((item) => item.qr_token === qrToken)) {
    qrToken = randomBytes(32).toString('hex');
  }
  const session: AttendanceSessionItem = {
    id: attendanceSessions.reduce((maxId, item) => Math.max(maxId, item.id), 0) + 1,
    class_id: classId,
    title,
    start_time: new Date(start).toISOString(),
    expires_at: new Date(end).toISOString(),
    active: start <= now && now <= end,
    is_active: start <= now && now <= end,
    qr_token: qrToken,
    session_code: sessionCode,
    attendance_method: 'QR',
    status: start > now ? 'UPCOMING' : end < now ? 'LOCKED' : 'ACTIVE',
    lecturer_id: user.id,
    lecturer_ip: getRequestIp(req),
    locked_at: end < now ? new Date(now).toISOString() : undefined,
    radius_meters: 0,
    room: String(req.body?.room || ''),
    allow_late_minutes: 0,
    created_at: new Date(now).toISOString(),
  };
  attendanceSessions.unshift(session);
  res.status(201).json(session);
});

app.get('/api/attendance/student/sessions', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Student access required.' });
  const approvedClassIds = new Set(
    enrollments
      .filter((enrollment) =>
        enrollment.status === 'APPROVED' &&
        (enrollment.student_id === user.id ||
          Boolean(user.student_code && enrollment.student_code === user.student_code))
      )
      .map((enrollment) => enrollment.class_id)
  );
  const sessions = attendanceSessions
    .filter((session) => approvedClassIds.has(session.class_id))
    .map((session) => {
      const status = session.attendance_method === 'QR' ? getQrSessionStatus(session) : undefined;
      const {
        qr_token: _qrToken,
        lecturer_ip: _lecturerIp,
        session_code: _sessionCode,
        ...studentSession
      } = session;
      return { ...studentSession, ...(status ? { status } : {}) };
    });
  res.json(sessions);
});

app.patch('/api/attendance/sessions/:id/close', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const session = attendanceSessions.find((s) => s.id === id);
  if (!session) return res.status(404).json({ detail: 'Session not found' });
  const user = getCurrentUser(req);
  if (!canManageClassAttendance(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not authorized to close this attendance session.' });
  }
  session.active = false;
  session.is_active = false;
  if (session.attendance_method === 'QR') {
    session.status = 'LOCKED';
    session.locked_at ||= new Date().toISOString();
  }
  res.json(session);
});

app.post('/api/attendance/sessions/:id/lock', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const session = attendanceSessions.find((item) => item.id === id);
  if (!session) return res.status(404).json({ detail: 'Session not found' });
  const user = getCurrentUser(req);
  if (session.attendance_method !== 'QR' || !canManageClassAttendance(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not authorized to lock this QR attendance session.' });
  }
  session.status = 'LOCKED';
  session.active = false;
  session.is_active = false;
  session.locked_at ||= new Date().toISOString();
  res.json(session);
});

const checkInQrAttendanceSession = (
  req: Request,
  res: Response,
  user: UserItem,
  session: AttendanceSessionItem,
) => {
  const status = getQrSessionStatus(session);
  if (status === 'LOCKED') {
    return res.status(403).json({ detail: 'Phiên điểm danh đã được khóa. Bạn không thể điểm danh.' });
  }
  if (status === 'UPCOMING') {
    return res.status(403).json({ detail: 'Phiên điểm danh chưa bắt đầu.' });
  }
  const existingRecord = attendanceRecords.find(
    (record) => record.session_id === session.id && record.student_id === user.id
  );
  if (existingRecord) {
    return res.status(409).json({ detail: 'Bạn đã điểm danh phiên này rồi.' });
  }

  const studentIp = getRequestIp(req);
  const lecturerIp = normalizeIpAddress(session.lecturer_ip || '');

  let warning: string | null = null;
  if (!studentIp || !lecturerIp) {
    warning = 'Không thể xác định IP mạng';
  } else if (studentIp !== lecturerIp) {
    warning = 'IP sinh viên khác với IP giảng viên (Khác mạng Wi-Fi)';
  }

  const isAnomaly = Boolean(warning && warning.includes('khác'));
  const checkedAt = new Date();
  const newRecord: AttendanceRecordItem = {
    id: attendanceRecords.reduce((maxId, record) => Math.max(maxId, record.id), 0) + 1,
    session_id: session.id,
    student_id: user.id,
    student_code: user.student_code || '',
    student_name: user.full_name,
    check_in_time: checkedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    attendance_time: checkedAt.toISOString(),
    student_ip: studentIp,
    attendance_method: 'QR',
    warning,
    status: 'present',
    is_anomaly: isAnomaly,
    anomaly_flag: isAnomaly,
    anomaly_score: isAnomaly ? 0.95 : 0.02,
  };
  attendanceRecords.push(newRecord);
  syncStudentClassAttendanceGrade(session.class_id, user.id, user.student_code);
  return res.status(201).json(newRecord);
};

app.post('/api/attendance/sessions/:id/check-in', (req: Request, res: Response) => {
  const sessionId = Number(req.params.id);
  const user = getCurrentUser(req);
  const body = req.body || {};
  const session = attendanceSessions.find((s) => s.id === sessionId);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Student access required.' });
  if (!session) return res.status(404).json({ detail: 'Attendance session not found.' });
  if (!isApprovedClassStudent(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not enrolled in this class.' });
  }
  if (session.attendance_method === 'QR') {
    return checkInQrAttendanceSession(req, res, user, session);
  }
  const now = Date.now();
  if (!session.is_active || now < Date.parse(session.start_time) || now > Date.parse(session.expires_at)) {
    return res.status(403).json({ detail: 'Attendance session is not open.' });
  }

  if (session && body.qr_token && session.qr_token && body.qr_token.toUpperCase() !== session.qr_token.toUpperCase()) {
    return res.status(400).json({ detail: 'Invalid check-in code' });
  }

  const existingRecord = attendanceRecords.find(
    (r) => r.session_id === sessionId && r.student_id === user.id
  );
  if (existingRecord) {
    return res.json(existingRecord);
  }

  const newRecord: AttendanceRecordItem = {
    id: attendanceRecords.reduce((maxId, record) => Math.max(maxId, record.id), 0) + 1,
    session_id: sessionId,
    student_id: user.id,
    student_code: user.student_code || '',
    student_name: user.full_name,
    check_in_time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    attendance_time: new Date().toISOString(),
    attendance_method: 'MANUAL',
    status: 'present',
    is_anomaly: false,
    anomaly_flag: false,
    anomaly_score: 0.02,
  };
  attendanceRecords.push(newRecord);
  syncStudentClassAttendanceGrade(session.class_id, user.id, user.student_code);
  res.status(201).json(newRecord);
});

app.post('/api/attendance/sessions/:id/qr-check-in', (req: Request, res: Response) => {
  const sessionId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Student access required.' });
  const session = attendanceSessions.find((item) => item.id === sessionId);
  if (!session || session.attendance_method !== 'QR') {
    return res.status(404).json({ detail: 'QR attendance session not found.' });
  }
  if (!isApprovedClassStudent(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not enrolled in this class.' });
  }
  return checkInQrAttendanceSession(req, res, user, session);
});

app.get('/api/attendance/sessions/:id/records', (req: Request, res: Response) => {
  const sessionId = Number(req.params.id);
  const session = attendanceSessions.find((item) => item.id === sessionId);
  if (!session) return res.status(404).json({ detail: 'Attendance session not found.' });
  const user = getCurrentUser(req);
  if (user.role === 'STUDENT') {
    if (!isApprovedClassStudent(session.class_id, user)) {
      return res.status(403).json({ detail: 'You are not enrolled in this class.' });
    }
    return res.json(attendanceRecords.filter(
      (record) => record.session_id === sessionId && record.student_id === user.id
    ));
  }
  if (!canManageClassAttendance(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not authorized to view this attendance roster.' });
  }
  const records = attendanceRecords.filter((r) => r.session_id === sessionId);
  res.json(records);
});

app.put('/api/attendance/sessions/:id/records/:studentRef', (req: Request, res: Response) => {
  const sessionId = Number(req.params.id);
  const studentRef = req.params.studentRef;
  const status = req.body.status || 'present';
  const session = attendanceSessions.find((item) => item.id === sessionId);
  if (!session) return res.status(404).json({ detail: 'Attendance session not found.' });
  const user = getCurrentUser(req);
  if (!canManageClassAttendance(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not authorized to update this attendance roster.' });
  }
  if (!['present', 'late', 'absent', 'excused'].includes(status)) {
    return res.status(400).json({ detail: 'Invalid attendance status.' });
  }

  let record = attendanceRecords.find(
    (r) => r.session_id === sessionId && (String(r.student_id) === studentRef || r.student_code === studentRef)
  );

  if (!record) {
    const studentUser = users.find((u) => String(u.id) === studentRef || u.student_code === studentRef);
    if (!studentUser) return res.status(404).json({ detail: 'Student not found' });
    record = {
      id: attendanceRecords.reduce((maxId, item) => Math.max(maxId, item.id), 0) + 1,
      session_id: sessionId,
      student_id: studentUser.id,
      student_code: studentUser.student_code || studentRef,
      student_name: studentUser.full_name,
      check_in_time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status,
      attendance_method: 'MANUAL',
      is_anomaly: false,
      anomaly_flag: false,
      anomaly_score: 0,
    };
    attendanceRecords.push(record);
  } else {
    record.status = status;
  }

  const sess = attendanceSessions.find((s) => s.id === sessionId);
  if (sess) {
    syncStudentClassAttendanceGrade(sess.class_id, record.student_id, record.student_code);
  }

  res.json(record);
});

app.post('/api/attendance/sessions/:id/mark-all-present', (req: Request, res: Response) => {
  const sessionId = Number(req.params.id);
  const session = attendanceSessions.find((s) => s.id === sessionId);
  if (!session) return res.status(404).json({ detail: 'Session not found' });
  const user = getCurrentUser(req);
  if (!canManageClassAttendance(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not authorized to update this attendance roster.' });
  }

  const classEnrollments = enrollments.filter((e) => e.class_id === session.class_id && e.status === 'APPROVED');
  const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  classEnrollments.forEach((enr) => {
    let rec = attendanceRecords.find((r) => r.session_id === sessionId && (r.student_id === enr.student_id || r.student_code === enr.student_code));
    if (!rec) {
      rec = {
        id: attendanceRecords.reduce((maxId, item) => Math.max(maxId, item.id), 0) + 1,
        session_id: sessionId,
        student_id: enr.student_id,
        student_code: enr.student_code || String(enr.student_id),
        student_name: enr.student_name || 'Student',
        check_in_time: nowTime,
        status: 'present',
        attendance_method: 'MANUAL',
        is_anomaly: false,
        anomaly_flag: false,
        anomaly_score: 0,
      };
      attendanceRecords.push(rec);
    } else {
      rec.status = 'present';
      if (!rec.check_in_time) rec.check_in_time = nowTime;
    }
    syncStudentClassAttendanceGrade(session.class_id, enr.student_id, enr.student_code);
  });

  const updatedRecords = attendanceRecords.filter((r) => r.session_id === sessionId);
  res.json(updatedRecords);
});

app.delete('/api/attendance/sessions/:id', (req: Request, res: Response) => {
  const sessionId = Number(req.params.id);
  const session = attendanceSessions.find((s) => s.id === sessionId);
  if (!session) return res.status(404).json({ detail: 'Session not found' });
  const user = getCurrentUser(req);
  if (!canManageClassAttendance(session.class_id, user)) {
    return res.status(403).json({ detail: 'You are not authorized to delete this attendance session.' });
  }

  attendanceSessions = attendanceSessions.filter((s) => s.id !== sessionId);
  attendanceRecords = attendanceRecords.filter((r) => r.session_id !== sessionId);

  // Recalculate grades for enrolled students of this class
  const classEnrollments = enrollments.filter((e) => e.class_id === session.class_id && e.status === 'APPROVED');
  classEnrollments.forEach((enr) => {
    syncStudentClassAttendanceGrade(session.class_id, enr.student_id, enr.student_code);
  });

  res.status(204).send();
});

app.get('/api/classes/:id/attendance', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (!canManageClassAttendance(classId, user) && !(user.role === 'STUDENT' && isApprovedClassStudent(classId, user))) {
    return res.status(403).json({ detail: 'You are not authorized to view this class attendance.' });
  }
  const classSessionIds = attendanceSessions.filter((s) => s.class_id === classId).map((s) => s.id);
  const records = attendanceRecords.filter((r) =>
    classSessionIds.includes(r.session_id) &&
    (user.role !== 'STUDENT' || r.student_id === user.id)
  );
  res.json(records);
});

app.get('/api/attendance/my', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const records = attendanceRecords.filter(
    (r) =>
      r.student_id === user.id ||
      (user.student_code && (r.student_code === user.student_code || String(r.student_id) === user.student_code))
  );
  res.json(records);
});

// ==================== Assignments ====================
const syncStudentAssignmentGrade = (classId: number, studentId: number) => {
  const classAssignments = assignments.filter((item) => item.class_id === classId);
  const assignmentIds = new Set(classAssignments.map((item) => item.id));
  const gradedSubmissions = submissions
    .filter((item) => item.student_id === studentId && assignmentIds.has(item.assignment_id) && item.status === 'GRADED')
    .map((item) => {
      const gradedAssignment = classAssignments.find((candidate) => candidate.id === item.assignment_id);
      return {
        score: Number(item.score),
        maxScore: Number(gradedAssignment?.max_score),
        weight: Number(gradedAssignment?.weight ?? 0),
      };
    });
  const assignmentScore = calculateAssignmentAverage(gradedSubmissions);
  if (assignmentScore === null) return;

  const student = users.find((item) => item.id === studentId);
  const existingAssignmentGrade = gradeRecords.find(
    (grade) =>
      grade.class_id === classId &&
      grade.student_id === studentId &&
      normalizeGradeComponentKey(grade.component) === 'assignment'
  );
  if (existingAssignmentGrade) {
    existingAssignmentGrade.score = assignmentScore;
    existingAssignmentGrade.updated_at = new Date().toISOString();
  } else {
    gradeRecords.push({
      id: gradeRecords.length + 1,
      class_id: classId,
      student_id: studentId,
      student_code: student?.student_code || String(studentId),
      student_name: student?.full_name || 'Student',
      component: 'Assignment',
      score: assignmentScore,
      weight: DEFAULT_GRADE_WEIGHTS.assignment,
      created_at: new Date().toISOString(),
    });
  }
};

const syncClassAssignmentGrades = (classId: number) => {
  const classAssignmentIds = new Set(
    assignments.filter((item) => item.class_id === classId).map((item) => item.id)
  );
  const studentIds = new Set(
    submissions
      .filter((item) => classAssignmentIds.has(item.assignment_id) && item.status === 'GRADED')
      .map((item) => item.student_id)
  );
  studentIds.forEach((studentId) => syncStudentAssignmentGrade(classId, studentId));
};

const rawPdfBody = express.raw({ type: () => true, limit: MAX_AI_PDF_BYTES });
const getUploadedFileName = (req: Request) => {
  try {
    return decodeURIComponent(String(req.headers['x-file-name'] || ''));
  } catch {
    const error = new Error('The uploaded file name is malformed.') as Error & { status: number };
    error.status = 400;
    throw error;
  }
};

const requireLecturerAssignmentUpload = (req: Request, res: Response, next: (error?: unknown) => void) => {
  try {
    getLecturerOwnedAssignment(req, Number(req.params.assignmentId));
    next();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to authorize answer PDF upload.');
  }
};

const requireLecturerBriefUpload = (req: Request, res: Response, next: (error?: unknown) => void) => {
  try {
    getLecturerOwnedAssignment(req, Number(req.params.id));
    next();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to authorize assignment PDF upload.');
  }
};

const requireStudentSubmissionUpload = (req: Request, res: Response, next: (error?: unknown) => void) => {
  try {
    const user = getCurrentUser(req);
    if (user.role !== 'STUDENT') {
      const error = new Error('Student access required.') as Error & { status: number };
      error.status = 403;
      throw error;
    }
    const assignment = assignments.find((item) => item.id === Number(req.params.id));
    if (!assignment) {
      const error = new Error('Assignment not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const enrolled = enrollments.some(
      (item) => item.class_id === assignment.class_id &&
        item.student_id === user.id &&
        item.status === 'APPROVED'
    );
    if (!enrolled) {
      const error = new Error('You are not enrolled in this assignment class.') as Error & { status: number };
      error.status = 403;
      throw error;
    }
    next();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to authorize student PDF upload.');
  }
};

const removePdfWhenUnreferenced = async (storageKey: string) => {
  if ((activeAIStorageKeys.get(storageKey) || 0) > 0) return;
  const isReferenced = await withLockedDatabaseState(() =>
    answerKeys.some((item) => item.storage_key === storageKey) ||
    assignmentPdfs.some((item) => item.storage_key === storageKey) ||
    submissions.some((item) => item.pdf_file_id === storageKey)
  );
  if (!isReferenced) await removeStoredPdf(storageKey);
};

app.put(
  '/api/ai/assignments/:assignmentId/answer-key',
  requireLecturerAssignmentUpload,
  rawPdfBody,
  async (req: Request, res: Response) => {
  let storedPdf: Awaited<ReturnType<typeof validateAndStorePdf>> | undefined;
  try {
    const assignmentId = Number(req.params.assignmentId);
    const { user } = getLecturerOwnedAssignment(req, assignmentId);
    if (!Buffer.isBuffer(req.body)) {
      const error = new Error('Upload the PDF as a binary request body.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const fileName = getUploadedFileName(req);
    storedPdf = await validateAndStorePdf(req.body, fileName, String(req.headers['content-type'] || ''));
    const previous = answerKeys.find((item) => item.assignment_id === assignmentId);
    answerKeys = [
      ...answerKeys.filter((item) => item.assignment_id !== assignmentId),
      {
        assignment_id: assignmentId,
        storage_key: storedPdf.storageKey,
        file_name: storedPdf.fileName,
        page_count: storedPdf.pageCount,
        uploaded_by: user.id,
        updated_at: new Date().toISOString(),
      },
    ];
    res.once('finish', () => {
      const cleanupKey = res.statusCode < 400 ? previous?.storage_key : storedPdf?.storageKey;
      if (cleanupKey) {
        void removePdfWhenUnreferenced(cleanupKey).catch((error) => {
          console.error('Could not clean up replaced private answer PDF:', error);
        });
      }
    });
    res.json({ file_name: storedPdf.fileName, page_count: storedPdf.pageCount });
  } catch (error) {
    if (storedPdf) {
      await removeStoredPdf(storedPdf.storageKey).catch((cleanupError) => {
        console.error('Could not clean up rejected private answer PDF:', cleanupError);
      });
    }
    respondWithApiError(res, error, 'Unable to store the answer PDF.');
  }
  }
);

app.post(
  '/api/assignments/:id/submit-pdf',
  requireStudentSubmissionUpload,
  rawPdfBody,
  async (req: Request, res: Response) => {
  let storedPdf: Awaited<ReturnType<typeof validateAndStorePdf>> | undefined;
  try {
    const assignmentId = Number(req.params.id);
    const user = getCurrentUser(req);
    if (user.role !== 'STUDENT') {
      const error = new Error('Student access required.') as Error & { status: number };
      error.status = 403;
      throw error;
    }
    const assignment = assignments.find((item) => item.id === assignmentId);
    if (!assignment) {
      const error = new Error('Assignment not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const enrolled = enrollments.some(
      (item) => item.class_id === assignment.class_id &&
        item.student_id === user.id &&
        item.status === 'APPROVED'
    );
    if (!enrolled) {
      const error = new Error('You are not enrolled in this assignment class.') as Error & { status: number };
      error.status = 403;
      throw error;
    }
    if (!Buffer.isBuffer(req.body)) {
      const error = new Error('Upload the PDF as a binary request body.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const fileName = getUploadedFileName(req);
    storedPdf = await validateAndStorePdf(req.body, fileName, String(req.headers['content-type'] || ''));
    let submission = submissions.find(
      (item) => item.assignment_id === assignmentId && item.student_id === user.id
    );
    const previousFileId = submission?.pdf_file_id;
    if (submission) {
      delete submission.answers;
      submission.content = storedPdf.fileName;
      submission.pdf_file_id = storedPdf.storageKey;
      submission.submitted_at = new Date().toISOString();
      submission.status = 'SUBMITTED';
    } else {
      submission = {
        id: getNextSubmissionId(),
        assignment_id: assignmentId,
        student_id: user.id,
        student_code: user.student_code || '',
        student_name: user.full_name,
        content: storedPdf.fileName,
        pdf_file_id: storedPdf.storageKey,
        submitted_at: new Date().toISOString(),
        status: 'SUBMITTED',
      };
      submissions.push(submission);
    }
    res.once('finish', () => {
      const cleanupKey = res.statusCode < 400 ? previousFileId : storedPdf?.storageKey;
      if (cleanupKey) {
        void removePdfWhenUnreferenced(cleanupKey).catch((error) => {
          console.error('Could not clean up replaced/rejected private student PDF:', error);
          }
        );
      }
    });
    res.status(201).json(submission);
  } catch (error) {
    if (storedPdf) {
      await removeStoredPdf(storedPdf.storageKey).catch((cleanupError) => {
        console.error('Could not clean up rejected private student PDF:', cleanupError);
      });
    }
    respondWithApiError(res, error, 'Unable to store the student PDF.');
  }
});

app.put(
  '/api/assignments/:id/brief-pdf',
  requireLecturerBriefUpload,
  rawPdfBody,
  async (req: Request, res: Response) => {
    let storedPdf: Awaited<ReturnType<typeof validateAndStorePdf>> | undefined;
    try {
      const assignmentId = Number(req.params.id);
      const { user } = getLecturerOwnedAssignment(req, assignmentId);
      if (!Buffer.isBuffer(req.body)) {
        const error = new Error('Upload the assignment PDF as a binary request body.') as Error & { status: number };
        error.status = 400;
        throw error;
      }
      storedPdf = await validateAndStorePdf(
        req.body,
        getUploadedFileName(req),
        String(req.headers['content-type'] || '')
      );
      const previous = assignmentPdfs.find((item) => item.assignment_id === assignmentId);
      assignmentPdfs = [
        ...assignmentPdfs.filter((item) => item.assignment_id !== assignmentId),
        {
          assignment_id: assignmentId,
          storage_key: storedPdf.storageKey,
          file_name: storedPdf.fileName,
          page_count: storedPdf.pageCount,
          uploaded_by: user.id,
          updated_at: new Date().toISOString(),
        },
      ];
      res.once('finish', () => {
        const cleanupKey = res.statusCode < 400 ? previous?.storage_key : storedPdf?.storageKey;
        if (cleanupKey) {
          void removePdfWhenUnreferenced(cleanupKey).catch((error) => {
            console.error('Could not clean up replaced private assignment PDF:', error);
          });
        }
      });
      res.json({ file_name: storedPdf.fileName, page_count: storedPdf.pageCount });
    } catch (error) {
      if (storedPdf) {
        await removeStoredPdf(storedPdf.storageKey).catch((cleanupError) => {
          console.error('Could not clean up rejected private assignment PDF:', cleanupError);
        });
      }
      respondWithApiError(res, error, 'Unable to store the assignment PDF.');
    }
  }
);

app.get('/api/assignments/:id/brief-pdf', async (req: Request, res: Response) => {
  try {
    const assignmentId = Number(req.params.id);
    const assignment = assignments.find((item) => item.id === assignmentId);
    if (!assignment) return res.status(404).json({ detail: 'Assignment not found.' });
    const user = getCurrentUser(req);
    const classInfo = classes.find((item) => item.id === assignment.class_id);
    const isLecturer = user.role === 'LECTURER' && classInfo?.lecturer_id === user.id;
    const isEnrolledStudent = user.role === 'STUDENT' && enrollments.some(
      (item) => item.class_id === assignment.class_id &&
        item.student_id === user.id &&
        item.status === 'APPROVED'
    );
    if (!isLecturer && !isEnrolledStudent) {
      return res.status(403).json({ detail: 'You do not have permission to access this assignment PDF.' });
    }
    const assignmentPdf = assignmentPdfs.find((item) => item.assignment_id === assignmentId);
    if (!assignmentPdf) return res.status(404).json({ detail: 'No assignment PDF is available.' });
    const bytes = await readStoredPdf(assignmentPdf.storage_key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(assignmentPdf.file_name)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.send(bytes);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to read the private assignment PDF.');
  }
});

app.get('/api/ai/assignments/:assignmentId/answer-key', async (req: Request, res: Response) => {
  try {
    const assignmentId = Number(req.params.assignmentId);
    getLecturerOwnedAssignment(req, assignmentId);
    const answerKey = answerKeys.find((item) => item.assignment_id === assignmentId);
    if (!answerKey) return res.status(404).json({ detail: 'No answer PDF has been uploaded for this assignment.' });
    const bytes = await readStoredPdf(answerKey.storage_key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(answerKey.file_name)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.send(bytes);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to read the private answer PDF.');
  }
});

app.get('/api/ai/submissions/:submissionId/pdf', async (req: Request, res: Response) => {
  try {
    const submissionId = Number(req.params.submissionId);
    const user = getCurrentUser(req);
    if (user.role !== 'STUDENT' && user.role !== 'LECTURER') {
      return res.status(403).json({ detail: 'Student or lecturer access required.' });
    }
    const submission = submissions.find((item) => item.id === submissionId);
    if (!submission) return res.status(404).json({ detail: 'Submission not found.' });
    const assignment = assignments.find((item) => item.id === submission.assignment_id);
    if (!assignment) return res.status(404).json({ detail: 'Assignment not found.' });
    const ownsSubmission = user.role === 'STUDENT' && submission.student_id === user.id;
    const classInfo = classes.find((item) => item.id === assignment.class_id);
    const managesAssignment = user.role === 'LECTURER' && classInfo?.lecturer_id === user.id;
    if (!ownsSubmission && !managesAssignment) {
      return res.status(403).json({ detail: 'You do not have permission to access this submission PDF.' });
    }
    if (!submission.pdf_file_id) return res.status(404).json({ detail: 'This submission has no stored PDF.' });
    const bytes = await readStoredPdf(submission.pdf_file_id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(submission.content)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.send(bytes);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to read the private submission PDF.');
  }
});

app.post('/api/ai/submissions/:submissionId/analysis', (req: Request, res: Response) => {
  try {
    const user = getLecturerUser(req);
    const submissionId = Number(req.params.submissionId);
    const submission = submissions.find((item) => item.id === submissionId);
    if (!submission) return res.status(404).json({ detail: 'Submission not found.' });
    const { assignment } = getLecturerOwnedAssignment(req, submission.assignment_id);
    const answerKey = answerKeys.find((item) => item.assignment_id === assignment.id);
    const quizQuestions = assignment.ai_quiz?.questions;
    const quizAnswers = Array.isArray(submission.answers) ? submission.answers : null;
    let analysisSubmission: AIAnalysisJob['submission'];
    if (quizQuestions?.length && quizAnswers) {
      analysisSubmission = {
        kind: 'quiz',
        fileName: `${assignment.title}-bai-lam.pdf`,
        questions: quizQuestions,
        answers: quizAnswers,
      };
    } else if (submission.pdf_file_id) {
      analysisSubmission = {
        kind: 'pdf',
        storageKey: submission.pdf_file_id,
        fileName: submission.content,
      };
    } else {
      return res.status(409).json({ detail: 'This submission has no analyzable PDF or structured quiz answers.' });
    }

    const existing = aiAnalyses
      .filter((item) => item.submission_id === submissionId)
      .sort((left, right) => right.created_at.localeCompare(left.created_at))[0];
    if (existing?.status === 'processing') {
      return res.status(202).json(existing);
    }
    if (existing && req.body?.force !== true) {
      return res.json(existing);
    }

    const analysis: AIAnalysisItem = {
      id: randomUUID(),
      assignment_id: assignment.id,
      submission_id: submissionId,
      requested_by: user.id,
      status: 'processing',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    aiAnalyses.push(analysis);
    const job: AIAnalysisJob = {
      analysisId: analysis.id,
      assignmentId: assignment.id,
      submissionId,
      answerKey: answerKey
        ? { storageKey: answerKey.storage_key, fileName: answerKey.file_name }
        : { fileName: `${assignment.title}-reference.pdf` },
      submission: analysisSubmission,
      assignmentTitle: assignment.title,
      assignmentDescription: assignment.description,
      maxScore: Number(assignment.max_score),
    };
    for (const storageKey of getAIAnalysisJobStorageKeys(job)) {
      activeAIStorageKeys.set(storageKey, (activeAIStorageKeys.get(storageKey) || 0) + 1);
    }

    res.once('finish', () => {
      if (res.statusCode < 400) {
        setImmediate(() => {
          void runAIAnalysisJob(job);
        });
      }
    });
    res.status(202).json(analysis);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to start AI analysis.');
  }
});

app.get('/api/ai/submissions/:submissionId/analysis', (req: Request, res: Response) => {
  try {
    getLecturerUser(req);
    const submissionId = Number(req.params.submissionId);
    const submission = submissions.find((item) => item.id === submissionId);
    if (!submission) return res.status(404).json({ detail: 'Submission not found.' });
    getLecturerOwnedAssignment(req, submission.assignment_id);
    const analysis = aiAnalyses
      .filter((item) => item.submission_id === submissionId)
      .sort((left, right) => right.created_at.localeCompare(left.created_at))[0];
    const history = aiAnalyses
      .filter((item) => item.submission_id === submissionId && item.id !== analysis?.id)
      .sort((left, right) => right.created_at.localeCompare(left.created_at));
    res.json(analysis ? { ...analysis, history } : null);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to retrieve the AI analysis.');
  }
});

app.post('/api/ai/assignments/:assignmentId/reference-search', (req: Request, res: Response) => {
  try {
    const assignmentId = Number(req.params.assignmentId);
    const { user, assignment } = getLecturerOwnedAssignment(req, assignmentId);
    const excerpt = typeof req.body?.excerpt === 'string' ? req.body.excerpt.trim() : '';
    if (!excerpt || excerpt.length > 2000) {
      const error = new Error('Provide a reference excerpt between 1 and 2000 characters.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const ocrPages = req.body?.ocrPages;
    if (ocrPages !== undefined) {
      const validOcrPages = Array.isArray(ocrPages) &&
        ocrPages.length <= 100 &&
        ocrPages.every((page) =>
          page &&
          Number.isInteger(page.page) &&
          page.page >= 1 &&
          page.page <= 100 &&
          typeof page.text === 'string' &&
          page.text.length <= 100_000
        ) &&
        ocrPages.reduce((total: number, page: SemanticReferenceOcrPage) => total + page.text.length, 0) <= 100_000;
      if (!validOcrPages) {
        const error = new Error('OCR text must contain at most 100 pages and 100000 characters.') as Error & { status: number };
        error.status = 400;
        throw error;
      }
    }

    let storageKey: string | undefined;
    if (req.body?.source === 'answer') {
      storageKey = answerKeys.find((item) => item.assignment_id === assignmentId)?.storage_key;
      if (!storageKey) {
        const error = new Error('Upload a reference answer PDF before searching it.') as Error & { status: number };
        error.status = 409;
        throw error;
      }
    } else if (req.body?.source === 'submission') {
      const submissionId = Number(req.body?.submissionId);
      const submission = submissions.find(
        (item) => item.id === submissionId && item.assignment_id === assignmentId
      );
      if (!submission?.pdf_file_id) {
        const error = new Error('This submission has no stored PDF to search.') as Error & { status: number };
        error.status = 404;
        throw error;
      }
      storageKey = submission.pdf_file_id;
    } else {
      const error = new Error('Reference source must be answer or submission.') as Error & { status: number };
      error.status = 400;
      throw error;
    }

    const now = new Date().toISOString();
    for (const [jobId, existingJob] of semanticReferenceSearchJobs) {
      if (
        existingJob.status !== 'processing' &&
        Date.now() - Date.parse(existingJob.updated_at) > 10 * 60 * 1000
      ) {
        semanticReferenceSearchJobs.delete(jobId);
      }
    }

    const job: SemanticReferenceSearchJob = {
      id: randomUUID(),
      assignment_id: assignmentId,
      requested_by: user.id,
      storage_key: storageKey,
      excerpt,
      ocr_pages: ocrPages,
      status: 'processing',
      created_at: now,
      updated_at: now,
    };
    semanticReferenceSearchJobs.set(job.id, job);
    activeAIStorageKeys.set(storageKey, (activeAIStorageKeys.get(storageKey) || 0) + 1);
    res.once('finish', () => {
      if (res.statusCode < 400) setImmediate(() => void runSemanticReferenceSearchJob(job));
    });
    res.status(202).json({ id: job.id, status: job.status });
  } catch (error) {
    respondWithApiError(res, error, 'Unable to start semantic reference search.');
  }
});

app.get('/api/ai/reference-search/:jobId', (req: Request, res: Response) => {
  try {
    const user = getLecturerUser(req);
    const job = semanticReferenceSearchJobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ detail: 'Semantic reference search job not found or expired.' });
    getLecturerOwnedAssignment(req, job.assignment_id);
    if (job.requested_by !== user.id) {
      return res.status(403).json({ detail: 'You did not start this semantic reference search.' });
    }
    res.json({
      id: job.id,
      status: job.status,
      result: job.result,
      error: job.error,
    });
  } catch (error) {
    respondWithApiError(res, error, 'Unable to retrieve semantic reference search.');
  }
});

app.post('/api/ai/analyses/:analysisId/approve', (req: Request, res: Response) => {
  try {
    getLecturerUser(req);
    const analysis = aiAnalyses.find((item) => item.id === req.params.analysisId);
    if (!analysis) return res.status(404).json({ detail: 'AI analysis not found.' });
    const { user, assignment } = getLecturerOwnedAssignment(req, analysis.assignment_id);
    if (!analysis.result || !['completed', 'needs_review'].includes(analysis.status)) {
      return res.status(409).json({ detail: 'Only a completed analysis can be approved.' });
    }
    const submission = submissions.find((item) => item.id === analysis.submission_id);
    if (!submission) return res.status(404).json({ detail: 'Submission not found.' });
    const score = Number(req.body?.score);
    if (!Number.isFinite(score) || score < 0 || score > Number(assignment.max_score)) {
      return res.status(400).json({ detail: `Official score must be between 0 and ${assignment.max_score}.` });
    }
    submission.score = score;
    submission.status = 'GRADED';
    submission.feedback = String(req.body?.feedback || '');
    analysis.status = 'approved';
    analysis.approved_at = new Date().toISOString();
    analysis.approved_by = user.id;
    analysis.official_score = score;
    analysis.official_feedback = submission.feedback;
    analysis.updated_at = analysis.approved_at;
    syncLatestApprovedAnalysisGrade(
      aiAnalyses,
      submission.id,
      score,
      submission.feedback,
      analysis.approved_at,
    );
    syncStudentAssignmentGrade(assignment.class_id, submission.student_id);
    res.json({ submission, analysis });
  } catch (error) {
    respondWithApiError(res, error, 'Unable to approve the AI-assisted grade.');
  }
});

const runSemanticReferenceSearchJob = async (job: SemanticReferenceSearchJob) => {
  try {
    const pdfBytes = await readStoredPdf(job.storage_key);
    job.result = await searchSemanticReference(
      job.storage_key,
      pdfBytes,
      job.excerpt,
      job.ocr_pages,
    );
    job.status = 'completed';
  } catch (error) {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : 'Semantic reference search failed.';
    console.error('Semantic reference search failed:', {
      job_id: job.id,
      assignment_id: job.assignment_id,
      error: job.error,
    });
  } finally {
    job.updated_at = new Date().toISOString();
    const activeCount = activeAIStorageKeys.get(job.storage_key) || 0;
    if (activeCount <= 1) activeAIStorageKeys.delete(job.storage_key);
    else activeAIStorageKeys.set(job.storage_key, activeCount - 1);
    try {
      await removePdfWhenUnreferenced(job.storage_key);
    } catch (cleanupError) {
      console.error('Could not clean up an unreferenced private PDF after semantic search:', cleanupError);
    }
  }
};

const runAIAnalysisJob = async (job: AIAnalysisJob) => {
  const jobStartedAt = Date.now();
  try {
    const pdfReadStartedAt = Date.now();
    const [answerKey, submission] = await Promise.all([
      job.answerKey.storageKey
        ? readStoredPdf(job.answerKey.storageKey)
        : job.submission.kind === 'quiz'
          ? createAIQuizPdfs({
              title: job.assignmentTitle,
              description: job.assignmentDescription,
              maxScore: job.maxScore,
              questions: job.submission.questions,
            }).then((pdfs) => pdfs.answerKeyPdf)
          : createAssignmentReferencePdf({
              title: job.assignmentTitle,
              description: job.assignmentDescription,
              maxScore: job.maxScore,
            }),
      job.submission.kind === 'pdf'
        ? readStoredPdf(job.submission.storageKey)
        : createAIQuizSubmissionPdf({
            title: job.assignmentTitle,
            description: job.assignmentDescription,
            maxScore: job.maxScore,
            questions: job.submission.questions,
            answers: job.submission.answers,
          }),
    ]);
    const pdfReadDurationMs = Date.now() - pdfReadStartedAt;
    const modelStartedAt = Date.now();
    const result = await analyzeSubmissionPdfs({
      answerKey,
      answerKeyName: job.answerKey.fileName,
      submission,
      submissionName: job.submission.fileName,
      assignmentId: job.assignmentId,
      submissionId: job.submissionId,
      assignmentTitle: job.assignmentTitle,
      assignmentDescription: job.assignmentDescription,
      maxScore: job.maxScore,
    });
    const modelDurationMs = Date.now() - modelStartedAt;
    console.info('AI analysis completed:', {
      pdf_read_duration_ms: pdfReadDurationMs,
      gemini_duration_ms: modelDurationMs,
      total_duration_ms: Date.now() - jobStartedAt,
      answer_key_bytes: answerKey.length,
      submission_bytes: submission.length,
    });
    const needsReview = result.needs_review ||
      !result.rubric_clear ||
      result.warnings.length > 0 ||
      result.questions.some((question) => question.confidence === 'low' || question.warnings.length > 0);
    await withLockedDatabaseState(() => {
      const analysis = aiAnalyses.find((item) => item.id === job.analysisId);
      if (!analysis || analysis.status !== 'processing') return;
      analysis.result = result;
      analysis.status = needsReview ? 'needs_review' : 'completed';
      analysis.updated_at = new Date().toISOString();
    });
  } catch (error) {
    const apiError = error instanceof Error ? error : new Error(String(error));
    const errorDetails = error && typeof error === 'object' ? error : {};
    const status = 'status' in errorDetails && typeof errorDetails.status === 'number'
      ? errorDetails.status
      : undefined;
    const code = 'code' in errorDetails && typeof errorDetails.code === 'string'
      ? errorDetails.code
      : undefined;
    const safeProviderMessage = (
      process.env.GEMINI_API_KEY
        ? apiError.message.replace(process.env.GEMINI_API_KEY, '[redacted]')
        : apiError.message
    ).slice(0, 500);
    let message = 'AI analysis failed. Check server configuration and retry.';
    if (apiError.message === 'GEMINI_API_KEY is not configured on the server.') {
      message = apiError.message;
    } else if (/quota|rate.?limit|resource_exhausted/i.test(apiError.message) || status === 429) {
      message = 'Gemini API rate limit or quota exceeded. Check your Google AI Studio quota and retry later.';
    } else if (
      status === 401 ||
      status === 403 ||
      /API key.*(invalid|not valid)|invalid.*API key/i.test(apiError.message)
    ) {
      message = 'Gemini API authentication failed. Check GEMINI_API_KEY.';
    } else if (status === 400) {
      message = `Gemini rejected the request (400). Verify the API key, model access, and PDF request. Details: ${safeProviderMessage}`;
    } else if (status === 404) {
      message = `Gemini model or API endpoint was not found. Check GEMINI_MODEL. Details: ${safeProviderMessage}`;
    } else if (status && status >= 500) {
      message = 'Gemini API is temporarily unavailable. Retry later.';
    } else if (code === 'ETIMEDOUT' || apiError.name.includes('Timeout')) {
      message = 'Gemini API request timed out. Retry the analysis.';
    } else if (apiError.message.startsWith('Gemini returned')) {
      message = apiError.message;
    }

    console.error('AI analysis job failed:', {
      status,
      code,
      message: safeProviderMessage,
      total_duration_ms: Date.now() - jobStartedAt,
    });

    try {
      await withLockedDatabaseState(() => {
        const analysis = aiAnalyses.find((item) => item.id === job.analysisId);
        if (!analysis || analysis.status !== 'processing') return;
        analysis.status = 'failed';
        analysis.error = message;
        analysis.updated_at = new Date().toISOString();
      });
    } catch (persistError) {
      console.error('Could not persist the failed AI analysis status:', persistError);
    }
  } finally {
    for (const storageKey of getAIAnalysisJobStorageKeys(job)) {
      const activeCount = activeAIStorageKeys.get(storageKey) || 0;
      if (activeCount <= 1) activeAIStorageKeys.delete(storageKey);
      else activeAIStorageKeys.set(storageKey, activeCount - 1);
      try {
        await removePdfWhenUnreferenced(storageKey);
      } catch (cleanupError) {
        console.error('Could not clean up an unreferenced private PDF after AI analysis:', cleanupError);
      }
    }
  }
};

const recoverInterruptedAIJobs = async () => {
  await withLockedDatabaseState(() => {
    const now = new Date().toISOString();
    aiAnalyses.forEach((analysis) => {
      if (analysis.status === 'processing') {
        analysis.status = 'failed';
        analysis.error = 'The server restarted during analysis. Retry this request.';
        analysis.updated_at = now;
      }
    });
  });
};

const getNextLessonId = () =>
  lessons.reduce((maxId, lesson) => Math.max(maxId, lesson.id), 0) + 1;

app.get('/api/classes/:id/lessons', (req: Request, res: Response) => {
  try {
    const classId = Number(req.params.id);
    const user = canReadClass(req, classId);
    let list = lessons.filter((lesson) => lesson.class_id === classId);
    if (user.role === 'STUDENT') list = list.filter((lesson) => lesson.status === 'published');
    res.json([...list]
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
      .map((lesson) => ({
        ...lesson,
        document_count: lessonDocuments.filter((document) => document.lesson_id === lesson.id).length,
        assignment_count: assignments.filter((assignment) => assignment.lesson_id === lesson.id).length,
      })));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load lessons.');
  }
});

app.post('/api/classes/:id/lessons', (req: Request, res: Response) => {
  try {
    const classId = Number(req.params.id);
    getLecturerOwnedClass(req, classId);
    const body = req.body || {};
    const title = String(body.title || '').trim();
    if (!title) {
      const error = new Error('Lesson title is required.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const now = new Date().toISOString();
    const lesson: LessonItem = {
      id: getNextLessonId(),
      class_id: classId,
      title,
      description: String(body.description || ''),
      content: String(body.content || ''),
      sort_order: Number.isFinite(Number(body.sort_order))
        ? Number(body.sort_order)
        : lessons.filter((item) => item.class_id === classId).length + 1,
      status: body.status === 'published' ? 'published' : 'draft',
      created_at: now,
      updated_at: now,
    };
    lessons.push(lesson);
    res.status(201).json(lesson);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to create lesson.');
  }
});

app.get('/api/lessons/:id', (req: Request, res: Response) => {
  try {
    const lessonId = Number(req.params.id);
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const user = canReadClass(req, lesson.class_id);
    if (user.role === 'STUDENT' && lesson.status !== 'published') {
      const error = new Error('Lesson is not published.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    res.json(lesson);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load lesson.');
  }
});

app.put('/api/lessons/:id', (req: Request, res: Response) => {
  try {
    const lessonId = Number(req.params.id);
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getLecturerOwnedClass(req, lesson.class_id);
    const body = req.body || {};
    const title = body.title === undefined ? lesson.title : String(body.title).trim();
    if (!title) {
      const error = new Error('Lesson title is required.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    lesson.title = title;
    lesson.description = body.description === undefined ? lesson.description : String(body.description);
    lesson.content = body.content === undefined ? lesson.content : String(body.content);
    lesson.sort_order = body.sort_order === undefined ? lesson.sort_order : Number(body.sort_order);
    lesson.status = body.status === 'draft' || body.status === 'published' ? body.status : lesson.status;
    lesson.updated_at = new Date().toISOString();
    res.json(lesson);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to update lesson.');
  }
});

app.patch('/api/lessons/:id/status', (req: Request, res: Response) => {
  try {
    const lessonId = Number(req.params.id);
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getLecturerOwnedClass(req, lesson.class_id);
    if (req.body?.status !== 'draft' && req.body?.status !== 'published') {
      const error = new Error('Status must be draft or published.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    lesson.status = req.body.status;
    lesson.updated_at = new Date().toISOString();
    res.json(lesson);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to change lesson status.');
  }
});

app.patch('/api/classes/:id/lessons/order', (req: Request, res: Response) => {
  try {
    const classId = Number(req.params.id);
    getLecturerOwnedClass(req, classId);
    const ids = Array.isArray(req.body?.lesson_ids) ? req.body.lesson_ids.map(Number) : [];
    if (ids.length === 0) {
      const error = new Error('lesson_ids is required.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    ids.forEach((lessonId: number, index: number) => {
      const lesson = lessons.find((item) => item.id === lessonId && item.class_id === classId);
      if (lesson) {
        lesson.sort_order = index + 1;
        lesson.updated_at = new Date().toISOString();
      }
    });
    res.json([...lessons].filter((lesson) => lesson.class_id === classId).sort((a, b) => a.sort_order - b.sort_order));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to reorder lessons.');
  }
});

app.delete('/api/lessons/:id', async (req: Request, res: Response) => {
  try {
    const lessonId = Number(req.params.id);
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getLecturerOwnedClass(req, lesson.class_id);
    const removedDocuments = lessonDocuments.filter((item) => item.lesson_id === lessonId);
    lessons = lessons.filter((item) => item.id !== lessonId);
    lessonDocuments = lessonDocuments.filter((item) => item.lesson_id !== lessonId);
    removedDocuments.forEach((document) => removeDocumentVectors(document.id));
    assignments = assignments.map((assignment) =>
      assignment.lesson_id === lessonId ? { ...assignment, lesson_id: undefined } : assignment
    );
    for (const document of removedDocuments) {
      if (document.storage_key) {
        scheduleLessonDocumentRemoval(
          res,
          document.storage_key,
          () => res.statusCode < 400,
          'Could not clean up document deleted with lesson:',
        );
      }
    }
    res.status(204).send();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to delete lesson.');
  }
});

const rawLessonDocumentBody = express.raw({ type: () => true, limit: MAX_LESSON_DOCUMENT_BYTES });

const getActiveDocumentChunkCount = (document: LessonDocumentItem) =>
  ragPipelineMode === 'advanced-v1'
    ? document.advanced_chunks?.length || document.chunks?.length || 0
    : document.chunks?.length || 0;

const findDuplicateLessonDocument = (
  lessonId: number,
  fingerprint: string,
  excludedDocumentId?: number,
) => lessonDocuments.find((document) =>
  document.lesson_id === lessonId &&
  document.id !== excludedDocumentId &&
  document.extracted_text &&
  documentContentFingerprint(document.extracted_text) === fingerprint
);

const scheduleLessonDocumentRemoval = (
  res: Response,
  storageKey: string,
  shouldRemove: () => boolean,
  logMessage: string,
) => {
  res.once('finish', () => {
    if (!shouldRemove()) return;
    void removeLessonDocument(storageKey).catch((error) => {
      console.error(logMessage, error);
    });
  });
};

const getNextLessonDocumentId = () => {
  const firstUnusedId = lessonDocuments.reduce(
    (maxId, document) => Math.max(maxId, document.id + 1),
    1,
  );
  const nextId = Math.max(nextLessonDocumentId, firstUnusedId);
  nextLessonDocumentId = nextId + 1;
  return nextId;
};

const getAccessibleLessonDocument = (req: Request, documentId: number) => {
  const document = lessonDocuments.find((item) => item.id === documentId);
  if (!document) {
    const error = new Error('Lesson document not found.') as Error & { status: number };
    error.status = 404;
    throw error;
  }
  const lesson = lessons.find((item) => item.id === document.lesson_id);
  if (!lesson) {
    const error = new Error('Lesson not found.') as Error & { status: number };
    error.status = 404;
    throw error;
  }
  const user = canReadClass(req, document.class_id);
  if (user.role === 'STUDENT' && lesson.status !== 'published') {
    const error = new Error('Lesson document is not published.') as Error & { status: number };
    error.status = 404;
    throw error;
  }
  return { document, lesson, user };
};

app.get('/api/lessons/:lessonId/documents', (req: Request, res: Response) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const user = canReadClass(req, lesson.class_id);
    if (user.role === 'STUDENT' && lesson.status !== 'published') {
      const error = new Error('Lesson is not published.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    res.json(lessonDocuments
      .filter((document) => document.lesson_id === lessonId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((document) => ({
        id: document.id,
        lesson_id: document.lesson_id,
        class_id: document.class_id,
        subject_id: document.subject_id,
        file_name: document.file_name,
        mime_type: document.mime_type,
        file_type: document.file_type,
        file_size: document.file_size,
        status: document.status,
        uploaded_by: document.uploaded_by,
        created_at: document.created_at,
        updated_at: document.updated_at,
        error: document.error,
        chunk_count: getActiveDocumentChunkCount(document),
        embedding_status: document.embedding_status || 'pending',
        embedding_error: document.embedding_error,
        advanced_chunk_count: document.advanced_chunks?.length || 0,
        advanced_indexed_vector_count: getAdvancedIndexedVectorCount(document),
        advanced_embedding_status: document.advanced_embedding_status || 'pending',
        advanced_embedding_error: document.advanced_embedding_error,
      })));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load lesson documents.');
  }
});

app.post(
  '/api/lessons/:lessonId/documents',
  rawLessonDocumentBody,
  async (req: Request, res: Response) => {
    let stored: Awaited<ReturnType<typeof validateAndStoreLessonDocument>> | undefined;
    try {
      const lessonId = Number(req.params.lessonId);
      const lesson = lessons.find((item) => item.id === lessonId);
      if (!lesson) {
        const error = new Error('Lesson not found.') as Error & { status: number };
        error.status = 404;
        throw error;
      }
      const { user } = getLecturerOwnedClass(req, lesson.class_id);
      if (!Buffer.isBuffer(req.body)) {
        const error = new Error('Upload the document as a binary request body.') as Error & { status: number };
        error.status = 400;
        throw error;
      }
      stored = await validateAndStoreLessonDocument(
        req.body,
        getUploadedFileName(req),
        String(req.headers['content-type'] || ''),
        { includeBaselineChunks: ragPipelineMode !== 'advanced-v1' },
      );
      const newStorageKey = stored.storageKey;
      scheduleLessonDocumentRemoval(
        res,
        newStorageKey,
        () => res.statusCode >= 400,
        'Could not clean up an uncommitted lesson document upload:',
      );
      const duplicate = findDuplicateLessonDocument(
        lessonId,
        documentContentFingerprint(stored.text),
      );
      if (duplicate) {
        const error = new Error(
          `Tài liệu trùng nội dung với "${duplicate.file_name}" (ID ${duplicate.id}). Hãy dùng tài liệu hiện có để tiếp tục xử lý.`,
        ) as Error & { status: number };
        error.status = 409;
        throw error;
      }
      const cls = classes.find((item) => item.id === lesson.class_id);
      const now = new Date().toISOString();
      const document: LessonDocumentItem = {
        id: getNextLessonDocumentId(),
        lesson_id: lessonId,
        class_id: lesson.class_id,
        subject_id: cls?.class_code || cls?.name || String(lesson.class_id),
        file_name: stored.fileName,
        mime_type: stored.mimeType,
        file_type: stored.fileType,
        file_size: req.body.length,
        storage_key: stored.storageKey,
        status: 'ready',
        uploaded_by: user.id,
        created_at: now,
        updated_at: now,
        extracted_text: stored.text,
        chunks: stored.chunks,
      };
      lessonDocuments.push(document);
      await processLessonDocumentIndex(document);
      res.status(201).json({
        id: document.id,
        lesson_id: document.lesson_id,
        class_id: document.class_id,
        subject_id: document.subject_id,
        file_name: document.file_name,
        mime_type: document.mime_type,
        file_type: document.file_type,
        file_size: document.file_size,
        status: document.status,
        uploaded_by: document.uploaded_by,
        created_at: document.created_at,
        updated_at: document.updated_at,
        chunk_count: getActiveDocumentChunkCount(document),
        embedding_status: document.embedding_status,
        embedding_error: document.embedding_error,
        advanced_chunk_count: document.advanced_chunks?.length || 0,
        advanced_indexed_vector_count: getAdvancedIndexedVectorCount(document),
        advanced_embedding_status: document.advanced_embedding_status || 'pending',
        advanced_embedding_error: document.advanced_embedding_error,
      });
    } catch (error) {
      respondWithApiError(res, error, 'Unable to process the lesson document.');
    }
  }
);

app.put(
  '/api/lesson-documents/:documentId',
  rawLessonDocumentBody,
  async (req: Request, res: Response) => {
    let stored: Awaited<ReturnType<typeof validateAndStoreLessonDocument>> | undefined;
    try {
      const documentId = Number(req.params.documentId);
      const { document } = getAccessibleLessonDocument(req, documentId);
      const lesson = lessons.find((item) => item.id === document.lesson_id);
      if (!lesson) throw new Error('Lesson not found.');
      getLecturerOwnedClass(req, lesson.class_id);
      if (!Buffer.isBuffer(req.body)) {
        const error = new Error('Upload the document as a binary request body.') as Error & { status: number };
        error.status = 400;
        throw error;
      }
      stored = await validateAndStoreLessonDocument(
        req.body,
        getUploadedFileName(req),
        String(req.headers['content-type'] || ''),
        { includeBaselineChunks: ragPipelineMode !== 'advanced-v1' },
      );
      const newStorageKey = stored.storageKey;
      scheduleLessonDocumentRemoval(
        res,
        newStorageKey,
        () => res.statusCode >= 400,
        'Could not clean up an uncommitted lesson document replacement:',
      );
      const duplicate = findDuplicateLessonDocument(
        document.lesson_id,
        documentContentFingerprint(stored.text),
        document.id,
      );
      if (duplicate) {
        const error = new Error(
          `Nội dung mới trùng với "${duplicate.file_name}" (ID ${duplicate.id}) trong cùng bài học.`,
        ) as Error & { status: number };
        error.status = 409;
        throw error;
      }
      const previousStorageKey = document.storage_key;
      const now = new Date().toISOString();
      document.file_name = stored.fileName;
      document.mime_type = stored.mimeType;
      document.file_type = stored.fileType;
      document.file_size = req.body.length;
      document.storage_key = stored.storageKey;
      document.status = 'ready';
      document.updated_at = now;
      document.error = undefined;
      document.extracted_text = stored.text;
      document.chunks = stored.chunks;
      document.advanced_chunks = [];
      document.advanced_chunk_fingerprint = undefined;
      removeDocumentVectors(document.id);
      document.embedding_status = 'pending';
      document.embedding_error = undefined;
      document.advanced_embedding_status = 'pending';
      document.advanced_embedding_error = undefined;
      await processLessonDocumentIndex(document);
      if (previousStorageKey) {
        scheduleLessonDocumentRemoval(
          res,
          previousStorageKey,
          () => res.statusCode < 400,
          'Could not clean up the replaced lesson document:',
        );
      }
      res.json({
        id: document.id,
        lesson_id: document.lesson_id,
        class_id: document.class_id,
        subject_id: document.subject_id,
        file_name: document.file_name,
        mime_type: document.mime_type,
        file_type: document.file_type,
        file_size: document.file_size,
        status: document.status,
        uploaded_by: document.uploaded_by,
        created_at: document.created_at,
        updated_at: document.updated_at,
        chunk_count: getActiveDocumentChunkCount(document),
        embedding_status: document.embedding_status,
        embedding_error: document.embedding_error,
        advanced_chunk_count: document.advanced_chunks?.length || 0,
        advanced_indexed_vector_count: getAdvancedIndexedVectorCount(document),
        advanced_embedding_status: document.advanced_embedding_status || 'pending',
        advanced_embedding_error: document.advanced_embedding_error,
      });
    } catch (error) {
      respondWithApiError(res, error, 'Unable to replace the lesson document.');
    }
  }
);

app.get('/api/lesson-documents/:documentId/download', async (req: Request, res: Response) => {
  try {
    const { document } = getAccessibleLessonDocument(req, Number(req.params.documentId));
    if (!document.storage_key) {
      const error = new Error('Document file is unavailable.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const bytes = await readLessonDocument(document.storage_key);
    res.setHeader('Content-Type', document.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(document.file_name)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(bytes);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to download the lesson document.');
  }
});

app.delete('/api/lesson-documents/:documentId', async (req: Request, res: Response) => {
  try {
    const documentId = Number(req.params.documentId);
    const document = lessonDocuments.find((item) => item.id === documentId);
    if (!document) {
      const error = new Error('Lesson document not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const lesson = lessons.find((item) => item.id === document.lesson_id);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getLecturerOwnedClass(req, lesson.class_id);
    const storageKey = document.storage_key;
    lessonDocuments = lessonDocuments.filter((item) => item.id !== documentId);
    removeDocumentVectors(documentId);
    if (storageKey) {
      scheduleLessonDocumentRemoval(
        res,
        storageKey,
        () => res.statusCode < 400,
        'Could not clean up deleted lesson document:',
      );
    }
    res.status(204).send();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to delete the lesson document.');
  }
});

const ensureDocumentEmbeddings = async (document: LessonDocumentItem) => {
  if (!document.extracted_text?.trim()) {
    document.embedding_status = 'failed';
    document.embedding_error = 'Văn bản tài liệu trống.';
    return;
  }
  if (!document.chunks?.length) {
    document.chunks = splitTextIntoChunks(document.extracted_text);
  }
  if (!document.chunks.length) {
    document.embedding_status = 'failed';
    document.embedding_error = 'Không tạo được chunk Baseline từ tài liệu.';
    return;
  }
  const fingerprint = documentFingerprint(document.extracted_text);
  if (isBaselineDocumentIndexReady(document)) {
    document.embedding_status = 'ready';
    document.embedding_error = undefined;
    return;
  }
  document.embedding_status = 'pending';
  document.embedding_error = undefined;
  const embed = createGeminiEmbeddingClient(undefined, undefined, {
    disableRetries: true,
    timeoutMs: 30_000,
  });
  const texts = document.chunks.map((chunk) => `passage: ${chunk.text}`);
  const vectors: number[][] = [];
  const batchSize = 16;
  for (let start = 0; start < texts.length; start += batchSize) {
    const batchVectors = await embed(texts.slice(start, start + batchSize), 'RETRIEVAL_DOCUMENT');
    if (batchVectors.some((vector) => vector.length !== RAG_EMBEDDING_DIMENSION)) {
      throw ragServiceError(
        `Gemini embedding dimension không hợp lệ; cần ${RAG_EMBEDDING_DIMENSION}.`,
        502,
      );
    }
    vectors.push(...batchVectors);
  }
  aiVectors = aiVectors.filter((vector) =>
    vector.document_id !== document.id || vector.pipeline_version === 'advanced-v1'
  );
  const now = new Date().toISOString();
  document.chunks.forEach((chunk, index) => {
    aiVectors.push({
      document_id: document.id,
      lesson_id: document.lesson_id,
      class_id: document.class_id,
      subject_id: document.subject_id,
      file_name: document.file_name,
      chunk_id: chunk.id,
      chunk_index: chunk.index,
      text: chunk.text,
      vector: vectors[index],
      fingerprint,
      updated_at: now,
      pipeline_version: 'baseline-v0',
    });
  });
  document.embedding_status = 'ready';
  document.embedding_error = undefined;
};

const getAdvancedIndexedVectorCount = (document: LessonDocumentItem) => {
  const chunksById = new Map((document.advanced_chunks || []).map((chunk) => [chunk.id, chunk]));
  const fingerprint = document.advanced_chunk_fingerprint;
  return new Set(aiVectors
    .filter((vector) =>
      vector.document_id === document.id &&
      vector.pipeline_version === 'advanced-v1' &&
      vector.fingerprint === fingerprint &&
      chunksById.get(vector.chunk_id)?.text === vector.text &&
      chunksById.get(vector.chunk_id)?.index === vector.chunk_index &&
      Array.isArray(vector.vector) &&
      vector.vector.length === RAG_EMBEDDING_DIMENSION &&
      vector.vector.every(Number.isFinite)
    )
    .map((vector) => vector.chunk_id)).size;
};

const retainCurrentAdvancedVectors = (document: LessonDocumentItem, fingerprint: string) => {
  const chunksById = new Map((document.advanced_chunks || []).map((chunk) => [chunk.id, chunk]));
  aiVectors = aiVectors.filter((vector) =>
    vector.document_id !== document.id ||
    vector.pipeline_version !== 'advanced-v1' ||
    (
      vector.fingerprint === fingerprint &&
      chunksById.get(vector.chunk_id)?.text === vector.text &&
      chunksById.get(vector.chunk_id)?.index === vector.chunk_index &&
      Array.isArray(vector.vector) &&
      vector.vector.length === RAG_EMBEDDING_DIMENSION &&
      vector.vector.every(Number.isFinite)
    )
  );
};

const getBaselineIndexedVectorCount = (document: LessonDocumentItem) => {
  const chunksById = new Map((document.chunks || []).map((chunk) => [chunk.id, chunk]));
  const fingerprint = document.extracted_text
    ? documentFingerprint(document.extracted_text)
    : '';
  return new Set(aiVectors
    .filter((vector) => {
      const chunk = chunksById.get(vector.chunk_id);
      return vector.document_id === document.id &&
        isBaselinePipelineVersion(vector.pipeline_version) &&
        vector.fingerprint === fingerprint &&
        chunk?.text === vector.text &&
        chunk.index === vector.chunk_index &&
        Array.isArray(vector.vector) &&
        vector.vector.length === RAG_EMBEDDING_DIMENSION &&
        vector.vector.every(Number.isFinite);
    })
    .map((vector) => vector.chunk_id)).size;
};

const isBaselineDocumentIndexReady = (document: LessonDocumentItem) => {
  const chunkCount = document.chunks?.length || 0;
  return chunkCount > 0 && getBaselineIndexedVectorCount(document) === chunkCount;
};

const ensureAdvancedDocumentEmbeddings = async (document: LessonDocumentItem) => {
  if (!document.extracted_text?.trim()) {
    document.advanced_embedding_status = 'failed';
    document.advanced_embedding_error = 'Văn bản tài liệu trống.';
    throw ragServiceError('Văn bản tài liệu trống.', 400);
  }
  const fingerprint = documentFingerprint(document.extracted_text);
  if (
    !document.advanced_chunks?.length ||
    document.advanced_chunk_fingerprint !== fingerprint
  ) {
    document.advanced_chunks = splitTextIntoAdvancedChunks(document.extracted_text);
    document.advanced_chunk_fingerprint = fingerprint;
  }
  if (!document.advanced_chunks.length) {
    document.advanced_embedding_status = 'failed';
    document.advanced_embedding_error = 'Chia đoạn Advanced không tạo được nội dung.';
    throw ragServiceError('Chia đoạn Advanced không tạo được nội dung.', 400);
  }

  const indexed = aiVectors.filter((vector) =>
    vector.document_id === document.id && vector.pipeline_version === 'advanced-v1'
  );
  const missingChunks = selectMissingAdvancedChunks(
    document.advanced_chunks,
    indexed,
    fingerprint,
  );
  const missingChunkIds = new Set(missingChunks.map((chunk) => chunk.id));
  const validChunkIds = new Set(document.advanced_chunks.map((chunk) => chunk.id));
  aiVectors = aiVectors.filter((vector) =>
    vector.document_id !== document.id ||
    vector.pipeline_version !== 'advanced-v1' ||
    (
      vector.fingerprint !== fingerprint ||
      (validChunkIds.has(vector.chunk_id) && !missingChunkIds.has(vector.chunk_id))
    )
  );
  if (!missingChunks.length) {
    retainCurrentAdvancedVectors(document, fingerprint);
    document.advanced_embedding_status = 'ready';
    document.advanced_embedding_error = undefined;
    return;
  }

  document.advanced_embedding_status = 'pending';
  document.advanced_embedding_error = undefined;
  const texts = missingChunks.map((chunk) => `passage: ${chunk.text}`);
  const batchSize = 16;
  if (Math.ceil(texts.length / batchSize) > MAX_ADVANCED_INDEX_BATCHES) {
    throw ragServiceError(
      `Lập chỉ mục Advanced bị giới hạn tối đa ${MAX_ADVANCED_INDEX_BATCHES} batch embedding cho mỗi tài liệu.`,
      413,
    );
  }
  const embed = createGeminiEmbeddingClient(undefined, undefined, {
    disableRetries: true,
    timeoutMs: 30_000,
  });
  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = missingChunks.slice(start, start + batchSize);
    const vectors = await embed(texts.slice(start, start + batchSize), 'RETRIEVAL_DOCUMENT');
    if (vectors.some((vector) => vector.length !== RAG_EMBEDDING_DIMENSION)) {
      throw ragServiceError(
        `Gemini embedding dimension mismatch; expected ${RAG_EMBEDDING_DIMENSION}.`,
        502,
      );
    }
    const now = new Date().toISOString();
    const batchVectors = batch.map((chunk, index): AIVectorItem => ({
      document_id: document.id,
      lesson_id: document.lesson_id,
      class_id: document.class_id,
      subject_id: document.subject_id,
      file_name: document.file_name,
      chunk_id: chunk.id,
      chunk_index: chunk.index,
      text: chunk.text,
      vector: vectors[index],
      fingerprint,
      updated_at: now,
      pipeline_version: 'advanced-v1',
      page_numbers: chunk.page_numbers,
    }));
    aiVectors = aiVectors.filter((vector) =>
      vector.document_id !== document.id ||
      vector.pipeline_version !== 'advanced-v1' ||
      !batch.some((chunk) => chunk.id === vector.chunk_id)
    );
    aiVectors.push(...batchVectors);
  }
  retainCurrentAdvancedVectors(document, fingerprint);
  document.advanced_embedding_status = 'ready';
  document.advanced_embedding_error = undefined;
};

const processLessonDocumentIndex = async (document: LessonDocumentItem) => {
  if (ragPipelineMode === 'advanced-v1') {
    document.embedding_status = 'not_required';
    document.embedding_error = undefined;
    try {
      await ensureAdvancedDocumentEmbeddings(document);
    } catch (error) {
      document.advanced_embedding_status =
        isGeminiQuotaError(error) || getAdvancedIndexedVectorCount(document) > 0
          ? 'pending'
          : 'failed';
      document.advanced_embedding_error =
        error instanceof Error ? error.message : 'Không thể tạo Advanced index.';
    }
    return;
  }

  document.advanced_embedding_status = 'not_required';
  document.advanced_embedding_error = undefined;
  try {
    await ensureDocumentEmbeddings(document);
  } catch (error) {
    document.embedding_status = isGeminiQuotaError(error) ? 'pending' : 'failed';
    document.embedding_error = error instanceof Error ? error.message : 'Không thể tạo Baseline embedding.';
  }
};

const removeDocumentVectors = (documentId: number) => {
  aiVectors = aiVectors.filter((vector) => vector.document_id !== documentId);
};

const getChatScopeLessons = (req: Request, scopeType: 'lesson' | 'subject', lessonId: number | undefined, classId: number | undefined) => {
  const user = getCurrentUser(req);
  if (scopeType === 'lesson') {
    if (!lessonId) {
      const error = new Error('lesson_id is required for lesson scope.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    canReadClass(req, lesson.class_id);
    if (user.role === 'STUDENT' && lesson.status !== 'published') {
      const error = new Error('Lesson is not published.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    return { user, lessonIds: [lesson.id], classId: lesson.class_id, subjectId: classes.find((item) => item.id === lesson.class_id)?.class_code || String(lesson.class_id) };
  }
  if (!classId) {
    const error = new Error('class_id is required for subject scope.') as Error & { status: number };
    error.status = 400;
    throw error;
  }
  canReadClass(req, classId);
  let subjectLessons = lessons.filter((item) => item.class_id === classId);
  if (user.role === 'STUDENT') subjectLessons = subjectLessons.filter((item) => item.status === 'published');
  return {
    user,
    lessonIds: subjectLessons.map((item) => item.id),
    classId,
    subjectId: classes.find((item) => item.id === classId)?.class_code || String(classId),
  };
};

app.post('/api/ai/documents/:documentId/embedding', async (req: Request, res: Response) => {
  try {
    const documentId = Number(req.params.documentId);
    const document = lessonDocuments.find((item) => item.id === documentId);
    if (!document) {
      const error = new Error('Lesson document not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getLecturerOwnedClass(req, document.class_id);
    await ensureDocumentEmbeddings(document);
    res.json({
      document_id: document.id,
      embedding_status: document.embedding_status,
      chunk_count: getBaselineIndexedVectorCount(document),
      error: document.embedding_error,
    });
  } catch (error) {
    const documentId = Number(req.params.documentId);
    const document = lessonDocuments.find((item) => item.id === documentId);
    if (document) {
      document.embedding_status = isGeminiQuotaError(error) ? 'pending' : 'failed';
      document.embedding_error = error instanceof Error
        ? error.message
        : 'Không thể tạo Baseline embedding.';
    }
    respondWithApiError(res, error, 'Unable to create document embedding.');
  }
});

app.post('/api/ai/documents/:documentId/advanced-index', async (req: Request, res: Response) => {
  try {
    const documentId = Number(req.params.documentId);
    const document = lessonDocuments.find((item) => item.id === documentId);
    if (!document) {
      const error = new Error('Lesson document not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getLecturerOwnedClass(req, document.class_id);
    await ensureAdvancedDocumentEmbeddings(document);
    res.json({
      document_id: document.id,
      advanced_embedding_status: document.advanced_embedding_status,
      advanced_chunk_count: document.advanced_chunks?.length || 0,
      advanced_vector_count: getAdvancedIndexedVectorCount(document),
      error: document.advanced_embedding_error,
    });
  } catch (error) {
    const documentId = Number(req.params.documentId);
    const document = lessonDocuments.find((item) => item.id === documentId);
    if (document) {
      const errorMessage = error instanceof Error ? error.message : 'Advanced indexing failed.';
      const indexedVectorCount = getAdvancedIndexedVectorCount(document);
      if (isGeminiQuotaError(error) || indexedVectorCount > 0) {
        document.advanced_embedding_status = 'pending';
        document.advanced_embedding_error = errorMessage;
        return res.status(202).json({
          document_id: document.id,
          advanced_embedding_status: document.advanced_embedding_status,
          advanced_chunk_count: document.advanced_chunks?.length || 0,
          advanced_vector_count: indexedVectorCount,
          error: document.advanced_embedding_error,
        });
      }
      document.advanced_embedding_status = 'failed';
      document.advanced_embedding_error = errorMessage;
    }
    respondWithApiError(res, error, 'Unable to create the Advanced RAG index.');
  }
});

app.post('/api/ai/conversations', (req: Request, res: Response) => {
  try {
    const scopeType = req.body?.scope_type === 'subject' ? 'subject' : 'lesson';
    const scope = getChatScopeLessons(
      req,
      scopeType,
      req.body?.lesson_id === undefined ? undefined : Number(req.body.lesson_id),
      req.body?.class_id === undefined ? undefined : Number(req.body.class_id),
    );
    const conversation: AIConversationItem = {
      id: randomUUID(),
      user_id: scope.user.id,
      scope_type: scopeType,
      lesson_id: scopeType === 'lesson' ? scope.lessonIds[0] : undefined,
      class_id: scope.classId,
      subject_id: scope.subjectId,
      title: scopeType === 'lesson' ? 'Hội thoại bài học' : 'Hội thoại toàn môn học',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      messages: [],
    };
    aiConversations.push(conversation);
    res.status(201).json(conversation);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to create AI conversation.');
  }
});

app.get('/api/ai/conversations', (req: Request, res: Response) => {
  try {
    const user = getCurrentUser(req);
    res.json(aiConversations
      .filter((conversation) => conversation.user_id === user.id)
      .sort((left, right) => right.updated_at.localeCompare(left.updated_at)));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load AI conversations.');
  }
});

app.get('/api/ai/conversations/:conversationId', (req: Request, res: Response) => {
  try {
    const user = getCurrentUser(req);
    const conversation = aiConversations.find((item) =>
      item.id === req.params.conversationId && item.user_id === user.id
    );
    if (!conversation) {
      const error = new Error('Conversation not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    res.json(conversation);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load AI conversation.');
  }
});

app.delete('/api/ai/conversations/:conversationId', (req: Request, res: Response) => {
  try {
    const user = getCurrentUser(req);
    const before = aiConversations.length;
    aiConversations = aiConversations.filter((conversation) =>
      !(conversation.id === req.params.conversationId && conversation.user_id === user.id)
    );
    if (aiConversations.length === before) {
      const error = new Error('Conversation not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    res.status(204).send();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to delete AI conversation.');
  }
});

const getOwnedAiQuizLesson = (req: Request, lessonId: number) => {
  const lesson = lessons.find((item) => item.id === lessonId);
  if (!lesson) {
    const error = new Error('Lesson not found.') as Error & { status: number };
    error.status = 404;
    throw error;
  }
  const { user } = getLecturerOwnedClass(req, lesson.class_id);
  return { lesson, user };
};

const getAiQuizLessonContext = (lesson: (typeof lessons)[number], documentIds: number[] = []) => {
  const documents = lessonDocuments.filter((document) =>
    document.lesson_id === lesson.id &&
    document.class_id === lesson.class_id &&
    document.status === 'ready' &&
    (documentIds.length === 0 || documentIds.includes(document.id))
  );
  const documentContext = documents.map((document) =>
    [
      `[Tài liệu] document_id=${document.id}; file_name=${document.file_name}; lesson_id=${lesson.id}`,
      (document.extracted_text?.trim() || '').slice(0, 8000),
    ].join('\n')
  ).join('\n\n').slice(0, 12000);

  if (documentContext.replace(/\s/g, '').length >= 20) return documentContext;

  const lessonContext = [
    `[Bài học] lesson_id=${lesson.id}; tiêu_de=${lesson.title}`,
    lesson.description?.trim() || '',
    lesson.content?.trim() || '',
  ].filter(Boolean).join('\n').slice(0, 12000);
  return lessonContext.replace(/\s/g, '').length >= 20 ? lessonContext : '';
};

const aiQuizDraftPublic = (draft: AIQuizDraftItem) => ({
  id: draft.id,
  lesson_id: draft.lesson_id,
  class_id: draft.class_id,
  status: draft.status,
  title: draft.title,
  description: draft.description,
  difficulty: draft.difficulty,
  question_type: draft.question_type,
  questions: draft.questions,
  created_at: draft.created_at,
  updated_at: draft.updated_at,
});

app.post('/api/ai/quiz/generate', (req: Request, res: Response) => {
  try {
    const lessonId = Number(req.body?.lesson_id);
    const { lesson, user } = getOwnedAiQuizLesson(req, lessonId);
    const documentIds = Array.isArray(req.body?.document_ids)
      ? [...new Set((req.body.document_ids as unknown[]).map(Number).filter((id: number) => Number.isInteger(id) && id > 0))]
      : [];
    const requestedCount = Number(req.body?.count);
    if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 20) {
      const error = new Error('Số câu hỏi phải là số nguyên từ 1 đến 20.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const questionType = ['multiple_choice', 'essay', 'mixed'].includes(req.body?.question_type)
      ? req.body.question_type
      : 'multiple_choice';
    const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(req.body?.difficulty)
      ? req.body.difficulty
      : 'mixed';
    const context = getAiQuizLessonContext(lesson, documentIds);
    if (context.replace(/\s/g, '').length < 20) {
      const error = new Error('Tài liệu chưa có nội dung đủ để sinh câu hỏi.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const now = new Date().toISOString();
    const job: AIQuizGenerationJob = {
      id: randomUUID(),
      user_id: user.id,
      lesson_id: lessonId,
      class_id: lesson.class_id,
      status: 'processing',
      created_at: now,
      updated_at: now,
    };
    aiQuizGenerationJobs.push(job);
    res.once('finish', () => {
      if (res.statusCode >= 400) return;
      setImmediate(() => void runAIQuizGenerationJob({
        job,
        lessonId,
        classId: lesson.class_id,
        userId: user.id,
        documentContext: context,
        requestedCount,
        questionType,
        difficulty,
        title: String(req.body?.title || 'Bài tập AI').trim(),
        description: String(req.body?.description || '').trim(),
      }));
    });
    res.status(202).json({ id: job.id, status: job.status, draft_id: null });
  } catch (error) {
    respondWithApiError(res, error, 'Unable to generate AI quiz.');
  }
});

const runAIQuizGenerationJob = async (args: {
  job: AIQuizGenerationJob;
  lessonId: number;
  classId: number;
  userId: number;
  documentContext: string;
  requestedCount: number;
  questionType: 'multiple_choice' | 'essay' | 'mixed';
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed';
  title: string;
  description: string;
}) => {
  const startedAt = Date.now();
  try {
    const questions = await generateAIQuizQuestions({
      requestedCount: args.requestedCount,
      questionType: args.questionType,
      difficulty: args.difficulty,
      context: args.documentContext,
    });
    if (questions.length === 0) {
      throw new Error('Gemini không sinh được câu hỏi hợp lệ từ tài liệu nguồn.');
    }
    const now = new Date().toISOString();
    await withLockedDatabaseState(() => {
      const job = aiQuizGenerationJobs.find((item) => item.id === args.job.id);
      if (!job || job.status !== 'processing') return;
      const draft: AIQuizDraftItem = {
        id: randomUUID(),
        lesson_id: args.lessonId,
        class_id: args.classId,
        status: 'draft',
        title: args.title,
        description: args.description,
        difficulty: args.difficulty,
        question_type: args.questionType,
        questions,
        created_at: now,
        updated_at: now,
        created_by: args.userId,
      };
      aiQuizDrafts.push(draft);
      job.status = 'completed';
      job.draft_id = draft.id;
      job.updated_at = now;
    });
    console.info('AI quiz generation completed:', {
      job_id: args.job.id,
      lesson_id: args.lessonId,
      question_count: questions.length,
      duration_ms: Date.now() - startedAt,
      context_chars: args.documentContext.length,
    });
  } catch (error) {
    const now = new Date().toISOString();
    const message = error instanceof Error ? error.message : 'Gemini không thể sinh câu hỏi.';
    await withLockedDatabaseState(() => {
      const job = aiQuizGenerationJobs.find((item) => item.id === args.job.id);
      if (!job || job.status !== 'processing') return;
      job.status = 'failed';
      job.error = message;
      job.updated_at = now;
    });
    console.error('AI quiz generation failed:', {
      job_id: args.job.id,
      lesson_id: args.lessonId,
      duration_ms: Date.now() - startedAt,
      error: message,
    });
  }
};

app.get('/api/ai/quiz/generate/:jobId', (req: Request, res: Response) => {
  try {
    const user = getCurrentUser(req);
    const job = aiQuizGenerationJobs.find((item) =>
      item.id === req.params.jobId && item.user_id === user.id
    );
    if (!job) {
      const error = new Error('AI quiz generation job not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    res.json({
      id: job.id,
      status: job.status,
      draft_id: job.draft_id,
      error: job.error,
    });
  } catch (error) {
    respondWithApiError(res, error, 'Unable to retrieve AI quiz generation status.');
  }
});

app.get('/api/ai/quiz/drafts/:draftId', (req: Request, res: Response) => {
  try {
    const draft = aiQuizDrafts.find((item) => item.id === req.params.draftId);
    if (!draft) {
      const error = new Error('AI quiz draft not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getOwnedAiQuizLesson(req, draft.lesson_id);
    res.json(aiQuizDraftPublic(draft));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load AI quiz draft.');
  }
});

app.patch('/api/ai/quiz/drafts/:draftId', (req: Request, res: Response) => {
  try {
    const draft = aiQuizDrafts.find((item) => item.id === req.params.draftId);
    if (!draft) {
      const error = new Error('AI quiz draft not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getOwnedAiQuizLesson(req, draft.lesson_id);
    if (req.body?.title !== undefined) draft.title = String(req.body.title).trim();
    if (req.body?.description !== undefined) draft.description = String(req.body.description).trim();
    if (Array.isArray(req.body?.questions)) {
      draft.questions = normalizeAIQuizQuestions(
        { questions: req.body.questions },
        req.body.questions.length,
      );
    }
    draft.updated_at = new Date().toISOString();
    res.json(aiQuizDraftPublic(draft));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to update AI quiz draft.');
  }
});

app.post('/api/ai/quiz/drafts/:draftId/regenerate', async (req: Request, res: Response) => {
  try {
    const draft = aiQuizDrafts.find((item) => item.id === req.params.draftId);
    if (!draft) {
      const error = new Error('AI quiz draft not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getOwnedAiQuizLesson(req, draft.lesson_id);
    const lesson = lessons.find((item) => item.id === draft.lesson_id);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const context = getAiQuizLessonContext(lesson);
    if (context.replace(/\s/g, '').length < 20) {
      const error = new Error('Bài học chưa có nội dung hoặc tài liệu đủ để sinh câu hỏi.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const questions = await generateAIQuizQuestions({
      requestedCount: draft.questions.length || 1,
      questionType: draft.question_type,
      difficulty: draft.difficulty,
      context,
    });
    if (questions.length === 0) {
      const error = new Error('Không thể tạo lại đề từ tài liệu nguồn.') as Error & { status: number };
      error.status = 502;
      throw error;
    }
    draft.questions = questions;
    draft.updated_at = new Date().toISOString();
    res.json(aiQuizDraftPublic(draft));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to regenerate AI quiz.');
  }
});

app.post('/api/ai/quiz/drafts/:draftId/regenerate-question', async (req: Request, res: Response) => {
  try {
    const draft = aiQuizDrafts.find((item) => item.id === req.params.draftId);
    if (!draft) {
      const error = new Error('AI quiz draft not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getOwnedAiQuizLesson(req, draft.lesson_id);
    const questionId = String(req.body?.question_id || '');
    const index = draft.questions.findIndex((question) => question.id === questionId);
    if (index < 0) {
      const error = new Error('Question not found in draft.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const lesson = lessons.find((item) => item.id === draft.lesson_id);
    if (!lesson) {
      const error = new Error('Lesson not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const context = getAiQuizLessonContext(lesson);
    if (context.replace(/\s/g, '').length < 20) {
      const error = new Error('Bài học chưa có nội dung hoặc tài liệu đủ để sinh câu hỏi.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const questions = await generateAIQuizQuestions({
      requestedCount: 1,
      questionType: draft.questions[index].type,
      difficulty: draft.questions[index].difficulty,
      context,
    });
    if (questions.length === 0) {
      const error = new Error('Không thể tạo lại câu hỏi.') as Error & { status: number };
      error.status = 502;
      throw error;
    }
    draft.questions[index] = { ...questions[0], id: draft.questions[index].id };
    draft.updated_at = new Date().toISOString();
    res.json(aiQuizDraftPublic(draft));
  } catch (error) {
    respondWithApiError(res, error, 'Unable to regenerate AI quiz question.');
  }
});

app.delete('/api/ai/quiz/drafts/:draftId', (req: Request, res: Response) => {
  try {
    const draft = aiQuizDrafts.find((item) => item.id === req.params.draftId);
    if (!draft) {
      const error = new Error('AI quiz draft not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    getOwnedAiQuizLesson(req, draft.lesson_id);
    aiQuizDrafts = aiQuizDrafts.filter((item) => item.id !== draft.id);
    res.status(204).send();
  } catch (error) {
    respondWithApiError(res, error, 'Unable to delete AI quiz draft.');
  }
});

app.post('/api/ai/quiz/drafts/:draftId/save', async (req: Request, res: Response) => {
  let storedAssignmentPdf: Awaited<ReturnType<typeof validateAndStorePdf>> | undefined;
  let storedAnswerKey: Awaited<ReturnType<typeof validateAndStorePdf>> | undefined;
  try {
    const draft = aiQuizDrafts.find((item) => item.id === req.params.draftId);
    if (!draft) {
      const error = new Error('AI quiz draft not found.') as Error & { status: number };
      error.status = 404;
      throw error;
    }
    const { lesson, user } = getOwnedAiQuizLesson(req, draft.lesson_id);
    const draftUpdatedAt = draft.updated_at;
    const body = req.body || {};
    if (body.questions !== undefined && !Array.isArray(body.questions)) {
      const error = new Error('questions must be an array of edited AI quiz questions.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const submittedQuestions = Array.isArray(body.questions) ? body.questions : undefined;
    const questions = submittedQuestions
      ? normalizeAIQuizQuestions({ questions: submittedQuestions }, submittedQuestions.length)
      : structuredClone(draft.questions);
    if (
      questions.length === 0 ||
      (submittedQuestions && questions.length !== submittedQuestions.length)
    ) {
      const error = new Error('Provide valid AI quiz questions with complete prompts and answers before saving.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const maxScore = Number(body.max_score);
    const weight = Number(body.weight);
    if (!Number.isFinite(maxScore) || maxScore <= 0) {
      const error = new Error('max_score must be greater than 0.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    if (!Number.isFinite(weight) || weight < 0) {
      const error = new Error('weight must be 0 or greater.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const title = String(body.title || draft.title).trim();
    const description = String(body.description || draft.description).trim();
    if (!title) {
      const error = new Error('Assignment title is required.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const generatedPdfs = await createAIQuizPdfs({
      title,
      description,
      maxScore,
      questions,
    });
    storedAssignmentPdf = await validateAndStorePdf(
      generatedPdfs.assignmentPdf,
      `ai-assignment-${draft.id}.pdf`,
      'application/pdf',
    );
    storedAnswerKey = await validateAndStorePdf(
      generatedPdfs.answerKeyPdf,
      `ai-answer-key-${draft.id}.pdf`,
      'application/pdf',
    );

    const latestDraft = aiQuizDrafts.find((item) => item.id === draft.id);
    if (!latestDraft || (!submittedQuestions && latestDraft.updated_at !== draftUpdatedAt)) {
      const error = new Error('The AI quiz draft changed or was already saved. Review it and try again.') as Error & { status: number };
      error.status = 409;
      throw error;
    }
    const latestOwnership = getOwnedAiQuizLesson(req, draft.lesson_id);
    const assignment: AssignmentItem = {
      id: getNextAssignmentId(),
      class_id: latestOwnership.lesson.class_id,
      lesson_id: latestOwnership.lesson.id,
      class_code: classes.find((item) => item.id === latestOwnership.lesson.class_id)?.class_code,
      class_name: latestOwnership.lesson.title,
      title,
      description,
      deadline: String(body.deadline || new Date(Date.now() + 7 * 86400000).toISOString()),
      max_score: maxScore,
      weight,
      status: 'published',
      ai_quiz: {
        draft_id: draft.id,
        questions,
      },
    };
    if (latestOwnership.lesson.class_id !== lesson.class_id || latestOwnership.user.id !== user.id) {
      const error = new Error('Assignment ownership changed while saving the AI quiz. Please try again.') as Error & { status: number };
      error.status = 409;
      throw error;
    }
    const createdAt = new Date().toISOString();
    assignments.push(assignment);
    assignmentPdfs.push({
      assignment_id: assignment.id,
      storage_key: storedAssignmentPdf.storageKey,
      file_name: storedAssignmentPdf.fileName,
      page_count: storedAssignmentPdf.pageCount,
      uploaded_by: user.id,
      updated_at: createdAt,
    });
    answerKeys.push({
      assignment_id: assignment.id,
      storage_key: storedAnswerKey.storageKey,
      file_name: storedAnswerKey.fileName,
      page_count: storedAnswerKey.pageCount,
      uploaded_by: user.id,
      updated_at: createdAt,
    });
    aiQuizDrafts = aiQuizDrafts.filter((item) => item.id !== draft.id);
    res.status(201).json({
      assignment,
      assignment_id: assignment.id,
      lesson_id: latestOwnership.lesson.id,
      created_by: latestOwnership.user.id,
    });
  } catch (error) {
    if (storedAssignmentPdf) {
      await removeStoredPdf(storedAssignmentPdf.storageKey).catch((cleanupError) => {
        console.error('Could not clean up rejected generated assignment PDF:', cleanupError);
      });
    }
    if (storedAnswerKey) {
      await removeStoredPdf(storedAnswerKey.storageKey).catch((cleanupError) => {
        console.error('Could not clean up rejected generated answer PDF:', cleanupError);
      });
    }
    respondWithApiError(res, error, 'Unable to save AI quiz assignment.');
  }
});

const chatRequestWindows = new Map<number, number[]>();
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  let trace: ((stage: string, data: object) => void) | undefined;
  try {
    const user = getCurrentUser(req);
    const now = Date.now();
    const windowEntries = (chatRequestWindows.get(user.id) || []).filter((timestamp) => now - timestamp < 60_000);
    if (windowEntries.length >= 20) {
      const error = new Error('Bạn đã gửi quá nhiều câu hỏi trong một phút. Vui lòng thử lại sau.') as Error & { status: number };
      error.status = 429;
      throw error;
    }
    windowEntries.push(now);
    chatRequestWindows.set(user.id, windowEntries);

    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      const error = new Error('Câu hỏi không được để trống.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    if (question.length > 4000) {
      const error = new Error('Câu hỏi không được vượt quá 4000 ký tự.') as Error & { status: number };
      error.status = 400;
      throw error;
    }
    const scopeType = req.body?.scope_type === 'subject' ? 'subject' : 'lesson';
    const scope = getChatScopeLessons(
      req,
      scopeType,
      req.body?.lesson_id === undefined ? undefined : Number(req.body.lesson_id),
      req.body?.class_id === undefined ? undefined : Number(req.body.class_id),
    );
    if (benchmarkRuntime && connectedDatabaseName === 'smart_classroom_benchmark' &&
        ragPipelineMode === 'advanced-v1' && user.role === 'LECTURER' &&
        scopeType === 'lesson' && String(scope.lessonIds[0]) === process.env.RAG_DEBUG_LESSON_ID) {
      const requestId = randomUUID();
      res.setHeader('X-RAG-Request-ID', requestId);
      trace = (stage, data) => console.info(JSON.stringify({ requestId, stage, ...data }));
      trace('input', {
        pipeline: ragPipelineMode, scope: scopeType, classId: scope.classId,
        lessonIds: scope.lessonIds, questionLength: question.length,
        continuedConversation: Boolean(req.body?.conversation_id),
      });
    }

    let conversation: AIConversationItem | undefined;
    if (req.body?.conversation_id) {
      conversation = aiConversations.find((item) =>
        item.id === String(req.body.conversation_id) &&
        item.user_id === user.id &&
        item.scope_type === scopeType &&
        item.class_id === scope.classId &&
        (scopeType === 'subject' || item.lesson_id === scope.lessonIds[0])
      );
      if (!conversation) {
        const error = new Error('Conversation not found or does not match this scope.') as Error & { status: number };
        error.status = 404;
        throw error;
      }
    } else {
      conversation = {
        id: randomUUID(),
        user_id: user.id,
        scope_type: scopeType,
        lesson_id: scopeType === 'lesson' ? scope.lessonIds[0] : undefined,
        class_id: scope.classId,
        subject_id: scope.subjectId,
        title: scopeType === 'lesson' ? 'Hội thoại bài học' : 'Hội thoại toàn môn học',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        messages: [],
      };
      aiConversations.push(conversation);
    }

    const permittedDocuments = lessonDocuments.filter((document) =>
      scope.lessonIds.includes(document.lesson_id) &&
      document.class_id === scope.classId &&
      document.status === 'ready'
    );
    if (ragPipelineMode === 'baseline-v0') {
      for (const document of permittedDocuments) {
        if (!isBaselineDocumentIndexReady(document)) {
          try {
            await ensureDocumentEmbeddings(document);
          } catch (error) {
            document.embedding_status = isGeminiQuotaError(error) ? 'pending' : 'failed';
            document.embedding_error = error instanceof Error
              ? error.message
              : 'Không thể tạo Baseline embedding.';
            throw error;
          }
        }
      }
    }

    const permittedDocumentIds = new Set(permittedDocuments.map((document) => document.id));
    const permittedDocumentsById = new Map(permittedDocuments.map((document) => [document.id, document]));
    const readyAdvancedDocumentIds = new Set(permittedDocuments
      .filter((document) =>
        document.advanced_embedding_status === 'ready' &&
        getAdvancedIndexedVectorCount(document) === (document.advanced_chunks?.length || 0)
      )
      .map((document) => document.id));
    const readyBaselineDocumentIds = new Set(permittedDocuments
      .filter(isBaselineDocumentIndexReady)
      .map((document) => document.id));
    const allScopeVectors = aiVectors.filter((vector) =>
      permittedDocumentIds.has(vector.document_id) &&
      vector.class_id === scope.classId &&
      scope.lessonIds.includes(vector.lesson_id)
    ).filter((vector) => {
      const document = permittedDocumentsById.get(vector.document_id);
      if (!document) return false;
      const advanced = vector.pipeline_version === 'advanced-v1';
      if (!advanced && !isBaselinePipelineVersion(vector.pipeline_version)) return false;
      if (advanced && !readyAdvancedDocumentIds.has(document.id)) return false;
      if (!advanced && !readyBaselineDocumentIds.has(document.id)) return false;
      const chunks = advanced ? document.advanced_chunks : document.chunks;
      const currentChunk = chunks?.find((chunk) =>
        chunk.id === vector.chunk_id &&
        chunk.index === vector.chunk_index &&
        chunk.text === vector.text
      );
      const fingerprint = advanced
        ? document.advanced_chunk_fingerprint
        : document.extracted_text ? documentFingerprint(document.extracted_text) : '';
      return Boolean(
        currentChunk &&
        vector.fingerprint === fingerprint &&
        Array.isArray(vector.vector) &&
        vector.vector.length === RAG_EMBEDDING_DIMENSION &&
        vector.vector.every(Number.isFinite)
      );
    });
    let sources: RagSourceMetadata[] = [];
    let answer: string;
    let verificationStatus: 'PENDING_HUMAN_REVIEW' | 'REJECTED' | 'NOT_APPLICABLE' =
      'NOT_APPLICABLE';
    const toRagSource = (chunk: RagChunk, similarity: number, sourceIndex: number): RagSourceMetadata => ({
      documentId: chunk.document_id,
      documentName: chunk.file_name,
      sourceIndex,
      lessonId: chunk.lesson_id,
      lessonTitle: lessons.find((lesson) => lesson.id === chunk.lesson_id)?.title || '',
      chunkIndex: chunk.chunk_index,
      text: chunk.text,
      similarity,
      pageNumbers: chunk.page_numbers,
    });
    if (ragPipelineMode === 'baseline-v0') {
      const baselineVectors = allScopeVectors.filter((vector) => vector.pipeline_version !== 'advanced-v1');
      const embed = createGeminiEmbeddingClient(undefined, undefined, {
        disableRetries: true,
        timeoutMs: 30_000,
      });
      const [queryVector] = await embed([`query: ${question}`], 'RETRIEVAL_QUERY');
      const matches = rankRagChunks(baselineVectors, queryVector, 6, 0.45);
      sources = matches.map(({ chunk, similarity }, index) =>
        toRagSource(chunk, similarity, index + 1)
      );
      answer = matches.length > 0
        ? await generateRagAnswer(question, buildRagContext(matches))
        : 'Tài liệu hiện tại chưa cung cấp thông tin phù hợp để trả lời câu hỏi này.';
      if (/^(?:Tài liệu hiện tại chưa cung cấp|Không đủ thông tin)/iu.test(answer.trim())) {
        sources = [];
      }
    } else {
      const previousUserQuestion = [...conversation.messages]
        .reverse()
        .find((message) => message.role === 'user')
        ?.content.slice(0, 600);
      const intent = detectRagIntent(question, previousUserQuestion);
      const previousIntent = previousUserQuestion
        ? detectRagIntent(previousUserQuestion)
        : undefined;
      const useCoverageContext =
        ['SUMMARIZATION', 'LISTING', 'SYNTHESIS'].includes(intent) ||
        (intent === 'FOLLOW_UP' && previousIntent === 'SUMMARIZATION');
      const retrievalQuery = intent === 'FOLLOW_UP' && previousUserQuestion
        ? `${previousUserQuestion}\n${question}`.slice(0, 4000)
        : normalizeRagQuery(question);
      const advancedVectors = selectAdvancedRagChunks(
        allScopeVectors,
        permittedDocumentIds,
        scope.classId,
        scope.lessonIds,
        readyAdvancedDocumentIds,
      );
      const indexedDocumentIds = new Set(advancedVectors.map((chunk) => chunk.document_id));
      trace?.('index', {
        documents: permittedDocuments.map((document) => ({
          id: document.id,
          status: document.advanced_embedding_status,
          extractedLength: document.extracted_text?.length,
          replacementCharacters: document.extracted_text?.match(/\uFFFD/gu)?.length ?? 0,
          chunkCount: document.advanced_chunks?.length ?? 0,
          validVectors: getAdvancedIndexedVectorCount(document),
          eligible: indexedDocumentIds.has(document.id),
        })),
      });
      const contextCoverage = {
        allAllowedDocumentsIndexed: permittedDocuments.every((document) =>
          indexedDocumentIds.has(document.id)
        ),
        sampled: false,
      };
      let matches: AdvancedRagMatch[];
      let comparisonCoverage: {
        coveredTargets: number;
        requestedTargets: number;
      } | undefined;
      trace?.('route', { intent, route: useCoverageContext ? 'coverage' : 'hybrid' });
      if (useCoverageContext) {
        const summarySelection = selectSummaryChunks(advancedVectors);
        matches = summarySelection.chunks.map((chunk) => ({
          chunk,
          similarity: 0,
          keywordScore: 0,
          rrfScore: 0,
        }));
        contextCoverage.sampled = !summarySelection.complete;
      } else if (advancedVectors.length > 0) {
        const embed = createGeminiEmbeddingClient(undefined, undefined, {
          disableRetries: true,
          timeoutMs: 30_000,
        });
        const [queryVector] = await embed([`query: ${retrievalQuery}`], 'RETRIEVAL_QUERY');
        trace?.('query_embedding', { status: 'ok' });
        const rankedCandidates = rankAdvancedRagChunks(
          advancedVectors,
          queryVector,
          retrievalQuery,
          intent === 'COMPARISON' ? 24 : intent === 'FOLLOW_UP' ? 8 : 6,
        );
        if (intent === 'COMPARISON') {
          const selection = selectComparisonMatches(rankedCandidates, retrievalQuery, 10);
          matches = selection.matches;
          comparisonCoverage = {
            coveredTargets: selection.coveredTargets,
            requestedTargets: selection.requestedTargets,
          };
        } else {
          matches = rankedCandidates;
        }
        contextCoverage.sampled = matches.length < advancedVectors.length;
      } else {
        matches = [];
      }
      const selectedChunks = new Set(matches.map(({ chunk }) => chunk));
      trace?.('context', {
        contextCoverage,
        eligibleCount: advancedVectors.length,
        selected: matches.map(({ chunk, similarity, keywordScore }) => ({
          documentId: chunk.document_id, chunkIndex: chunk.chunk_index,
          length: chunk.text.length, similarity, keywordScore,
        })),
        omitted: advancedVectors.filter((chunk) => !selectedChunks.has(chunk)).map((chunk) => ({
          documentId: chunk.document_id, chunkIndex: chunk.chunk_index,
        })),
      });
      if (matches.length === 0) {
        trace?.('verification', { reasons: ['no_retrieved_evidence'], generationCalled: false });
        answer = ADVANCED_RAG_ABSTENTION;
      } else {
        const generateText = createGeminiRagTextGenerator(undefined, undefined, {
          disableRetries: true,
          timeoutMs: 30_000,
          systemInstruction: ADVANCED_RAG_SYSTEM_INSTRUCTION,
          onUsage: trace ? (usage) => trace?.('generation_usage', { usage }) : undefined,
        });
        const prompt = buildAdvancedRagPrompt(question, buildAdvancedRagContext(matches), {
            intent,
            previousUserQuestion,
            contextCoverage,
            comparisonCoverage,
        });
        trace?.('generation_start', { promptLength: prompt.length });
        const generatedAnswer = await generateText(prompt);
        const verification = assessAnswerEvidenceConsistency(generatedAnswer, matches);
        trace?.('verification', { ...verification, generationStatus: 'ok', answerLength: generatedAnswer.length });
        if (verification.consistent) {
          answer = generatedAnswer;
          verificationStatus = 'PENDING_HUMAN_REVIEW';
          sources = verification.usedSourceIndices.map((sourceIndex) => {
            const match = matches[sourceIndex];
            return toRagSource(
              match.chunk,
              Math.max(match.similarity, 0),
              sourceIndex + 1,
            );
          });
        } else {
          answer = ADVANCED_RAG_ABSTENTION;
          verificationStatus = 'REJECTED';
          sources = [];
        }
      }
    }
    const timestamp = new Date().toISOString();
    conversation.messages.push(
      { id: randomUUID(), role: 'user', content: question, created_at: timestamp },
      {
        id: randomUUID(),
        role: 'assistant',
        content: answer,
        created_at: timestamp,
        sources,
        verificationStatus,
      },
    );
    conversation.messages = conversation.messages.slice(-40);
    conversation.updated_at = timestamp;

    trace?.('response', {
      status: 201, verificationStatus, abstained: answer === ADVANCED_RAG_ABSTENTION,
      answerLength: answer.length,
      sources: sources.map(({ documentId, chunkIndex }) => ({ documentId, chunkIndex })),
    });
    res.status(201).json({
      conversation_id: conversation.id,
      answer,
      sources,
      pipeline: ragPipelineMode,
      verification_status: verificationStatus,
      scope: {
        type: scopeType,
        lesson_id: scopeType === 'lesson' ? scope.lessonIds[0] : null,
        class_id: scope.classId,
        subject_id: scope.subjectId,
      },
    });
  } catch (error) {
    trace?.('error', { status: (error as { status?: number } | null)?.status ?? 500 });
    respondWithApiError(res, error, 'Unable to process the RAG chat request.');
  }
});

app.get('/api/classes/:id/assignments', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  let user: UserItem;
  try {
    user = getCurrentUser(req);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load assignments.');
    return;
  }
  try {
    canReadClass(req, classId);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to access assignments.');
    return;
  }
  const lessonId = req.query.lesson_id === undefined ? undefined : Number(req.query.lesson_id);
  const list = assignments
    .filter((a) => a.class_id === classId)
    .filter((a) => lessonId === undefined || a.lesson_id === lessonId)
    .map((assignment) => {
      const aiQuiz = assignment.ai_quiz;
      const publicQuestions = user.role === 'LECTURER' || user.role === 'ADMIN'
        ? aiQuiz?.questions
        : aiQuiz?.questions.map((question) => ({
            id: question.id,
            type: question.type,
            prompt: question.prompt,
            difficulty: question.difficulty,
            points: question.points,
            options: question.options,
            sources: undefined,
          }));
      const { ai_quiz: _privateQuiz, ...publicAssignment } = assignment;
      return {
        ...publicAssignment,
        ai_quiz: publicQuestions ? { draft_id: aiQuiz?.draft_id, questions: publicQuestions } : undefined,
        assignment_pdf_available: assignmentPdfs.some((pdf) => pdf.assignment_id === assignment.id),
      };
    });
  res.json(list);
});

const getNextAssignmentId = () => {
  const referencedAssignmentIds = [
    ...assignments.map((item) => item.id),
    ...submissions.map((item) => item.assignment_id),
    ...answerKeys.map((item) => item.assignment_id),
    ...assignmentPdfs.map((item) => item.assignment_id),
    ...aiAnalyses.map((item) => item.assignment_id),
  ];
  return referencedAssignmentIds.reduce(
    (maxId, id) => Number.isSafeInteger(id) && id > maxId ? id : maxId,
    0
  ) + 1;
};

app.post('/api/classes/:id/assignments', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  try {
    getLecturerOwnedClass(req, classId);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to create assignment.');
    return;
  }
  const cls = classes.find((c) => c.id === classId);
  const body = req.body || {};
  const lessonId = body.lesson_id === undefined ? undefined : Number(body.lesson_id);
  if (lessonId !== undefined) {
    const lesson = lessons.find((item) => item.id === lessonId && item.class_id === classId);
    if (!lesson) return res.status(400).json({ detail: 'Lesson does not belong to this class.' });
  }
  const newAsg: AssignmentItem = {
    id: getNextAssignmentId(),
    class_id: classId,
    lesson_id: lessonId,
    class_code: cls?.class_code,
    class_name: cls?.name,
    title: body.title || 'New Assignment',
    description: body.description || '',
    deadline: body.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
    max_score: Number(body.max_score || 10),
    weight: body.weight === undefined ? 20 : Number(body.weight),
    status: 'published',
  };
  assignments.push(newAsg);
  res.status(201).json(newAsg);
});

app.get('/api/assignments/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const asg = assignments.find((a) => a.id === id);
  if (!asg) return res.status(404).json({ detail: 'Assignment not found' });
  try {
    const user = getCurrentUser(req);
    canReadClass(req, asg.class_id);
    const { ai_quiz: privateQuiz, ...publicAssignment } = asg;
    if (user.role === 'LECTURER' || user.role === 'ADMIN') {
      return res.json(asg);
    }
    const publicQuestions = privateQuiz?.questions.map((question) => ({
      id: question.id,
      type: question.type,
      prompt: question.prompt,
      difficulty: question.difficulty,
      points: question.points,
      options: question.options,
    }));
    res.json({
      ...publicAssignment,
      ai_quiz: publicQuestions ? { draft_id: privateQuiz?.draft_id, questions: publicQuestions } : undefined,
    });
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load assignment.');
  }
});

app.put('/api/assignments/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  try {
    getLecturerOwnedAssignment(req, id);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to update assignment.');
    return;
  }
  const idx = assignments.findIndex((a) => a.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Assignment not found' });
  assignments[idx] = { ...assignments[idx], ...req.body, id };
  new Set(submissions.filter((item) => item.assignment_id === id && item.status === 'GRADED').map((item) => item.student_id))
    .forEach((studentId) => syncStudentAssignmentGrade(assignments[idx].class_id, studentId));
  res.json(assignments[idx]);
});

app.patch('/api/assignments/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  try {
    getLecturerOwnedAssignment(req, id);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to update assignment.');
    return;
  }
  const idx = assignments.findIndex((a) => a.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Assignment not found' });
  assignments[idx] = { ...assignments[idx], ...req.body, id };
  new Set(submissions.filter((item) => item.assignment_id === id && item.status === 'GRADED').map((item) => item.student_id))
    .forEach((studentId) => syncStudentAssignmentGrade(assignments[idx].class_id, studentId));
  res.json(assignments[idx]);
});

app.delete('/api/assignments/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  try {
    getLecturerOwnedAssignment(req, id);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to delete assignment.');
    return;
  }
  assignments = assignments.filter((a) => a.id !== id);
  const removedAssignmentPdfs = assignmentPdfs.filter((item) => item.assignment_id === id);
  const removedAnswerKeys = answerKeys.filter((item) => item.assignment_id === id);
  assignmentPdfs = assignmentPdfs.filter((item) => item.assignment_id !== id);
  answerKeys = answerKeys.filter((item) => item.assignment_id !== id);
  res.once('finish', () => {
    [...removedAssignmentPdfs, ...removedAnswerKeys].forEach((item) => {
      void removePdfWhenUnreferenced(item.storage_key).catch((error) => {
        console.error('Could not clean up deleted assignment or answer PDF:', error);
      });
    });
  });
  res.status(204).send();
});

app.post('/api/assignments/:id/submit', (req: Request, res: Response) => {
  const assignmentId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Student access required.' });
  const body = req.body || {};

  const assignment = assignments.find((item) => item.id === assignmentId);
  if (!assignment) return res.status(404).json({ detail: 'Assignment not found' });
  const enrolled = enrollments.some((item) =>
    item.class_id === assignment.class_id &&
    item.student_id === user.id &&
    item.status === 'APPROVED'
  );
  if (!enrolled) return res.status(403).json({ detail: 'You are not enrolled in this assignment class.' });
  const parsedAnswers = Array.isArray(body.answers)
    ? body.answers
      .filter((answer: unknown) =>
        Boolean(answer && typeof answer === 'object')
      )
      .map((answer: { question_id?: unknown; answer?: unknown }) => ({
        question_id: typeof answer.question_id === 'string' ? answer.question_id : '',
        answer: typeof answer.answer === 'number' || typeof answer.answer === 'string' ? answer.answer : '',
      }))
      .filter((answer: { question_id: string }) => Boolean(answer.question_id))
    : undefined;

  let sub = submissions.find((s) => s.assignment_id === assignmentId && s.student_id === user.id);
  if (sub) {
    sub.content = body.content || sub.content;
    sub.answers = parsedAnswers || sub.answers;
    sub.submitted_at = new Date().toISOString();
    sub.status = 'SUBMITTED';
  } else {
    sub = {
      id: getNextSubmissionId(),
      assignment_id: assignmentId,
      student_id: user.id,
      student_code: user.student_code || '',
      student_name: user.full_name,
      content: body.content || '',
      answers: parsedAnswers,
      submitted_at: new Date().toISOString(),
      status: 'SUBMITTED',
    };
    submissions.push(sub);
  }
  res.status(201).json(sub);
});

app.get('/api/assignments/:id/my-submission', (req: Request, res: Response) => {
  const assignmentId = Number(req.params.id);
  const user = getCurrentUser(req);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Student access required.' });
  const sub = submissions.find((s) => s.assignment_id === assignmentId && s.student_id === user.id);
  if (!sub) return res.status(404).json({ detail: 'No submission found' });
  res.json(sub);
});

app.get('/api/assignments/:id/submissions', (req: Request, res: Response) => {
  const assignmentId = Number(req.params.id);
  try {
    getLecturerOwnedAssignment(req, assignmentId);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to load submissions.');
    return;
  }
  const list = submissions.filter((s) => s.assignment_id === assignmentId);
  res.json(list.map(({ pdf_file_id, ...submission }) => ({
    ...submission,
    pdf_available: Boolean(pdf_file_id),
  })));
});

app.patch('/api/submissions/:id/grade', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  let lecturerUser: UserItem;
  try {
    lecturerUser = getLecturerUser(req);
  } catch (error) {
    respondWithApiError(res, error, 'Unable to grade submission.');
    return;
  }
  const sub = submissions.find((s) => s.id === id);
  if (!sub) return res.status(404).json({ detail: 'Submission not found' });
  const assignment = assignments.find((item) => item.id === sub.assignment_id);
  if (!assignment) return res.status(404).json({ detail: 'Assignment not found for submission' });
  const cls = classes.find((item) => item.id === assignment.class_id);
  if (!cls || cls.lecturer_id !== lecturerUser.id) {
    return res.status(403).json({ detail: 'You do not have permission to grade this submission.' });
  }
  let score = Number(req.body.score);
  const hasExplicitScore = req.body.score !== undefined && req.body.score !== null && req.body.score !== '';
  if (!hasExplicitScore && assignment.ai_quiz) {
    const mcQuestions = assignment.ai_quiz.questions.filter((question) => question.type === 'multiple_choice');
    const essayQuestions = assignment.ai_quiz.questions.filter((question) => question.type === 'essay');
    if (mcQuestions.length > 0 && essayQuestions.length === 0) {
      const answersByQuestion = new Map(
        (sub.answers || []).map((answer) => [answer.question_id, answer.answer])
      );
      score = mcQuestions.reduce((total, question) => {
        const submitted = answersByQuestion.get(question.id);
        const selectedIndex = typeof submitted === 'number'
          ? submitted
          : typeof submitted === 'string'
            ? question.options?.findIndex((option) => option === submitted)
            : -1;
        return total + (selectedIndex === question.correct_option ? question.points : 0);
      }, 0);
      if (Number.isFinite(score) && assignment.max_score > 0) {
        const mcMax = mcQuestions.reduce((total, question) => total + question.points, 0);
        if (mcMax > 0) score = Math.min(assignment.max_score, score / mcMax * assignment.max_score);
      }
    }
  }
  const maxScore = Number(assignment.max_score);
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0 || score < 0 || score > maxScore) {
    return res.status(400).json({ detail: `Score must be between 0 and ${maxScore}.` });
  }

  sub.score = score;
  sub.status = 'GRADED';
  sub.feedback = req.body.feedback === undefined ? sub.feedback : String(req.body.feedback);
  syncLatestApprovedAnalysisGrade(
    aiAnalyses,
    sub.id,
    score,
    sub.feedback || '',
    new Date().toISOString(),
  );
  syncStudentAssignmentGrade(assignment.class_id, sub.student_id);
  res.json(sub);
});

// ==================== Grades ====================
app.get('/api/classes/:id/grades', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  syncClassAssignmentGrades(classId);
  gradeRecords
    .filter((grade) => grade.class_id === classId && isAttendanceGrade(grade.component))
    .forEach((grade) => { grade.weight = 0; });
  const list = deduplicateClassGradeComponents(classId);
  res.json(list);
});

app.post('/api/classes/:id/grades', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const body = req.body || {};
  const studentId = Number(body.student_id);
  const student = users.find((u) => u.id === studentId);
  const component = String(body.component || 'Component');
  const matchingGrades = gradeRecords.filter(
    (grade) =>
      grade.class_id === classId &&
      grade.student_id === studentId &&
      normalizeGradeComponentKey(grade.component) === normalizeGradeComponentKey(component)
  );
  const current = matchingGrades.find(
    (grade) => grade.component.trim().toLowerCase() === component.trim().toLowerCase()
  ) || matchingGrades[0];
  if (current) {
    current.component = component;
    current.score = Number(body.score || 0);
    current.weight = isAttendanceGrade(component)
      ? 0
      : body.weight === undefined ? current.weight : Number(body.weight);
    current.updated_at = new Date().toISOString();
    matchingGrades
      .filter((grade) => grade.id !== current.id)
      .forEach((duplicate) => {
        gradeRecords = gradeRecords.filter((grade) => grade.id !== duplicate.id);
      });
    return res.json(current);
  }

  const newGrade: GradeItemRecord = {
    id: gradeRecords.length + 1,
    class_id: classId,
    student_id: studentId,
    student_code: student?.student_code || String(studentId),
    student_name: student?.full_name || 'Student',
    component,
    score: Number(body.score || 0),
    weight: isAttendanceGrade(component)
      ? 0
      : body.weight === undefined ? 10 : Number(body.weight),
    created_at: new Date().toISOString(),
  };
  gradeRecords.push(newGrade);
  res.status(201).json(newGrade);
});

app.get('/api/classes/:id/grades/my', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const user = getCurrentUser(req);
  syncStudentAssignmentGrade(classId, user.id);
  const attStats = syncStudentClassAttendanceGrade(classId, user.id, user.student_code);

  let myGrades = deduplicateGradeComponents(
    gradeRecords.filter((g) => g.class_id === classId && g.student_id === user.id)
  )
    .map((g) => {
      if (isAttendanceGrade(g.component)) {
        return { ...g, score: attStats.attendanceScore, weight: 0 };
      }
      return g;
    });

  const { overallScore: aggregateScore } = calculateWeightedGrade(myGrades);
  const finalScore = attStats.attendanceExceeded ? 0 : aggregateScore;
  res.json({
    aggregate_score: finalScore,
    letter_grade: getLetterGrade(finalScore),
    attendance_stats: attStats,
    attendance_exceeded: attStats.attendanceExceeded,
    grades: myGrades,
  });
});

app.get('/api/classes/:id/results', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  syncClassAssignmentGrades(classId);
  const enrolledStudents = enrollments.filter((e) => e.class_id === classId && e.status === 'APPROVED');

  const results = enrolledStudents.map((enr) => {
    const attStats = syncStudentClassAttendanceGrade(classId, enr.student_id, enr.student_code);
    const studentGrades = deduplicateGradeComponents(
      gradeRecords.filter((g) => g.class_id === classId && g.student_id === enr.student_id)
    )
      .map((g) => {
        if (isAttendanceGrade(g.component)) {
          return { ...g, score: attStats.attendanceScore, weight: 0 };
        }
        return g;
      });

    const { overallScore, totalWeight } = calculateWeightedGrade(studentGrades);
    const finalScore = attStats.attendanceExceeded ? 0 : overallScore;
    return {
      class_id: classId,
      student_id: enr.student_id,
      student_code: enr.student_code,
      student_name: enr.student_name,
      attendance_stats: attStats,
      attendance_exceeded: attStats.attendanceExceeded,
      grades: studentGrades,
      total_weight: totalWeight,
      aggregate_score: finalScore,
      letter_grade: getLetterGrade(finalScore),
      is_complete: totalWeight >= 100,
    };
  });

  res.json(results);
});

app.put('/api/grades/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const grade = gradeRecords.find((g) => g.id === id);
  if (!grade) return res.status(404).json({ detail: 'Grade record not found' });
  if (req.body.score !== undefined) grade.score = Number(req.body.score);
  if (isAttendanceGrade(grade.component)) grade.weight = 0;
  else if (req.body.weight !== undefined) grade.weight = Number(req.body.weight);
  grade.updated_at = new Date().toISOString();
  res.json(grade);
});

app.patch('/api/grades/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const grade = gradeRecords.find((g) => g.id === id);
  if (!grade) return res.status(404).json({ detail: 'Grade record not found' });
  if (req.body.score !== undefined) grade.score = Number(req.body.score);
  if (isAttendanceGrade(grade.component)) grade.weight = 0;
  else if (req.body.weight !== undefined) grade.weight = Number(req.body.weight);
  grade.updated_at = new Date().toISOString();
  res.json(grade);
});

app.delete('/api/grades/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  gradeRecords = gradeRecords.filter((g) => g.id !== id);
  res.status(204).send();
});

// ==================== Quizzes ====================
app.get('/api/classes/:id/quizzes', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const list = quizzes.filter((q) => q.class_id === classId);
  res.json(list);
});

app.post('/api/classes/:id/quizzes', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const body = req.body || {};
  const newQuiz: QuizItem = {
    id: quizzes.length + 1,
    class_id: classId,
    title: body.title || 'New Quiz',
    description: body.description,
    total_points: Number(body.total_points || 10),
    available_from: body.available_from || new Date().toISOString(),
    due_at: body.due_at || new Date(Date.now() + 14 * 86400000).toISOString(),
    is_active: body.is_active !== undefined ? body.is_active : true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  quizzes.push(newQuiz);
  res.status(201).json(newQuiz);
});

app.get('/api/quizzes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const quiz = quizzes.find((q) => q.id === id);
  if (!quiz) return res.status(404).json({ detail: 'Quiz not found' });
  res.json(quiz);
});

app.put('/api/quizzes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = quizzes.findIndex((q) => q.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Quiz not found' });
  quizzes[idx] = { ...quizzes[idx], ...req.body, id, updated_at: new Date().toISOString() };
  res.json(quizzes[idx]);
});

app.patch('/api/quizzes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const idx = quizzes.findIndex((q) => q.id === id);
  if (idx === -1) return res.status(404).json({ detail: 'Quiz not found' });
  quizzes[idx] = { ...quizzes[idx], ...req.body, id, updated_at: new Date().toISOString() };
  res.json(quizzes[idx]);
});

app.delete('/api/quizzes/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  quizzes = quizzes.filter((q) => q.id !== id);
  res.status(204).send();
});

app.post('/api/quizzes/:id/results', (req: Request, res: Response) => {
  const quizId = Number(req.params.id);
  const user = getCurrentUser(req);
  const quiz = quizzes.find((q) => q.id === quizId);
  const body = req.body || {};
  if (!quiz) return res.status(404).json({ detail: 'Quiz not found' });

  const score = Number(body.score);
  if (!Number.isFinite(score)) return res.status(400).json({ detail: 'A valid quiz score is required' });
  const maxScore = Number(quiz.total_points);
  if (maxScore <= 0) return res.status(400).json({ detail: 'Quiz total points must be greater than zero' });
  const percentage = Math.round((score / maxScore) * 100);

  const result: QuizResultItem = {
    id: quizResults.length + 1,
    quiz_id: quizId,
    class_id: quiz.class_id,
    student_id: user.id,
    student_code: user.student_code || '',
    student_name: user.full_name,
    topic: quiz.title,
    score,
    max_score: maxScore,
    percentage,
    attempt_number: 1,
    created_at: new Date().toISOString(),
  };
  quizResults.push(result);
  res.status(201).json(result);
});

app.get('/api/quizzes/:id/results/my', (req: Request, res: Response) => {
  const quizId = Number(req.params.id);
  const user = getCurrentUser(req);
  const result = quizResults.find((r) => r.quiz_id === quizId && r.student_id === user.id);
  if (!result) return res.status(404).json({ detail: 'No quiz result found' });
  res.json(result);
});

app.get('/api/quizzes/:id/results', (req: Request, res: Response) => {
  const quizId = Number(req.params.id);
  const list = quizResults.filter((r) => r.quiz_id === quizId);
  res.json(list);
});

app.get('/api/classes/:id/quizzes/results/my', (req: Request, res: Response) => {
  const classId = Number(req.params.id);
  const user = getCurrentUser(req);
  const list = quizResults.filter((r) => r.class_id === classId && r.student_id === user.id);
  res.json(list);
});

// ==================== Analytics ====================
const calculateClassStudentRisk = (classId: number, student: UserItem) => {
  syncStudentAssignmentGrade(classId, student.id);
  const now = Date.now();
  const attendanceStats = computeStudentClassAttendanceStats(classId, student.id, student.student_code);
  const publishedAssignments = assignments.filter((assignment) =>
    assignment.class_id === classId &&
    String(assignment.status || '').toLowerCase() === 'published'
  );
  const overdueAssignments = publishedAssignments.filter((assignment) =>
    Number.isFinite(Date.parse(assignment.deadline)) &&
    Date.parse(assignment.deadline) < now
  );
  const missingAssignmentCount = overdueAssignments.filter((assignment) => {
    const submission = submissions.find(
      (item) => item.assignment_id === assignment.id && item.student_id === student.id
    );
    return !submission || submission.status === 'MISSING';
  }).length;
  const submittedAssignmentCount = publishedAssignments.filter((assignment) => {
    const submission = submissions.find(
      (item) => item.assignment_id === assignment.id && item.student_id === student.id
    );
    return Boolean(submission && submission.status !== 'MISSING');
  }).length;
  const gradeComponents = gradeRecords.filter((grade) =>
    grade.class_id === classId &&
    grade.student_id === student.id &&
    grade.weight > 0 &&
    !isAttendanceGrade(grade.component)
  );
  const gradeSummary = calculateWeightedGrade(gradeComponents);
  const averageGrade = gradeSummary.totalWeight > 0
    ? Number((gradeSummary.overallScore / 10).toFixed(2))
    : null;

  return calculateStudentRisk({
    student_id: student.id,
    class_id: classId,
    student_code: student.student_code || null,
    student_name: student.full_name,
    attendance_rate: attendanceStats.total > 0 ? attendanceStats.attendanceRate / 100 : null,
    assignment_submission_rate: publishedAssignments.length > 0
      ? submittedAssignmentCount / publishedAssignments.length
      : null,
    average_grade: averageGrade,
    missing_assignment_count: missingAssignmentCount,
    absence_count: attendanceStats.absent,
  });
};

const createStudentLearningPath = (classId: number, student: UserItem) => {
  const risk = calculateClassStudentRisk(classId, student);
  const gradeComponents = gradeRecords.filter((grade) =>
    grade.class_id === classId &&
    grade.student_id === student.id &&
    grade.weight > 0 &&
    !isAttendanceGrade(grade.component)
  );
  const courseGradeSummary = calculateWeightedGrade(gradeComponents);
  const courseAverageOutOfTen = courseGradeSummary.totalWeight > 0
    ? courseGradeSummary.overallScore / 10
    : null;
  const recommendations: Array<Omit<LearningRecommendationRecord, 'id' | 'student_id' | 'class_id' | 'status' | 'created_at'>> = [];
  const addRecommendation = (
    recommendation_type: string,
    title: string,
    description: string,
    priority: 'HIGH' | 'MEDIUM' | 'LOW',
    reason: string,
    target_topic: string | null
  ) => recommendations.push({
    recommendation_type,
    title,
    description,
    priority,
    reason,
    target_topic,
    recommended_order: recommendations.length + 1,
  });

  const studentCurriculum = studentCurricula.find((record) => record.student_id === student.id)?.courses;
  const activeCurriculumCourses = studentCurriculum ?? curriculumCourses;
  const approvedEnrollments = enrollments.filter(
    (enrollment) => enrollment.student_id === student.id && enrollment.status === 'APPROVED'
  );
  const approvedCourseCodes = new Set(
    approvedEnrollments
      .map((enrollment) => classes.find((item) => item.id === enrollment.class_id)?.class_code.toUpperCase())
      .filter((courseCode): courseCode is string => Boolean(courseCode))
  );
  const activeCourseCodes = new Set(
    approvedEnrollments
      .filter((enrollment) => classId === 0 || enrollment.class_id === classId)
      .map((enrollment) => classes.find((item) => item.id === enrollment.class_id)?.class_code.toUpperCase())
      .filter((courseCode): courseCode is string => Boolean(courseCode))
  );
  const currentCurriculumCourses = activeCurriculumCourses.filter(
    (course) => activeCourseCodes.has(course.course_code.toUpperCase())
  );
  const relatedCourseCodes = new Set(
    currentCurriculumCourses.map((course) => course.course_code.toUpperCase())
  );
  const currentRelatedCourseCodes = new Set(
    currentCurriculumCourses.flatMap((course) => course.related_courses.map((code) => code.toUpperCase()))
  );
  const currentCourseGradeByCode = new Map<string, number>();
  const currentCourseGradeAverages = approvedEnrollments
    .filter((enrollment) => classId === 0 || enrollment.class_id === classId)
    .map((enrollment) => {
      const courseCode = classes.find((item) => item.id === enrollment.class_id)?.class_code.toUpperCase();
      const grades = gradeRecords.filter((grade) =>
        grade.class_id === enrollment.class_id &&
        grade.student_id === student.id &&
        grade.weight > 0 &&
        !isAttendanceGrade(grade.component)
      );
      const summary = calculateWeightedGrade(grades);
      if (summary.totalWeight <= 0) return null;
      const score = summary.overallScore / 10;
      if (courseCode) currentCourseGradeByCode.set(courseCode, score);
      return score;
    })
    .filter((score): score is number => score !== null);
  const recommendationAverageOutOfTen = currentCourseGradeAverages.length > 0
    ? currentCourseGradeAverages.reduce((sum, score) => sum + score, 0) / currentCourseGradeAverages.length
    : courseAverageOutOfTen;

  const courseRecommendations = activeCurriculumCourses
    .filter((course) => {
      const candidateCode = course.course_code.toUpperCase();
      const prerequisitesMet = course.prerequisites.every((code) => approvedCourseCodes.has(code.toUpperCase()));
      const isRelated = currentCurriculumCourses.length === 0 ||
        currentRelatedCourseCodes.has(candidateCode) ||
        course.related_courses.some((code) => relatedCourseCodes.has(code.toUpperCase())) ||
        course.prerequisites.some((code) => relatedCourseCodes.has(code.toUpperCase()));
      return !approvedCourseCodes.has(candidateCode) && prerequisitesMet && isRelated;
    })
    .map((course) => {
      const candidateCode = course.course_code.toUpperCase();
      const relatedCourses = currentCurriculumCourses.filter((currentCourse) =>
        course.related_courses.some((code) => code.toUpperCase() === currentCourse.course_code.toUpperCase()) ||
        currentCourse.related_courses.some((code) => code.toUpperCase() === candidateCode)
      );
      const relatedCourseGrades = relatedCourses.flatMap((relatedCourse) => {
        const score = currentCourseGradeByCode.get(relatedCourse.course_code.toUpperCase());
        return score === undefined ? [] : [{ course: relatedCourse, score }];
      });
      const relatedCourseAverage = relatedCourseGrades.length > 0
        ? relatedCourseGrades.reduce((sum, grade) => sum + grade.score, 0) / relatedCourseGrades.length
        : null;

      return {
        course,
        relatedCourseGrades,
        relatedCourseAverage,
        priority: recommendationAverageOutOfTen === null
          ? 'LOW' as const
          : recommendationAverageOutOfTen >= 7
            ? 'HIGH' as const
            : recommendationAverageOutOfTen >= 5
              ? 'MEDIUM' as const
              : 'LOW' as const,
      };
    })
    .sort((left, right) =>
      (right.relatedCourseAverage ?? -1) - (left.relatedCourseAverage ?? -1) ||
      left.course.course_code.localeCompare(right.course.course_code)
    )
    .slice(0, 5);

  courseRecommendations.forEach(({ course, priority, relatedCourseGrades, relatedCourseAverage }) => {
    const relatedCourse = currentCurriculumCourses.find((currentCourse) =>
      currentCourse.related_courses.some((code) => code.toUpperCase() === course.course_code.toUpperCase()) ||
      course.related_courses.some((code) => code.toUpperCase() === currentCourse.course_code.toUpperCase()) ||
      course.prerequisites.some((code) => code.toUpperCase() === currentCourse.course_code.toUpperCase())
    );
    const relation = relatedCourse
      ? `môn ${relatedCourse.course_code} là môn liên quan hoặc tiên quyết`
      : 'môn thuộc lộ trình admin gán và đủ điều kiện tiên quyết';
    addRecommendation(
      'COURSE_PATH',
      `${course.course_code} · ${course.course_name}`,
      `Học kỳ ${course.semester} · ${course.credits} tín chỉ · Nhóm ${course.course_group}.` +
        (course.prerequisites.length > 0 ? ` Môn tiên quyết: ${course.prerequisites.join(', ')}.` : ' Không yêu cầu môn tiên quyết.') +
        (course.related_courses.length > 0 ? ` Môn liên quan: ${course.related_courses.join(', ')}.` : ''),
      priority,
      `Đề xuất dựa trên ${relation}.` +
        (course.prerequisites.length > 0 ? ' Các môn tiên quyết đã có trong danh sách lớp được duyệt.' : '') +
        (recommendationAverageOutOfTen === null
          ? ' Chưa có đủ điểm để cá nhân hóa mức ưu tiên.'
            : ` Điểm trung bình lớp hiện tại là ${recommendationAverageOutOfTen.toFixed(1)}/10; mức ưu tiên được điều chỉnh theo kết quả này.`) +
          (relatedCourseAverage === null
            ? ''
            : ` Điểm trung bình các môn liên quan (${relatedCourseGrades.map(({ course: related }) => related.course_code).join(', ')}) là ${relatedCourseAverage.toFixed(1)}/10; môn có điểm liên quan cao hơn được xếp trước.`),
        course.course_code
    );
  });

  const existing = learningRecommendations.filter(
    (item) => item.student_id === student.id && item.class_id === classId
  );
  const existingByKey = new Map(
    existing.map((item) => [`${item.recommendation_type}|${item.target_topic || ''}`, item])
  );
  let nextId = learningRecommendations.reduce((maximum, item) => Math.max(maximum, item.id), 0) + 1;
  const createdAt = new Date().toISOString();
  const savedRecommendations = recommendations.map((recommendation) => {
    const previous = existingByKey.get(`${recommendation.recommendation_type}|${recommendation.target_topic || ''}`);
    return {
      ...recommendation,
      id: previous?.id ?? nextId++,
      student_id: student.id,
      class_id: classId,
      status: previous?.status ?? 'PENDING',
      created_at: previous?.created_at ?? createdAt,
    } satisfies LearningRecommendationRecord;
  });
  learningRecommendations = [
    ...learningRecommendations.filter((item) => item.student_id !== student.id || item.class_id !== classId),
    ...savedRecommendations,
  ];

  return {
    student_id: student.id,
    class_id: classId,
    student_code: student.student_code || null,
    student_name: student.full_name,
    risk_level: risk?.risk_level ?? 'INSUFFICIENT_DATA',
    risk_score: risk?.risk_score ?? null,
    total_recommendations: savedRecommendations.length,
    recommendations: savedRecommendations,
    generated_at: createdAt,
  };
};

const calculateClassRiskAssessments = (classId: number) =>
  enrollments
    .filter((enrollment) => enrollment.class_id === classId && enrollment.status === 'APPROVED')
    .flatMap((enrollment) => {
      const student = users.find((item) => item.id === enrollment.student_id);
      if (!student || student.role !== 'STUDENT') return [];
      const assessment = calculateClassStudentRisk(classId, student);
      return assessment ? [assessment] : [];
    });

app.get('/api/analytics/my-risk/:classId', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const classId = Number(req.params.classId);
  const cls = classes.find((item) => item.id === classId);
  if (!cls) return res.status(404).json({ detail: 'Class not found.' });
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Student risk analysis is only available to students.' });

  const enrollment = enrollments.find(
    (item) => item.class_id === classId && item.student_id === user.id && item.status === 'APPROVED'
  );
  if (!enrollment) return res.status(403).json({ detail: 'You are not enrolled in this class.' });

  const risk = calculateClassStudentRisk(classId, user);
  if (!risk) return res.status(404).json({ detail: 'No attendance, published assignments, or grades to analyze yet.' });
  res.json(risk);
});

app.get('/api/classes/:classId/analytics/risk', (_req: Request, res: Response) => {
  res.json([]);
});

app.get('/api/classes/:classId/analytics/risk/:studentId', (_req: Request, res: Response) => {
  return res.status(404).json({ detail: 'No risk analysis found for this student.' });
});

app.get('/api/admin/curriculum', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (user.role !== 'ADMIN') return res.status(403).json({ detail: 'Admin access required.' });
  res.json({ course_count: curriculumCourses.length });
});

app.post('/api/admin/curriculum/upload', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (user.role !== 'ADMIN') return res.status(403).json({ detail: 'Admin access required.' });
  if (typeof req.body?.csv !== 'string' || !req.body.csv.trim()) {
    return res.status(400).json({ detail: 'CSV content is required.' });
  }

  let importedCourses: CurriculumCourseRecord[];
  try {
    importedCourses = parseCurriculumCsv(req.body.csv);
  } catch (error) {
    return res.status(400).json({
      detail: error instanceof Error ? error.message : 'CSV không hợp lệ.',
    });
  }

  curriculumCourses = importedCourses;
  res.json({ course_count: importedCourses.length });
});

app.put('/api/admin/users/:studentId/learning-path', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (user.role !== 'ADMIN') return res.status(403).json({ detail: 'Admin access required.' });

  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId <= 0) {
    return res.status(400).json({ detail: 'Invalid student id.' });
  }
  const student = users.find((item) => item.id === studentId && item.role === 'STUDENT');
  if (!student) return res.status(404).json({ detail: 'Student not found.' });
  if (typeof req.body?.csv !== 'string' || !req.body.csv.trim()) {
    return res.status(400).json({ detail: 'CSV content is required.' });
  }

  let importedCourses: CurriculumCourseRecord[];
  try {
    importedCourses = parseCurriculumCsv(req.body.csv);
  } catch (error) {
    return res.status(400).json({
      detail: error instanceof Error ? error.message : 'CSV không hợp lệ.',
    });
  }

  studentCurricula = [
    ...studentCurricula.filter((record) => record.student_id !== studentId),
    { student_id: studentId, courses: importedCourses },
  ];
  learningRecommendations = learningRecommendations.filter(
    (recommendation) =>
      recommendation.student_id !== studentId ||
      recommendation.recommendation_type !== 'COURSE_PATH'
  );
  res.json({ course_count: importedCourses.length });
});

app.get('/api/analytics/my-learning-path/:classId', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const classId = Number(req.params.classId);
  const cls = classes.find((item) => item.id === classId);
  if (!cls) return res.status(404).json({ detail: 'Class not found.' });
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Learning paths are only available to students.' });
  const enrollment = enrollments.find(
    (item) => item.class_id === classId && item.student_id === user.id && item.status === 'APPROVED'
  );
  if (!enrollment) return res.status(403).json({ detail: 'You are not enrolled in this class.' });
  res.json(createStudentLearningPath(classId, user));
});

app.get('/api/analytics/my-learning-path', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Learning paths are only available to students.' });
  res.json(createStudentLearningPath(0, user));
});

app.patch('/api/analytics/my-learning-path/:classId/recommendations/:recommendationId', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const classId = Number(req.params.classId);
  const recommendationId = Number(req.params.recommendationId);
  if (user.role !== 'STUDENT') return res.status(403).json({ detail: 'Only students can update their learning path.' });
  if (classId > 0) {
    const enrollment = enrollments.find(
      (item) => item.class_id === classId && item.student_id === user.id && item.status === 'APPROVED'
    );
    if (!enrollment) return res.status(403).json({ detail: 'You are not enrolled in this class.' });
  } else if (classId !== 0) {
    return res.status(400).json({ detail: 'Invalid learning-path class id.' });
  }
  const status = String(req.body?.status || '').toUpperCase();
  if (!['PENDING', 'IN_PROGRESS', 'COMPLETED'].includes(status)) {
    return res.status(400).json({ detail: 'Status must be PENDING, IN_PROGRESS, or COMPLETED.' });
  }
  const recommendation = learningRecommendations.find(
    (item) =>
      item.id === recommendationId &&
      item.class_id === classId &&
      item.student_id === user.id
  );
  if (!recommendation) return res.status(404).json({ detail: 'Learning recommendation not found.' });
  recommendation.status = status as LearningRecommendationRecord['status'];
  res.json(recommendation);
});

app.get('/api/classes/:classId/analytics/learning-path', (_req: Request, res: Response) => {
  res.json([]);
});

app.get('/api/classes/:classId/analytics/learning-path/:studentId', (_req: Request, res: Response) => {
  return res.status(404).json({ detail: 'No learning path found for this student.' });
});

// ==================== Teaching Quality Analytics ====================
app.get('/api/classes/:classId/analytics/grade-distribution', (req: Request, res: Response) => {
  const classId = Number(req.params.classId);
  if (!Number.isSafeInteger(classId) || classId <= 0) {
    return res.status(400).json({ detail: 'Invalid class id.' });
  }

  const user = getCurrentUser(req);
  const cls = classes.find((item) => item.id === classId);
  if (!cls) return res.status(404).json({ detail: 'Class not found.' });
  if (user.role !== 'LECTURER' || cls.lecturer_id !== user.id) {
    return res.status(403).json({ detail: 'Grade analytics are only available to the class lecturer.' });
  }

  const approvedStudentIds = new Set(
    enrollments
      .filter((enrollment) => enrollment.class_id === classId && enrollment.status === 'APPROVED')
      .flatMap((enrollment) => {
        const student = users.find(
          (item) => item.id === enrollment.student_id && item.role === 'STUDENT'
        );
        return student ? [student.id] : [];
      })
  );
  approvedStudentIds.forEach((studentId) => syncStudentAssignmentGrade(classId, studentId));
  const studentsWithScores: number[] = [];
  let invalidGradeRecordCount = 0;

  approvedStudentIds.forEach((studentId) => {
    const attendanceStats = syncStudentClassAttendanceGrade(classId, studentId);
    const studentGrades = deduplicateGradeComponents(
      gradeRecords.filter((grade) => grade.class_id === classId && grade.student_id === studentId)
    );
    const weightedGrades: Array<{ score: number; weight: number }> = [];

    studentGrades.forEach((grade) => {
      if (isAttendanceGrade(String(grade.component || ''))) return;
      const validComponent = typeof grade.component === 'string' && grade.component.trim().length > 0;
      const validScore = typeof grade.score === 'number' &&
        Number.isFinite(grade.score) &&
        grade.score >= 0 &&
        grade.score <= 100;
      const validWeight = typeof grade.weight === 'number' &&
        Number.isFinite(grade.weight) &&
        grade.weight >= 0 &&
        grade.weight <= 100;
      if (!validComponent || !validScore || !validWeight) {
        invalidGradeRecordCount += 1;
        return;
      }
      if (grade.weight > 0) weightedGrades.push({ score: grade.score, weight: grade.weight });
    });

    const score = calculateGradeDistributionScore(weightedGrades, attendanceStats.attendanceExceeded);
    if (score !== null) studentsWithScores.push(score);
  });

  const studentCount = approvedStudentIds.size;
  const gradedStudentCount = studentsWithScores.length;
  const ungradedStudentCount = studentCount - gradedStudentCount;
  const averageGrade = gradedStudentCount > 0
    ? studentsWithScores.reduce((sum, score) => sum + score, 0) / gradedStudentCount
    : null;
  const squaredDeviations = averageGrade === null
    ? []
    : studentsWithScores.map((score) => (score - averageGrade) ** 2);
  const standardDeviation = gradedStudentCount > 0
    ? Math.sqrt(squaredDeviations.reduce((sum, value) => sum + value, 0) / gradedStudentCount)
    : null;
  const thirdMoment = averageGrade === null
    ? 0
    : studentsWithScores.reduce((sum, score) => sum + (score - averageGrade) ** 3, 0) / gradedStudentCount;
  const skewness = gradedStudentCount >= 3 && standardDeviation !== null && standardDeviation > 0
    ? thirdMoment / (standardDeviation ** 3)
    : null;
  const skewnessLabel = skewness === null
    ? 'Chưa đủ dữ liệu để xác định hình dạng phân bố'
    : skewness < 0
    ? 'Lệch trái'
    : skewness > 0
    ? 'Lệch phải'
    : 'Tương đối cân đối quanh điểm trung bình';
  const histogramCounts = Array.from({ length: 10 }, (_, index) =>
    studentsWithScores.filter((score) =>
      score >= index && (index === 9 ? score <= 10 : score < index + 1)
    ).length
  );
  const normalBinMasses = averageGrade !== null && standardDeviation !== null && standardDeviation > 0
    ? histogramCounts.map((_count, binIndex) => {
        const subdivisions = 12;
        const width = 1 / subdivisions;
        const densityAt = (score: number) =>
          Math.exp(-0.5 * ((score - averageGrade) / standardDeviation) ** 2) /
          (standardDeviation * Math.sqrt(2 * Math.PI));
        let area = densityAt(binIndex) + densityAt(binIndex + 1);
        for (let step = 1; step < subdivisions; step += 1) {
          area += (step % 2 === 0 ? 2 : 4) * densityAt(binIndex + step * width);
        }
        return (area * width) / 3;
      })
    : null;
  const normalMassWithinScoreRange = normalBinMasses?.reduce((sum, mass) => sum + mass, 0) ?? 0;
  const histogram = histogramCounts.map((count, index) => ({
    range: `${index}–${index + 1}`,
    midpoint: index + 0.5,
    count,
    normal_reference: normalBinMasses && normalMassWithinScoreRange > 0
      ? (normalBinMasses[index] / normalMassWithinScoreRange) * gradedStudentCount
      : null,
  }));
  const normalFitDistance = normalMassWithinScoreRange > 0
    ? histogram.reduce((sum, bin, index) =>
        sum + Math.abs(
          (bin.count / gradedStudentCount) -
          ((normalBinMasses?.[index] ?? 0) / normalMassWithinScoreRange)
        ), 0
      ) / 2
    : null;
  const maximumStandardDeviation = averageGrade !== null
    ? Math.sqrt(averageGrade * (10 - averageGrade))
    : null;
  const relativeDispersion = maximumStandardDeviation !== null && maximumStandardDeviation > 0 && standardDeviation !== null
    ? standardDeviation / maximumStandardDeviation
    : null;
  const normalityLabel = gradedStudentCount < 3
    ? 'Chưa đủ dữ liệu để mô tả độ lệch phân bố'
    : skewnessLabel;
  const normalityNote = normalFitDistance === null
    ? 'Chưa thể so sánh với đường chuẩn khi độ lệch chuẩn bằng 0 hoặc chưa có điểm.'
    : `Sai khác tổng thể giữa histogram và đường chuẩn tham chiếu là ${(normalFitDistance * 100).toFixed(1)}%; giá trị càng nhỏ thì histogram càng gần đường chuẩn trên các khoảng điểm đang dùng. Đây là mô tả, không phải đánh giá chất lượng giảng dạy.`;
  const recommendations: Array<{ observation: string; evidence: string; action: string }> = [];

  if (averageGrade === null) {
    recommendations.push({
      observation: 'Chưa có đủ điểm hợp lệ để đưa ra nhận xét hoặc đề xuất.',
      evidence: 'Không có điểm tổng hợp hợp lệ để tính điểm trung bình, hình dạng phân bố hoặc độ lệch chuẩn.',
      action: 'Cập nhật điểm thành phần hợp lệ có trọng số dương để tạo phân tích.',
    });
  } else {
    const meanBand = averageGrade < 5
      ? 'below-pass'
      : averageGrade >= 8
        ? 'high'
        : 'middle';
    recommendations.push(meanBand === 'below-pass'
      ? {
          observation: 'Điểm trung bình lớp thấp hơn mốc D+ hiện có trong thang xếp loại của hệ thống.',
          evidence: `Điểm trung bình ${averageGrade.toFixed(2)}/10; mốc D+ là 5/10.`,
          action: 'Ôn tập kiến thức nền tảng và tăng cường bài tập thực hành cho các nội dung cốt lõi.',
        }
      : meanBand === 'high'
        ? {
            observation: 'Điểm trung bình lớp nằm trong vùng B+ trở lên theo thang xếp loại hiện có.',
            evidence: `Điểm trung bình ${averageGrade.toFixed(2)}/10; mốc B+ là 8/10.`,
            action: 'Cân nhắc bổ sung bài tập vận dụng và nội dung nâng cao.',
          }
        : {
            observation: 'Điểm trung bình nằm trong khoảng D+ đến dưới B+ theo thang xếp loại hiện có.',
            evidence: `Điểm trung bình ${averageGrade.toFixed(2)}/10; các mốc hiện có là D+ 5/10 và B+ 8/10.`,
            action: 'Đối chiếu các nội dung đã đánh giá với mục tiêu học tập và củng cố những phần có điểm thấp.',
          });

    recommendations.push({
      observation: normalityLabel,
      evidence: skewness === null
        ? 'Cần ít nhất 3 điểm hợp lệ và độ lệch chuẩn lớn hơn 0 để tính hệ số lệch; độ khớp histogram với đường chuẩn được báo riêng.'
        : `Hệ số lệch ${skewness.toFixed(3)} (${skewnessLabel}); ` +
          (normalFitDistance === null
            ? 'chưa thể so sánh histogram với đường chuẩn do độ lệch chuẩn bằng 0.'
            : `sai khác histogram–đường chuẩn ${(normalFitDistance * 100).toFixed(1)}% trên 10 khoảng điểm.`),
      action: skewness === null
        ? 'Bổ sung điểm hợp lệ trước khi kết luận xu hướng lệch.'
        : skewness < 0
          ? 'Rà soát nội dung đánh giá ở phía điểm thấp và cân nhắc ôn tập các chủ đề tương ứng.'
          : skewness > 0
            ? 'Rà soát nội dung đánh giá ở phía điểm cao và cân nhắc nội dung vận dụng phù hợp.'
            : 'Tiếp tục theo dõi phân bố điểm ở các lần đánh giá tiếp theo.',
    });

    const dispersionEvidence = standardDeviation === 0
      ? 'Độ lệch chuẩn 0.00/10; mọi sinh viên có cùng điểm tổng hợp.'
      : `Độ lệch chuẩn ${standardDeviation!.toFixed(2)}/10` +
        (relativeDispersion === null
          ? '.'
          : `, bằng ${(relativeDispersion * 100).toFixed(1)}% giới hạn độ lệch chuẩn tối đa khả dĩ tại điểm trung bình này (${maximumStandardDeviation!.toFixed(2)}/10).`);
    recommendations.push({
      observation: standardDeviation === 0
        ? 'Điểm số tập trung hoàn toàn tại một mức; điều này tự nó không cho biết kết quả tốt hay chưa.'
        : `Điểm số phân tán quanh trung bình ${averageGrade.toFixed(2)}/10; độ phân tán được báo bằng giá trị và tỷ lệ giới hạn toán học, không gán nhãn cao/thấp theo ngưỡng tự đặt.`,
      evidence: dispersionEvidence,
      action: standardDeviation === 0
        ? 'Duy trì nhịp học chung và tiếp tục theo dõi các lần đánh giá sau.'
        : `Xem lại các sinh viên có điểm cách trung bình ${averageGrade.toFixed(2)}/10 nhiều hơn độ lệch chuẩn ${standardDeviation!.toFixed(2)} điểm để cân nhắc hỗ trợ hoặc bài tập phân hóa.`,
    });
  }

  res.json({
    class_id: classId,
    class_name: cls.name,
    student_count: studentCount,
    graded_student_count: gradedStudentCount,
    ungraded_student_count: ungradedStudentCount,
    invalid_grade_record_count: invalidGradeRecordCount,
    average_grade: averageGrade,
    standard_deviation: standardDeviation,
    standard_deviation_basis: 'population',
    maximum_standard_deviation: maximumStandardDeviation,
    relative_dispersion: relativeDispersion,
    skewness,
    skewness_label: skewnessLabel,
    normality_label: normalityLabel,
    normality_note: normalityNote,
    normal_fit_distance: normalFitDistance,
    normal_fit_percentage: normalFitDistance === null ? null : (1 - normalFitDistance) * 100,
    histogram,
    recommendations,
    generated_at: new Date().toISOString(),
  });
});

app.get('/api/classes/:classId/analytics/teaching-quality', (req: Request, res: Response) => {
  const classId = Number(req.params.classId);
  const user = getCurrentUser(req);
  const cls = classes.find((c) => c.id === classId);
  if (!cls) return res.status(404).json({ detail: 'Class not found.' });
  if (user.role !== 'LECTURER' || cls.lecturer_id !== user.id) {
    return res.status(403).json({ detail: 'Teaching analytics are only available to the class lecturer.' });
  }
  const classEnrollments = enrollments.filter((e) => e.class_id === classId && e.status === 'APPROVED');
  const riskAssessments = calculateClassRiskAssessments(classId);
  const lowRiskCount = riskAssessments.filter((assessment) => assessment.risk_level === 'LOW').length;
  const mediumRiskCount = riskAssessments.filter((assessment) => assessment.risk_level === 'MEDIUM').length;
  const highRiskCount = riskAssessments.filter((assessment) => assessment.risk_level === 'HIGH').length;
  const classAssignments = assignments.filter((a) => a.class_id === classId);
  const classSessions = attendanceSessions.filter((s) => s.class_id === classId);
  const classSessionIds = new Set(classSessions.map((session) => session.id));
  const classAttendanceRecords = attendanceRecords.filter((record) => classSessionIds.has(record.session_id));
  const classAssignmentIds = new Set(classAssignments.map((assignment) => assignment.id));
  const classSubmissions = submissions.filter((submission) => classAssignmentIds.has(submission.assignment_id));
  const classGradeRecords = gradeRecords.filter((record) => record.class_id === classId);
  const classQuizzes = quizzes.filter((quiz) => quiz.class_id === classId);
  const classQuizIds = new Set(classQuizzes.map((quiz) => quiz.id));
  const classQuizResults = quizResults.filter((result) => result.quiz_id && classQuizIds.has(result.quiz_id));
  const submissionDenominator = classAssignments.length * classEnrollments.length;
  const attendanceRate = classAttendanceRecords.length > 0
    ? (classAttendanceRecords.filter((record) => record.status === 'present' || record.status === 'late' || record.status === 'excused').length / classAttendanceRecords.length) * 100
    : 0;
  const assignmentCompletionRate = submissionDenominator > 0 ? (classSubmissions.length / submissionDenominator) * 100 : 0;
  const gradeScores = classGradeRecords.map((record) => record.score / 10);
  const averageGrade = gradeScores.length > 0 ? gradeScores.reduce((sum, score) => sum + score, 0) / gradeScores.length : 0;
  const quizAverage = classQuizResults.length > 0
    ? classQuizResults.reduce((sum, result) => sum + result.percentage, 0) / classQuizResults.length
    : 0;

  res.json({
    class_id: classId,
    class_name: cls?.name || '',
    overview: {
      total_students: classEnrollments.length,
      active_students: classEnrollments.length,
      total_assignments: classAssignments.length,
      total_quizzes: classQuizzes.length,
      total_attendance_sessions: classSessions.length,
      average_grade: averageGrade,
      attendance_rate: attendanceRate,
      assignment_completion_rate: assignmentCompletionRate,
      quiz_average: quizAverage,
    },
    assignments: {
      total_submissions: classSubmissions.length,
      assignment_completion_rate: assignmentCompletionRate,
      overdue_missing_count: classSubmissions.filter((submission) => submission.status === 'MISSING' || submission.status === 'LATE').length,
      per_assignment: classAssignments.map((a) => ({
        assignment_id: a.id,
        title: a.title,
        submitted_count: classSubmissions.filter((submission) => submission.assignment_id === a.id).length,
        missing_count: Math.max(0, classEnrollments.length - classSubmissions.filter((submission) => submission.assignment_id === a.id).length),
        completion_rate: classEnrollments.length > 0
          ? (classSubmissions.filter((submission) => submission.assignment_id === a.id).length / classEnrollments.length) * 100
          : 0,
      })),
    },
    grades: {
      average_grade: averageGrade,
      minimum_grade: gradeScores.length > 0 ? Math.min(...gradeScores) : 0,
      maximum_grade: gradeScores.length > 0 ? Math.max(...gradeScores) : 0,
      graded_student_count: new Set(classGradeRecords.map((record) => record.student_id)).size,
      grade_distribution: [],
    },
    attendance: {
      total_sessions: classSessions.length,
      total_records: classAttendanceRecords.length,
      present_count: classAttendanceRecords.filter((record) => record.status === 'present' || record.status === 'late' || record.status === 'excused').length,
      absent_count: classAttendanceRecords.filter((record) => record.status === 'absent').length,
      attendance_rate: attendanceRate,
      absence_rate: classAttendanceRecords.length > 0
        ? (classAttendanceRecords.filter((record) => record.status === 'absent').length / classAttendanceRecords.length) * 100
        : 0,
    },
    quizzes: {
      total_quizzes: classQuizzes.length,
      total_results: classQuizResults.length,
      average_percentage: quizAverage,
      per_quiz: classQuizzes.map((q) => ({
        quiz_id: q.id,
        title: q.title,
        total_attempts: classQuizResults.filter((result) => result.quiz_id === q.id).length,
        average_percentage: classQuizResults.filter((result) => result.quiz_id === q.id).length > 0
          ? classQuizResults.filter((result) => result.quiz_id === q.id).reduce((sum, result) => sum + result.percentage, 0) / classQuizResults.filter((result) => result.quiz_id === q.id).length
          : 0,
      })),
    },
    risks: {
      total_evaluated: riskAssessments.length,
      low_risk_count: lowRiskCount,
      medium_risk_count: mediumRiskCount,
      high_risk_count: highRiskCount,
      low_risk_percentage: riskAssessments.length > 0 ? (lowRiskCount / riskAssessments.length) * 100 : 0,
      medium_risk_percentage: riskAssessments.length > 0 ? (mediumRiskCount / riskAssessments.length) * 100 : 0,
      high_risk_percentage: riskAssessments.length > 0 ? (highRiskCount / riskAssessments.length) * 100 : 0,
      students: riskAssessments.map((assessment) => ({
        student_id: assessment.student_id,
        student_code: assessment.student_code,
        student_name: assessment.student_name,
        risk_score: assessment.risk_score,
        risk_level: assessment.risk_level,
        attendance_rate: assessment.attendance_rate,
        assignment_submission_rate: assessment.assignment_submission_rate,
        average_grade: assessment.average_grade,
        missing_assignment_count: assessment.missing_assignment_count,
        absence_count: assessment.absence_count,
        reasons: assessment.reasons,
      })),
    },
    recommendations: {
      total_recommendations: 0,
      high_priority_count: 0,
      medium_priority_count: 0,
      low_priority_count: 0,
    },
    insights: [],
    generated_at: new Date().toISOString(),
  });
});

app.get('/api/classes/:classId/analytics/teaching-quality/assignments', (req: Request, res: Response) => {
  const classId = Number(req.params.classId);
  const assignmentIds = new Set(assignments.filter((assignment) => assignment.class_id === classId).map((assignment) => assignment.id));
  const classSubmissions = submissions.filter((submission) => assignmentIds.has(submission.assignment_id));
  res.json({ total_submissions: classSubmissions.length, completion_rate: 0 });
});

app.get('/api/classes/:classId/analytics/teaching-quality/grades', (req: Request, res: Response) => {
  const classGrades = gradeRecords.filter((grade) => grade.class_id === Number(req.params.classId));
  res.json({
    average_grade: classGrades.length > 0 ? classGrades.reduce((sum, grade) => sum + grade.score / 10, 0) / classGrades.length : 0,
    graded_student_count: new Set(classGrades.map((grade) => grade.student_id)).size,
  });
});

app.get('/api/classes/:classId/analytics/teaching-quality/attendance', (req: Request, res: Response) => {
  const classId = Number(req.params.classId);
  const classSessionIds = new Set(attendanceSessions.filter((session) => session.class_id === classId).map((session) => session.id));
  const records = attendanceRecords.filter((record) => classSessionIds.has(record.session_id));
  const attended = records.filter((record) => record.status === 'present' || record.status === 'late' || record.status === 'excused').length;
  res.json({ attendance_rate: records.length > 0 ? (attended / records.length) * 100 : 0, total_sessions: classSessionIds.size });
});

app.get('/api/classes/:classId/analytics/teaching-quality/quizzes', (req: Request, res: Response) => {
  const classId = Number(req.params.classId);
  const quizIds = new Set(quizzes.filter((quiz) => quiz.class_id === classId).map((quiz) => quiz.id));
  const results = quizResults.filter((result) => result.quiz_id && quizIds.has(result.quiz_id));
  res.json({
    quiz_average: results.length > 0 ? results.reduce((sum, result) => sum + result.percentage, 0) / results.length : 0,
    total_quizzes: quizIds.size,
  });
});

app.get('/api/classes/:classId/analytics/teaching-quality/risks', (req: Request, res: Response) => {
  const classId = Number(req.params.classId);
  const user = getCurrentUser(req);
  const cls = classes.find((item) => item.id === classId);
  if (!cls) return res.status(404).json({ detail: 'Class not found.' });
  if (user.role !== 'LECTURER' || cls.lecturer_id !== user.id) {
    return res.status(403).json({ detail: 'Teaching analytics are only available to the class lecturer.' });
  }
  const assessments = calculateClassRiskAssessments(classId);
  const low = assessments.filter((item) => item.risk_level === 'LOW').length;
  const medium = assessments.filter((item) => item.risk_level === 'MEDIUM').length;
  const high = assessments.filter((item) => item.risk_level === 'HIGH').length;
  res.json({
    total_evaluated: assessments.length,
    low_risk_count: low,
    medium_risk_count: medium,
    high_risk_count: high,
    low_risk_percentage: assessments.length > 0 ? (low / assessments.length) * 100 : 0,
    medium_risk_percentage: assessments.length > 0 ? (medium / assessments.length) * 100 : 0,
    high_risk_percentage: assessments.length > 0 ? (high / assessments.length) * 100 : 0,
    students: assessments,
  });
});

// ==================== Notifications ====================
app.get('/api/notifications', (_req: Request, res: Response) => {
  res.json(notifications);
});

app.patch('/api/notifications/:id/approve', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const notif = notifications.find((n) => n.id === id);
  if (notif) {
    notif.status = 'approved';
    notif.responded_at = new Date().toISOString();
  }
  res.json(notif || {});
});

app.patch('/api/notifications/:id/reject', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const notif = notifications.find((n) => n.id === id);
  if (notif) {
    notif.status = 'rejected';
    notif.responded_at = new Date().toISOString();
  }
  res.json(notif || {});
});

// Alias for schedules listing
app.get('/api/schedules', (_req: Request, res: Response) => {
  res.json(schedules);
});

// Catch-all for undefined API routes to return valid JSON error instead of HTML
app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({ detail: `API route ${req.method} ${req.path} not found` });
});

app.use((error: Error & { status?: number }, _req: Request, res: Response, _next: (error?: unknown) => void) => {
  if ((error as Error & { type?: string }).type === 'entity.too.large') {
    return res.status(413).json({ detail: `Uploaded PDF exceeds the ${MAX_AI_PDF_BYTES / (1024 * 1024)} MiB limit.` });
  }
  if (error.status === 401) {
    return res.status(401).json({ detail: 'Authentication required' });
  }
  if (error.status === 400) {
    return res.status(400).json({ detail: error.message });
  }
  console.error(error);
  return res.status(500).json({ detail: 'Internal server error' });
});

// ==================== Frontend Vite / Static Integration ====================
if (demoSchema) seedDefaultDataIfNeeded();
await initializeDatabase();
if (!benchmarkRuntime) await recoverInterruptedAIJobs();

if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true, host: HOST, port: PORT },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const webRoot = path.resolve(__dirname, demoSchema ? 'dist/' + demoSchema : 'dist');
  app.use(express.static(webRoot));
  app.get('*', (_req: Request, res: Response) => {
    res.sendFile(path.join(webRoot, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(`Smart Classroom server running at http://${HOST}:${PORT}`);
});
