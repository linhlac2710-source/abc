import api from './client';

export interface GradeDistributionAnalytics {
  class_id: number;
  class_name: string;
  student_count: number;
  graded_student_count: number;
  ungraded_student_count: number;
  invalid_grade_record_count: number;
  average_grade: number | null;
  standard_deviation: number | null;
  standard_deviation_basis: 'population' | 'sample';
  maximum_standard_deviation: number | null;
  relative_dispersion: number | null;
  skewness: number | null;
  skewness_label: string;
  normality_label: string;
  normality_note: string;
  normal_fit_distance: number | null;
  normal_fit_percentage: number | null;
  histogram: Array<{
    range: string;
    midpoint: number;
    count: number;
    normal_reference: number | null;
  }>;
  recommendations: Array<{
    observation: string;
    evidence: string;
    action: string;
  }>;
  generated_at: string;
}

export const TeachingAnalyticsAPI = {
  gradeDistribution: (classId: number) =>
    api.get<GradeDistributionAnalytics>(`/classes/${classId}/analytics/grade-distribution`),
};

export default TeachingAnalyticsAPI;
