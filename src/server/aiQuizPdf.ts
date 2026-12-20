import fontkit from '@pdf-lib/fontkit';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import type { AIQuizQuestion } from './aiQuiz';

interface AIQuizPdfInput {
  title: string;
  description: string;
  maxScore: number;
  questions: AIQuizQuestion[];
}

interface AIQuizSubmissionPdfInput extends AIQuizPdfInput {
  answers: { question_id: string; answer: string | number }[];
}

interface AssignmentReferencePdfInput {
  title: string;
  description: string;
  maxScore: number;
}

interface GeneratedAIQuizPdfs {
  assignmentPdf: Buffer;
  answerKeyPdf: Buffer;
}

const getFontBytes = async () => {
  const configuredFont = process.env.AI_PDF_FONT_PATH?.trim();
  if (configuredFont) return readFile(configuredFont);

  const candidates = process.platform === 'win32'
    ? [
        path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'),
        path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'segoeui.ttf'),
      ]
    : process.platform === 'darwin'
      ? ['/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Supplemental/Arial Unicode.ttf']
      : [
          '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
          '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
        ];

  for (const candidate of candidates) {
    try {
      return await readFile(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  throw new Error('No Unicode font was found for generated AI quiz PDFs. Set AI_PDF_FONT_PATH to a TTF font that supports Vietnamese.');
};

const createPdfWriter = async (fontBytes: Buffer) => {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const font = await document.embedFont(fontBytes);
  const pageSize: [number, number] = [595.28, 841.89];
  const margin = 48;
  const lineHeight = 16;
  let page = document.addPage(pageSize);
  let y = pageSize[1] - margin;

  const writeLine = (line: string, size: number, indent: number, color: ReturnType<typeof rgb>) => {
    if (y < margin + size + 8) {
      page = document.addPage(pageSize);
      y = pageSize[1] - margin;
    }
    page.drawText(line, {
      x: margin + indent,
      y,
      size,
      font,
      color,
    });
    y -= Math.max(lineHeight, size + 5);
  };

  const writeText = (text: string, size = 11, indent = 0) => {
    const maxWidth = pageSize[0] - margin * 2 - indent;
    for (const paragraph of text.split(/\r?\n/)) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        y -= lineHeight / 2;
        continue;
      }
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
          line = candidate;
        } else {
          if (line) writeLine(line, size, indent, rgb(0.16, 0.2, 0.28));
          line = word;
        }
      }
      if (line) writeLine(line, size, indent, rgb(0.16, 0.2, 0.28));
    }
    y -= 4;
  };

  const writeHeading = (text: string, size = 15) => {
    y -= 3;
    writeText(text, size);
    y -= 3;
  };

  return {
    document,
    writeText,
    writeHeading,
    save: async () => Buffer.from(await document.save()),
  };
};

const questionTypeLabel = (question: AIQuizQuestion) =>
  question.type === 'multiple_choice' ? 'Trắc nghiệm' : 'Tự luận';

