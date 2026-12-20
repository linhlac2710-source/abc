import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateGradeDistributionScore } from '../src/utils/gradeCalculations';
import { calculateStudentRisk } from '../src/utils/learningRisk';

test('grade distribution score uses the weighted class grade on a ten-point scale', () => {
  assert.equal(
    calculateGradeDistributionScore(
      [
        { score: 80, weight: 50 },
        { score: 60, weight: 50 },
      ],
      false
    ),
    7
  );
});

test('grade distribution score applies the attendance failure rule', () => {
  assert.equal(
    calculateGradeDistributionScore([{ score: 90, weight: 100 }], true),
    0
  );
});

test('grade distribution score excludes students without weighted grades', () => {
  assert.equal(calculateGradeDistributionScore([{ score: 90, weight: 0 }], false), null);
});

test('student risk is HIGH when attendance is below the 80 percent eligibility minimum', () => {
  const assessment = calculateStudentRisk({
    student_id: 1,
    class_id: 10,
    attendance_rate: 0,
    assignment_submission_rate: 1,
    average_grade: 10,
    missing_assignment_count: 0,
    absence_count: 10,
  });

  assert.equal(assessment?.risk_score, 0.35);
  assert.equal(assessment?.risk_level, 'HIGH');
  assert.ok(assessment?.reasons.some((reason) => reason.includes('được ưu tiên thành mức rủi ro cao')));
});

test('student risk normalizes weights when one metric is missing', () => {
  const assessment = calculateStudentRisk({
    student_id: 2,
    class_id: 10,
    attendance_rate: 0.9,
    assignment_submission_rate: 0.5,
    average_grade: null,
    missing_assignment_count: 1,
    absence_count: 4,
  });

  assert.equal(assessment?.risk_score, 0.25);
  assert.equal(assessment?.risk_level, 'LOW');
});
