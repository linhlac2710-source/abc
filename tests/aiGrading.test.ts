import assert from 'node:assert/strict';
import test from 'node:test';
import { createAIGrader, type AIGradingResult } from '../src/server/geminiGrading';

const result: AIGradingResult = {
  rubric_clear: true,
  suggested_total_score: 8,
  max_score: 10,
  questions: [{
    question_id: '1',
    recognized_work: 'Student shows the main steps.',
    reference_criteria: 'Correct method and final value.',
    correct_parts: ['Correct method'],
    incorrect_parts: [],
    missing_parts: [],
    step_errors: [],
    evidence: [{ page: 1, location: 'Top half', excerpt: 'x = 2' }],
    rubric_items: [{
      criterion: 'Correct method and final value.',
      rubric_excerpt: 'Correct method and final value: 10 points.',
      answer_key_page: 2,
      max_score: 10,
      awarded_score: 8,
      partial_credit_allowed: true,
      partial_credit_rule: 'May award partial credit for a correct method.',
    }],
    suggested_score: 8,
    max_score: 10,
    score_reason: 'The method is correct.',
    draft_feedback: 'Good work.',
    confidence: 'high',
    warnings: [],
  }],
  warnings: [],
  needs_review: false,
};

const args = {
  answerKey: Buffer.from('%PDF-answer'),
  answerKeyName: 'answer.pdf',
  submission: Buffer.from('%PDF-work'),
  submissionName: 'work.pdf',
  assignmentId: 4,
  submissionId: 9,
  assignmentTitle: 'Algebra',
  assignmentDescription: 'Show all steps.',
  maxScore: 10,
};

test('submits both PDFs and returns validated structured analysis', async () => {
  let answerKey = '';
  let submission = '';
  let systemInstruction = '';
  let responseSchema: Record<string, unknown> = {};
  const grader = createAIGrader(async (request) => {
    answerKey = request.answerKey;
    submission = request.submission;
    systemInstruction = request.systemInstruction;
    responseSchema = request.responseSchema;
    return JSON.stringify(result);
  });

  assert.deepEqual(await grader(args), result);
  assert.equal(answerKey, 'JVBERi1hbnN3ZXI=');
  assert.equal(submission, 'JVBERi13b3Jr');
  assert.match(systemInstruction, /không đáng tin cậy/);
  assert.match(systemInstruction, /tiếng Việt tự nhiên/);
  assert.match(systemInstruction, /trích nguyên văn chính xác/);
  assert.match(systemInstruction, /Không tự cộng điểm thưởng, không tự trừ điểm phạt/);
  assert.match(systemInstruction, /điểm câu phải đúng bằng tổng awarded_score/);
  assert.match(systemInstruction, /answer_key_page/);

  const schema = responseSchema as { type: string; properties: Record<string, unknown> };
  assert.equal(schema.type, 'object');
  assert.equal((schema.properties.rubric_clear as { type: string }).type, 'boolean');
  assert.equal((schema.properties.max_score as { type: string }).type, 'number');
  assert.equal(
    (schema.properties.questions as { items: { properties: Record<string, unknown> } })
      .items.properties.rubric_items !== undefined,
    true
  );
});

test('does not invent score suggestions when rubric points are missing', async () => {
  const noRubric: AIGradingResult = {
    ...result,
    rubric_clear: false,
    suggested_total_score: null,
    questions: [{
      ...result.questions[0],
      suggested_score: null,
      max_score: null,
      rubric_items: [],
    }],
    needs_review: true,
  };
  const grader = createAIGrader(async () => JSON.stringify(noRubric));
  assert.equal((await grader(args)).suggested_total_score, null);
});

test('rejects malformed JSON and recalculates scores that conflict with rubric points', async () => {
  const malformedGrader = createAIGrader(async () => 'not-json');
  await assert.rejects(malformedGrader(args), /not valid structured JSON/);

  const invalidScore = { ...result, suggested_total_score: 11 };
  const scoreGrader = createAIGrader(async () => JSON.stringify(invalidScore));
  const scoreReview = await scoreGrader(args);
  assert.equal(scoreReview.suggested_total_score, 8);
  assert.equal(scoreReview.needs_review, true);
  assert.match(scoreReview.warnings.join(' '), /tính lại bằng tổng điểm các tiêu chí/);

  const malformedEvidence = {
    ...result,
    questions: [{ ...result.questions[0], evidence: [{ page: 'one', location: '', excerpt: '' }] }],
  };
  const schemaGrader = createAIGrader(async () => JSON.stringify(malformedEvidence));
  const evidenceReview = await schemaGrader(args);
  assert.equal(evidenceReview.questions[0].evidence[0].page, null);
  assert.equal(evidenceReview.needs_review, true);

  const invalidAnswerPage = {
    ...result,
    questions: [{
      ...result.questions[0],
      rubric_items: [{
        ...result.questions[0].rubric_items[0],
        answer_key_page: 0,
      }],
    }],
  };
  const answerPageGrader = createAIGrader(async () => JSON.stringify(invalidAnswerPage));
  assert.equal((await answerPageGrader(args)).questions[0].rubric_items[0].answer_key_page, null);

  const excessiveQuestionScores = {
    ...result,
    suggested_total_score: 10,
    questions: [
      { ...result.questions[0], suggested_score: 6, max_score: 6 },
      { ...result.questions[0], question_id: '2', suggested_score: 6, max_score: 6 },
    ],
  };
  const totalGrader = createAIGrader(async () => JSON.stringify(excessiveQuestionScores));
  const totalReview = await totalGrader(args);
  assert.equal(totalReview.suggested_total_score, null);
  assert.equal(totalReview.questions.every((question) => question.suggested_score === null), true);
  assert.equal(totalReview.needs_review, true);
});

