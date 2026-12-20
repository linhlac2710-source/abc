import { GoogleGenAI } from '@google/genai';

export type AIQuizQuestionType = 'multiple_choice' | 'essay';
export type AIQuizDifficulty = 'easy' | 'medium' | 'hard';

export interface AIQuizSource {
  document_id: number;
  document_name: string;
  chunk_ids: string[];
  lesson_id: number;
}

export interface AIQuizQuestion {
  id: string;
  type: AIQuizQuestionType;
  prompt: string;
  difficulty: AIQuizDifficulty;
  points: number;
  options?: string[];
  correct_option?: number;
  explanation?: string;
  reference_answer?: string;
  key_points?: string[];
  grading_guidance?: string;
  sources: AIQuizSource[];
}

export interface AIQuizDraftItem {
  id: string;
  lesson_id: number;
  class_id: number;
  status: 'draft';
  title: string;
  description: string;
  difficulty: AIQuizDifficulty | 'mixed';
  question_type: 'multiple_choice' | 'essay' | 'mixed';
  questions: AIQuizQuestion[];
  created_at: string;
  updated_at: string;
  created_by: number;
}

const serviceError = (message: string, status = 503) =>
  Object.assign(new Error(message), { status });

export const parseAIQuizJson = (text: string): unknown => {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = (fenceMatch?.[1] || trimmed).trim();
  try {
    return JSON.parse(candidate);
  } catch (error) {
    throw serviceError(
      `Gemini trả về JSON câu hỏi không hợp lệ: ${error instanceof Error ? error.message : 'không thể parse JSON'}.`,
      502,
    );
  }
};

