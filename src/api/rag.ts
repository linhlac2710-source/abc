import api from './client';
import type { AIConversation, RagSource } from '../types';

export interface ChatPayload {
  question: string;
  scope_type: 'lesson' | 'subject';
  lesson_id?: number;
  class_id?: number;
  conversation_id?: string;
}

export interface ChatResponse {
  conversation_id: string;
  answer: string;
  sources: RagSource[];
  pipeline: 'baseline-v0' | 'advanced-v1';
  verification_status?: 'PENDING_HUMAN_REVIEW' | 'REJECTED' | 'NOT_APPLICABLE';
  scope: {
    type: 'lesson' | 'subject';
    lesson_id: number | null;
    class_id: number;
    subject_id: string;
  };
}

export const RagAPI = {
  chat: (payload: ChatPayload) => api.post<ChatResponse>('/ai/chat', payload),
  createConversation: (payload: { scope_type: 'lesson' | 'subject'; lesson_id?: number; class_id?: number }) =>
    api.post<AIConversation>('/ai/conversations', payload),
  listConversations: () => api.get<AIConversation[]>('/ai/conversations'),
  getConversation: (conversationId: string) =>
    api.get<AIConversation>(`/ai/conversations/${encodeURIComponent(conversationId)}`),
  deleteConversation: (conversationId: string) =>
    api.del<void>(`/ai/conversations/${encodeURIComponent(conversationId)}`),
  createDocumentEmbedding: (documentId: number) =>
    api.post<{ document_id: number; embedding_status: string; chunk_count: number; error?: string }>(
      `/ai/documents/${documentId}/embedding`,
      {},
    ),
  createAdvancedDocumentIndex: (documentId: number) =>
    api.post<{
      document_id: number;
      advanced_embedding_status: string;
      advanced_chunk_count: number;
      advanced_vector_count: number;
      error?: string;
    }>(`/ai/documents/${documentId}/advanced-index`, {}),
};

export default RagAPI;
