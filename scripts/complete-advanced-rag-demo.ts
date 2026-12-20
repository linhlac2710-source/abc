import { readFile } from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import { ADVANCED_RAG_ABSTENTION } from '../src/server/advancedRag';

type JsonRecord = Record<string, unknown>;

const requireValue = (value: string | undefined, name: string) => {
  if (!value?.trim()) throw new Error(`Thiếu ${name} trong .env.benchmark.`);
  return value.trim();
};

const assertLocalBenchmarkDatabase = (databaseUrl: string) => {
  const parsed = new URL(databaseUrl);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
    (parsed.port && parsed.port !== '5432') ||
    decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) !== 'smart_classroom_benchmark' ||
    decodeURIComponent(parsed.username) !== 'smart_classroom_benchmark_app'
  ) {
    throw new Error('Từ chối chạy: .env.benchmark không trỏ đến database benchmark local.');
  }
};

const parseResponse = async (response: Response) => {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as JsonRecord;
  } catch {
    return { detail: text };
  }
};

const main = async () => {
  if (!process.argv.includes('--quota-verified') || !process.argv.includes('--budget-approved')) {
    throw new Error(
      'Chưa gửi request nào. Hãy kiểm tra quota Gemini hiện tại, duyệt ngân sách phạm vi này, ' +
      'sau đó truyền --quota-verified --budget-approved để tiếp tục.',
    );
  }

  const env = dotenv.parse(await readFile(path.resolve('.env.benchmark'), 'utf8'));
  if (env.BENCHMARK_EXPECTED_DATABASE !== 'smart_classroom_benchmark') {
    throw new Error('Từ chối chạy: chưa cấu hình rõ danh tính database benchmark.');
  }
  assertLocalBenchmarkDatabase(requireValue(env.BENCHMARK_DATABASE_URL, 'BENCHMARK_DATABASE_URL'));
  requireValue(env.GEMINI_API_KEY, 'GEMINI_API_KEY');
  const lecturerUsername = requireValue(env.BENCHMARK_LECTURER_USERNAME, 'BENCHMARK_LECTURER_USERNAME');
  const lecturerPassword = requireValue(env.BENCHMARK_LECTURER_PASSWORD, 'BENCHMARK_LECTURER_PASSWORD');
  const studentUsername = requireValue(env.BENCHMARK_STUDENT_USERNAME, 'BENCHMARK_STUDENT_USERNAME');
  const studentPassword = requireValue(env.BENCHMARK_STUDENT_PASSWORD, 'BENCHMARK_STUDENT_PASSWORD');
  const apiBase = new URL(env.BENCHMARK_API_BASE_URL || 'http://127.0.0.1:3000');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(apiBase.hostname)) {
    throw new Error('Từ chối gửi thông tin đăng nhập đến API host không phải local.');
  }

  const dataset = JSON.parse(await readFile(
    path.resolve('benchmarks/chatbot/datasets/pilot-20.approved.json'),
    'utf8',
  )) as {
    questions: Array<{
      questionId: string;
      question: string;
      expectedAnswer: string;
      expectedKeyPoints: string[];
      expectedSourceDocuments: string[];
      answerable: boolean;
    }>;
  };
  const mapping = JSON.parse(await readFile(
    path.resolve('benchmarks/chatbot/results/approved-ingest-mapping.json'),
    'utf8',
  )) as {
    documents: Array<{ runtimeDocumentId: number; runtimeLessonId: number; fileName: string }>;
  };
  const expectedDocument8 = mapping.documents.find((item) => item.runtimeDocumentId === 8);
  const mappedDocumentIds = mapping.documents.map((item) => item.runtimeDocumentId).sort((a, b) => a - b);
  if (
    !expectedDocument8 ||
    mapping.documents.length !== 8 ||
    mappedDocumentIds.some((id, index) => id !== index + 1)
  ) {
    throw new Error('Mapping benchmark đã duyệt không chứa đúng tám tài liệu dự kiến.');
  }

  const request = async (
    route: string,
    options: { method?: string; token?: string; body?: JsonRecord } = {},
  ) => {
    const response = await fetch(new URL(route, apiBase), {
      method: options.method || 'GET',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(90_000),
    });
    const payload = await parseResponse(response);
    return { response, payload };
  };

  const { response: healthResponse, payload: health } = await request('/api/health');
  if (
    !healthResponse.ok ||
    health.databaseName !== 'smart_classroom_benchmark' ||
    health.runtimeProfile !== 'benchmark' ||
    health.ragPipeline !== 'advanced-v1'
  ) {
    throw new Error('Kiểm tra health thất bại: cần database benchmark local và pipeline advanced-v1.');
  }

  const login = async (username: string, password: string, role: string) => {
    const { response, payload } = await request('/api/auth/login', {
      method: 'POST',
      body: { username, password, role },
    });
    if (!response.ok || typeof payload.access_token !== 'string') {
      throw new Error(`Đăng nhập benchmark vai trò ${role} thất bại (HTTP ${response.status}).`);
    }
    return payload.access_token;
  };
  const lecturerToken = await login(lecturerUsername, lecturerPassword, 'LECTURER');
  const studentToken = await login(studentUsername, studentPassword, 'STUDENT');

  const documentsByLesson = new Map<number, JsonRecord[]>();
  const documentsById = new Map<number, JsonRecord>();
  for (const lessonId of [...new Set(mapping.documents.map((item) => item.runtimeLessonId))]) {
    const { response, payload } = await request(`/api/lessons/${lessonId}/documents`, {
      token: studentToken,
    });
    if (!response.ok || !Array.isArray(payload)) {
      throw new Error(`Không đọc được tài liệu benchmark của bài ${lessonId} (HTTP ${response.status}).`);
    }
    const documents = payload as JsonRecord[];
    documentsByLesson.set(lessonId, documents);
    for (const document of documents) documentsById.set(Number(document.id), document);
  }

  const mappedDocuments = mapping.documents.map((item) => {
    const document = documentsByLesson.get(item.runtimeLessonId)?.find(
      (candidate) => Number(candidate.id) === item.runtimeDocumentId,
    );
    if (!document || document.file_name !== item.fileName || document.status !== 'ready') {
      throw new Error(`Tài liệu benchmark ${item.runtimeDocumentId} không khớp mapping đã duyệt.`);
    }
    return document;
  });
  if (new Set(mappedDocuments.map((document) => Number(document.class_id))).size !== 1) {
    throw new Error('Tám tài liệu đã duyệt không cùng một lớp benchmark.');
  }
  const earlierDocuments = mappedDocuments.filter((document) => Number(document.id) !== 8);
  const preservedAdvancedVectorCount = earlierDocuments.reduce((sum, document) => {
    if (
      document.advanced_embedding_status !== 'ready' ||
      Number(document.advanced_indexed_vector_count) !== Number(document.advanced_chunk_count)
    ) {
      throw new Error(`Advanced index của tài liệu ${document.id} chưa đủ; dừng trước khi index.`);
    }
    return sum + Number(document.advanced_indexed_vector_count);
  }, 0);
  if (preservedAdvancedVectorCount !== 200) {
    throw new Error(`Cần giữ nguyên 200 Advanced vectors của tài liệu 1–7; hiện có ${preservedAdvancedVectorCount}.`);
  }

  const document8 = documentsByLesson.get(expectedDocument8.runtimeLessonId)?.find(
    (candidate) => Number(candidate.id) === expectedDocument8.runtimeDocumentId,
  );
  if (!document8) throw new Error('Sinh viên benchmark không thấy được tài liệu 8.');
  if (
    document8.advanced_embedding_status !== 'ready' ||
    Number(document8.advanced_indexed_vector_count) !== 45
  ) {
    const { response, payload } = await request(
      `/api/ai/documents/${expectedDocument8.runtimeDocumentId}/advanced-index`,
      { method: 'POST', token: lecturerToken, body: {} },
    );
    if (!response.ok || payload.error || payload.advanced_embedding_status !== 'ready') {
      throw new Error(
        `Document 8 indexing did not finish (HTTP ${response.status}; ` +
        `${String(payload.advanced_indexed_vector_count ?? payload.advanced_vector_count ?? 0)}/45 vectors). ` +
        `${String(payload.error || payload.detail || 'Không có chi tiết lỗi từ API.')}`,
      );
    }
    if (Number(payload.advanced_vector_count) !== 45) {
      throw new Error(`Tài liệu 8 chưa hoàn tất: cần 45 vectors, nhận được ${String(payload.advanced_vector_count)}.`);
    }
  }

  const { response: refreshedResponse, payload: refreshedPayload } = await request(
    `/api/lessons/${expectedDocument8.runtimeLessonId}/documents`,
    { token: studentToken },
  );
  if (!refreshedResponse.ok || !Array.isArray(refreshedPayload)) {
    throw new Error('Không xác minh được tài liệu 8 sau khi index.');
  }
  const refreshedDocument8 = (refreshedPayload as JsonRecord[]).find(
    (candidate) => Number(candidate.id) === expectedDocument8.runtimeDocumentId,
  );
  if (
    refreshedDocument8?.advanced_embedding_status !== 'ready' ||
    Number(refreshedDocument8.advanced_indexed_vector_count) !== 45
  ) {
    throw new Error('Index tài liệu 8 chưa sẵn sàng với đúng 45 Advanced vectors.');
  }

  const pilotQuestion = (questionId: string) => {
    const question = dataset.questions.find((item) => item.questionId === questionId);
    if (!question) throw new Error(`Dataset đã duyệt thiếu ${questionId}.`);
    return question;
  };
  const plannedQuestions = [
    pilotQuestion('PILOT-001'),
    pilotQuestion('PILOT-016'),
    pilotQuestion('PILOT-020'),
    pilotQuestion('PILOT-016'),
  ];
  const classId = Number(mappedDocuments[0].class_id);
  const results: Array<{ questionId: string; answer: string; sources: JsonRecord[] }> = [];
  for (let index = 0; index < plannedQuestions.length; index += 1) {
    const question = plannedQuestions[index];
    const { response, payload } = await request('/api/ai/chat', {
      method: 'POST',
      token: studentToken,
      body: { question: question.question, scope_type: 'subject', class_id: classId },
    });
    if (!response.ok || payload.pipeline !== 'advanced-v1' || !Array.isArray(payload.sources)) {
      throw new Error(
        `${question.questionId} failed (HTTP ${response.status}): ` +
        `${String(payload.detail || 'cần response advanced-v1 có nguồn tham chiếu')}`,
      );
    }
    const sources = payload.sources as JsonRecord[];
    for (const source of sources) {
      const sourceDocument = documentsById.get(Number(source.documentId));
      const sourceChunkIndex = Number(source.chunkIndex);
      if (
        !sourceDocument ||
        Number(sourceDocument.lesson_id) !== Number(source.lessonId) ||
        !Number.isInteger(sourceChunkIndex) ||
        sourceChunkIndex < 0 ||
        sourceChunkIndex >= Number(sourceDocument.advanced_chunk_count) ||
        source.documentName !== sourceDocument.file_name ||
        typeof source.text !== 'string' ||
        !source.text.trim() ||
        (source.pageNumbers !== undefined && (
          !Array.isArray(source.pageNumbers) ||
          source.pageNumbers.some((page) => !Number.isInteger(page) || Number(page) < 1)
        ))
      ) {
        throw new Error(`${question.questionId} trả về nguồn ngoài metadata tài liệu/chunk sinh viên được phép xem.`);
      }
    }
    const answer = String(payload.answer || '');
    if (!answer) throw new Error(`${question.questionId} trả về câu trả lời rỗng.`);
    if (!question.answerable && !answer.includes(ADVANCED_RAG_ABSTENTION)) {
      throw new Error(`${question.questionId} không từ chối theo thông báo thiếu bằng chứng đã cấu hình.`);
    }
    results.push({ questionId: question.questionId, answer, sources });
    console.log(`\n${question.questionId}${index === 3 ? ' (repeat)' : ''}`);
    console.log(`Câu hỏi: ${question.question}`);
    console.log(`Đáp án chuẩn: ${question.expectedAnswer}`);
    console.log(`Ý chính cần xem lại: ${question.expectedKeyPoints.join(' | ')}`);
    console.log(`Đáp án thực tế: ${answer}`);
    console.log(`Nguồn thực tế: ${sources.map((source) => {
      const pages = Array.isArray(source.pageNumbers) ? source.pageNumbers.join(', ') : 'không có';
      return `${String(source.documentName)}#${String(source.chunkIndex)} [trang ${pages}]`;
    }).join('; ') || 'không có'}`);
    console.log(`Tài liệu nguồn chuẩn: ${question.expectedSourceDocuments.join('; ') || 'không yêu cầu'}`);
    const expectedSourcesFound = question.expectedSourceDocuments.every((expectedName) =>
      sources.some((source) => source.documentName === expectedName)
    );
    console.log(`Có đủ tên tài liệu nguồn chuẩn trong truy xuất: ${expectedSourcesFound ? 'CÓ' : 'CHƯA ĐỦ'}`);
  }

  const forbiddenClassId = classId + 10_000_000;
  const { response: permissionResponse } = await request('/api/ai/chat', {
    method: 'POST',
    token: studentToken,
    body: { question: 'Kiểm tra quyền truy cập.', scope_type: 'subject', class_id: forbiddenClassId },
  });
  if (permissionResponse.ok) {
    throw new Error('Kiểm tra phân quyền thất bại: hệ thống chấp nhận lớp không được phép truy cập.');
  }

  console.log('\nKết quả: API thật, không dùng mock; pipeline advanced-v1; mỗi hội thoại độc lập.');
  console.log('Nguồn đã kiểm tra về document/chunk metadata và quyền nhìn thấy; tính đúng ngữ nghĩa cần người đánh giá.');
  console.log('Tối đa theo luồng này: 3 embedding request cho 45 chunks + 4 query embedding + tối đa 4 generation.');
  console.log(`Tổng câu trả lời thực tế đã nhận: ${results.length}; đối chiếu chất lượng vẫn PENDING_HUMAN_REVIEW.`);
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Demo Advanced RAG thất bại.');
  process.exitCode = 1;
});
