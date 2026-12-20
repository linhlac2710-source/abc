import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

export interface RagChunk {
  document_id: number;
  lesson_id: number;
  class_id: number;
  subject_id: string;
  file_name: string;
  chunk_id: string;
  chunk_index: number;
  text: string;
  vector: number[];
  fingerprint: string;
  updated_at: string;
  pipeline_version?: 'baseline-v0' | 'advanced-v1';
  page_numbers?: number[];
}

export const RAG_EMBEDDING_DIMENSION = 3072;

export interface RagSource {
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

export const ragServiceError = (message: string, status = 503) =>
  Object.assign(new Error(message), { status });

const providerErrorDetails = (error: unknown) => {
  if (!error || typeof error !== 'object') return { status: undefined, code: '', message: String(error) };
  const details = error as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const statusValue = Number(details.status ?? details.statusCode);
  return {
    status: Number.isInteger(statusValue) ? statusValue : undefined,
    code: typeof details.code === 'string' ? details.code : '',
    message: typeof details.message === 'string' ? details.message : String(error),
  };
};

export const isGeminiQuotaError = (error: unknown) => {
  const details = providerErrorDetails(error);
  return details.status === 429 ||
    /resource_exhausted|quota|rate.?limit/i.test(`${details.code} ${details.message}`);
};

export const normalizeGeminiProviderError = (error: unknown, operation: string) => {
  const details = providerErrorDetails(error);
  if (isGeminiQuotaError(error)) {
    return ragServiceError(
      'Gemini đã chạm giới hạn quota hoặc tốc độ. Hệ thống không tự gọi lại; dữ liệu embedding đã lưu được giữ nguyên. Hãy đợi quota được cấp lại rồi tiếp tục các tài liệu còn thiếu.',
      429,
    );
  }
  if (details.status === 401 || details.status === 403) {
    return ragServiceError('Gemini từ chối xác thực. Hãy kiểm tra quyền truy cập API và cấu hình máy chủ.', details.status);
  }
  if (details.status === 400) {
    return ragServiceError('Gemini từ chối yêu cầu. Hãy kiểm tra model và nội dung gửi lên.', 400);
  }
  if (details.status === 404) {
    return ragServiceError('Không tìm thấy model hoặc endpoint Gemini đã cấu hình.', 502);
  }
  if (details.status === 408 || /timeout|timed out|etimedout/i.test(`${details.code} ${details.message}`)) {
    return ragServiceError('Yêu cầu Gemini đã hết thời gian chờ. Hệ thống không tự gửi lại.', 504);
  }
  return ragServiceError(`Gemini hiện không thể ${operation}. Vui lòng thử lại sau.`, 502);
};

export const cosineSimilarity = (left: number[], right: number[]) => {
  if (left.length !== right.length || left.length === 0) return -1;
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftMagnitude += left[index] ** 2;
    rightMagnitude += right[index] ** 2;
  }
  if (leftMagnitude === 0 || rightMagnitude === 0) return -1;
  return dot / Math.sqrt(leftMagnitude * rightMagnitude);
};

export const documentFingerprint = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export const rankRagChunks = (
  chunks: RagChunk[],
  queryVector: number[],
  limit = 6,
  minimumSimilarity = 0.45,
) => chunks
  .map((chunk) => ({ chunk, similarity: cosineSimilarity(queryVector, chunk.vector) }))
  .filter((item) => item.similarity >= minimumSimilarity)
  .sort((left, right) => right.similarity - left.similarity)
  .slice(0, limit);

export const buildRagContext = (matches: { chunk: RagChunk; similarity: number }[]) =>
  matches.map(({ chunk, similarity }, index) =>
    `[Nguồn ${index + 1}]\nTài liệu: ${chunk.file_name}\nNội dung: ${chunk.text}\nĐộ liên quan: ${similarity.toFixed(3)}`
  ).join('\n\n');

