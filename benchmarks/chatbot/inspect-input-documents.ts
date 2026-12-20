import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { splitTextIntoChunks } from '../../src/server/lessonDocumentStorage';

const root = path.resolve('benchmarks/chatbot/input-documents/primary-course');
const outputDirectory = path.resolve('benchmarks/chatbot/results');

const sha256 = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');

const normalizeForDuplicateCheck = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

const collectPdfFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectPdfFiles(entryPath);
    return entry.isFile() ? [entryPath] : [];
  }));
  return paths.flat().filter((filePath) => filePath.toLowerCase().endsWith('.pdf')).sort();
};

const extractPdf = async (filePath: string) => {
  const bytes = await readFile(filePath);
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;
  const pages: Array<{
    pageNumber: number;
    text: string;
    characterCount: number;
    imageOperators: number;
    hasFormulaCues: boolean;
    hasTableCues: boolean;
  }> = [];
  const pageTexts: string[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      const operatorList = await page.getOperatorList();
      const imageOperators = operatorList.fnArray.filter((operator) =>
        operator === OPS.paintImageXObject ||
        operator === OPS.paintInlineImageXObject ||
        operator === OPS.paintImageMaskXObject
      ).length;
      pages.push({
        pageNumber,
        text,
        characterCount: text.length,
        imageOperators,
        hasFormulaCues: /[=√∑∫≤≥≠±×÷^_]|\\(?:frac|sqrt|sum|int)\b/.test(text),
        hasTableCues: /(?:\t|\|{1,})/.test(text),
      });
      if (text) pageTexts.push(`Page ${pageNumber}\n${text}`);
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }

  const extractedText = pageTexts.join('\n\n');
  const chunks = splitTextIntoChunks(extractedText);
  const chunkRecords = chunks.map((chunk, index) => {
    const pageMarkers = [...chunk.text.matchAll(/\bPage\s+(\d+)\b/g)]
      .map((match) => Number(match[1]));
    const ending = chunk.text.trim().slice(-1);
    const endsAtSentenceBoundary = /[.!?。！？:;»”’)]/.test(ending);
    return {
      chunkId: chunk.id,
      chunkIndex: index,
      documentId: null,
      fileName: path.basename(filePath),
      text: chunk.text,
      characterCount: chunk.text.length,
      expectedPageNumbers: [...new Set(pageMarkers)],
      pageMappingStatus: pageMarkers.length > 0 ? 'EXTRACTED_PAGE_MARKER' : 'NOT_RECOVERABLE_FROM_CHUNK',
      endsAtSentenceBoundary,
      sentenceBoundaryAssessment: endsAtSentenceBoundary
        ? 'LIKELY_BOUNDARY'
        : 'REVIEW_REQUIRED',
      hasFormulaCues: /[=√∑∫≤≥≠±×÷^_]|\\(?:frac|sqrt|sum|int)\b/.test(chunk.text),
      hasTableCues: /(?:\t|\|{1,})/.test(chunk.text),
    };
  });

  const documentStats = await stat(filePath);
  const normalizedChunks = chunkRecords.map((chunk) => normalizeForDuplicateCheck(chunk.text));
  const duplicateCount = normalizedChunks.length - new Set(normalizedChunks).size;
  const formulaPageCount = pages.filter((page) => page.hasFormulaCues).length;
  const tablePageCount = pages.filter((page) => page.hasTableCues).length;
  const imagePageCount = pages.filter((page) => page.imageOperators > 0).length;
  const noTextPages = pages.filter((page) => page.characterCount === 0).map((page) => page.pageNumber);
  const vietnameseDiacritics = (extractedText.match(/[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/gi) || []).length;

  return {
    document: {
      fileName: path.basename(filePath),
      relativePath: path.relative(process.cwd(), filePath),
      format: 'pdf',
      byteSize: documentStats.size,
      sha256: sha256(bytes),
      pageCount: pdf.numPages,
      extractedCharacterCount: extractedText.length,
      imagePagesWithPaintOperators: imagePageCount,
      formulaCuePages: formulaPageCount,
      tableCuePages: tablePageCount,
      languageAssessment: vietnameseDiacritics > 0 ? 'Vietnamese cues detected; manual review required' : 'Undetermined; manual review required',
      textLayerPageCount: pages.filter((page) => page.characterCount > 0).length,
      pagesWithoutExtractableText: noTextPages,
      formulaAssessment: formulaPageCount > 0 ? `Formula-like characters detected on ${formulaPageCount} pages; visual check required` : 'No formula cues detected; visual check still required',
      tableAssessment: tablePageCount > 0 ? `Tabular delimiters detected on ${tablePageCount} pages; visual check required` : 'No reliable table cues detected; visual check still required',
      imageAssessment: imagePageCount > 0 ? `Image paint operators detected on ${imagePageCount} pages; image content is not OCR-extracted` : 'No image paint operators detected',
      extractionStatus: extractedText.length > 0 ? 'TEXT_EXTRACTED' : 'NO_TEXT_EXTRACTED',
      chunkCount: chunkRecords.length,
      averageChunkLength: chunkRecords.length
        ? Number((chunkRecords.reduce((sum, chunk) => sum + chunk.characterCount, 0) / chunkRecords.length).toFixed(2))
        : 0,
      minimumChunkLength: chunkRecords.length ? Math.min(...chunkRecords.map((chunk) => chunk.characterCount)) : 0,
      maximumChunkLength: chunkRecords.length ? Math.max(...chunkRecords.map((chunk) => chunk.characterCount)) : 0,
      duplicateChunkCount: duplicateCount,
      emptyChunkCount: chunkRecords.filter((chunk) => chunk.characterCount === 0).length,
      chunksWithPotentialSentenceCut: chunkRecords.filter((chunk) => !chunk.endsAtSentenceBoundary).length,
      caveat: 'Sentence-boundary and formula/table flags are heuristics, not correctness judgments.',
    },
    pages,
    extractedText,
    chunks: chunkRecords,
  };
};

