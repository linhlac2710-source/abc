import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getAllSampleManualGrades } from '../src/server/sampleFeedback';

const root = process.cwd();
const submissionsDirectory = path.join(root, 'sample-ai-grading', 'submissions');
const outputDirectory = path.join(root, 'sample-ai-grading', 'reviews');
const fontPath = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf');
const boldFontPath = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arialbd.ttf');
const pageWidth = 595.28;
const pageHeight = 841.89;
const margin = 44;
const bodyColor = rgb(0.13, 0.17, 0.24);
const mutedColor = rgb(0.34, 0.39, 0.48);
const navyColor = rgb(0.09, 0.19, 0.32);
const greenColor = rgb(0.08, 0.38, 0.25);
const redColor = rgb(0.62, 0.16, 0.16);

interface PdfCursor {
  page: PDFPage;
  y: number;
}

const wrapText = (text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] => {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
};

const drawParagraph = (
  document: PDFDocument,
  cursor: PdfCursor,
  text: string,
  font: PDFFont,
  fontSize: number,
  color = bodyColor,
  indent = 0,
  after = 4
) => {
  const lineHeight = fontSize + 4;
  for (const line of wrapText(text, font, fontSize, pageWidth - margin * 2 - indent)) {
    if (cursor.y - lineHeight < margin) {
      cursor.page = document.addPage([pageWidth, pageHeight]);
      cursor.y = pageHeight - margin;
    }
    cursor.page.drawText(line, {
      x: margin + indent,
      y: cursor.y - fontSize,
      size: fontSize,
      font,
      color,
    });
    cursor.y -= lineHeight;
  }
  cursor.y -= after;
};

const generateFeedbackPdf = async (
  grade: ReturnType<typeof getAllSampleManualGrades>[number],
  fontBytes: Buffer,
  boldFontBytes: Buffer
) => {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const font = await document.embedFont(fontBytes, { subset: true });
  const boldFont = await document.embedFont(boldFontBytes, { subset: true });
  document.setTitle(`Nhận xét ALG-01 ${grade.studentCode} - ${grade.totalScore}/10`);
  document.setAuthor('Giảng viên mô phỏng - dữ liệu demo');
  document.setSubject('Phiếu nhận xét và chấm theo đáp án ALG-01');
  document.setCreator('Smart Classroom sample grading');
  const page = document.addPage([pageWidth, pageHeight]);
  const cursor: PdfCursor = { page, y: pageHeight - margin };

  drawParagraph(document, cursor, 'PHIẾU NHẬN XÉT BÀI LÀM', boldFont, 18, navyColor, 0, 1);
  drawParagraph(document, cursor, 'ALG-01 | Mô phỏng giảng viên chấm theo đáp án', font, 10, mutedColor, 0, 12);
  drawParagraph(document, cursor, `Sinh viên: ${grade.studentName} | Mã sinh viên: ${grade.studentCode}`, boldFont, 10);
  drawParagraph(document, cursor, `Bài nộp: submission-${grade.submissionId}-assignment-5-${grade.studentCode}.pdf`, font, 9, mutedColor);

  if (cursor.y - 36 < margin) {
    cursor.page = document.addPage([pageWidth, pageHeight]);
    cursor.y = pageHeight - margin;
  }
  cursor.page.drawRectangle({
    x: margin,
    y: cursor.y - 30,
    width: pageWidth - margin * 2,
    height: 30,
    color: rgb(0.92, 0.95, 0.99),
  });
  cursor.page.drawText(`ĐIỂM MÔ PHỎNG: ${grade.totalScore}/10`, {
    x: margin + 10,
    y: cursor.y - 21,
    size: 13,
    font: boldFont,
    color: navyColor,
  });
  cursor.y -= 42;
  drawParagraph(
    document,
    cursor,
    'Lưu ý: Đây là bài chấm mô phỏng trên dữ liệu sinh viên demo, không phải điểm chính thức và không cập nhật điểm trong hệ thống.',
    font,
    9,
    mutedColor
  );
  drawParagraph(document, cursor, 'TÓM TẮT ĐIỂM THEO CÂU', boldFont, 11, navyColor, 0, 2);
  for (const question of grade.questions) {
    drawParagraph(
      document,
      cursor,
      `${question.questionId} - ${question.title}: ${question.awardedScore}/${question.maxScore}`,
      font,
      10,
      bodyColor,
      8,
      1
    );
  }

  for (const question of grade.questions) {
    if (cursor.y - 26 < margin) {
      cursor.page = document.addPage([pageWidth, pageHeight]);
      cursor.y = pageHeight - margin;
    }
    cursor.page.drawRectangle({
      x: margin,
      y: cursor.y - 19,
      width: pageWidth - margin * 2,
      height: 19,
      color: rgb(0.95, 0.96, 0.98),
    });
    cursor.page.drawText(
      `${question.questionId} - ${question.title} (${question.awardedScore}/${question.maxScore})`,
      { x: margin + 7, y: cursor.y - 14, size: 9.5, font: boldFont, color: navyColor }
    );
    cursor.y -= 26;

    for (const item of question.criteria) {
      const earned = item.awardedScore > 0;
      const status = earned ? 'ĐẠT' : 'CHƯA ĐẠT';
      drawParagraph(
        document,
        cursor,
        `${status} | ${item.awardedScore}/${item.maxScore} điểm | ${item.criterion}`,
        font,
        8.5,
        earned ? greenColor : redColor,
        8,
        1
      );
      drawParagraph(document, cursor, `Bài làm: ${item.evidence}`, font, 8, mutedColor, 17, 1);
    }
    drawParagraph(document, cursor, `Nhận xét: ${question.comment}`, font, 8.5, bodyColor, 8, 8);
  }

  drawParagraph(document, cursor, `Nhận xét chung: ${grade.overallComment}`, font, 9, navyColor, 0, 2);
  drawParagraph(
    document,
    cursor,
    'Căn cứ: 02-dap-an-giang-vien.pdf. Điểm từng tiêu chí được cộng đúng theo mức điểm nêu trong đáp án; không bổ sung tiêu chí ngoài rubric.',
    font,
    8,
    mutedColor
  );

  return Buffer.from(await document.save());
};

const main = async () => {
  const [fontBytes, boldFontBytes] = await Promise.all([
    readFile(fontPath),
    readFile(boldFontPath),
  ]);
  const grades = getAllSampleManualGrades();
  const submissions = await readdir(submissionsDirectory);

  for (const grade of grades) {
    const expectedSubmission = `submission-${grade.submissionId}-assignment-5-${grade.studentCode}.pdf`;
    if (!submissions.includes(expectedSubmission)) {
      throw new Error(`Missing matching submission PDF: ${expectedSubmission}`);
    }
  }
  await mkdir(outputDirectory, { recursive: true });

  for (const grade of grades) {
    const fileName = `feedback-assignment-5-${grade.studentCode}.pdf`;
    const outputPath = path.join(outputDirectory, fileName);
    const pdfBytes = await generateFeedbackPdf(grade, fontBytes, boldFontBytes);
    await writeFile(outputPath, pdfBytes);
    console.info(`Created ${fileName} (${grade.totalScore}/10)`);
  }
  console.info(`Created ${grades.length} instructor-simulation feedback PDFs in ${outputDirectory}`);
};

main().catch((error: unknown) => {
  console.error('Could not generate sample grading feedback PDFs:', error);
  process.exitCode = 1;
});