test('recalculates the total from rubric points when Gemini returns a mismatched total', async () => {
  const mismatchedScores = {
    ...result,
    suggested_total_score: 9,
  };
  const grader = createAIGrader(async () => JSON.stringify(mismatchedScores));
  const review = await grader(args);

  assert.equal(review.suggested_total_score, 8);
  assert.equal(review.questions[0].suggested_score, 8);
  assert.equal(review.questions[0].max_score, 10);
  assert.equal(review.needs_review, true);
  assert.match(review.warnings.join(' '), /tính lại bằng tổng điểm các tiêu chí/);
});

test('fills malformed optional analysis fields and flags the result for review', async () => {
  const incompleteResult = {
    rubric_clear: true,
    suggested_total_score: null,
    max_score: 100,
    questions: [{
      question_id: 'Câu 1',
      suggested_score: null,
      max_score: null,
      confidence: 'unknown',
      evidence: [{ page: 'one', location: 3, excerpt: null }],
    }],
    warnings: ['valid warning', 3],
    needs_review: false,
  };
  const grader = createAIGrader(async () => JSON.stringify(incompleteResult));
  const review = await grader(args);

  assert.equal(review.max_score, args.maxScore);
  assert.equal(review.questions[0].confidence, 'low');
  assert.equal(review.questions[0].recognized_work, '');
  assert.equal(review.questions[0].evidence[0].page, null);
  assert.equal(review.questions[0].evidence[0].location, '');
  assert.deepEqual(review.questions[0].rubric_items, []);
  assert.equal(review.warnings.includes('valid warning'), true);
  assert.equal(review.needs_review, true);

  const invalidQuestionGrader = createAIGrader(async () => JSON.stringify({
    ...incompleteResult,
    questions: [null],
  }));
  const invalidQuestionReview = await invalidQuestionGrader(args);
  assert.deepEqual(invalidQuestionReview.questions[0].rubric_items, []);
});

test('recalculates rubric-covered scores even when Gemini incorrectly flags the rubric as unclear', async () => {
  const unclearRubric = {
    ...result,
    rubric_clear: false,
    suggested_total_score: null,
    questions: [{ ...result.questions[0], suggested_score: null, max_score: null }],
  };
  const grader = createAIGrader(async () => JSON.stringify(unclearRubric));
  const review = await grader(args);

  assert.equal(review.suggested_total_score, 8);
  assert.equal(review.questions[0].suggested_score, 8);
  assert.equal(review.questions[0].max_score, 10);
  assert.equal(review.questions[0].rubric_items[0].awarded_score, 8);
  assert.equal(review.rubric_clear, true);
  assert.equal(review.needs_review, true);
  assert.match(review.warnings.join(' '), /tính lại bằng tổng điểm các tiêu chí/);
});

test('recalculates question scores from explicitly awarded rubric points', async () => {
  const extraPoints = {
    ...result,
    suggested_total_score: 9,
    questions: [{
      ...result.questions[0],
      suggested_score: 9,
    }],
  };
  const grader = createAIGrader(async () => JSON.stringify(extraPoints));
  const review = await grader(args);

  assert.equal(review.rubric_clear, true);
  assert.equal(review.suggested_total_score, 8);
  assert.equal(review.questions[0].suggested_score, 8);
  assert.equal(review.questions[0].rubric_items[0].awarded_score, 8);
  assert.match(review.warnings.join(' '), /tính lại bằng tổng điểm các tiêu chí/);
});

test('does not allow unlisted partial credit or an unallocated assignment score', async () => {
  const unauthorizedPartialCredit = {
    ...result,
    questions: [{
      ...result.questions[0],
      rubric_items: [{
        ...result.questions[0].rubric_items[0],
        partial_credit_allowed: false,
        partial_credit_rule: '',
      }],
    }],
  };
  const partialGrader = createAIGrader(async () => JSON.stringify(unauthorizedPartialCredit));
  const partialReview = await partialGrader(args);
  assert.equal(partialReview.suggested_total_score, null);
  assert.equal(partialReview.questions[0].suggested_score, null);
  assert.match(partialReview.warnings.join(' '), /không được đáp án cho phép/);

  const unallocatedPoints = {
    ...result,
    questions: [{
      ...result.questions[0],
      max_score: 9,
      rubric_items: [{
        ...result.questions[0].rubric_items[0],
        max_score: 9,
        awarded_score: 8,
      }],
    }],
  };
  const unallocatedGrader = createAIGrader(async () => JSON.stringify(unallocatedPoints));
  const unallocatedReview = await unallocatedGrader(args);
  assert.equal(unallocatedReview.suggested_total_score, null);
  assert.equal(unallocatedReview.questions[0].suggested_score, null);
  assert.match(unallocatedReview.warnings.join(' '), /không bao phủ đủ điểm tối đa/);
});

test('surfaces provider failures for retry handling', async () => {
  const grader = createAIGrader(async () => {
    throw new Error('provider timeout');
  });
  await assert.rejects(grader(args), /provider timeout/);
});
