import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Clock, Download, Eye, EyeOff, Layers, MapPin, Plus, RefreshCw, Search, Sparkles, Trash2, Upload, Users } from 'lucide-react';
import type { Assignment, Course, Lesson, LessonDocument, UserProfile } from '../../types';
import { LessonsAPI } from '../../api/lessons';
import { RagAPI } from '../../api/rag';
import type { AIChatMessage, RagSource } from '../../types';
import { AIQuizAPI } from '../../api/aiQuiz';
import type { AIQuizDraft, AIQuizQuestion } from '../../types';
import { Modal } from '../common/Modal';
import { LecturerAssignments } from './LecturerAssignments';
import { formatAiResponse } from '../../utils/formatAiResponse';
import { filterCoursesAssignedToLecturer } from '../../utils/lecturerCourses';

type LecturerLessonsProps = Omit<
  React.ComponentProps<typeof LecturerAssignments>,
  'assignments' | 'courses' | 'loading' | 'error'
> & {
  courses: Course[];
  currentUser?: UserProfile | null;
  assignments: Assignment[];
  assignmentsLoading?: boolean;
  assignmentsError?: string | null;
  onRefreshAssignments?: () => Promise<void>;
  initialClassId?: number;
  classSelectionOnly?: boolean;
  onClassSelected?: (classId: number) => void;
  onBackToWorkspace?: () => void;
};

const embeddingStatusLabel = (status?: LessonDocument['embedding_status']) => {
  switch (status) {
    case 'ready': return 'sẵn sàng';
    case 'pending': return 'đang chờ xử lý';
    case 'failed': return 'lỗi';
    case 'not_required': return 'không áp dụng';
    default: return 'chưa lập chỉ mục';
  }
};

