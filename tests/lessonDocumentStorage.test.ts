import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  documentContentFingerprint,
  extractPptxText,
  splitTextIntoAdvancedChunks,
  splitTextIntoChunks,
} from '../src/server/lessonDocumentStorage';

test('splits extracted document text into bounded, indexed chunks', () => {
  const text = `${'A'.repeat(700)}\n\n${'B'.repeat(700)}\n\n${'C'.repeat(700)}`;
  const chunks = splitTextIntoChunks(text);
  assert.ok(chunks.length >= 2);
  assert.deepEqual(chunks.map((chunk) => chunk.index), chunks.map((_, index) => index));
  assert.ok(chunks.every((chunk) => chunk.text.length > 0));
});

test('advanced chunking preserves sentence boundaries, overlap, and PDF page metadata', () => {
  const paragraph = Array.from(
    { length: 28 },
    (_, index) => `Khái niệm ${index + 1} mô tả một nội dung quan trọng trong tài liệu.`,
  ).join(' ');
  const chunks = splitTextIntoAdvancedChunks(`Page 2\n${paragraph}\n\nPage 3\nNội dung trang tiếp theo.`, 420, 80);

  assert.ok(chunks.length > 2);
  assert.deepEqual(chunks.map((chunk) => chunk.index), chunks.map((_, index) => index));
  assert.ok(chunks.every((chunk) => chunk.text.length <= 420));
  assert.deepEqual(chunks.filter((chunk) => chunk.page_numbers?.[0] === 2).length > 1, true);
  assert.ok(chunks.some((chunk) => chunk.page_numbers?.[0] === 3));
  assert.ok(chunks[0].text.includes('Khái niệm 1'));
  assert.ok(chunks[chunks.length - 1].text.includes('Nội dung trang tiếp theo.'));
});

test('extracts slide text from a valid PPTX package', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('ppt/slides/slide1.xml', '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:t>Smart Classroom</a:t><a:t>RAG documents</a:t></p:sld>');
  zip.file('ppt/slides/slide2.xml', '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:t>Final slide</a:t></p:sld>');
  const bytes = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));

  const text = await extractPptxText(bytes);
  assert.match(text, /Slide 1/);
  assert.match(text, /Smart Classroom/);
  assert.match(text, /RAG documents/);
  assert.match(text, /Slide 2/);
  assert.match(text, /Final slide/);
});

test('rejects PPTX packages without slides', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  const bytes = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));

  await assert.rejects(
    () => extractPptxText(bytes),
    /không chứa trang trình chiếu có thể đọc/,
  );
});

test('normalizes duplicate-document fingerprints without collapsing distinct content', () => {
  assert.equal(documentContentFingerprint('Tài liệu   môn học.'), documentContentFingerprint('Tài liệu\nmôn học.'));
  assert.notEqual(documentContentFingerprint('Tài liệu môn học.'), documentContentFingerprint('Tài liệu môn khác.'));
});
