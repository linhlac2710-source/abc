export interface ApprovedAnalysisGrade {
  submission_id: number;
  status: string;
  created_at: string;
  updated_at: string;
  approved_at?: string;
  official_score?: number;
  official_feedback?: string;
}

const getApprovalTime = (analysis: ApprovedAnalysisGrade) =>
  analysis.approved_at || analysis.updated_at || analysis.created_at;

export const syncLatestApprovedAnalysisGrade = <T extends ApprovedAnalysisGrade>(
  analyses: T[],
  submissionId: number,
  score: number,
  feedback: string,
  updatedAt: string,
): T | null => {
  const analysis = analyses.reduce<T | null>((latest, candidate) => {
    if (candidate.submission_id !== submissionId || candidate.status !== 'approved') return latest;
    if (!latest || getApprovalTime(candidate) >= getApprovalTime(latest)) return candidate;
    return latest;
  }, null);

  if (!analysis) return null;
  analysis.official_score = score;
  analysis.official_feedback = feedback;
  analysis.updated_at = updatedAt;
  return analysis;
};
