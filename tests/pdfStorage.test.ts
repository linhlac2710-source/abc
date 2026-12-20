import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import {
  MAX_AI_PDF_BYTES,
  readStoredPdf,
  removeStoredPdf,
  validateAndStorePdf,
} from '../src/server/pdfStorage';

test('stores and reads a valid PDF after parsing its page count', async () => {
  const document = await PDFDocument.create();
  document.addPage();
  const bytes = Buffer.from(await document.save());
  const stored = await validateAndStorePdf(bytes, 'solution.pdf', 'application/pdf');

  try {
    assert.equal(stored.fileName, 'solution.pdf');
    assert.equal(stored.pageCount, 1);
    assert.deepEqual(await readStoredPdf(stored.storageKey), bytes);
  } finally {
    await removeStoredPdf(stored.storageKey);
  }
});

test('rejects renamed non-PDFs, wrong MIME types, and damaged PDFs', async () => {
  await assert.rejects(
    validateAndStorePdf(Buffer.from('not a pdf'), 'renamed.pdf', 'application/pdf'),
    /signature is not a valid PDF/
  );
  await assert.rejects(
    validateAndStorePdf(Buffer.from('%PDF-1.7'), 'solution.pdf', 'text/plain'),
    /application\/pdf content type/
  );
  await assert.rejects(
    validateAndStorePdf(Buffer.from('%PDF-1.7 damaged bytes'), 'damaged.pdf', 'application/pdf'),
    /damaged, encrypted, or cannot be processed/
  );
});

test('rejects PDFs over the supported page limit', async () => {
  const document = await PDFDocument.create();
  for (let page = 0; page < 101; page += 1) document.addPage();
  const bytes = Buffer.from(await document.save());
  await assert.rejects(
    validateAndStorePdf(bytes, 'large.pdf', 'application/pdf'),
    /between 1 and 100 pages/
  );
});

test('rejects files over the supported byte limit', async () => {
  const bytes = Buffer.alloc(MAX_AI_PDF_BYTES + 1);
  await assert.rejects(
    validateAndStorePdf(bytes, 'oversized.pdf', 'application/pdf'),
    /PDF size must be/
  );
});
