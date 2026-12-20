import api from './client';
import type { AIQuizDraft } from '../types';

export interface GenerateAIQuizPayload {
  lesson_id: number;
  document_ids: number[];
  count: number;
  question_type: 'multiple_choice' | 'essay' | 'mixed';
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed';
  title: string;
  description: string;
}

export interface SaveAIQuizPayload {
  title: string;
  description: string;
  deadline: string;
  max_score: number;
  weight: number;
  questions: AIQuizDraft['questions'];
}

export interface AIQuizGenerationJob {
  id: string;
  status: 'processing' | 'completed' | 'failed';
  draft_id?: string;
  error?: string;
}

export const AIQuizAPI = {
  generate: (payload: GenerateAIQuizPayload) =>
    api.post<AIQuizGenerationJob>('/ai/quiz/generate', payload),
  getGenerationJob: (jobId: string) =>
    api.get<AIQuizGenerationJob>(`/ai/quiz/generate/${encodeURIComponent(jobId)}`),
  getDraft: (draftId: string) =>
    api.get<AIQuizDraft>(`/ai/quiz/drafts/${encodeURIComponent(draftId)}`),
  updateDraft: (draftId: string, payload: Partial<Pick<AIQuizDraft, 'title' | 'description' | 'questions'>>) =>
    api.patch<AIQuizDraft>(`/ai/quiz/drafts/${encodeURIComponent(draftId)}`, payload),
  regenerate: (draftId: string) =>
    api.post<AIQuizDraft>(`/ai/quiz/drafts/${encodeURIComponent(draftId)}/regenerate`, {}),
  regenerateQuestion: (draftId: string, questionId: string) =>
    api.post<AIQuizDraft>(
      `/ai/quiz/drafts/${encodeURIComponent(draftId)}/regenerate-question`,
      { question_id: questionId },
    ),
  deleteDraft: (draftId: string) =>
    api.del<void>(`/ai/quiz/drafts/${encodeURIComponent(draftId)}`),
  save: (draftId: string, payload: SaveAIQuizPayload) =>
    api.post<{ assignment_id: number; lesson_id: number; assignment: any }>(
      `/ai/quiz/drafts/${encodeURIComponent(draftId)}/save`,
      payload,
    ),
};

export default AIQuizAPI;