export const normalizeAIQuizQuestions = (
  value: unknown,
  requestedCount: number,
): AIQuizQuestion[] => {
  if (!value || typeof value !== 'object') return [];
  const source = value as { questions?: unknown };
  if (!Array.isArray(source.questions)) return [];
  const normalized: AIQuizQuestion[] = [];
  const prompts = new Set<string>();

  for (let index = 0; index < source.questions.length && normalized.length < requestedCount; index += 1) {
    const item = source.questions[index];
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const prompt = typeof raw.question === 'string'
      ? raw.question.trim()
      : typeof raw.prompt === 'string'
        ? raw.prompt.trim()
        : '';
    const normalizedPrompt = prompt.toLowerCase().replace(/\s+/g, ' ');
    if (!prompt || prompts.has(normalizedPrompt)) continue;
    prompts.add(normalizedPrompt);

    const type: AIQuizQuestionType =
      raw.type === 'essay' ? 'essay' : 'multiple_choice';
    const difficulty: AIQuizDifficulty =
      raw.difficulty === 'easy' || raw.difficulty === 'hard'
        ? raw.difficulty
        : 'medium';
    const points = typeof raw.points === 'number' && Number.isFinite(raw.points)
      ? Math.max(0.25, raw.points)
      : 1;
    let sourceDocumentId = typeof raw.source_document_id === 'number'
      ? raw.source_document_id
      : 0;
    if (!sourceDocumentId && typeof raw.document_id === 'number') sourceDocumentId = raw.document_id;
    const sources = Array.isArray(raw.sources)
      ? raw.sources.filter((sourceItem): sourceItem is Record<string, unknown> =>
        Boolean(sourceItem && typeof sourceItem === 'object')
      ).map((sourceItem) => ({
        document_id: typeof sourceItem.document_id === 'number' ? sourceItem.document_id : 0,
        document_name: typeof sourceItem.document_name === 'string' ? sourceItem.document_name : '',
        chunk_ids: Array.isArray(sourceItem.chunk_ids)
          ? sourceItem.chunk_ids.filter((chunkId): chunkId is string => typeof chunkId === 'string')
          : [],
        lesson_id: typeof sourceItem.lesson_id === 'number' ? sourceItem.lesson_id : 0,
      })).filter((sourceItem) => sourceItem.document_id > 0 && sourceItem.document_name)
      : [];
    if (sourceDocumentId && sources.length === 0) {
      sources.push({
        document_id: sourceDocumentId,
        document_name: '',
        chunk_ids: [],
        lesson_id: typeof raw.source_lesson_id === 'number' ? raw.source_lesson_id : 0,
      });
    }

    if (type === 'multiple_choice') {
      if (!Array.isArray(raw.options)) continue;
      const options = raw.options.filter((option): option is string => typeof option === 'string').map((option) => option.trim()).filter(Boolean);
      if (options.length !== 4) continue;
      let correctOption = -1;
      if (typeof raw.correct_option === 'number' && Number.isInteger(raw.correct_option)) {
        correctOption = raw.correct_option;
      } else if (typeof raw.correct_answer === 'number' && Number.isInteger(raw.correct_answer)) {
        correctOption = raw.correct_answer;
      } else if (typeof raw.correct_answer === 'string') {
        const answer = raw.correct_answer.trim();
        const letterMatch = answer.match(/^([A-D])(?:[\s.):-]|$)/i);
        if (letterMatch) {
          correctOption = 'ABCD'.indexOf(letterMatch[1].toUpperCase());
        } else {
          correctOption = options.findIndex((option) =>
            option.trim().toLowerCase() === answer.toLowerCase()
          );
        }
      }
      if (correctOption < 0 || correctOption > 3) continue;
      const explanation = typeof raw.explanation === 'string' ? raw.explanation.trim() : '';
      if (!explanation) continue;
      normalized.push({
        id: typeof raw.id === 'string' && raw.id ? raw.id : `q-${normalized.length + 1}`,
        type,
        prompt,
        difficulty,
        points,
        options,
        correct_option: correctOption,
        explanation,
        sources,
      });
    } else {
      const referenceAnswer = typeof raw.reference_answer === 'string'
        ? raw.reference_answer.trim()
        : '';
      if (!referenceAnswer) continue;
      const gradingGuideline = typeof raw.grading_guideline === 'string'
        ? raw.grading_guideline.trim()
        : typeof raw.grading_guidance === 'string'
          ? raw.grading_guidance.trim()
          : '';
      if (!gradingGuideline) continue;
      normalized.push({
        id: typeof raw.id === 'string' && raw.id ? raw.id : `q-${normalized.length + 1}`,
        type,
        prompt,
        difficulty,
        points,
        reference_answer: referenceAnswer,
        key_points: Array.isArray(raw.key_points)
          ? raw.key_points.filter((point): point is string => typeof point === 'string').map((point) => point.trim()).filter(Boolean)
          : [],
        grading_guidance: gradingGuideline,
        sources,
      });
    }
  }
  return normalized;
};

export type AIQuizTextGenerator = (prompt: string) => Promise<string>;

const quizJsonSchema = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          question: { type: 'string' },
          prompt: { type: 'string' },
          type: { type: 'string', enum: ['multiple_choice', 'essay'] },
          difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
          points: { type: 'number' },
          options: { type: 'array', items: { type: 'string' } },
          correct_answer: { type: 'string' },
          correct_option: { type: 'integer' },
          explanation: { type: 'string' },
          reference_answer: { type: 'string' },
          key_points: { type: 'array', items: { type: 'string' } },
          grading_guideline: { type: 'string' },
          grading_guidance: { type: 'string' },
          source_document_id: { type: 'integer' },
          source_lesson_id: { type: 'integer' },
          sources: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                document_id: { type: 'integer' },
                document_name: { type: 'string' },
                chunk_ids: { type: 'array', items: { type: 'string' } },
                lesson_id: { type: 'integer' },
              },
            },
          },
        },
        required: ['question', 'type', 'difficulty'],
      },
    },
  },
  required: ['questions'],
};

