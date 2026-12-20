import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { getAllSampleManualGrades, getSampleManualGrade } from '../src/server/sampleFeedback';

interface AIScoreSnapshot {
  studentCode: string;
  classCode: string;
  assignmentId: number;
  submissionId: number;
  status: 'completed' | 'needs_review';
  totalScore: number;
  questionScores: number[];
}

interface AIUnscoredSnapshot {
  studentCode: string;
  submissionId: number;
  status: 'needs_review';
  rubricClear: boolean;
  questionScores: (number | null)[];
  warnings: string[];
}

const root = process.cwd();
const feedbackDirectory = path.join(root, 'sample-ai-grading', 'reviews');
const snapshotPath = path.join(root, 'sample-ai-grading', 'ai-comparison-baseline.json');
const baseline = JSON.parse(await readFile(snapshotPath, 'utf8')) as {
  classCode: string;
  assignmentId: number;
  assignmentTitle: string;
  totalSubmissions: number;
  totalAnalysisAttempts: number;
  latestAnalysisStatusCounts: Record<string, number>;
  latestResultsWithoutNumericScores: number;
  scoreAudit: {
    scoredResults: number;
    mismatches: number;
  };
  unscoredResults: AIUnscoredSnapshot[];
  scoredResults: AIScoreSnapshot[];
};

test('creates rubric-based manual simulation scores for all 50 demo submissions', () => {
  const grades = getAllSampleManualGrades();
  assert.equal(grades.length, 50);
  assert.equal(new Set(grades.map((grade) => grade.studentCode)).size, 50);
  assert.deepEqual(
    grades.reduce<Record<string, number>>((counts, grade) => {
      const group = grade.totalScore === 10 ? 'perfect' : grade.totalScore === 0 ? 'all-wrong' : 'mixed';
      counts[group] = (counts[group] || 0) + 1;
      return counts;
    }, {}),
    { perfect: 15, mixed: 30, 'all-wrong': 5 }
  );
  for (const grade of grades) {
    assert.equal(grade.questions.length, 3);
    assert.equal(grade.questions.reduce((sum, question) => sum + question.awardedScore, 0), grade.totalScore);
    assert.equal(grade.questions.reduce((sum, question) => sum + question.maxScore, 0), 10);
    for (const question of grade.questions) {
      assert.equal(question.criteria.reduce((sum, item) => sum + item.awardedScore, 0), question.awardedScore);
    }
  }
  assert.throws(() => getSampleManualGrade(0), RangeError);
});

