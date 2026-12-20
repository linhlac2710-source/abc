import type { GoldenQuestion, BenchmarkRunRecord } from './types';

export interface FaithfulnessResult {
  supported: number;
  contradicted: number;
  insufficientEvidence: number;
  unsupportedRate: number;
}

export interface AnswerEvaluation {
  correctness: number;
  faithfulness: FaithfulnessResult;
  consistentWithGold: boolean;
  hallucinated: boolean;
  abstentionCorrect: boolean;
  citationCoverage: number;
}

const normalize = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s./%()+=-]/gu, ' ').replace(/\s+/g, ' ').trim();

export const evaluateAnswerCorrectness = (answer: string, gold: GoldenQuestion): number => {
  if (gold.expectedKeyPoints.length === 0) return 0;
  const normalized = normalize(answer);
  const covered = gold.expectedKeyPoints.filter((point) => normalized.includes(normalize(point))).length;
  return covered / gold.expectedKeyPoints.length;
};

export const evaluateFaithfulness = (
  generatedAnswer: string,
  retrievedText: string[],
): FaithfulnessResult => {
  const claims = generatedAnswer
    .split(/[.!?\n]+/)
    .map((claim) => normalize(claim))
    .filter((claim) => claim.length >= 8);
  if (claims.length === 0) {
    return { supported: 0, contradicted: 0, insufficientEvidence: 0, unsupportedRate: 0 };
  }
  const evidence = normalize(retrievedText.join(' '));
  let supported = 0;
  let insufficientEvidence = 0;
  let contradicted = 0;
  for (const claim of claims) {
    const terms = claim.split(' ').filter((term) => term.length >= 4);
    const matchedTerms = terms.filter((term) => evidence.includes(term)).length;
    if (terms.length > 0 && matchedTerms / terms.length >= 0.7) supported += 1;
    else insufficientEvidence += 1;
  }
  return {
    supported,
    contradicted,
    insufficientEvidence,
    unsupportedRate: claims.length === 0 ? 0 : (contradicted + insufficientEvidence) / claims.length,
  };
};

export const evaluateConsistency = (answers: string[], gold: GoldenQuestion): number => {
  if (answers.length === 0) return 0;
  const expected = normalize(gold.expectedAnswer);
  const keyPoints = gold.expectedKeyPoints.map(normalize);
  const matched = answers.map((answer) => {
    const normalized = normalize(answer);
    const exact = normalized === expected;
    const keyCoverage = keyPoints.length
      ? keyPoints.filter((point) => normalized.includes(point)).length / keyPoints.length
      : 0;
    return exact || keyCoverage >= 0.8;
  });
  return matched.filter(Boolean).length / answers.length;
};

export const evaluateCitationCoverage = (record: BenchmarkRunRecord): number =>
  record.actualReferences.length > 0 ? 1 : 0;

export const evaluateAbstention = (answer: string, gold: GoldenQuestion): boolean => {
  const normalized = normalize(answer);
  const refusal = normalized.includes('chưa cung cấp thông tin phù hợp')
    || normalized.includes('không đủ thông tin')
    || normalized.includes('không có trong tài liệu');
  return gold.answerable ? !refusal : refusal;
};

export const evaluateAnswer = (
  record: BenchmarkRunRecord,
  gold: GoldenQuestion,
): AnswerEvaluation => {
  const retrievedText = record.retrievedChunks.map((chunk) => chunk.text);
  const faithfulness = evaluateFaithfulness(record.generatedAnswer, retrievedText);
  const correctness = evaluateAnswerCorrectness(record.generatedAnswer, gold);
  return {
    correctness,
    faithfulness,
    consistentWithGold: correctness >= 0.8,
    hallucinated: faithfulness.unsupportedRate > 0,
    abstentionCorrect: evaluateAbstention(record.generatedAnswer, gold),
    citationCoverage: evaluateCitationCoverage(record),
  };
};