export const createGeminiQuizTextGenerator = (
  apiKey = process.env.GEMINI_API_KEY?.trim(),
  model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
): AIQuizTextGenerator => {
  const client = apiKey ? new GoogleGenAI({ apiKey }) : null;
  return async (prompt) => {
    if (!client) throw serviceError('GEMINI_API_KEY chưa được cấu hình trên máy chủ.', 503);
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await client.interactions.create({
          model,
          input: [{ type: 'text', text: prompt }],
          system_instruction:
            'Bạn là hệ thống sinh câu hỏi học thuật. Chỉ tạo câu hỏi từ tài liệu nguồn. Không tự bịa, không lặp câu. Trả về JSON hợp lệ. Trắc nghiệm phải có đúng 4 phương án, chỉ một correct_answer và giải thích. Tự luận phải có reference_answer, key_points và grading_guideline.',
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: quizJsonSchema,
          },
          store: false,
        });
        const text = response.output_text?.trim();
        if (!text) throw serviceError('Gemini trả về JSON rỗng.', 502);
        return text;
      } catch (error) {
        lastError = error;
        const typed = error as Error & { status?: number };
        const message = error instanceof Error ? error.message : String(error);
        const retryable =
          typed.status === 503 ||
          typed.status === 429 ||
          /high demand|UNAVAILABLE|quota|rate.?limit/i.test(message);
        if (!retryable || attempt === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      }
    }

    const typed = lastError as Error & { status?: number };
    const message = lastError instanceof Error ? lastError.message : String(lastError);
    if (/quota|rate.?limit|resource_exhausted/i.test(message) || typed?.status === 429) {
      throw serviceError('Gemini đã vượt quota hoặc giới hạn request. Kiểm tra quota Google AI Studio rồi thử lại.', 429);
    }
    if (/high demand|UNAVAILABLE/i.test(message) || typed?.status === 503) {
      throw serviceError('Gemini hiện đang quá tải hoặc chưa sẵn sàng. Vui lòng thử lại sau ít phút.', 503);
    }
    if (typed?.status === 401 || typed?.status === 403 || /API key|authentication/i.test(message)) {
      throw serviceError('Gemini xác thực thất bại. Kiểm tra GEMINI_API_KEY trên máy chủ.', 401);
    }
    if (typed?.status === 404) {
      throw serviceError(`Gemini không tìm thấy model ${model}. Kiểm tra GEMINI_MODEL.`, 404);
    }
    if (typed?.status === 400) {
      throw serviceError('Gemini không chấp nhận yêu cầu tạo câu hỏi. Kiểm tra schema hoặc nội dung tài liệu.', 400);
    }
    throw serviceError(
      lastError instanceof Error ? `Không thể sinh câu hỏi bằng Gemini: ${message}` : 'Không thể sinh câu hỏi bằng Gemini.',
      502,
    );
  };
};

export const generateAIQuizQuestions = async (
  args: {
    requestedCount: number;
    questionType: 'multiple_choice' | 'essay' | 'mixed';
    difficulty: AIQuizDifficulty | 'mixed';
    context: string;
  },
  generateText: AIQuizTextGenerator = createGeminiQuizTextGenerator(),
): Promise<AIQuizQuestion[]> => {
  const prompt = [
    'Sinh danh sách câu hỏi ôn tập dựa chỉ vào nội dung nguồn sau:',
    args.context,
    '',
    `Số câu tối đa: ${args.requestedCount}`,
    `Loại câu hỏi: ${args.questionType}`,
    `Độ khó: ${args.difficulty}`,
    '',
    'Trả về đúng JSON có cấu trúc:',
    '{"questions":[{"id":"q-1","question":"...","type":"multiple_choice","difficulty":"easy","points":1,"options":["A","B","C","D"],"correct_answer":"A","explanation":"...","source_document_id":1},{"id":"q-2","question":"...","type":"essay","difficulty":"medium","points":2,"reference_answer":"...","key_points":["..."],"grading_guideline":"...","source_document_id":1}]}',
  ].join('\n');
  let text: string;
  try {
    text = await generateText(prompt);
  } catch (error) {
    throw error;
  }
  let parsed = parseAIQuizJson(text);
  let questions = normalizeAIQuizQuestions(parsed, args.requestedCount);
  if (questions.length === 0) {
    text = await generateText(`${prompt}\n\nYêu cầu chỉnh lại: chỉ trả về câu hỏi có đầy đủ trường bắt buộc và không có câu trùng lặp.`);
    parsed = parseAIQuizJson(text);
    questions = normalizeAIQuizQuestions(parsed, args.requestedCount);
  }
  return questions;
};