test('accounts for all saved AI analysis outcomes in the snapshot', () => {
  assert.equal(baseline.classCode, 'DEMO-82DC6C');
  assert.equal(baseline.assignmentId, 5);
  assert.equal(baseline.assignmentTitle, 'ALG-01 - Phương trình và hàm số');
  assert.equal(baseline.totalSubmissions, 50);
  assert.equal(baseline.totalAnalysisAttempts, 60);
  assert.equal(
    Object.values(baseline.latestAnalysisStatusCounts).reduce((sum, count) => sum + count, 0),
    baseline.totalSubmissions
  );
  assert.equal(
    baseline.latestAnalysisStatusCounts.completed + baseline.latestAnalysisStatusCounts.needs_review +
      baseline.latestAnalysisStatusCounts.failed,
    baseline.totalSubmissions - baseline.latestAnalysisStatusCounts.not_run
  );
  assert.equal(
    baseline.scoredResults.filter((result) => result.status === 'completed').length,
    baseline.latestAnalysisStatusCounts.completed
  );
  assert.equal(
    baseline.scoredResults.filter((result) => result.status === 'needs_review').length +
      baseline.latestResultsWithoutNumericScores,
    baseline.latestAnalysisStatusCounts.needs_review
  );
  assert.equal(baseline.latestAnalysisStatusCounts.completed, 16);
  assert.equal(baseline.latestAnalysisStatusCounts.needs_review, 5);
  assert.equal(baseline.latestAnalysisStatusCounts.failed, 5);
  assert.equal(baseline.latestAnalysisStatusCounts.not_run, 24);
  assert.equal(baseline.latestResultsWithoutNumericScores, 2);
  assert.equal(baseline.scoreAudit.scoredResults, 19);
  assert.equal(baseline.scoreAudit.mismatches, 0);
  assert.equal(baseline.unscoredResults.length, baseline.latestResultsWithoutNumericScores);
  assert.equal(
    baseline.scoredResults.length + baseline.unscoredResults.length,
    baseline.latestAnalysisStatusCounts.completed + baseline.latestAnalysisStatusCounts.needs_review
  );

  const targetAIScores = baseline.scoredResults.filter(
    (result) => result.classCode === baseline.classCode && result.assignmentId === baseline.assignmentId
  );
  assert.equal(targetAIScores.length, 19);
  assert.equal(
    targetAIScores.length,
    baseline.scoredResults.length,
    'The comparison snapshot must contain only this class and assignment.'
  );
  assert.equal(
    [...targetAIScores, { ...targetAIScores[0], classCode: 'OTHER-CLASS', assignmentId: 99 }]
      .filter((result) => result.classCode === baseline.classCode && result.assignmentId === baseline.assignmentId)
      .length,
    targetAIScores.length,
    'AI results from other classes or assignments must be excluded.'
  );
  assert.equal(new Set(targetAIScores.map((result) => result.submissionId)).size, targetAIScores.length);
  assert.equal(
    targetAIScores.filter((result) => result.status === 'completed').length,
    baseline.latestAnalysisStatusCounts.completed
  );
});

for (const aiResult of baseline.unscoredResults) {
  test(`confirms scores are withheld for review in submission ${aiResult.submissionId}`, () => {
    assert.equal(aiResult.status, 'needs_review');
    assert.equal(aiResult.questionScores.length, 3);
    assert.deepEqual(aiResult.questionScores, [null, null, null]);
    assert.equal(aiResult.warnings.length > 0, true);
    assert.match(aiResult.warnings.join(' '), /không khớp tổng điểm/);
  });
}

const targetAIScores = baseline.scoredResults.filter(
  (result) => result.classCode === baseline.classCode && result.assignmentId === baseline.assignmentId
);
const gradesByCode = new Map(getAllSampleManualGrades().map((grade) => [grade.studentCode, grade]));
for (const aiResult of targetAIScores) {
  test(`matches AI scores against the manual rubric for submission ${aiResult.submissionId}`, () => {
    const manual = gradesByCode.get(aiResult.studentCode);
    assert.ok(manual, `No manual grade found for ${aiResult.studentCode}`);
    if (!manual) return;

    assert.equal(aiResult.totalScore, manual.totalScore);
    assert.equal(
      aiResult.questionScores.length,
      manual.questions.length,
      'AI and manual grading must contain the same number of questions.'
    );
    assert.deepEqual(
      aiResult.questionScores,
      manual.questions.map((question) => question.awardedScore)
    );
  });
}

test('generates one valid, student-matched PDF feedback sheet per submission', async () => {
  const files = (await readdir(feedbackDirectory))
    .filter((name) => /^feedback-assignment-5-D82DC6C\d{3}\.pdf$/.test(name))
    .sort();
  assert.equal(files.length, 50);

  for (const grade of getAllSampleManualGrades()) {
    const fileName = `feedback-assignment-5-${grade.studentCode}.pdf`;
    assert.ok(files.includes(fileName), `Missing feedback PDF for ${grade.studentCode}`);
    const bytes = await readFile(path.join(feedbackDirectory, fileName));
    assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    const document = await PDFDocument.load(bytes);
    assert.ok(document.getPageCount() >= 1);
    assert.match(document.getTitle() || '', new RegExp(`${grade.studentCode} - ${grade.totalScore}/10`));
  }
});
