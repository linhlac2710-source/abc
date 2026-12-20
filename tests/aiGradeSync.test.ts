import assert from 'node:assert/strict';
import test from 'node:test';
import { syncLatestApprovedAnalysisGrade } from '../src/server/aiGradeSync';

test('updates the latest approved AI record when an instructor regrades a submission', () => {
  const analyses = [
    {
      id: 'old-approved',
      submission_id: 7,
      status: 'approved',
      created_at: '2026-01-01T10:00:00.000Z',
      updated_at: '2026-01-01T10:05:00.000Z',
      approved_at: '2026-01-01T10:05:00.000Z',
      official_score: 8,
      official_feedback: 'Old feedback',
      result: { suggested_total_score: 8 },
    },
    {
      id: 'latest-approved',
      submission_id: 7,
      status: 'approved',
      created_at: '2026-01-02T10:00:00.000Z',
      updated_at: '2026-01-02T10:05:00.000Z',
      approved_at: '2026-01-02T10:05:00.000Z',
      official_score: 9,
      official_feedback: 'Previous feedback',
      result: { suggested_total_score: 9 },
    },
    {
      id: 'newer-unapproved',
      submission_id: 7,
      status: 'completed',
      created_at: '2026-01-03T10:00:00.000Z',
      updated_at: '2026-01-03T10:05:00.000Z',
      result: { suggested_total_score: 10 },
    },
    {
      id: 'other-submission',
      submission_id: 8,
      status: 'approved',
      created_at: '2026-01-04T10:00:00.000Z',
      updated_at: '2026-01-04T10:05:00.000Z',
      approved_at: '2026-01-04T10:05:00.000Z',
      official_score: 10,
      official_feedback: 'Other student',
    },
  ];

  const updated = syncLatestApprovedAnalysisGrade(
    analyses,
    7,
    6.5,
    'Instructor correction',
    '2026-01-05T10:00:00.000Z',
  );

  assert.equal(updated?.id, 'latest-approved');
  assert.equal(updated?.official_score, 6.5);
  assert.equal(updated?.official_feedback, 'Instructor correction');
  assert.equal(updated?.updated_at, '2026-01-05T10:00:00.000Z');
  assert.equal(updated?.result?.suggested_total_score, 9);
  assert.equal(analyses[0].official_score, 8);
  assert.equal(analyses[2].status, 'completed');
  assert.equal(analyses[3].official_score, 10);
});

test('does not create an approved AI grade when no analysis was approved', () => {
  assert.equal(syncLatestApprovedAnalysisGrade([], 7, 8, 'Feedback', '2026-01-05T10:00:00.000Z'), null);
});
