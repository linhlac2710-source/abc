import assert from 'node:assert/strict';
import test from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  createAIQuizPdfs,
  createAIQuizSubmissionPdf,
  createAssignmentReferencePdf,
} from '../src/server/aiQuizPdf';
import type { AIQuizQuestion } from '../src/server/aiQuiz';

const extractText = async (bytes: Buffer) => {
  const loadingTask = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  const pdf = await loadingTask.promise;
  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
    }
    return pages.join(' ');
  } finally {
    await loadingTask.destroy();
  }
};

test('creates a student assignment PDF and a separate answer key with Vietnamese text', async () => {
  const questions: AIQuizQuestion[] = [
    {
      id: 'q1',
      type: 'multiple_choice',
      prompt: 'Vòng lặp for dùng để làm gì?',
      difficulty: 'easy',
      points: 2,
      options: ['Lặp lại khối lệnh', 'Khai báo biến', 'Import thư viện', 'Biên dịch'],
      correct_option: 0,
      explanation: 'Vòng lặp for thực hiện lặp lại khối lệnh.',
      sources: [],
    },
    {
      id: 'q2',
      type: 'essay',
      prompt: 'Giải thích cách kiểm tra điều kiện.',
      difficulty: 'medium',
      points: 3,
      reference_answer: 'Điều kiện được đánh giá trước mỗi lượt lặp.',
      key_points: ['Đánh giá điều kiện', 'Quyết định tiếp tục'],
      grading_guidance: 'Chấm theo hai ý chính.',
      sources: [],
    },
  ];

  const pdfs = await createAIQuizPdfs({
    title: 'Bài kiểm tra lập trình',
    description: 'Đọc kỹ câu hỏi trước khi trả lời.',
    maxScore: 10,
    questions,
  });
  const assignmentText = await extractText(pdfs.assignmentPdf);
  const answerKeyText = await extractText(pdfs.answerKeyPdf);

  assert.match(assignmentText, /ĐỀ BÀI/);
  assert.match(assignmentText, /Vòng lặp for dùng để làm gì/);
  assert.match(assignmentText, /A\. Lặp lại khối lệnh/);
  assert.doesNotMatch(assignmentText, /Đáp án đúng|Điều kiện được đánh giá/);
  assert.match(answerKeyText, /Đáp án đúng: A\. Lặp lại khối lệnh/);
  assert.match(answerKeyText, /Vòng lặp for thực hiện lặp lại khối lệnh/);
  assert.match(answerKeyText, /Điều kiện được đánh giá trước mỗi lượt lặp/);
  assert.match(answerKeyText, /Hướng dẫn chấm: Chấm theo hai ý chính/);
});

test('rejects empty quizzes rather than creating incomplete PDFs', async () => {
  await assert.rejects(
    createAIQuizPdfs({ title: 'Bài tập', description: '', maxScore: 10, questions: [] }),
    /without questions/,
  );
});

test('creates a private student-answer PDF without exposing the answer key', async () => {
  const questions: AIQuizQuestion[] = [
    {
      id: 'q1',
      type: 'multiple_choice',
      prompt: 'Chọn một phương án.',
      difficulty: 'easy',
      points: 2,
      options: ['Đáp án đúng', 'Lựa chọn của sinh viên'],
      correct_option: 0,
      sources: [],
    },
    {
      id: 'q2',
      type: 'essay',
      prompt: 'Giải thích câu trả lời.',
      difficulty: 'medium',
      points: 3,
      reference_answer: 'Đáp án tham khảo riêng tư.',
      sources: [],
    },
  ];

  const pdf = await createAIQuizSubmissionPdf({
    title: 'Bài kiểm tra',
    description: 'Trả lời các câu hỏi.',
    maxScore: 5,
    questions,
    answers: [
      { question_id: 'q1', answer: 1 },
      { question_id: 'q2', answer: 'Lời giải của sinh viên.' },
    ],
  });
  const submissionText = await extractText(pdf);

  assert.match(submissionText, /Trả lời: B\. Lựa chọn của sinh viên/);
  assert.match(submissionText, /Lời giải của sinh viên/);
  assert.doesNotMatch(submissionText, /Đáp án đúng|Đáp án tham khảo riêng tư/);
});

test('creates a manual-assignment reference PDF from the assignment instructions', async () => {
  const pdf = await createAssignmentReferencePdf({
    title: 'Bài tập thủ công',
    description: 'Giải thích các bước và nêu kết quả.',
    maxScore: 10,
  });
  const referenceText = await extractText(pdf);

  assert.match(referenceText, /Giải thích các bước và nêu kết quả/);
  assert.match(referenceText, /Không có đáp án hoặc thang điểm chi tiết/);
});
