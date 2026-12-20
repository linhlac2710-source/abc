import api from './client';
import type { SemanticReferenceMatch } from '../types';

interface SemanticReferenceSearchJob {
  id: string;
  status: 'processing' | 'completed' | 'failed';
  result?: SemanticReferenceMatch | null;
  error?: string;
}

const wait = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const searchSemanticReference = async (
  assignmentId: number,
  payload: {
    source: 'answer' | 'submission';
    submissionId?: number;
    excerpt: string;
    page: number | null;
    ocrPages?: { page: number; text: string }[];
  },
): Promise<SemanticReferenceMatch | null> => {
  let job = await api.post<SemanticReferenceSearchJob>(
    `/ai/assignments/${assignmentId}/reference-search`,
    payload,
  );
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (job.status === 'completed') return job.result || null;
    if (job.status === 'failed') {
      throw new Error(job.error || 'Tìm kiếm ngữ nghĩa không hoàn tất.');
    }
    await wait(1200);
    job = await api.get<SemanticReferenceSearchJob>(`/ai/reference-search/${job.id}`);
  }
  throw new Error('Tìm kiếm ngữ nghĩa quá thời gian chờ. Hãy thử lại sau.');
};

export const AssignmentsAPI = {
  create: (classId: number, payload: any) => api.post<any>(`/classes/${classId}/assignments`, payload),
  listForClass: (classId: number) => api.get<any[]>(`/classes/${classId}/assignments`),
  get: (assignmentId: number) => api.get<any>(`/assignments/${assignmentId}`),
  update: (assignmentId: number, payload: any) => api.put<any>(`/assignments/${assignmentId}`, payload),
  patch: (assignmentId: number, payload: any) => api.patch<any>(`/assignments/${assignmentId}`, payload),
  delete: (assignmentId: number) => api.del<any>(`/assignments/${assignmentId}`),
  submit: (assignmentId: number, payload: any) => api.post<any>(`/assignments/${assignmentId}/submit`, payload),
  submitPdf: (assignmentId: number, file: File) =>
    api.uploadBinary<any>('POST', `/assignments/${assignmentId}/submit-pdf`, file),
  mySubmission: (assignmentId: number) => api.get<any>(`/assignments/${assignmentId}/my-submission`),
  submissions: (assignmentId: number) => api.get<any[]>(`/assignments/${assignmentId}/submissions`),
  uploadAnswerKey: (assignmentId: number, file: File) =>
    api.uploadBinary<any>('PUT', `/ai/assignments/${assignmentId}/answer-key`, file),
  uploadAssignmentPdf: (assignmentId: number, file: File) =>
    api.uploadBinary<any>('PUT', `/assignments/${assignmentId}/brief-pdf`, file),
  assignmentPdf: (assignmentId: number) => api.getBlob(`/assignments/${assignmentId}/brief-pdf`),
  answerKeyPdf: (assignmentId: number) => api.getBlob(`/ai/assignments/${assignmentId}/answer-key`),
  submissionPdf: (submissionId: number) => api.getBlob(`/ai/submissions/${submissionId}/pdf`),
  analyzeSubmission: (submissionId: number, force = false) =>
    api.post<any>(`/ai/submissions/${submissionId}/analysis`, { force }),
  aiAnalysis: (submissionId: number) => api.get<any>(`/ai/submissions/${submissionId}/analysis`),
  searchSemanticReference,
  approveAIAnalysis: (analysisId: string, score: number, feedback: string) =>
    api.post<any>(`/ai/analyses/${analysisId}/approve`, { score, feedback }),
  gradeSubmission: (submissionId: number, score: number, feedback?: string) =>
    api.patch<any>(`/submissions/${submissionId}/grade`, { score, feedback }),
};

export default AssignmentsAPI;
