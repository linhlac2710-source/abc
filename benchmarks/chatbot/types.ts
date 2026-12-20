export type QuestionType =
  | 'definition'
  | 'explanation'
  | 'comparison'
  | 'application'
  | 'multi_source'
  | 'formula_table'
  | 'out_of_scope';

export type DatasetSplit = 'development' | 'test' | 'excluded';

export interface GoldenQuestion {
  questionId: string;
  courseId: string;
  question: string;
  questionType: QuestionType;
  difficulty: 'easy' | 'medium' | 'hard';
  expectedAnswer: string;
  expectedKeyPoints: string[];
  expectedSourceDocuments?: string[];
  expectedChunkIds?: string[];
  expectedDocumentIds: number[];
  expectedEvidence: string[];
  expectedPageNumbers: Array<number | null>;
  answerable: boolean;
  reviewStatus: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  datasetSplit: DatasetSplit;
}

export interface GoldenDataset {
  datasetId: string;
  version: string;
  split: { development: number; test: number };
  questions: GoldenQuestion[];
}

export type EvaluationMode = 'retrieval-only' | 'oracle-context' | 'end-to-end';

export interface BenchmarkConfig {
  dataset: string;
  mode: EvaluationMode;
  repeats: number;
  courseId?: string;
  questionIds?: string[];
  concurrency: number;
  maxCalls: number;
  maxTokens: number;
  maxBudgetUsd: number;
  dryRun: boolean;
  resume: boolean;
  outputDir: string;
  baseUrl: string;
  authToken?: string;
}

export interface RetrievedChunk {
  chunkId: string;
  documentId: number;
  documentName: string;
  lessonId: number;
  chunkIndex: number;
  text: string;
  similarity: number;
}

export interface BenchmarkRunRecord {
  runId: string;
  questionId: string;
  repeatIndex: number;
  question: string;
  mode: EvaluationMode;
  generatedAnswer: string;
  retrievedChunks: RetrievedChunk[];
  retrievedChunkIds: string[];
  similarityScores: number[];
  contextSentToLLM: string;
  actualReferences: Array<{ documentId: number; documentName: string; chunkIndex: number }>;
  modelName: string;
  embeddingModel: string;
  promptVersion: string;
  promptHash: string;
  retrievalConfig: {
    topK: number;
    minimumSimilarity: number;
  };
  retrievalLatencyMs: number;
  generationLatencyMs: number;
  totalLatencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: number | null;
  errorStatus: number | null;
  timestamp: string;
}
