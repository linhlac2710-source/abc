import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

export const MAX_AI_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_AI_PDF_PAGES = 100;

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
  throw new Error('AI_FILES_DIR must be outside the application root so uploaded PDFs cannot be served as static files.');
}
const storageKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i;
const invalidPdf = (message: string) => Object.assign(new Error(message), { status: 400 });

export interface StoredPdf {
  storageKey: string;
  fileName: string;
  pageCount: number;
}

const safeFileName = (fileName: string) => {
  const baseName = path.win32.basename(path.basename(fileName)).replace(/[\u0000-\u001f\u007f]/g, '');
  if (!baseName.toLowerCase().endsWith('.pdf')) {
    throw invalidPdf('Only PDF files are accepted.');
  }
  return baseName.length > 180 ? `${baseName.slice(0, 176)}.pdf` : baseName;
};

export const validateAndStorePdf = async (
  bytes: Buffer,
  fileName: string,
  mimeType: string
): Promise<StoredPdf> => {
  const normalizedName = safeFileName(fileName);
  if (mimeType.split(';', 1)[0].trim().toLowerCase() !== 'application/pdf') {
    throw invalidPdf('The uploaded file must use the application/pdf content type.');
  }
  if (bytes.length < 8 || bytes.length > MAX_AI_PDF_BYTES) {
    throw invalidPdf(`PDF size must be between 8 bytes and ${MAX_AI_PDF_BYTES / (1024 * 1024)} MB.`);
  }
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw invalidPdf('The file signature is not a valid PDF signature.');
  }

  let pageCount: number;
  try {
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    pageCount = document.getPageCount();
  } catch {
    throw invalidPdf('The PDF is damaged, encrypted, or cannot be processed.');
  }
  if (pageCount < 1 || pageCount > MAX_AI_PDF_PAGES) {
    throw invalidPdf(`PDF documents must contain between 1 and ${MAX_AI_PDF_PAGES} pages.`);
  }

  await mkdir(filesDirectory, { recursive: true });
  const storageKey = `${randomUUID()}.pdf`;
  await writeFile(path.join(filesDirectory, storageKey), bytes, { flag: 'wx', mode: 0o600 });
  return { storageKey, fileName: normalizedName, pageCount };
};

export const readStoredPdf = (storageKey: string) => {
  if (!storageKeyPattern.test(storageKey)) {
    throw new Error('Invalid private PDF storage reference.');
  }
  return readFile(path.join(filesDirectory, storageKey));
};

export const removeStoredPdf = async (storageKey: string) => {
  if (!storageKeyPattern.test(storageKey)) {
    throw new Error('Invalid private PDF storage reference.');
  }
  try {
    await unlink(path.join(filesDirectory, storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
};
