import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  createOcrReferenceChunks,
  createGoogleEmbeddingClient,
  extractSemanticReferenceChunks,
  rankSemanticReferenceMatch,
  splitReferenceText,
} from '../src/server/semanticReferenceSearch';

test('extracts searchable text while preserving the original PDF page number', async () => {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage();
  page.drawText('The correct criterion is to isolate the variable before calculating the answer.', { font });
  const pdfBytes = Buffer.from(await document.save());

  const chunks = await extractSemanticReferenceChunks(pdfBytes);

  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].page, 1);
  assert.match(chunks[0].text, /isolate the variable/);
});

test('splits long PDF text into searchable page-aware chunks', () => {
  const chunks = splitReferenceText(4, `${'alpha '.repeat(60)}${'beta '.repeat(60)}`);

  assert.ok(chunks.length > 1);
  assert.equal(chunks.every((chunk) => chunk.page === 4 && chunk.text.length <= 480), true);
  assert.match(chunks[0].text, /^alpha/);
});

test('turns OCR text into bounded semantic-search chunks and preserves page numbers', () => {
  const chunks = createOcrReferenceChunks([
    { page: 2, text: 'OCR recognized a paraphrased explanation of the correct concept.' },
    { page: 5, text: 'Another page contains a separate explanation for retrieval.' },
  ]);

  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks.map((chunk) => chunk.page), [2, 5]);
  assert.match(chunks[0].text, /paraphrased explanation/);
});

test('ranks the closest semantic passage and rejects low similarity matches', () => {
  const chunks = [
    { page: 1, text: 'Unrelated passage about biology.' },
    { page: 3, text: 'Solve the equation by isolating the variable.' },
  ];

  assert.deepEqual(
    rankSemanticReferenceMatch(chunks, [1, 0], [[0, 1], [1, 0]]),
    { ...chunks[1], similarity: 1 },
  );
  assert.equal(rankSemanticReferenceMatch(chunks, [1, 0], [[0, 1], [0.1, 0.99]]), null);
});

test('calls Google Gemini embeddings with the correct retrieval task types', async () => {
  let request: Parameters<NonNullable<Parameters<typeof createGoogleEmbeddingClient>[2]>>[0] | undefined;
  const embed = createGoogleEmbeddingClient(
    'test-api-key',
    'gemini-embedding-001',
    async (input) => {
      request = input;
      return { embeddings: [{ values: [0.1, 0.2] }, { values: [0.3, 0.4] }] };
    },
  );

  assert.deepEqual(await embed(['query: example', 'query: another']), [[0.1, 0.2], [0.3, 0.4]]);
  assert.deepEqual(request, {
    model: 'gemini-embedding-001',
    contents: ['example', 'another'],
    config: { taskType: 'RETRIEVAL_QUERY' },
  });
  assert.deepEqual(await embed(['passage: one', 'passage: two']), [[0.1, 0.2], [0.3, 0.4]]);
  assert.equal(request?.config?.taskType, 'RETRIEVAL_DOCUMENT');
});

test('requires a Gemini API key and rejects malformed embedding output', async () => {
  await assert.rejects(
    createGoogleEmbeddingClient('', 'gemini-embedding-001')(['query: test']),
    /GEMINI_API_KEY/,
  );
  await assert.rejects(
    createGoogleEmbeddingClient('test-api-key', 'gemini-embedding-001', async () => ({
      embeddings: [{ values: [0.1, 0.2] }],
    }))(['query: test', 'query: another']),
    /one valid embedding vector per input text/,
  );
});