export const createAIQuizPdfs = async ({
  title,
  description,
  maxScore,
  questions,
}: AIQuizPdfInput): Promise<GeneratedAIQuizPdfs> => {
  if (questions.length === 0) throw new Error('Cannot create AI quiz PDFs without questions.');

  const fontBytes = await getFontBytes();
  const assignmentWriter = await createPdfWriter(fontBytes);
  assignmentWriter.writeHeading(title, 18);
  assignmentWriter.writeHeading('ĐỀ BÀI');
  if (description.trim()) assignmentWriter.writeText(description.trim());
  assignmentWriter.writeText(`Điểm tối đa: ${maxScore}`);

  questions.forEach((question, index) => {
    assignmentWriter.writeHeading(
      `Câu ${index + 1} - ${questionTypeLabel(question)} - ${question.points} điểm`,
      12,
    );
    assignmentWriter.writeText(question.prompt);
    if (question.type === 'multiple_choice') {
      question.options?.forEach((option, optionIndex) => {
        assignmentWriter.writeText(`${String.fromCharCode(65 + optionIndex)}. ${option}`, 10, 12);
      });
    }
  });

  const answerKeyWriter = await createPdfWriter(fontBytes);
  answerKeyWriter.writeHeading(title, 18);
  answerKeyWriter.writeHeading('ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM - DÀNH CHO GIẢNG VIÊN');
  answerKeyWriter.writeText(`Điểm tối đa: ${maxScore}`);

  questions.forEach((question, index) => {
    answerKeyWriter.writeHeading(
      `Câu ${index + 1} - ${questionTypeLabel(question)} - ${question.points} điểm`,
      12,
    );
    answerKeyWriter.writeText(question.prompt);
    if (question.type === 'multiple_choice') {
      const answerIndex = question.correct_option;
      const answer = answerIndex === undefined
        ? ''
        : `${String.fromCharCode(65 + answerIndex)}. ${question.options?.[answerIndex] || ''}`;
      answerKeyWriter.writeText(`Đáp án đúng: ${answer}`);
      if (question.explanation) answerKeyWriter.writeText(`Giải thích: ${question.explanation}`);
    } else {
      if (question.reference_answer) answerKeyWriter.writeText(`Đáp án tham khảo: ${question.reference_answer}`);
      if (question.key_points?.length) {
        answerKeyWriter.writeText(`Các ý chính: ${question.key_points.join('; ')}`);
      }
      if (question.grading_guidance) {
        answerKeyWriter.writeText(`Hướng dẫn chấm: ${question.grading_guidance}`);
      }
    }
  });

  return {
    assignmentPdf: await assignmentWriter.save(),
    answerKeyPdf: await answerKeyWriter.save(),
  };
};

export const createAIQuizSubmissionPdf = async ({
  title,
  description,
  maxScore,
  questions,
  answers,
}: AIQuizSubmissionPdfInput): Promise<Buffer> => {
  if (questions.length === 0) throw new Error('Cannot create an AI quiz submission PDF without questions.');

  const fontBytes = await getFontBytes();
  const writer = await createPdfWriter(fontBytes);
  const answersByQuestion = new Map(answers.map(({ question_id, answer }) => [question_id, answer]));

  writer.writeHeading(title, 18);
  writer.writeHeading('BÀI LÀM CỦA SINH VIÊN');
  if (description.trim()) writer.writeText(description.trim());
  writer.writeText(`Điểm tối đa: ${maxScore}`);

  questions.forEach((question, index) => {
    writer.writeHeading(
      `Câu ${index + 1} - ${questionTypeLabel(question)} - ${question.points} điểm`,
      12,
    );
    writer.writeText(question.prompt);

    const submittedAnswer = answersByQuestion.get(question.id);
    if (submittedAnswer === undefined) {
      writer.writeText('Trả lời: Chưa trả lời');
    } else if (question.type === 'multiple_choice') {
      const selectedIndex = typeof submittedAnswer === 'number'
        ? submittedAnswer
        : question.options?.findIndex((option) => option === submittedAnswer) ?? -1;
      const selectedOption = selectedIndex >= 0 ? question.options?.[selectedIndex] : undefined;
      const answerText = selectedOption === undefined
        ? String(submittedAnswer)
        : `${String.fromCharCode(65 + selectedIndex)}. ${selectedOption}`;
      writer.writeText(`Trả lời: ${answerText}`);
    } else {
      writer.writeText(`Trả lời: ${String(submittedAnswer)}`);
    }
  });

  return writer.save();
};

export const createAssignmentReferencePdf = async ({
  title,
  description,
  maxScore,
}: AssignmentReferencePdfInput): Promise<Buffer> => {
  const fontBytes = await getFontBytes();
  const writer = await createPdfWriter(fontBytes);
  writer.writeHeading(title, 18);
  writer.writeHeading('YÊU CẦU BÀI TẬP VÀ TIÊU CHÍ ĐƯỢC CUNG CẤP');
  if (description.trim()) writer.writeText(description.trim());
  writer.writeText(`Điểm tối đa: ${maxScore}`);
  writer.writeText('Không có đáp án hoặc thang điểm chi tiết được giảng viên tải lên.');
  return writer.save();
};
