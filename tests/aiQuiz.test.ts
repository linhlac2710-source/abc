import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGeminiQuizTextGenerator,
  generateAIQuizQuestions,
  normalizeAIQuizQuestions,
  parseAIQuizJson,
} from '../src/server/aiQuiz';
import { isQuizAnswerMissing } from '../src/utils/quizAnswers';

test('requires a quiz answer but accepts selected option zero', () => {
  assert.equal(isQuizAnswerMissing(undefined), true);
  assert.equal(isQuizAnswerMissing('  '), true);
  assert.equal(isQuizAnswerMissing(0), false);
  assert.equal(isQuizAnswerMissing('answer'), false);
});

test('normalizes valid MCQ and essay questions and removes duplicates', () => {
  const questions = normalizeAIQuizQuestions({
    questions: [
      {
        id: 'mc-1',
        type: 'multiple_choice',
        prompt: 'Vòng lặp for dùng để làm gì?',
        difficulty: 'easy',
        points: 1,
        options: ['Lặp', 'Khai báo', 'Import', 'Compile'],
        correct_option: 0,
        explanation: 'Vòng lặp for dùng để lặp.',
        sources: [{ document_id: 1, document_name: 'lesson.pdf', chunk_ids: ['c1'], lesson_id: 1 }],
      },
      {
        id: 'mc-duplicate',
        type: 'multiple_choice',
        prompt: 'Vòng lặp   for dùng để làm gì?',
        difficulty: 'medium',
        points: 1,
        options: ['Lặp', 'Khai báo', 'Import', 'Compile'],
        correct_option: 1,
        explanation: 'Sai.',
      },
      {
        id: 'essay-1',
        type: 'essay',
        prompt: 'Giải thích con trỏ.',
        difficulty: 'medium',
        points: 2,
        reference_answer: 'Con trỏ lưu địa chỉ bộ nhớ.',
        key_points: ['Địa chỉ', 'Dereference'],
        grading_guidance: 'Cho điểm khi nêu địa chỉ và dereference.',
      },
    ],
  }, 5);

  assert.equal(questions.length, 2);
  assert.equal(questions[0].type, 'multiple_choice');
  assert.equal(questions[0].options?.length, 4);
  assert.equal(questions[1].type, 'essay');
  assert.equal(questions[1].reference_answer, 'Con trỏ lưu địa chỉ bộ nhớ.');
});

test('rejects malformed MCQ options and missing essay reference answers', () => {
  const questions = normalizeAIQuizQuestions({
    questions: [
      {
        id: 'bad-mcq',
        type: 'multiple_choice',
        prompt: 'Câu hỏi sai',
        options: ['A', 'B'],
        correct_option: 0,
      },
      {
        id: 'bad-essay',
        type: 'essay',
        prompt: 'Câu tự luận thiếu đáp án',
      },
    ],
  }, 5);
  assert.equal(questions.length, 0);
});

test('generates questions through injected Gemini text generator', async () => {
  let prompt = '';
  const questions = await generateAIQuizQuestions({
    requestedCount: 1,
    questionType: 'multiple_choice',
    difficulty: 'easy',
    context: '[Tài liệu] document_id=1; file_name=lesson.pdf\nVòng lặp for dùng để lặp.',
  }, async (input) => {
    prompt = input;
    return JSON.stringify({
      questions: [{
        id: 'q1',
        type: 'multiple_choice',
        prompt: 'Vòng lặp for dùng để làm gì?',
        difficulty: 'easy',
        points: 1,
        options: ['Lặp', 'Khai báo', 'Import', 'Compile'],
        correct_option: 0,
        explanation: 'For dùng để lặp.',
        sources: [{ document_id: 1, document_name: 'lesson.pdf', chunk_ids: ['chunk-1'], lesson_id: 1 }],
      }],
    });
  });
  assert.match(prompt, /Vòng lặp for dùng để lặp/);
  assert.equal(questions.length, 1);
  assert.equal(questions[0].correct_option, 0);
});

test('rejects malformed Gemini JSON', async () => {
  await assert.rejects(
    () => generateAIQuizQuestions({
      requestedCount: 2,
      questionType: 'essay',
      difficulty: 'mixed',
      context: 'Nội dung tài liệu.',
    }, async () => '{not valid json'),
    /không hợp lệ/,
  );
});

test('accepts the requested question field names and code-fenced JSON', () => {
  const parsed = parseAIQuizJson('```json\n{"questions":[{"id":"q1","question":"Dữ liệu đầu vào là gì?","type":"multiple_choice","options":["A","B","C","D"],"correct_answer":"C","explanation":"C là đáp án đúng.","difficulty":"easy","source_document_id":1}]}\n```');
  const questions = normalizeAIQuizQuestions(parsed, 1);
  assert.equal(questions.length, 1);
  assert.equal(questions[0].prompt, 'Dữ liệu đầu vào là gì?');
  assert.equal(questions[0].correct_option, 2);
  assert.equal(questions[0].sources[0]?.document_id, 1);
});

test('accepts essay grading_guideline and reference_answer aliases', () => {
  const questions = normalizeAIQuizQuestions({
    questions: [{
      id: 'essay-1',
      question: 'Giải thích con trỏ.',
      type: 'essay',
      difficulty: 'medium',
      reference_answer: 'Con trỏ lưu địa chỉ.',
      key_points: ['Địa chỉ', 'Dereference'],
      grading_guideline: 'Cho điểm khi nêu đầy đủ hai ý.',
      source_document_id: 7,
    }],
  }, 1);
  assert.equal(questions.length, 1);
  assert.equal(questions[0].grading_guidance, 'Cho điểm khi nêu đầy đủ hai ý.');
  assert.equal(questions[0].sources[0]?.document_id, 7);
});