const main = async () => {
  await mkdir(outputDirectory, { recursive: true });
  const files = await collectPdfFiles(root);
  const documents = [];
  const allChunks = [];
  const failures = [];

  for (const filePath of files) {
    try {
      const result = await extractPdf(filePath);
      documents.push(result.document);
      allChunks.push(...result.chunks);
      const safeName = `${sha256(filePath).slice(0, 12)}.extracted.json`;
      await writeFile(path.join(outputDirectory, safeName), JSON.stringify({
        fileName: result.document.fileName,
        relativePath: result.document.relativePath,
        pages: result.pages,
        extractedText: result.extractedText,
        chunks: result.chunks,
      }, null, 2), 'utf8');
    } catch (error) {
      failures.push({
        fileName: path.basename(filePath),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const totalCharacters = documents.reduce((sum, document) => sum + document.extractedCharacterCount, 0);
  const documentInventory = {
    status: files.length === 0 ? 'BLOCKED' : failures.length ? 'PARTIAL' : 'COMPLETE',
    generatedAt: new Date().toISOString(),
    courseScope: 'primary-course only',
    sourceDirectory: path.relative(process.cwd(), root),
    documentCount: documents.length,
    totalPages: documents.reduce((sum, document) => sum + document.pageCount, 0),
    totalExtractedCharacters: totalCharacters,
    totals: {
      pagesWithoutExtractableText: documents.reduce(
        (sum, document) => sum + document.pagesWithoutExtractableText.length,
        0,
      ),
      imagePagesWithPaintOperators: documents.reduce(
        (sum, document) => sum + document.imagePagesWithPaintOperators,
        0,
      ),
      formulaCuePages: documents.reduce((sum, document) => sum + document.formulaCuePages, 0),
      tableCuePages: documents.reduce((sum, document) => sum + document.tableCuePages, 0),
    },
    documents,
    failures,
    secondaryCourseAuthorizationChecks: 'NOT_EVALUATED',
    aiCallsPerformed: 0,
  };
  const duplicateCount = allChunks.length - new Set(allChunks.map((chunk) =>
    normalizeForDuplicateCheck(chunk.text)
  )).size;
  const chunkInventory = {
    status: files.length === 0 ? 'BLOCKED' : failures.length ? 'PARTIAL' : 'COMPLETE',
    generatedAt: new Date().toISOString(),
    courseScope: 'primary-course only',
    algorithm: 'splitTextIntoChunks from src/server/lessonDocumentStorage.ts',
    configuration: {
      maximumCharacters: 1200,
      preferredBreak: '\\n\\n',
      preferredBreakMinimumOffset: 700,
      overlap: 0,
    },
    totals: {
      documents: documents.length,
      chunks: allChunks.length,
      emptyChunks: allChunks.filter((chunk) => chunk.characterCount === 0).length,
      duplicateChunks: duplicateCount,
      averageLength: allChunks.length
        ? Number((allChunks.reduce((sum, chunk) => sum + chunk.characterCount, 0) / allChunks.length).toFixed(2))
        : 0,
      minimumLength: allChunks.length ? Math.min(...allChunks.map((chunk) => chunk.characterCount)) : 0,
      maximumLength: allChunks.length ? Math.max(...allChunks.map((chunk) => chunk.characterCount)) : 0,
      potentialSentenceCuts: allChunks.filter((chunk) => !chunk.endsAtSentenceBoundary).length,
    },
    duplicateDetection: 'NFKC, lowercase and whitespace normalization; exact equality only',
    chunks: allChunks,
    databaseWrites: 0,
    aiCallsPerformed: 0,
  };

  await writeFile(path.join(outputDirectory, 'document-inventory.json'), JSON.stringify(documentInventory, null, 2), 'utf8');
  await writeFile(path.join(outputDirectory, 'chunk-inventory.json'), JSON.stringify(chunkInventory, null, 2), 'utf8');
  console.log(JSON.stringify({
    status: documentInventory.status,
    documents: documentInventory.documentCount,
    pages: documentInventory.totalPages,
    extractedCharacters: documentInventory.totalExtractedCharacters,
    chunks: chunkInventory.totals.chunks,
    failures: failures.length,
    aiCalls: 0,
    databaseWrites: 0,
  }, null, 2));
};

await main();
