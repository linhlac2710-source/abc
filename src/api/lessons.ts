import api from './client';
import type { Lesson, LessonDocument } from '../types';

export interface LessonPayload {
  title: string;
  description?: string;
  content?: string;
  sort_order?: number;
  status?: 'draft' | 'published';
}

export const LessonsAPI = {
  listForClass: (classId: number) => api.get<Lesson[]>(`/classes/${classId}/lessons`),
  create: (classId: number, payload: LessonPayload) =>
    api.post<Lesson>(`/classes/${classId}/lessons`, payload),
  get: (lessonId: number) => api.get<Lesson>(`/lessons/${lessonId}`),
  update: (lessonId: number, payload: LessonPayload) =>
    api.put<Lesson>(`/lessons/${lessonId}`, payload),
  setStatus: (lessonId: number, status: 'draft' | 'published') =>
    api.patch<Lesson>(`/lessons/${lessonId}/status`, { status }),
  reorder: (classId: number, lessonIds: number[]) =>
    api.patch<Lesson[]>(`/classes/${classId}/lessons/order`, { lesson_ids: lessonIds }),
  delete: (lessonId: number) => api.del<void>(`/lessons/${lessonId}`),
  listDocuments: (lessonId: number) =>
    api.get<LessonDocument[]>(`/lessons/${lessonId}/documents`),
  uploadDocument: (lessonId: number, file: File) =>
    api.uploadBinary<LessonDocument>(`POST`, `/lessons/${lessonId}/documents`, file),
  replaceDocument: (documentId: number, file: File) =>
    api.uploadBinary<LessonDocument>(`PUT`, `/lesson-documents/${documentId}`, file),
  downloadDocument: (documentId: number) =>
    api.getBlob(`/lesson-documents/${documentId}/download`),
  deleteDocument: (documentId: number) =>
    api.del<void>(`/lesson-documents/${documentId}`),
};

export default LessonsAPI;