type EmbedRequest = (texts: string[], taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT') => Promise<number[][]>;

export interface GeminiTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface GeminiRequestOptions {
  disableRetries?: boolean;
  timeoutMs?: number;
  onUsage?: (usage: GeminiTokenUsage | null) => void;
  systemInstruction?: string;
}

const requestHttpOptions = (options: GeminiRequestOptions) => ({
  ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
  ...(options.disableRetries ? { retryOptions: { attempts: 1 } } : {}),
});

const hasRequestHttpOptions = (options: GeminiRequestOptions) =>
  Boolean(options.timeoutMs || options.disableRetries);

export const createGeminiEmbeddingClient = (
  apiKey = process.env.GEMINI_API_KEY?.trim(),
  model = process.env.GEMINI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-001',
  options: GeminiRequestOptions = {},
): EmbedRequest => {
  const client = apiKey
    ? new GoogleGenAI({
      apiKey,
      ...(hasRequestHttpOptions(options) ? { httpOptions: requestHttpOptions(options) } : {}),
    })
    : null;
  return async (texts, taskType) => {
    if (!client) throw ragServiceError('GEMINI_API_KEY chưa được cấu hình trên máy chủ.', 503);
    if (!Array.isArray(texts) || texts.length === 0) {
      throw ragServiceError('Không có văn bản để tạo embedding.', 400);
    }
    try {
      const response = await client.models.embedContent({
        model,
        contents: texts,
        config: { taskType },
      });
      options.onUsage?.(null);
      const vectors = response.embeddings?.map((embedding) => embedding.values ?? []);
      if (
        !vectors ||
        vectors.length !== texts.length ||
        vectors.some((vector) =>
          vector.length === 0 ||
          vector.some((value) => typeof value !== 'number' || !Number.isFinite(value))
        )
      ) {
        throw ragServiceError('Gemini không trả về embedding hợp lệ.', 502);
      }
      return vectors;
    } catch (error) {
      throw normalizeGeminiProviderError(error, 'tạo embedding');
    }
  };
};

type RagTextGenerator = (prompt: string) => Promise<string>;

export const RAG_SYSTEM_INSTRUCTION =
  'Bạn là trợ lý học tập của Smart Classroom. Bắt buộc trả lời hoàn toàn bằng tiếng Việt, kể cả khi câu hỏi hoặc tài liệu nguồn dùng ngôn ngữ khác. Trình bày bằng văn bản thuần, không dùng Markdown hoặc ký hiệu LaTeX thô như **, *, #, $ hay \\frac. Viết công thức bằng ký hiệu dễ đọc, ví dụ x = -b/a và a ≠ 0. Chỉ sử dụng thông tin trong các nguồn tài liệu được cung cấp. Không tự bịa. Nếu không đủ thông tin, hãy nói rõ rằng tài liệu hiện tại chưa cung cấp thông tin phù hợp. Trả lời tự nhiên, dễ hiểu, có thể dùng ví dụ chỉ khi ví dụ được hỗ trợ bởi nguồn.';

export const createGeminiRagTextGenerator = (
  apiKey = process.env.GEMINI_API_KEY?.trim(),
  model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  options: GeminiRequestOptions = {},
): RagTextGenerator => {
  const client = apiKey
    ? new GoogleGenAI({
      apiKey,
      ...(hasRequestHttpOptions(options) ? { httpOptions: requestHttpOptions(options) } : {}),
    })
    : null;
  return async (prompt) => {
    if (!client) throw ragServiceError('GEMINI_API_KEY chưa được cấu hình trên máy chủ.', 503);
    try {
      const response = await client.interactions.create({
        model,
        input: [{ type: 'text', text: prompt }],
        system_instruction: options.systemInstruction || RAG_SYSTEM_INSTRUCTION,
        store: false,
      });
      options.onUsage?.(response.usage
        ? {
          inputTokens: response.usage.total_input_tokens ?? null,
          outputTokens: response.usage.total_output_tokens ?? null,
        }
        : null);
      if (!response.output_text?.trim()) {
        throw ragServiceError('Gemini trả về câu trả lời rỗng.', 502);
      }
      return response.output_text.trim();
    } catch (error) {
      throw normalizeGeminiProviderError(error, 'tạo câu trả lời');
    }
  };
};

export const buildRagPrompt = (question: string, context: string) => [
  'Câu hỏi của sinh viên:',
  question,
  '',
  'Nguồn tài liệu truy xuất:',
  context || '(Không tìm thấy nguồn phù hợp)',
  '',
  'Yêu cầu:',
  '- Luôn trả lời hoàn toàn bằng tiếng Việt, kể cả khi câu hỏi hoặc tài liệu nguồn dùng ngôn ngữ khác.',
  '- Dùng văn bản thuần, không dùng Markdown hoặc ký hiệu LaTeX thô; viết công thức bằng ký hiệu dễ đọc như x = -b/a.',
  '- Chỉ trả lời dựa trên nguồn.',
  '- Giữ câu trả lời ngắn gọn, rõ ràng và có cấu trúc nếu phù hợp.',
  '- Nếu nguồn không đủ hoặc không liên quan, hãy nói: "Tài liệu hiện tại chưa cung cấp thông tin phù hợp để trả lời câu hỏi này."',
].join('\n');

export const generateRagAnswer = async (
  question: string,
  context: string,
  generateText: RagTextGenerator = createGeminiRagTextGenerator(undefined, undefined, {
    disableRetries: true,
    timeoutMs: 30_000,
  }),
) => generateText(buildRagPrompt(question, context));