const getDefaultAssignmentDeadline = () => {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

export const LecturerLessons: React.FC<LecturerLessonsProps> = (props) => {
  const {
    courses,
    currentUser,
    assignments,
    assignmentsLoading,
    assignmentsError,
    onRefreshAssignments,
    initialClassId,
    classSelectionOnly = false,
    onClassSelected,
    onBackToWorkspace,
    onCreateAssignment,
    ...assignmentActions
  } = props;
  const [classId, setClassId] = useState<number>(initialClassId || 0);
  const [classPickerOpen, setClassPickerOpen] = useState(initialClassId === undefined);
  const [classSearch, setClassSearch] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [selected, setSelected] = useState<Lesson | null>(null);
  const [draft, setDraft] = useState({ title: '', description: '', content: '', status: 'draft' as 'draft' | 'published' });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<LessonDocument[]>([]);
  const [documentLoading, setDocumentLoading] = useState(false);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [chatScope, setChatScope] = useState<'lesson' | 'subject'>('lesson');
  const [, setChatPipeline] = useState<'baseline-v0' | 'advanced-v1' | null>(null);
  const [chatMessages, setChatMessages] = useState<AIChatMessage[]>([]);
  const [chatSources, setChatSources] = useState<RagSource[]>([]);
  const [chatConversationId, setChatConversationId] = useState<string | undefined>();
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [quizDraft, setQuizDraft] = useState<AIQuizDraft | null>(null);
  const [quizDocumentIds, setQuizDocumentIds] = useState<number[]>([]);
  const [quizCount, setQuizCount] = useState(5);
  const [quizType, setQuizType] = useState<'multiple_choice' | 'essay' | 'mixed'>('multiple_choice');
  const [quizDifficulty, setQuizDifficulty] = useState<'easy' | 'medium' | 'hard' | 'mixed'>('mixed');
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDescription, setQuizDescription] = useState('');
  const [quizDeadline, setQuizDeadline] = useState('');
  const [quizMaxScore, setQuizMaxScore] = useState(10);
  const [quizWeight, setQuizWeight] = useState(20);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [manualAssignment, setManualAssignment] = useState({
    title: '',
    description: '',
    deadline: getDefaultAssignmentDeadline(),
    maxScore: 10,
    weight: 20,
  });
  const [manualAssignmentLoading, setManualAssignmentLoading] = useState(false);
  const [manualAssignmentError, setManualAssignmentError] = useState<string | null>(null);
  const [manualAssignmentMessage, setManualAssignmentMessage] = useState<string | null>(null);
  const [assignmentCreationMode, setAssignmentCreationMode] = useState<'manual' | 'ai'>('manual');
  const [assignmentCreatorOpen, setAssignmentCreatorOpen] = useState(false);

  useEffect(() => {
    if (!classId) return;
    setLoading(true);
    setError(null);
    LessonsAPI.listForClass(classId)
      .then(setLessons)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [classId]);

  useEffect(() => {
    if (!selected) {
      setDocuments([]);
      return;
    }
    setDocumentLoading(true);
    setDocumentError(null);
    LessonsAPI.listDocuments(selected.id)
      .then(setDocuments)
      .catch((err) => setDocumentError(err instanceof Error ? err.message : String(err)))
      .finally(() => setDocumentLoading(false));
  }, [selected]);

  const resetDraft = () => {
    setEditingId(null);
    setSelected(null);
    setDocuments([]);
    setDocumentError(null);
    resetChat();
    resetQuiz();
    resetManualAssignment();
    setAssignmentCreationMode('manual');
    setAssignmentCreatorOpen(false);
    setDraft({ title: '', description: '', content: '', status: 'draft' });
  };

  const resetManualAssignment = () => {
    setManualAssignment({
      title: '',
      description: '',
      deadline: getDefaultAssignmentDeadline(),
      maxScore: 10,
      weight: 20,
    });
    setManualAssignmentError(null);
    setManualAssignmentMessage(null);
  };

  const refreshDocuments = async (lessonId: number) => {
    setDocumentLoading(true);
    setDocumentError(null);
    try {
      setDocuments(await LessonsAPI.listDocuments(lessonId));
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    } finally {
      setDocumentLoading(false);
    }
  };

  const uploadDocument = async (file: File) => {
    if (!selected) return;
    setUploading(true);
    setDocumentError(null);
    try {
      await LessonsAPI.uploadDocument(selected.id, file);
      await refreshDocuments(selected.id);
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const replaceDocument = async (documentId: number, file: File) => {
    if (!selected) return;
    setUploading(true);
    setDocumentError(null);
    try {
      await LessonsAPI.replaceDocument(documentId, file);
      await refreshDocuments(selected.id);
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const reindexAdvancedDocument = async (documentId: number) => {
    if (!selected) return;
    if (!window.confirm('Tạo Advanced index sẽ gọi Gemini Embedding API và có thể phát sinh chi phí. Chỉ tiếp tục khi quota và ngân sách đã được kiểm tra.')) {
      return;
    }
    setUploading(true);
    setDocumentError(null);
    try {
      const result = await RagAPI.createAdvancedDocumentIndex(documentId);
      await refreshDocuments(selected.id);
      if (result.error) setDocumentError(result.error);
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const reindexBaselineDocument = async (documentId: number) => {
    if (!selected) return;
    if (!window.confirm('Tạo lại Baseline V0 embedding sẽ gọi Gemini Embedding API và có thể phát sinh chi phí. Tiếp tục chỉ khi quota và ngân sách đã được kiểm tra.')) {
      return;
    }
    setUploading(true);
    setDocumentError(null);
    try {
      const result = await RagAPI.createDocumentEmbedding(documentId);
      await refreshDocuments(selected.id);
      if (result.error) setDocumentError(result.error);
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const downloadDocument = async (document: LessonDocument) => {
    try {
      const blob = await LessonsAPI.downloadDocument(document.id);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = document.file_name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteDocument = async (documentId: number) => {
    if (!selected || !window.confirm('Xóa tài liệu này?')) return;
    try {
      await LessonsAPI.deleteDocument(documentId);
      await refreshDocuments(selected.id);
    } catch (err) {
      setDocumentError(err instanceof Error ? err.message : String(err));
    }
  };

  const resetChat = () => {
    setChatMessages([]);
    setChatSources([]);
    setChatConversationId(undefined);
    setChatPipeline(null);
    setChatQuestion('');
    setChatError(null);
  };

  const resetQuiz = () => {
    setQuizDraft(null);
    setQuizDocumentIds([]);
    setQuizCount(5);
    setQuizType('multiple_choice');
    setQuizDifficulty('mixed');
    setQuizTitle('');
    setQuizDescription('');
    setQuizDeadline('');
    setQuizMaxScore(10);
    setQuizWeight(20);
    setQuizError(null);
  };

  const sendChat = async () => {
    if (!selected || !chatQuestion.trim()) return;
    setChatLoading(true);
    setChatError(null);
    try {
      const response = await RagAPI.chat({
        question: chatQuestion,
        scope_type: chatScope,
        lesson_id: chatScope === 'lesson' ? selected.id : undefined,
        class_id: chatScope === 'subject' ? classId : undefined,
        conversation_id: chatConversationId,
      });
      setChatConversationId(response.conversation_id);
      setChatPipeline(response.pipeline);
      setChatMessages((messages) => [
        ...messages,
        { id: `user-${Date.now()}`, role: 'user', content: chatQuestion, created_at: new Date().toISOString() },
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: response.answer,
          created_at: new Date().toISOString(),
          sources: response.sources,
          verificationStatus: response.verification_status,
        },
      ]);
      setChatSources(response.sources);
      setChatQuestion('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
    } finally {
      setChatLoading(false);
    }
  };

  const generateQuiz = async () => {
    if (!selected) return;
    const readyDocuments = documents.filter((document) => document.status === 'ready');
    const lessonText = [selected.title, selected.description, selected.content]
      .filter((value) => typeof value === 'string')
      .join('\n')
      .replace(/\s/g, '');
    if (readyDocuments.length === 0 && lessonText.length < 20) {
      setQuizError('Bài học chưa có nội dung hoặc tài liệu đủ để sinh câu hỏi.');
      return;
    }
    setQuizLoading(true);
    setQuizError(null);
    try {
      const job = await AIQuizAPI.generate({
        lesson_id: selected.id,
        document_ids: quizDocumentIds,
        count: quizCount,
        question_type: quizType,
        difficulty: quizDifficulty,
        title: quizTitle || `Bài tập AI - ${selected.title}`,
        description: quizDescription,
      });
      let current = job;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (current.status === 'completed' && current.draft_id) {
          const draft = await AIQuizAPI.getDraft(current.draft_id);
          setQuizDraft(draft);
          setQuizTitle(draft.title);
          setQuizDescription(draft.description);
          return;
        }
        if (current.status === 'failed') {
          throw new Error(current.error || 'Gemini không thể sinh câu hỏi.');
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        current = await AIQuizAPI.getGenerationJob(current.id);
      }
      throw new Error('AI sinh đề quá thời gian chờ. Hãy thử lại hoặc giảm số câu hỏi.');
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuizLoading(false);
    }
  };

  const updateQuizQuestion = (questionId: string, patch: Partial<AIQuizQuestion>) => {
    if (!quizDraft) return;
    setQuizDraft({
      ...quizDraft,
      questions: quizDraft.questions.map((question) =>
        question.id === questionId ? { ...question, ...patch } : question
      ),
    });
  };

  const persistDraftEdit = async (draft: AIQuizDraft) => {
    try {
      await AIQuizAPI.updateDraft(draft.id, {
        title: draft.title,
        description: draft.description,
        questions: draft.questions,
      });
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteQuizQuestion = (questionId: string) => {
    if (!quizDraft) return;
    const draft = {
      ...quizDraft,
      questions: quizDraft.questions.filter((question) => question.id !== questionId),
    };
    setQuizDraft(draft);
    void persistDraftEdit(draft);
  };

  const regenerateQuizQuestion = async (questionId: string) => {
    if (!quizDraft) return;
    setQuizLoading(true);
    setQuizError(null);
    try {
      setQuizDraft(await AIQuizAPI.regenerateQuestion(quizDraft.id, questionId));
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuizLoading(false);
    }
  };

  const regenerateQuiz = async () => {
    if (!quizDraft) return;
    setQuizLoading(true);
    setQuizError(null);
    try {
      setQuizDraft(await AIQuizAPI.regenerate(quizDraft.id));
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuizLoading(false);
    }
  };

  const saveQuiz = async () => {
    if (!quizDraft) return;
    if (!quizDeadline) {
      setQuizError('Vui lòng nhập hạn nộp.');
      return;
    }
    setQuizLoading(true);
    setQuizError(null);
    try {
      const result = await AIQuizAPI.save(quizDraft.id, {
        title: quizTitle,
        description: quizDescription,
        deadline: quizDeadline,
        max_score: quizMaxScore,
        weight: quizWeight,
        questions: quizDraft.questions,
      });
      await onRefreshAssignments?.();
      resetQuiz();
      setAssignmentCreatorOpen(false);
      setError(`Đã lưu bài tập AI #${result.assignment_id} trong bài học.`);
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuizLoading(false);
    }
  };

  const saveManualAssignment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const course = courses.find((item) => String(item.id) === String(classId));
    if (!course) {
      setManualAssignmentError('Không tìm thấy lớp học của bài học này.');
      return;
    }

    setManualAssignmentLoading(true);
    setManualAssignmentError(null);
    setManualAssignmentMessage(null);
    try {
      const assignmentId = await onCreateAssignment({
        courseId: String(course.id),
        lessonId: String(selected.id),
        courseCode: course.class_code || course.code,
        courseTitle: course.class_name || course.title,
        title: manualAssignment.title.trim(),
        description: manualAssignment.description.trim(),
        dueDate: manualAssignment.deadline,
        weightPercent: Number(manualAssignment.weight),
        maxScore: Number(manualAssignment.maxScore),
        status: 'pending',
        totalSubmissions: 0,
        pendingGradingCount: 0,
        submissions: [],
      });
      setManualAssignment({
        title: '',
        description: '',
        deadline: getDefaultAssignmentDeadline(),
        maxScore: 10,
        weight: 20,
      });
      setManualAssignmentMessage(`Đã tạo bài tập #${assignmentId}. Có thể theo dõi bài nộp và chấm điểm trong phần Bài tập của bài học này.`);
    } catch (err) {
      setManualAssignmentError(err instanceof Error ? err.message : String(err));
    } finally {
      setManualAssignmentLoading(false);
    }
  };

  const save = async () => {
    if (!classId || !draft.title.trim()) return;
    setError(null);
    try {
      const saved = editingId
        ? await LessonsAPI.update(editingId, draft)
        : await LessonsAPI.create(classId, draft);
      const list = await LessonsAPI.listForClass(classId);
      setLessons(list);
      setSelected(saved);
      setEditingId(null);
      setDraft({ title: saved.title, description: saved.description, content: saved.content, status: saved.status });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const changeLessonStatus = async () => {
    if (!selected) return;
    const status = selected.status === 'published' ? 'draft' : 'published';
    setError(null);
    try {
      const updated = await LessonsAPI.setStatus(selected.id, status);
      setSelected(updated);
      setLessons((items) => items.map((item) => item.id === updated.id ? updated : item));
      setDraft({ title: updated.title, description: updated.description, content: updated.content, status: updated.status });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async (lessonId: number) => {
    if (!window.confirm('Xóa bài học này?')) return;
    await LessonsAPI.delete(lessonId);
    setLessons((items) => items.filter((item) => item.id !== lessonId));
    resetDraft();
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= lessons.length) return;
    const reordered = [...lessons];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setLessons(reordered);
    await LessonsAPI.reorder(classId, reordered.map((item) => item.id));
  };

  const openLesson = (lesson: Lesson) => {
    setSelected(lesson);
    setEditingId(null);
    setDraft({ title: lesson.title, description: lesson.description, content: lesson.content, status: lesson.status });
    resetChat();
    resetQuiz();
    resetManualAssignment();
    setAssignmentCreationMode('manual');
    setAssignmentCreatorOpen(false);
  };

  const lessonAssignments = selected
    ? assignments.filter((assignment) =>
      String(assignment.courseId) === String(classId) &&
      String(assignment.lessonId) === String(selected.id)
    )
    : [];
  const unlinkedAssignments = assignments.filter((assignment) =>
    String(assignment.courseId) === String(classId) && !assignment.lessonId
  );
  const renderAssignmentManagement = (items: Assignment[], key: string) => (
    <LecturerAssignments
      key={key}
      {...assignmentActions}
      assignments={items}
      courses={courses}
      onCreateAssignment={onCreateAssignment}
      loading={assignmentsLoading}
      error={assignmentsError}
    />
  );
  const renderLessonEditor = () => (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">
          Tên bài học
          <input
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="Ví dụ: Giới thiệu về..."
            className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Mô tả ngắn
          <input
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            placeholder="Tóm tắt nội dung bài học"
            className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
      </div>
      <label className="block text-xs font-semibold text-slate-600">
        Nội dung bài học
        <textarea
          value={draft.content}
          onChange={(event) => setDraft({ ...draft, content: event.target.value })}
          placeholder="Nhập nội dung bài học..."
          rows={6}
          className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="text-xs font-semibold text-slate-600">
          Trạng thái
          <select
            value={draft.status}
            onChange={(event) => setDraft({ ...draft, status: event.target.value as 'draft' | 'published' })}
            className="ml-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-700"
          >
            <option value="draft">Nháp</option>
            <option value="published">Đã xuất bản</option>
          </select>
        </label>
        <div className="flex items-center gap-2">
          {editingId && (
            <button
              type="button"
              onClick={() => {
                if (!selected) return;
                setDraft({ title: selected.title, description: selected.description, content: selected.content, status: selected.status });
                setEditingId(null);
              }}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={!draft.title.trim()}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {editingId ? 'Lưu thay đổi' : 'Tạo bài học'}
          </button>
        </div>
      </div>
    </div>
  );
  const assignedCourses = filterCoursesAssignedToLecturer(courses, currentUser);
  const subjects = Array.from(new Set(assignedCourses.map((course) => course.subject || course.department).filter(Boolean)));
  const filteredCourses = assignedCourses.filter((course) => {
    const search = classSearch.trim().toLowerCase();
    const searchable = [
      course.class_code || course.code,
      course.class_name || course.title,
      course.subject || course.department,
      course.room,
      course.lecturer || course.lecturerName,
    ].join(' ').toLowerCase();
    return searchable.includes(search) &&
      (selectedSubject === 'all' || (course.subject || course.department) === selectedSubject);
  });
  const selectedCourse = assignedCourses.find((course) => Number(course.id) === classId);

  if (classPickerOpen || !selectedCourse) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h1 className="text-xl font-bold text-slate-900">Chọn lớp học</h1>
          <p className="mt-1 text-sm text-slate-500">Chọn lớp để quản lý bài học, tài liệu, bài tập và bài nộp.</p>
        </div>
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={classSearch}
              onChange={(event) => setClassSearch(event.target.value)}
              placeholder="Tìm mã lớp, tên lớp, môn học..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <div className="flex max-w-full gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedSubject('all')}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold ${selectedSubject === 'all' ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}
            >
              Tất cả môn ({assignedCourses.length})
            </button>
            {subjects.map((subject) => (
              <button
                type="button"
                key={subject}
                onClick={() => setSelectedSubject(subject)}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold ${selectedSubject === subject ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}
              >
                {subject}
              </button>
            ))}
          </div>
        </div>
        {filteredCourses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            {assignedCourses.length === 0
              ? 'Bạn chưa được phân công lớp học nào.'
              : 'Không tìm thấy lớp học phù hợp.'}
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {filteredCourses.map((course) => {
              const enrolled = Math.max(course.enrolledStudentIds?.length || 0, Number(course.enrolledCount) || 0);
              const capacity = Number(course.capacity) || 0;
              const capacityPercent = capacity ? Math.min(100, Math.round((enrolled / capacity) * 100)) : 0;
              return (
                <article key={course.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition-shadow hover:shadow-md">
                  <div className={`${course.bannerColor || 'bg-indigo-600'} p-5 text-white`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-lg bg-black/25 px-2.5 py-1 font-mono text-xs font-extrabold">
                        {course.class_code || course.code}
                      </span>
                      <span className="rounded-md bg-white/20 px-2 py-1 text-xs font-medium">{course.credits || 0} tín chỉ</span>
                    </div>
                    <h2 className="mt-3 text-lg font-bold leading-snug">{course.class_name || course.title}</h2>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-white/85">
                      <Layers className="h-3.5 w-3.5" /> {course.subject || course.department || 'Chưa phân loại'}
                    </p>
                  </div>
                  <div className="space-y-4 p-5">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                        <span className="block text-slate-500">Sĩ số lớp</span>
                        <div className="mt-1 flex items-baseline gap-1">
                          <strong className="text-base text-slate-900">{enrolled}</strong>
                          <span className="text-slate-400">/ {capacity || '—'} chỗ</span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                          <div className="h-full rounded-full bg-amber-500" style={{ width: `${capacityPercent}%` }} />
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                        <span className="block text-slate-500">Giảng viên</span>
                        <strong className="mt-1 block truncate text-slate-900">{course.lecturer || course.lecturerName || 'Chưa phân công'}</strong>
                        <span className="mt-1 block font-semibold text-emerald-600">● Phụ trách lớp</span>
                      </div>
                    </div>
                    <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs">
                      <div className="flex items-center gap-2 text-slate-700">
                        <Clock className="h-4 w-4 shrink-0 text-indigo-500" />
                        <span><span className="text-slate-400">Lịch học: </span>{course.schedule || 'Chưa cập nhật'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-700">
                        <MapPin className="h-4 w-4 shrink-0 text-rose-500" />
                        <span><span className="text-slate-400">Phòng: </span>{course.room || 'Chưa cập nhật'}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                      <span className="text-xs text-slate-500">{course.semester || 'Học kỳ hiện tại'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (classSelectionOnly && onClassSelected) {
                            onClassSelected(Number(course.id));
                            return;
                          }
                          setClassId(Number(course.id));
                          setClassPickerOpen(false);
                          resetDraft();
                        }}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <Users className="h-3.5 w-3.5" /> Mở quản lý bài học
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý bài học</h1>
          <p className="text-sm text-slate-500">Môn học → Bài học → Tài liệu / Bài tập / AI</p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (onBackToWorkspace) {
              onBackToWorkspace();
              return;
            }
            setClassPickerOpen(true);
            resetDraft();
          }}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" /> {onBackToWorkspace ? 'Các lựa chọn lớp học' : 'Chọn lớp khác'}
        </button>
      </div>
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {selected ? (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="min-w-0">
              <button
                type="button"
                onClick={resetDraft}
                className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-700"
              >
                <ArrowLeft className="h-4 w-4" /> Danh sách bài học
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
                  Bài {selected.sort_order}
                </span>
                <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${selected.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                  {selected.status === 'published' ? 'Đã xuất bản' : 'Nháp'}
                </span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-slate-900">{selected.title}</h2>
              {selected.description && <p className="mt-1 text-sm text-slate-500">{selected.description}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!editingId && (
                <button
                  type="button"
                  onClick={() => setEditingId(selected.id)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Chỉnh sửa
                </button>
              )}
              <button
                type="button"
                onClick={() => void changeLessonStatus()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {selected.status === 'published' ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                {selected.status === 'published' ? 'Ẩn bài học' : 'Xuất bản'}
              </button>
              <button
                type="button"
                onClick={() => void remove(selected.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-4 w-4" /> Xóa
              </button>
            </div>
          </div>
          {editingId ? (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 sm:p-5">
              <h3 className="mb-4 font-bold text-slate-800">Chỉnh sửa thông tin bài học</h3>
              {renderLessonEditor()}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <h3 className="mb-2 text-sm font-bold text-slate-800">Nội dung bài học</h3>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {selected.content || 'Chưa có nội dung bài học.'}
              </p>
            </div>
          )}
          {selected && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-bold text-slate-800">Tài liệu bài học</h3>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700">
                  <Upload className="h-4 w-4" />
                  {uploading ? 'Đang xử lý...' : 'Tải tài liệu'}
                  <input
                    type="file"
                    accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    className="hidden"
                    disabled={uploading}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadDocument(file);
                      event.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
              {documentError && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{documentError}</div>}
              {documentLoading ? (
                <p className="text-sm text-slate-500">Đang tải tài liệu...</p>
              ) : documents.length === 0 ? (
                <p className="text-sm text-slate-500">Chưa có tài liệu.</p>
              ) : (
                <div className="space-y-2">
                  {documents.map((document) => (
                    <div key={document.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-800">{document.file_name}</p>
                        <p className="text-xs text-slate-500">
                          {document.file_type.toUpperCase()} • {(document.file_size / (1024 * 1024)).toFixed(2)} MB • {new Date(document.created_at).toLocaleString()}
                          {' • '}{document.status === 'ready' ? `${document.chunk_count || 0} đoạn` : document.status}
                          {' • Baseline V0: '}{embeddingStatusLabel(document.embedding_status)}
                          {' • Advanced: '}{embeddingStatusLabel(document.advanced_embedding_status)}
                          {document.advanced_chunk_count
                            ? ` (${document.advanced_indexed_vector_count || 0}/${document.advanced_chunk_count} vectors)`
                            : ''}
                        </p>
                        {document.error && <p className="mt-1 text-xs text-rose-600">{document.error}</p>}
                        {document.embedding_error && <p className="mt-1 text-xs text-rose-600">{document.embedding_error}</p>}
                        {document.advanced_embedding_error && <p className="mt-1 text-xs text-rose-600">{document.advanced_embedding_error}</p>}
                      </div>
                      {document.status === 'ready' &&
                        document.embedding_status !== 'ready' &&
                        document.embedding_status !== 'not_required' && (
                          <button
                            type="button"
                            onClick={() => void reindexBaselineDocument(document.id)}
                            disabled={uploading}
                            title="Tạo Baseline V0 embedding để phục hồi khả năng rollback"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <RefreshCw className="h-4 w-4" />
                            {document.embedding_status === 'pending' ? 'Tiếp tục V0' : 'Thử lại V0'}
                          </button>
                        )}
                      {document.status === 'ready' && (
                        <button
                          type="button"
                          onClick={() => void reindexAdvancedDocument(document.id)}
                          disabled={uploading}
                          title="Tạo hoặc cập nhật Advanced index; Baseline V0 được giữ nguyên"
                          className="inline-flex items-center gap-1 rounded-lg border border-violet-200 px-2 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50"
                        >
                          <Sparkles className="h-4 w-4" />
                          {document.advanced_embedding_status === 'ready'
                            ? 'Cập nhật index'
                            : document.advanced_embedding_status === 'pending'
                              ? 'Tiếp tục xử lý'
                              : 'Tạo Advanced index'}
                        </button>
                      )}
                      <button onClick={() => void downloadDocument(document)} title="Xem hoặc tải xuống" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><Download className="h-4 w-4" /></button>
                      <label className="cursor-pointer rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" title="Thay thế tài liệu">
                        <RefreshCw className="h-4 w-4" />
                        <input
                          type="file"
                          accept=".pdf,.docx,.pptx"
                          className="hidden"
                          disabled={uploading}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void replaceDocument(document.id, file);
                            event.currentTarget.value = '';
                          }}
                        />
                      </label>
                      <button onClick={() => void deleteDocument(document.id)} title="Xóa tài liệu" className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {selected && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-800">Bài tập và bài nộp</h3>
                  <p className="mt-1 text-xs text-slate-500">Quản lý bài tập, bài nộp và công cụ chấm điểm.</p>
                </div>
                <button
                  type="button"
                  aria-expanded={assignmentCreatorOpen}
                  aria-controls="lesson-assignment-creator"
                  onClick={() => setAssignmentCreatorOpen((isOpen) => !isOpen)}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                >
                  <Plus className={`h-4 w-4 transition-transform ${assignmentCreatorOpen ? 'rotate-45' : ''}`} />
                  {assignmentCreatorOpen ? 'Đóng tạo bài tập' : 'Tạo bài tập mới'}
                </button>
              </div>
              <Modal
                isOpen={assignmentCreatorOpen}
                onClose={() => setAssignmentCreatorOpen(false)}
                title="Tạo bài tập mới"
                subtitle={`Bài học: ${selected.title}`}
                maxWidth="xl"
              >
              {assignmentCreatorOpen && (
                <div id="lesson-assignment-creator" className="space-y-4 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4">
                  <div>
                    <p className="mb-2 text-xs font-semibold text-slate-600">Chọn cách tạo bài tập</p>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Phương thức tạo bài tập">
                      <button
                        type="button"
                        aria-pressed={assignmentCreationMode === 'manual'}
                        onClick={() => setAssignmentCreationMode('manual')}
                        className={`rounded-lg px-4 py-2 text-sm font-semibold ${assignmentCreationMode === 'manual' ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                      >
                        Tạo bài tập thủ công
                      </button>
                      <button
                        type="button"
                        aria-pressed={assignmentCreationMode === 'ai'}
                        onClick={() => setAssignmentCreationMode('ai')}
                        className={`rounded-lg px-4 py-2 text-sm font-semibold ${assignmentCreationMode === 'ai' ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                      >
                        Tạo bài tập bằng AI
                      </button>
                    </div>
                  </div>
                  {assignmentCreationMode === 'manual' && (
                    <form onSubmit={(event) => void saveManualAssignment(event)} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                      <input
                        required
                        value={manualAssignment.title}
                        onChange={(event) => setManualAssignment({ ...manualAssignment, title: event.target.value })}
                        placeholder="Tên bài tập"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      />
                      <textarea
                        required
                        value={manualAssignment.description}
                        onChange={(event) => setManualAssignment({ ...manualAssignment, description: event.target.value })}
                        placeholder="Mô tả và yêu cầu bài tập"
                        rows={3}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      />
                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="text-xs font-semibold text-slate-700">Hạn nộp
                          <input
                            required
                            type="datetime-local"
                            value={manualAssignment.deadline}
                            onChange={(event) => setManualAssignment({ ...manualAssignment, deadline: event.target.value })}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                          />
                        </label>
                        <label className="text-xs font-semibold text-slate-700">Điểm tối đa
                          <input
                            required
                            type="number"
                            min={0.25}
                            step={0.25}
                            value={manualAssignment.maxScore}
                            onChange={(event) => setManualAssignment({ ...manualAssignment, maxScore: Number(event.target.value) })}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                          />
                        </label>
                        <label className="text-xs font-semibold text-slate-700">Trọng số (%)
                          <input
                            required
                            type="number"
                            min={0}
                            step={1}
                            value={manualAssignment.weight}
                            onChange={(event) => setManualAssignment({ ...manualAssignment, weight: Number(event.target.value) })}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                          />
                        </label>
                      </div>
                      {manualAssignmentError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{manualAssignmentError}</p>}
                      {manualAssignmentMessage && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{manualAssignmentMessage}</p>}
                      <button
                        type="submit"
                        disabled={manualAssignmentLoading}
                        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {manualAssignmentLoading ? 'Đang tạo...' : 'Tạo bài tập thủ công'}
                      </button>
                    </form>
                  )}
                </div>
              )}
          {assignmentCreationMode === 'ai' && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-bold text-slate-800">Tạo bài tập bằng AI</h3>
                {quizDraft && <button onClick={resetQuiz} className="text-xs text-slate-500">Hủy đề</button>}
              </div>
              {!quizDraft ? (
                <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Tài liệu nguồn</label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {documents.filter((document) => document.status === 'ready').map((document) => (
                        <label key={document.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs">
                          <input
                            type="checkbox"
                            checked={quizDocumentIds.includes(document.id)}
                            onChange={(event) => setQuizDocumentIds((ids) =>
                              event.target.checked ? [...ids, document.id] : ids.filter((id) => id !== document.id)
                            )}
                          />
                          <span className="truncate">{document.file_name}</span>
                        </label>
                      ))}
                    </div>
                    {documents.filter((document) => document.status === 'ready').length === 0 &&
                      <p className="text-xs text-slate-500">Chưa có tài liệu đọc được. Có thể dùng nội dung bài học làm nguồn.</p>}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="text-xs font-semibold text-slate-700">Số câu hỏi
                      <input type="number" min={1} max={20} value={quizCount} onChange={(event) => setQuizCount(Number(event.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                    </label>
                    <label className="text-xs font-semibold text-slate-700">Loại câu hỏi
                      <select value={quizType} onChange={(event) => setQuizType(event.target.value as typeof quizType)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                        <option value="multiple_choice">Trắc nghiệm</option>
                        <option value="essay">Tự luận</option>
                        <option value="mixed">Kết hợp</option>
                      </select>
                    </label>
                    <label className="text-xs font-semibold text-slate-700">Độ khó
                      <select value={quizDifficulty} onChange={(event) => setQuizDifficulty(event.target.value as typeof quizDifficulty)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                        <option value="mixed">Hỗn hợp</option>
                        <option value="easy">Dễ</option>
                        <option value="medium">Trung bình</option>
                        <option value="hard">Khó</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input value={quizTitle} onChange={(event) => setQuizTitle(event.target.value)} placeholder="Tên bài tập" className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                    <input value={quizDescription} onChange={(event) => setQuizDescription(event.target.value)} placeholder="Mô tả" className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  </div>
                  {quizError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{quizError}</p>}
                  <button onClick={() => void generateQuiz()} disabled={quizLoading} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    {quizLoading ? 'Đang sinh đề...' : 'Sinh đề bằng AI'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    Kiểm tra và chỉnh sửa câu hỏi, đáp án đúng cùng hướng dẫn chấm trước khi lưu.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input value={quizTitle} onChange={(event) => setQuizTitle(event.target.value)} onBlur={() => void persistDraftEdit({ ...quizDraft, title: quizTitle })} placeholder="Tên bài tập" className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                    <input value={quizDescription} onChange={(event) => setQuizDescription(event.target.value)} onBlur={() => void persistDraftEdit({ ...quizDraft, description: quizDescription })} placeholder="Mô tả" className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                  </div>
                  {quizDraft.questions.map((question, index) => (
                    <div key={question.id} className="rounded-lg border border-slate-200 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-600">Câu {index + 1} • {question.type === 'essay' ? 'Tự luận' : 'Trắc nghiệm'} • {question.difficulty}</span>
                        <div className="flex gap-2">
                          <button onClick={() => void regenerateQuizQuestion(question.id)} className="text-xs text-indigo-600">Tạo lại câu</button>
                          <button onClick={() => deleteQuizQuestion(question.id)} className="text-xs text-rose-600">Xóa</button>
                        </div>
                      </div>
                      <textarea value={question.prompt} onChange={(event) => updateQuizQuestion(question.id, { prompt: event.target.value })} onBlur={() => void persistDraftEdit(quizDraft)} rows={2} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                      {question.type === 'multiple_choice' && question.options && (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {question.options.map((option, optionIndex) => (
                            <label key={optionIndex} className="flex items-center gap-2 text-xs">
                              <input type="radio" name={`correct-${question.id}`} checked={question.correct_option === optionIndex} onChange={() => updateQuizQuestion(question.id, { correct_option: optionIndex })} aria-label={`Chọn phương án ${String.fromCharCode(65 + optionIndex)} là đáp án đúng`} />
                              <span className="text-slate-500">{String.fromCharCode(65 + optionIndex)}.</span>
                              <input value={option} onChange={(event) => {
                                const options = [...question.options!];
                                options[optionIndex] = event.target.value;
                                updateQuizQuestion(question.id, { options });
                              }} onBlur={() => void persistDraftEdit(quizDraft)} className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1" />
                            </label>
                          ))}
                          <input value={question.explanation || ''} onChange={(event) => updateQuizQuestion(question.id, { explanation: event.target.value })} onBlur={() => void persistDraftEdit(quizDraft)} placeholder="Giải thích đáp án" className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                        </div>
                      )}
                      {question.type === 'essay' && (
                        <div className="mt-2 grid gap-2">
                          <textarea value={question.reference_answer || ''} onChange={(event) => updateQuizQuestion(question.id, { reference_answer: event.target.value })} onBlur={() => void persistDraftEdit(quizDraft)} rows={2} placeholder="Đáp án tham khảo" className="rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                          <textarea value={question.key_points?.join('\n') || ''} onChange={(event) => updateQuizQuestion(question.id, { key_points: event.target.value.split('\n').map((point) => point.trim()).filter(Boolean) })} onBlur={() => void persistDraftEdit(quizDraft)} rows={2} placeholder="Các ý chính (mỗi ý một dòng)" className="rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                          <textarea value={question.grading_guidance || ''} onChange={(event) => updateQuizQuestion(question.id, { grading_guidance: event.target.value })} onBlur={() => void persistDraftEdit(quizDraft)} rows={2} placeholder="Hướng dẫn chấm" className="rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                        </div>
                      )}
                      <div className="mt-2 flex items-center gap-3 text-xs text-slate-500">
                        <label>Điểm <input type="number" min={0.25} step={0.25} value={question.points} onChange={(event) => updateQuizQuestion(question.id, { points: Number(event.target.value) })} onBlur={() => void persistDraftEdit(quizDraft)} className="ml-1 w-16 rounded border border-slate-200 px-1 py-1" /></label>
                        {question.sources?.map((source) => <span key={`${source.document_id}-${source.chunk_ids.join(',')}`}>{source.document_name}</span>)}
                      </div>
                    </div>
                  ))}
                  {quizError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{quizError}</p>}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input type="datetime-local" value={quizDeadline} onChange={(event) => setQuizDeadline(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                    <input type="number" min={0.25} step={0.25} value={quizMaxScore} onChange={(event) => setQuizMaxScore(Number(event.target.value))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Tổng điểm" />
                    <input type="number" min={0} step={1} value={quizWeight} onChange={(event) => setQuizWeight(Number(event.target.value))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="Trọng số %" />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => void regenerateQuiz()} disabled={quizLoading} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">Tạo lại toàn bộ</button>
                    <button onClick={() => void saveQuiz()} disabled={quizLoading || quizDraft.questions.length === 0} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{quizLoading ? 'Đang lưu...' : 'Duyệt và lưu assignment'}</button>
                  </div>
                </div>
              )}
            </div>
          )}
              </Modal>
            </div>
          )}
          {selected && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              {renderAssignmentManagement(lessonAssignments, `lesson-${selected.id}`)}
            </div>
          )}
          {selected && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-800">Trợ lý học tập AI</h3>
                </div>
                <div className="flex items-center gap-2">
                  <select value={chatScope} onChange={(event) => { setChatScope(event.target.value as 'lesson' | 'subject'); resetChat(); }} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
                    <option value="lesson">Bài học hiện tại</option>
                    <option value="subject">Toàn môn học</option>
                  </select>
                  <button onClick={resetChat} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">Cuộc hội thoại mới</button>
                </div>
              </div>
              <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
                {chatMessages.length === 0 && <p className="text-sm text-slate-500">Hỏi AI dựa trên tài liệu của bài học hoặc toàn môn học.</p>}
                {chatMessages.map((message) => (
                  <div key={message.id} className={`rounded-lg px-3 py-2 text-sm ${message.role === 'user' ? 'ml-10 bg-indigo-600 text-white' : 'mr-10 bg-white text-slate-700 border border-slate-200'}`}>
                    <p className="whitespace-pre-wrap">
                      {message.role === 'assistant' ? formatAiResponse(message.content) : message.content}
                    </p>
                    {message.role === 'assistant' &&
                      message.verificationStatus === 'PENDING_HUMAN_REVIEW' && (
                        <p className="mt-2 text-xs text-amber-700">
                          Đã kiểm tra tham chiếu và một số tín hiệu; tính đúng đắn ngữ nghĩa chưa được xác minh.
                        </p>
                      )}
                  </div>
                ))}
              </div>
              {chatError && <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{chatError}</div>}
              {chatSources.length > 0 && (
                <div className="mt-3 space-y-1">
                  <p className="text-xs font-semibold text-slate-600">Nguồn được trích dẫn</p>
                  {chatSources.map((source, index) => (
                    <div key={`${source.documentId}-${source.chunkIndex}-${index}`} className="rounded border border-slate-200 px-2 py-1 text-left text-xs text-slate-600">
                      <p>
                        [Nguồn {source.sourceIndex ?? index + 1}] {source.documentName} • {source.lessonTitle || `Bài học ${source.lessonId}`} • đoạn {source.chunkIndex + 1}
                        {source.pageNumbers?.length ? ` • trang ${source.pageNumbers.join(', ')}` : ''}
                      </p>
                      <p className="mt-0.5 text-slate-700">
                        {source.text.length > 240 ? `${source.text.slice(0, 240)}…` : source.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 flex gap-2">
                <input value={chatQuestion} onChange={(event) => setChatQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void sendChat(); }} maxLength={4000} placeholder="Nhập câu hỏi..." className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <button onClick={() => void sendChat()} disabled={chatLoading || !chatQuestion.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{chatLoading ? 'Đang xử lý...' : 'Gửi'}</button>
              </div>
            </div>
          )}
          {unlinkedAssignments.length > 0 && (
            <details className="rounded-xl border border-slate-200">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-700">
                Bài tập cũ chưa gắn bài học ({unlinkedAssignments.length})
              </summary>
              <div className="border-t border-slate-100 p-4">
                <p className="mb-3 text-xs text-slate-500">Các bài tập này vẫn được giữ nguyên và quản lý tại đây.</p>
                {renderAssignmentManagement(unlinkedAssignments, `unlinked-${classId}`)}
              </div>
            </details>
          )}
        </section>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600"><Plus className="h-5 w-5" /></span>
              <div>
                <h2 className="font-bold text-slate-900">Tạo bài học mới</h2>
                <p className="mt-0.5 text-xs text-slate-500">Nhập thông tin cơ bản để thêm vào lớp học.</p>
              </div>
            </div>
            {renderLessonEditor()}
          </section>
          <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-900">Danh sách bài học</h2>
                <p className="mt-0.5 text-xs text-slate-500">Chọn một bài học để xem tài liệu, bài tập và AI.</p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                {lessons.length} bài
              </span>
            </div>
            {loading ? (
              <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">Đang tải bài học...</p>
            ) : lessons.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
                <BookOpen className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">Chưa có bài học</p>
                <p className="mt-1 text-xs text-slate-500">Tạo bài học đầu tiên bằng biểu mẫu bên cạnh.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {lessons.map((lesson, index) => {
                  const assignmentCount = assignments.filter((item) => item.lessonId === String(lesson.id)).length;
                  return (
                    <article key={lesson.id} className="flex items-stretch gap-2 rounded-xl border border-slate-200 bg-white p-2 transition hover:border-indigo-200 hover:shadow-sm">
                      <button
                        type="button"
                        onClick={() => openLesson(lesson)}
                        className="min-w-0 flex-1 rounded-lg p-2 text-left"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">{lesson.sort_order}. {lesson.title}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lesson.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                            {lesson.status === 'published' ? 'Đã xuất bản' : 'Nháp'}
                          </span>
                        </div>
                        {lesson.description && <p className="mt-1 line-clamp-1 text-xs text-slate-500">{lesson.description}</p>}
                        <span className="mt-2 block text-xs text-slate-500">
                          {lesson.document_count ?? 0} tài liệu <span className="px-1 text-slate-300">•</span>
                          {lesson.assignment_count ?? assignmentCount} bài tập
                        </span>
                      </button>
                      <div className="flex shrink-0 flex-col justify-center border-l border-slate-100 pl-2">
                        <button
                          type="button"
                          aria-label={`Di chuyển bài ${lesson.title} lên`}
                          disabled={index === 0}
                          onClick={() => void move(index, -1)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Di chuyển bài ${lesson.title} xuống`}
                          disabled={index === lessons.length - 1}
                          onClick={() => void move(index, 1)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
