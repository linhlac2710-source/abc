import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const MAX_LESSON_DOCUMENT_BYTES = 15 * 1024 * 1024;
export type LessonDocumentFileType = 'pdf' | 'docx' | 'pptx';

const filesDirectory = path.resolve(
  process.env.AI_FILES_DIR?.trim() ||
    path.join(path.dirname(process.cwd()), 'smart-classroom-private-ai-files')
);
const relativeToApplicationRoot = path.relative(process.cwd(), filesDirectory);
if (
  relativeToApplicationRoot === '' ||
  (!path.isAbsolute(relativeToApplicationRoot) &&
    relativeToApplicationRoot !== '..' &&
    !relativeToApplicationRoot.startsWith(`..${path.sep}`))
) {
  throw new Error('AI_FILES_DIR must be outside the application root so uploaded lesson documents cannot be served statically.');
}

const documentError = (message: string) =>
  Object.assign(new Error(message), { status: 400 });

const safeFileName = (fileName: string) => {
  const baseName = path.win32.basename(path.basename(fileName)).replace(/[\u0000-\u001f\u007f]/g, '');
  return baseName.length > 180 ? `${baseName.slice(0, 177)}${path.extname(baseName)}` : baseName;
};

export interface StoredLessonDocument {
  storageKey: string;
  fileName: string;
  fileType: LessonDocumentFileType;
  mimeType: string;
  text: string;
  chunks: { id: string; text: string; index: number }[];
}

export interface AdvancedTextChunk {
  id: string;
  text: string;
  index: number;
  page_numbers?: number[];
}

export const splitTextIntoChunks = (text: string) => {
  const normalized = text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) return [];
  const chunks: { id: string; text: string; index: number }[] = [];
  let start = 0;
  let index = 0;
  while (start < normalized.length) {
    let end = Math.min(start + 1200, normalized.length);
    if (end < normalized.length) {
      const breakPoint = normalized.lastIndexOf('\n\n', end);
      if (breakPoint > start + 700) end = breakPoint;
    }
    chunks.push({
      id: randomUUID(),
      text: normalized.slice(start, end).trim(),
      index,
    });
    index += 1;
    start = end;
  }
  return chunks.filter((chunk) => chunk.text.length > 0);
};

const normalizeExtractedText = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/\r/g, '')
    .replace(/-\n(?=\p{L})/gu, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const documentContentFingerprint = (text: string) =>
  createHash('sha256')
    .update(normalizeExtractedText(text).replace(/\s+/gu, ' '))
    .digest('hex');

const chooseNaturalEnd = (text: string, start: number, limit: number) => {
  const minimum = start + Math.floor((limit - start) * 0.55);
  let paragraphEnd = -1;
  let sentenceEnd = -1;
  let wordEnd = -1;
  for (let index = start; index < limit; index += 1) {
    if (text[index] === ' ' || text[index] === '\n' || text[index] === '\t') {
      if (index >= minimum) wordEnd = index;
      if (text[index] === '\n' && text[index + 1] === '\n' && index >= minimum) {
        paragraphEnd = index;
      }
    }
    if (
      index >= minimum &&
      /[.!?。！？]/u.test(text[index]) &&
      (index + 1 === text.length || /\s/u.test(text[index + 1]))
    ) {
      sentenceEnd = index + 1;
    }
  }
  return paragraphEnd > 0 ? paragraphEnd
    : sentenceEnd > 0 ? sentenceEnd
      : wordEnd > 0 ? wordEnd
        : limit;
};

const findOverlapStart = (text: string, chunkStart: number, chunkEnd: number, overlap: number) => {
  const target = Math.max(chunkStart + 1, chunkEnd - overlap);
  for (let index = target; index < chunkEnd; index += 1) {
    if (
      /[.!?。！？]/u.test(text[index]) &&
      (index + 1 === text.length || /\s/u.test(text[index + 1]))
    ) {
      return index + 1;
    }
  }
  const nextWord = text.indexOf(' ', target);
  return nextWord >= 0 && nextWord < chunkEnd ? nextWord + 1 : target;
};

const splitAtNaturalBoundaries = (text: string, maximumLength: number, overlap: number) => {
  const segments: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maximumLength, text.length);
    if (end < text.length) end = chooseNaturalEnd(text, start, end);
    const segment = text.slice(start, end).trim();
    if (segment) segments.push(segment);
    if (end >= text.length) break;
    const nextStart = findOverlapStart(text, start, end, overlap);
    start = nextStart > start ? nextStart : end;
  }
  return segments;
};

export const splitTextIntoAdvancedChunks = (
  text: string,
  maximumLength = 1000,
  overlap = 120,
): AdvancedTextChunk[] => {
  if (!Number.isInteger(maximumLength) || maximumLength < 200) {
    throw new Error('Advanced chunk size must be an integer of at least 200 characters.');
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= maximumLength / 2) {
    throw new Error('Advanced chunk overlap must be non-negative and less than half the chunk size.');
  }
  const normalized = normalizeExtractedText(text);
  if (!normalized) return [];
  const sections = normalized.split(/\n(?=(?:Page|Slide)\s+\d+\s*\n)/i);
  const chunks: AdvancedTextChunk[] = [];

  for (const section of sections) {
    const marker = section.match(/^(Page|Slide)\s+(\d+)\s*\n/i);
    const prefix = marker ? `${marker[1]} ${marker[2]}\n` : '';
    const pageNumbers = marker?.[1].toLowerCase() === 'page' ? [Number(marker[2])] : undefined;
    const body = (marker ? section.slice(marker[0].length) : section).trim();
    if (!body) continue;

    const availableLength = Math.max(200, maximumLength - prefix.length);
    const segments = splitAtNaturalBoundaries(body, availableLength, overlap);
    for (const segment of segments) {
      chunks.push({
        id: randomUUID(),
        text: `${prefix}${segment}`.trim(),
        index: chunks.length,
        ...(pageNumbers ? { page_numbers: pageNumbers } : {}),
      });
    }
  }
  return chunks.filter((chunk) => chunk.text.length > 0);
};

