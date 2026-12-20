import { GoogleGenAI } from '@google/genai';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface SemanticReferenceChunk {
  page: number;
  text: string;
}

export interface SemanticReferenceMatch extends SemanticReferenceChunk {
  similarity: number;
}

export interface SemanticReferenceOcrPage {
  page: number;
  text: string;
}

type EmbeddingClient = (texts: string[]) => Promise<number[][]>;

const MAX_CHUNK_CHARACTERS = 480;
const MAX_REFERENCE_CHUNKS = 192;
const MAX_CACHED_DOCUMENTS = 4;
const MAX_OCR_REFERENCE_CHUNKS = 192;
const MIN_SEMANTIC_SIMILARITY = 0.55;
const embeddingCache = new Map<string, Promise<{ chunks: SemanticReferenceChunk[]; vectors: number[][] }>>();

const serviceError = (message: string, status = 503) =>
  Object.assign(new Error(message), { status });

export const splitReferenceText = (page: number, text: string): SemanticReferenceChunk[] => {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const chunks: SemanticReferenceChunk[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > MAX_CHUNK_CHARACTERS) {
      if (current) chunks.push({ page, text: current });
      current = '';
      for (let offset = 0; offset < word.length; offset += MAX_CHUNK_CHARACTERS) {
        chunks.push({ page, text: word.slice(offset, offset + MAX_CHUNK_CHARACTERS) });
      }
      continue;
    }

    const next = current ? `${current} ${word}` : word;
    if (next.length > MAX_CHUNK_CHARACTERS) {
      chunks.push({ page, text: current });
      current = word;
    } else {
      current = next;
    }
  }
  if (current) chunks.push({ page, text: current });
  return chunks.filter((chunk) => chunk.text.length >= 20);
};

export const createOcrReferenceChunks = (pages: SemanticReferenceOcrPage[]) => {
  const chunks = pages.flatMap(({ page, text }) => splitReferenceText(page, text));
  if (chunks.length <= MAX_OCR_REFERENCE_CHUNKS) return chunks;
  const stride = chunks.length / MAX_OCR_REFERENCE_CHUNKS;
  return Array.from(
    { length: MAX_OCR_REFERENCE_CHUNKS },
    (_, index) => chunks[Math.floor(index * stride)],
  );
};

export const extractSemanticReferenceChunks = async (pdfBytes: Buffer): Promise<SemanticReferenceChunk[]> => {
  const loadingTask = getDocument({
    data: new Uint8Array(pdfBytes),
    useSystemFonts: true,
  });
  const document = await loadingTask.promise;

  try {
    const chunks: SemanticReferenceChunk[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .flatMap((item) => 'str' in item && item.str.trim() ? [item.str.trim()] : [])
        .join(' ');
      chunks.push(...splitReferenceText(pageNumber, pageText));
      page.cleanup();
    }

    if (chunks.length <= MAX_REFERENCE_CHUNKS) return chunks;
    const stride = chunks.length / MAX_REFERENCE_CHUNKS;
    return Array.from(
      { length: MAX_REFERENCE_CHUNKS },
      (_, index) => chunks[Math.floor(index * stride)],
    );
  } finally {
    await loadingTask.destroy();
  }
};

type EmbedContentRequest = Parameters<GoogleGenAI['models']['embedContent']>[0];
type EmbedContent = (request: EmbedContentRequest) =>
  ReturnType<GoogleGenAI['models']['embedContent']>;

