import React, { useEffect, useRef, useState } from 'react';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import workerScriptUrl from 'tesseract.js/dist/worker.min.js?url';
import ocrCoreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import { createWorker, OEM, PSM, type Worker as OcrWorker } from 'tesseract.js';
import {
  findMatchingOcrWordIndexes,
  findMatchingPdfTextSpanIndexes,
  type OcrWord,
  type PdfTextSpan,
} from '../../utils/pdfTextReference';
import type { SemanticReferenceMatch } from '../../types';

interface SemanticOcrPage {
  page: number;
  text: string;
}

interface PdfHighlightPreviewProps {
  url: string;
  page: number | null;
  excerpt: string;
  title: string;
  semanticSearch?: (
    excerpt: string,
    page: number | null,
    ocrPages?: SemanticOcrPage[],
  ) => Promise<SemanticReferenceMatch | null>;
}

interface HighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PageLayout {
  width: number;
  height: number;
  highlights: HighlightRect[];
}

interface NormalizedHighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const PdfHighlightPreview: React.FC<PdfHighlightPreviewProps> = ({
  url,
  page: requestedPage,
  excerpt,
  title,
  semanticSearch,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ocrWorkerRef = useRef<OcrWorker | null>(null);
  const ocrWorkerPromiseRef = useRef<Promise<OcrWorker> | null>(null);
  const [pageNumber, setPageNumber] = useState<number | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [pageLayout, setPageLayout] = useState<PageLayout | null>(null);
  const [loading, setLoading] = useState(true);
  const [highlightFound, setHighlightFound] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [semanticSimilarity, setSemanticSimilarity] = useState<number | null>(null);

  const getOcrWorker = () => {
    if (ocrWorkerRef.current) return Promise.resolve(ocrWorkerRef.current);
    if (!ocrWorkerPromiseRef.current) {
      ocrWorkerPromiseRef.current = createWorker('eng+vie', OEM.LSTM_ONLY, {
        workerPath: workerScriptUrl,
        corePath: ocrCoreUrl,
        cacheMethod: 'write',
        gzip: true,
      })
        .then((worker) => {
          ocrWorkerRef.current = worker;
          return worker;
        })
        .catch((workerError: unknown) => {
          ocrWorkerPromiseRef.current = null;
          throw workerError;
        });
    }
    return ocrWorkerPromiseRef.current;
  };

  useEffect(() => () => {
    const workerPromise = ocrWorkerPromiseRef.current;
    if (workerPromise) {
      void workerPromise.then((worker) => worker.terminate()).catch(() => undefined);
    } else {
      void ocrWorkerRef.current?.terminate();
    }
    ocrWorkerRef.current = null;
    ocrWorkerPromiseRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let pdfDocument: import('pdfjs-dist').PDFDocumentProxy | null = null;
    let loadingTask: import('pdfjs-dist').PDFDocumentLoadingTask | null = null;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;
    let animationFrame = 0;

    const loadPdf = async () => {
      try {
        setLoading(true);
        setError(null);
        setPageLayout(null);
        setHighlightFound(false);
        setOcrStatus(null);
        setSemanticSimilarity(null);

        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        loadingTask = pdfjs.getDocument({ url });
        pdfDocument = await loadingTask.promise;
        if (cancelled) return;
        setPageCount(pdfDocument.numPages);

        const preferredPage = requestedPage &&
          requestedPage >= 1 &&
          requestedPage <= pdfDocument.numPages
          ? requestedPage
          : null;
        const pageOrder = preferredPage
          ? [preferredPage, ...Array.from(
            { length: pdfDocument.numPages },
            (_, index) => index + 1,
          ).filter((number) => number !== preferredPage)]
          : Array.from({ length: pdfDocument.numPages }, (_, index) => index + 1);

        let selectedPage: import('pdfjs-dist').PDFPageProxy | null = null;
        let selectedPageNumber = preferredPage ?? 1;
        let selectedSpans: PdfTextSpan[] = [];
        let selectedIndexes: number[] = [];
        let selectedOcrRects: NormalizedHighlightRect[] = [];
        let fallbackNote: string | null = null;
        let semanticMatch: SemanticReferenceMatch | null = null;
        let hasSearchableText = false;

        for (const candidatePage of pageOrder) {
          const candidate = await pdfDocument.getPage(candidatePage);
          const textContent = await candidate.getTextContent();
          const spans: PdfTextSpan[] = textContent.items.flatMap((item) =>
            'str' in item && 'transform' in item && 'width' in item
              ? [{ str: item.str, transform: item.transform, width: item.width }]
              : []
          );
          if (spans.some((span) => span.str.trim())) hasSearchableText = true;
          const matchingIndexes = findMatchingPdfTextSpanIndexes(spans, excerpt);
          if (matchingIndexes.length > 0) {
            selectedPage = candidate;
            selectedPageNumber = candidatePage;
            selectedSpans = spans;
            selectedIndexes = matchingIndexes;
            break;
          }
          if (candidatePage === preferredPage) {
            selectedPage = candidate;
            selectedSpans = spans;
          }
        }

        if (!selectedPage) {
          selectedPage = await pdfDocument.getPage(selectedPageNumber);
          const textContent = await selectedPage.getTextContent();
          selectedSpans = textContent.items.flatMap((item) =>
            'str' in item && 'transform' in item && 'width' in item
              ? [{ str: item.str, transform: item.transform, width: item.width }]
              : []
          );
        }

        if (selectedIndexes.length === 0 && semanticSearch) {
          setOcrStatus('Không tìm thấy trích dẫn chính xác; đang tìm đoạn gần nghĩa...');
          try {
            semanticMatch = await semanticSearch(excerpt, requestedPage);
            if (cancelled) return;
            if (semanticMatch) {
              selectedPage = await pdfDocument.getPage(semanticMatch.page);
              selectedPageNumber = semanticMatch.page;
              const textContent = await selectedPage.getTextContent();
              selectedSpans = textContent.items.flatMap((item) =>
                'str' in item && 'transform' in item && 'width' in item
                  ? [{ str: item.str, transform: item.transform, width: item.width }]
                  : []
              );
              selectedIndexes = findMatchingPdfTextSpanIndexes(selectedSpans, semanticMatch.text);
              setSemanticSimilarity(semanticMatch.similarity);
              setOcrStatus(
                `Gợi ý gần nghĩa ở trang ${semanticMatch.page}; đây không phải trích dẫn khớp nguyên văn.`,
              );
            } else {
              fallbackNote = 'Tìm kiếm ngữ nghĩa chưa tìm thấy đoạn đủ tương đồng.';
            }
          } catch (semanticError) {
            fallbackNote = semanticError instanceof Error
              ? `Tìm kiếm ngữ nghĩa chưa khả dụng: ${semanticError.message}`
              : 'Tìm kiếm ngữ nghĩa chưa khả dụng.';
          }
        }

        if (selectedIndexes.length === 0) {
          try {
            setOcrStatus(fallbackNote
              ? `${fallbackNote} Đang thử OCR...`
              : 'Đang khởi tạo OCR trong trình duyệt...');
            const worker = await getOcrWorker();
            await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
            const ocrPages: SemanticOcrPage[] = [];
            const ocrResultsByPage = new Map<number, {
              page: import('pdfjs-dist').PDFPageProxy;
              viewport: import('pdfjs-dist').PageViewport;
              words: OcrWord[];
            }>();
            let ocrCharacterCount = 0;

            for (let pageIndex = 0; pageIndex < pageOrder.length; pageIndex += 1) {
              const candidatePageNumber: number = pageOrder[pageIndex];
              setOcrStatus(`Đang quét OCR trang ${candidatePageNumber}/${pdfDocument.numPages}...`);
              const candidatePdfPage: import('pdfjs-dist').PDFPageProxy = candidatePageNumber === selectedPageNumber && selectedPage
                ? selectedPage
                : await pdfDocument.getPage(candidatePageNumber);
              const baseOcrViewport = candidatePdfPage.getViewport({ scale: 1 });
              const ocrScale = Math.min(
                2,
                2400 / baseOcrViewport.width,
                3200 / baseOcrViewport.height,
              );
              const ocrViewport = candidatePdfPage.getViewport({ scale: ocrScale });
              const ocrCanvas = document.createElement('canvas');
              ocrCanvas.width = Math.ceil(ocrViewport.width);
              ocrCanvas.height = Math.ceil(ocrViewport.height);
              const ocrContext = ocrCanvas.getContext('2d');
              if (!ocrContext) throw new Error('Không thể khởi tạo canvas OCR.');

              const pageRenderTask = candidatePdfPage.render({
                canvas: ocrCanvas,
                canvasContext: ocrContext,
                viewport: ocrViewport,
              });
              await pageRenderTask.promise;
              if (cancelled) return;

              const recognition = await worker.recognize(ocrCanvas, {}, { blocks: true });
              const words: OcrWord[] = (recognition.data.blocks || []).flatMap((block) =>
                block.paragraphs.flatMap((paragraph) =>
                  paragraph.lines.flatMap((line) =>
                    line.words.map((word) => ({
                      text: word.text,
                      bbox: word.bbox,
                    }))
                  )
                )
              );
              const ocrText = words.map((word) => word.text).join(' ');
              if (ocrText && ocrCharacterCount < 100_000) {
                const text = ocrText.slice(0, 100_000 - ocrCharacterCount);
                ocrPages.push({ page: candidatePageNumber, text });
                ocrCharacterCount += text.length;
              }
              ocrResultsByPage.set(candidatePageNumber, {
                page: candidatePdfPage,
                viewport: ocrViewport,
                words,
              });
              const matchingWordIndexes = findMatchingOcrWordIndexes(words, excerpt);
              ocrCanvas.width = 0;
              ocrCanvas.height = 0;

              if (matchingWordIndexes.length > 0) {
                selectedPage = candidatePdfPage;
                selectedPageNumber = candidatePageNumber;
                selectedSpans = [];
                selectedIndexes = [];
                semanticMatch = null;
                setSemanticSimilarity(null);
                selectedOcrRects = matchingWordIndexes.map((wordIndex) => {
                  const { x0, y0, x1, y1 } = words[wordIndex].bbox;
                  return {
                    left: x0 / ocrViewport.width,
                    top: y0 / ocrViewport.height,
                    width: (x1 - x0) / ocrViewport.width,
                    height: (y1 - y0) / ocrViewport.height,
                  };
                });
                setOcrStatus(
                  `Đã tìm thấy trích dẫn bằng OCR ở trang ${candidatePageNumber}.` +
                  (fallbackNote ? ` ${fallbackNote}` : ''),
                );
                break;
              }

              if (candidatePageNumber === preferredPage) selectedPage = candidatePdfPage;
              if (pageIndex === pageOrder.length - 1) {
                setOcrStatus(
                  `${fallbackNote ? `${fallbackNote} ` : ''}OCR không tìm thấy đoạn trích trong PDF. Hãy kiểm tra ảnh scan và nội dung trích dẫn.`,
                );
              }
            }

            if (
              selectedOcrRects.length === 0 &&
              !hasSearchableText &&
              ocrPages.length > 0 &&
              semanticSearch
            ) {
              setOcrStatus('OCR không khớp nguyên văn; đang tìm đoạn gần nghĩa trong văn bản đã nhận dạng...');
              try {
                semanticMatch = await semanticSearch(excerpt, requestedPage, ocrPages);
                if (cancelled) return;
                if (semanticMatch) {
                  const ocrResult = ocrResultsByPage.get(semanticMatch.page);
                  if (ocrResult) {
                    const matchedWordIndexes = findMatchingOcrWordIndexes(
                      ocrResult.words,
                      semanticMatch.text,
                    );
                    if (matchedWordIndexes.length > 0) {
                      selectedPage = ocrResult.page;
                      selectedPageNumber = semanticMatch.page;
                      selectedOcrRects = matchedWordIndexes.map((wordIndex) => {
                        const { x0, y0, x1, y1 } = ocrResult.words[wordIndex].bbox;
                        return {
                          left: x0 / ocrResult.viewport.width,
                          top: y0 / ocrResult.viewport.height,
                          width: (x1 - x0) / ocrResult.viewport.width,
                          height: (y1 - y0) / ocrResult.viewport.height,
                        };
                      });
                      setSemanticSimilarity(semanticMatch.similarity);
                      setOcrStatus(
                        `Gợi ý gần nghĩa trong văn bản OCR ở trang ${semanticMatch.page}; hãy tự kiểm tra nội dung.`,
                      );
                    }
                  }
                } else {
                  fallbackNote = 'AI không tìm thấy đoạn đủ tương đồng trong văn bản OCR.';
                }
              } catch (semanticError) {
                fallbackNote = semanticError instanceof Error
                  ? `Tìm kiếm ngữ nghĩa từ OCR chưa khả dụng: ${semanticError.message}`
                  : 'Tìm kiếm ngữ nghĩa từ OCR chưa khả dụng.';
              }
              if (selectedOcrRects.length === 0) {
                setOcrStatus(
                  `${fallbackNote ? `${fallbackNote} ` : ''}OCR không tìm thấy đoạn trích trong PDF. Hãy kiểm tra ảnh scan và nội dung trích dẫn.`,
                );
              }
            }
          } catch (ocrError) {
            if (!cancelled) {
              setOcrStatus(`Không thể hoàn tất OCR: ${ocrError instanceof Error ? ocrError.message : String(ocrError)}`);
            }
          }
        }
        if (cancelled) return;
        if (!selectedPage) throw new Error('Không xác định được trang PDF cần hiển thị.');

        setPageNumber(selectedPageNumber);
        setHighlightFound(selectedIndexes.length > 0 || selectedOcrRects.length > 0);
        setLoading(false);

        const page = selectedPage;
        const baseViewport = page.getViewport({ scale: 1 });
        const draw = () => {
          if (cancelled || !containerRef.current || !canvasRef.current) return;
          if (renderTask) renderTask.cancel();

          const availableWidth = Math.max(240, containerRef.current.clientWidth - 24);
          const scale = Math.min(1.75, availableWidth / baseViewport.width);
          const viewport = page.getViewport({ scale });
          const canvas = canvasRef.current;
          const context = canvas.getContext('2d');
          if (!context) {
            setError('Không thể khởi tạo vùng hiển thị PDF.');
            return;
          }

          const pixelRatio = window.devicePixelRatio || 1;
          canvas.width = Math.ceil(viewport.width * pixelRatio);
          canvas.height = Math.ceil(viewport.height * pixelRatio);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;
          context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

          const transform = viewport.transform;
          const highlights = selectedOcrRects.length > 0
            ? selectedOcrRects.map((rect) => ({
              left: rect.left * viewport.width,
              top: rect.top * viewport.height,
              width: rect.width * viewport.width,
              height: rect.height * viewport.height,
            }))
            : selectedIndexes.map((spanIndex) => {
              const span = selectedSpans[spanIndex];
              const matrix = span.transform;
              const x = transform[0] * matrix[4] + transform[2] * matrix[5] + transform[4];
              const baselineY = transform[1] * matrix[4] + transform[3] * matrix[5] + transform[5];
              const fontHeight = Math.hypot(
                transform[0] * matrix[2] + transform[2] * matrix[3],
                transform[1] * matrix[2] + transform[3] * matrix[3],
              );
              return {
                left: x,
                top: baselineY - fontHeight,
                width: Math.max(span.width * scale, fontHeight * 0.4),
                height: Math.max(fontHeight, 4),
              };
            });
          setPageLayout({ width: viewport.width, height: viewport.height, highlights });

          renderTask = page.render({ canvas, canvasContext: context, viewport });
          void renderTask.promise.catch((renderError: unknown) => {
            if (
              cancelled ||
              (renderError instanceof Error && renderError.name === 'RenderingCancelledException')
            ) return;
            setError(renderError instanceof Error ? renderError.message : String(renderError));
          });
        };

        resizeObserver = new ResizeObserver(draw);
        resizeObserver.observe(containerRef.current as HTMLDivElement);
        animationFrame = window.requestAnimationFrame(draw);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : String(loadError));
          setLoading(false);
        }
      }
    };

    void loadPdf();
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      renderTask?.cancel();
      void loadingTask?.destroy();
    };
  }, [excerpt, requestedPage, url]);

  return (
    <div ref={containerRef} className="min-h-0 flex-1 overflow-auto bg-slate-200 p-3">
      {loading && (
        <p className="p-3 text-sm text-slate-600">
          {ocrStatus || 'Đang tìm và hiển thị phần cần đối chiếu...'}
        </p>
      )}
      {error && <p className="p-3 text-sm text-rose-700" role="alert">{error}</p>}
      {!loading && !error && !highlightFound && (
        <p className="mx-auto mb-3 max-w-2xl rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          {ocrStatus || 'Không tìm thấy đoạn trích trong PDF. Hãy kiểm tra ảnh scan và nội dung trích dẫn.'}
        </p>
      )}
      {!loading && !error && highlightFound && ocrStatus && (
        <p className="mx-auto mb-3 max-w-2xl rounded border border-emerald-300 bg-emerald-50 p-2 text-xs text-emerald-900">
          {ocrStatus}
        </p>
      )}
      {!loading && !error && semanticSimilarity !== null && (
        <p className="mx-auto mb-3 max-w-2xl rounded border border-violet-300 bg-violet-50 p-2 text-xs text-violet-900">
          Gợi ý ngữ nghĩa · độ tương đồng {Math.round(semanticSimilarity * 100)}%. Đây là đoạn có ý gần nhất do AI tìm được, không phải xác nhận đáp án đúng.
        </p>
      )}
      {!loading && !error && pageNumber && (
        <div className="mx-auto mb-3 w-fit bg-white shadow-md">
          <div
            className="relative"
            style={{
              width: pageLayout?.width,
              height: pageLayout?.height,
            }}
          >
            <canvas ref={canvasRef} aria-label={`${title}, trang ${pageNumber}`} />
            {pageLayout?.highlights.map((highlight, index) => (
              <span
                key={`${pageNumber}-${index}`}
                className="pointer-events-none absolute bg-yellow-300/60 outline outline-1 outline-yellow-600/50"
                style={{
                  left: highlight.left,
                  top: highlight.top,
                  width: highlight.width,
                  height: highlight.height,
                }}
              />
            ))}
          </div>
          <p className="border-t border-slate-200 px-3 py-1 text-center text-[10px] text-slate-500">
            Trang {pageNumber}{pageCount ? ` / ${pageCount}` : ''}
          </p>
        </div>
      )}
    </div>
  );
};