const extractPdfText = async (bytes: Buffer) => {
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (pageText) pages.push(`Page ${pageNumber}\n${pageText}`);
  }
  await loadingTask.destroy();
  return pages.join('\n\n');
};

const extractDocxText = async (bytes: Buffer) => {
  const result = await mammoth.extractRawText({ buffer: bytes });
  return result.value.trim();
};

const decodeXmlText = (xml: string) =>
  xml
    .replace(/<a:t\b[^>]*>/gi, '')
    .replace(/<\/a:t>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n');

export const extractPptxText = async (bytes: Buffer) => {
  const zip = await JSZip.loadAsync(bytes);
  if (!zip.file('[Content_Types].xml') || !zip.file(/ppt\/slides\/slide\d+\.xml$/i).length) {
    throw documentError('Gói PPTX không chứa trang trình chiếu có thể đọc.');
  }
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/i)?.[1] || 0) - Number(b.match(/slide(\d+)/i)?.[1] || 0));
  const slides: string[] = [];
  for (const fileName of slideFiles) {
    const xml = await zip.file(fileName)?.async('text');
    if (xml) {
      const slideText = decodeXmlText(xml).replace(/[ \t]+\n/g, '\n').trim();
      if (slideText) slides.push(`Slide ${Number(fileName.match(/slide(\d+)/i)?.[1] || slides.length + 1)}\n${slideText}`);
    }
  }
  return slides.join('\n\n');
};

export const validateAndStoreLessonDocument = async (
  bytes: Buffer,
  fileName: string,
  mimeType: string,
  options: { includeBaselineChunks?: boolean } = {},
): Promise<StoredLessonDocument> => {
  const normalizedName = safeFileName(fileName);
  const lowerName = normalizedName.toLowerCase();
  let fileType: LessonDocumentFileType;
  let canonicalMime: string;
  if (lowerName.endsWith('.pdf')) {
    fileType = 'pdf';
    canonicalMime = 'application/pdf';
  } else if (lowerName.endsWith('.docx')) {
    fileType = 'docx';
    canonicalMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  } else if (lowerName.endsWith('.pptx')) {
    fileType = 'pptx';
    canonicalMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  } else {
    throw documentError('Chỉ chấp nhận tài liệu PDF, DOCX hoặc PPTX.');
  }
  if (bytes.length < 8 || bytes.length > MAX_LESSON_DOCUMENT_BYTES) {
    throw documentError(`Kích thước tài liệu phải từ 8 byte đến ${MAX_LESSON_DOCUMENT_BYTES / (1024 * 1024)} MB.`);
  }
  const normalizedMime = mimeType.split(';', 1)[0].trim().toLowerCase();
  if (normalizedMime !== canonicalMime) {
    throw documentError(`Tệp tải lên phải sử dụng MIME type ${fileType.toUpperCase()}.`);
  }

  let text = '';
  try {
    if (fileType === 'pdf') {
      if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error('Invalid PDF signature');
      text = await extractPdfText(bytes);
    } else if (fileType === 'docx') {
      if (bytes.subarray(0, 2).toString('hex') !== '504b') throw new Error('Invalid DOCX package');
      text = await extractDocxText(bytes);
    } else {
      if (bytes.subarray(0, 2).toString('hex') !== '504b') throw new Error('Invalid PPTX package');
      text = await extractPptxText(bytes);
    }
  } catch (error) {
    if ((error as Error & { status?: number }).status === 400) throw error;
    throw documentError(`Tệp ${fileType.toUpperCase()} bị lỗi hoặc không thể trích xuất nội dung.`);
  }
  const readableText = text
    .replace(/(?:^|\n)(?:Page|Slide)\s+\d+[ \t]*(?=\n|$)/gi, ' ')
    .replace(/\s/gu, '');
  if (!readableText) {
    throw documentError(
      'Không trích xuất được văn bản. Tài liệu scan hoặc chỉ có hình ảnh cần OCR; OCR hiện chưa được hỗ trợ.',
    );
  }

  await mkdir(filesDirectory, { recursive: true });
  const storageKey = `${randomUUID()}.${fileType}`;
  await writeFile(path.join(filesDirectory, storageKey), bytes, { flag: 'wx', mode: 0o600 });
  return {
    storageKey,
    fileName: normalizedName,
    fileType,
    mimeType: canonicalMime,
    text,
    chunks: options.includeBaselineChunks === false ? [] : splitTextIntoChunks(text),
  };
};

const storageKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|docx|pptx)$/i;

export const readLessonDocument = (storageKey: string) => {
  if (!storageKeyPattern.test(storageKey)) throw new Error('Invalid lesson document storage reference.');
  return readFile(path.join(filesDirectory, storageKey));
};

export const removeLessonDocument = async (storageKey: string) => {
  if (!storageKeyPattern.test(storageKey)) throw new Error('Invalid lesson document storage reference.');
  try {
    await unlink(path.join(filesDirectory, storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
};
