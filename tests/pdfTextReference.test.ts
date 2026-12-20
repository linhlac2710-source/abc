import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findMatchingOcrWordIndexes,
  findMatchingPdfTextSpanIndexes,
  type OcrWord,
} from '../src/utils/pdfTextReference';

const span = (str: string) => ({
  str,
  transform: [1, 0, 0, 1, 0, 0],
  width: str.length,
});

test('finds a quoted answer across multiple PDF text spans', () => {
  const spans = [
    span('Câu 1. Giải phương trình'),
    span('2x + 4 = 10'),
    span('Kết luận: x = 3.'),
  ];

  assert.deepEqual(
    findMatchingPdfTextSpanIndexes(spans, '2X + 4 = 10 Kết luận: x = 3.'),
    [1, 2],
  );
});

test('normalizes unicode and spacing while finding a PDF text excerpt', () => {
  assert.deepEqual(
    findMatchingPdfTextSpanIndexes([span('Điểm: A + B = C')], '  điểm:   a + b = c '),
    [0],
  );
});

test('returns no matches when the excerpt is absent', () => {
  assert.deepEqual(
    findMatchingPdfTextSpanIndexes([span('Đáp án là x = 3')], 'x = 4'),
    [],
  );
});

test('finds OCR word boxes for scan excerpts while ignoring punctuation', () => {
  const words: OcrWord[] = ['Đáp', 'án:', 'x', '=', '3.', 'Kết', 'luận']
    .map((text, index) => ({
      text,
      bbox: { x0: index * 10, y0: 0, x1: index * 10 + 8, y1: 10 },
    }));

  assert.deepEqual(
    findMatchingOcrWordIndexes(words, 'x = 3 Kết luận'),
    [2, 3, 4, 5, 6],
  );
});

test('tolerates a small OCR spelling error in a longer excerpt', () => {
  const words: OcrWord[] = [
    'criterion', 'requires', 'correct', 'method', 'and',
    'final', 'answer', 'with', 'clear', 'reasoning',
  ].map((text, index) => ({
    text,
    bbox: { x0: index * 10, y0: 0, x1: index * 10 + 8, y1: 10 },
  }));

  assert.deepEqual(
    findMatchingOcrWordIndexes(words, 'criterion requires correct method and final answer with clear reasonlng'),
    words.map((_, index) => index),
  );
});

test('does not match an OCR excerpt that is only part of a larger word', () => {
  assert.deepEqual(
    findMatchingOcrWordIndexes([{
      text: 'answer',
      bbox: { x0: 0, y0: 0, x1: 10, y1: 10 },
    }], 'ans'),
    [],
  );
});

test('matches Vietnamese OCR when the scan loses accented glyphs', () => {
  const ocrTokens = [
    '??p', '?n', 'ch?nh', 'x?c', 'l?', 'ph??ng', 'tr?nh',
    'x', 'b?ng', '3v?', 'k?t', 'lu?n', '??ng.',
  ];
  const words: OcrWord[] = ocrTokens.map((text, index) => ({
    text,
    bbox: { x0: index * 10, y0: 0, x1: index * 10 + 8, y1: 10 },
  }));

  assert.deepEqual(
    findMatchingOcrWordIndexes(
      words,
      'Đáp án chính xác là phương trình x bằng 3 và kết luận đúng.',
    ),
    words.map((_, index) => index),
  );
});

test('matches a short exact OCR excerpt without requiring a long phrase', () => {
  const words: OcrWord[] = ['x', '=', '3', 'và', 'kết', 'luận']
    .map((text, index) => ({
      text,
      bbox: { x0: index * 10, y0: 0, x1: index * 10 + 8, y1: 10 },
    }));

  assert.deepEqual(findMatchingOcrWordIndexes(words, 'x = 3'), [0, 1, 2]);
});

test('matches excerpts that bridge several PDF spans without losing the span index order', () => {
  const spans = [
    span('Đáp án: '),
    span('x = 3'),
    span(' và kết luận đúng.'),
  ];

  assert.deepEqual(findMatchingPdfTextSpanIndexes(spans, 'x = 3 và kết luận đúng'), [1, 2]);
});

test('locates semantic passages in PDF text even when punctuation and diacritics differ', () => {
  const spans = [
    span('Định lý cơ bản — đổi biến:'),
    span('x + 1 = 5; kết quả x là 4.'),
  ];

  assert.deepEqual(
    findMatchingPdfTextSpanIndexes(spans, 'Dinh ly co ban doi bien x 1 5 ket qua x la 4'),
    [0, 1],
  );
});