export const createGoogleEmbeddingClient = (
  apiKey = process.env.GEMINI_API_KEY?.trim(),
  model = process.env.GEMINI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-001',
  embedContent?: EmbedContent,
): EmbeddingClient => {
  const client = apiKey ? new GoogleGenAI({ apiKey }) : null;
  return async (texts) => {
    if (!embedContent && !client) {
      throw serviceError(
        'Semantic reference search is not configured. Set GEMINI_API_KEY on the server.',
      );
    }

    const requestEmbedding: EmbedContent = embedContent ?? ((request) => {
      if (!client) {
        throw serviceError(
          'Semantic reference search is not configured. Set GEMINI_API_KEY on the server.',
        );
      }
      return client.models.embedContent(request);
    });
    const isQuery = texts[0]?.startsWith('query:');
    const response = await requestEmbedding({
      model,
      contents: texts.map((text) => text.replace(/^(?:query|passage):\s*/, '')),
      config: { taskType: isQuery ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT' },
    });
    const vectors = response.embeddings?.map((embedding) => embedding.values ?? []);
    if (
      !vectors ||
      vectors.length !== texts.length ||
      vectors.some((vector) =>
        vector.length === 0 ||
        vector.some((value) => typeof value !== 'number' || !Number.isFinite(value))
      )
    ) {
      throw serviceError('Google Gemini did not return one valid embedding vector per input text.', 502);
    }
    return vectors;
  };
};

const cosineSimilarity = (left: number[], right: number[]) => {
  if (left.length !== right.length) return -1;
  let dotProduct = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < left.length; index += 1) {
    dotProduct += left[index] * right[index];
    leftMagnitude += left[index] ** 2;
    rightMagnitude += right[index] ** 2;
  }
  if (leftMagnitude === 0 || rightMagnitude === 0) return -1;
  return dotProduct / Math.sqrt(leftMagnitude * rightMagnitude);
};

export const rankSemanticReferenceMatch = (
  chunks: SemanticReferenceChunk[],
  queryVector: number[],
  chunkVectors: number[][],
): SemanticReferenceMatch | null => {
  let bestMatch: SemanticReferenceMatch | null = null;
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const similarity = cosineSimilarity(queryVector, chunkVectors[index] || []);
    if (!bestMatch || similarity > bestMatch.similarity) {
      bestMatch = { ...chunk, similarity };
    }
  }
  if (!bestMatch || bestMatch.similarity < MIN_SEMANTIC_SIMILARITY) return null;
  return bestMatch;
};

const getCachedReferenceEmbeddings = async (
  storageKey: string,
  pdfBytes: Buffer,
  embed: EmbeddingClient,
) => {
  let cached = embeddingCache.get(storageKey);
  if (!cached) {
    cached = (async () => {
      const chunks = await extractSemanticReferenceChunks(pdfBytes);
      if (chunks.length === 0) return { chunks, vectors: [] };
      const vectors: number[][] = [];
      for (let offset = 0; offset < chunks.length; offset += 48) {
        const batch = chunks.slice(offset, offset + 48);
        vectors.push(...await embed(batch.map((chunk) => `passage: ${chunk.text}`)));
      }
      return { chunks, vectors };
    })();
    embeddingCache.set(storageKey, cached);
    while (embeddingCache.size > MAX_CACHED_DOCUMENTS) {
      const oldestKey = embeddingCache.keys().next().value;
      if (oldestKey === undefined) break;
      embeddingCache.delete(oldestKey);
    }
  } else {
    embeddingCache.delete(storageKey);
    embeddingCache.set(storageKey, cached);
  }

  try {
    return await cached;
  } catch (error) {
    if (embeddingCache.get(storageKey) === cached) embeddingCache.delete(storageKey);
    throw error;
  }
};

export const searchSemanticReference = async (
  storageKey: string,
  pdfBytes: Buffer,
  query: string,
  ocrPages: SemanticReferenceOcrPage[] = [],
): Promise<SemanticReferenceMatch | null> => {
  const embed = createGoogleEmbeddingClient();
  const cached = await getCachedReferenceEmbeddings(storageKey, pdfBytes, embed);
  let { chunks, vectors } = cached;
  if (chunks.length === 0 && ocrPages.length > 0) {
    chunks = createOcrReferenceChunks(ocrPages);
    vectors = [];
    for (let offset = 0; offset < chunks.length; offset += 48) {
      const batch = chunks.slice(offset, offset + 48);
      vectors.push(...await embed(batch.map((chunk) => `passage: ${chunk.text}`)));
    }
  }
  if (chunks.length === 0) return null;
  const [queryVector] = await embed([`query: ${query.trim()}`]);
  return rankSemanticReferenceMatch(chunks, queryVector, vectors);
};
