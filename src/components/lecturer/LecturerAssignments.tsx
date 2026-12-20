import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Plus,
  Clock,
  CheckCircle2,
  Users,
  Award,
  Upload,
  ChevronRight,
  Filter,
  Search,
  ArrowLeft,
  Download,
  MessageSquare,
  AlertTriangle,
  Check,
  Calendar,
  Sparkles,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  AIAnalysisRecord,
  Assignment,
  AssignmentSubmission,
  Course,
  SemanticReferenceMatch,
} from '../../types';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { PdfHighlightPreview } from './PdfHighlightPreview';

const getAnalysisStatusLabel = (status: AIAnalysisRecord['status']) => ({
  pending: 'Đang chờ xử lý',
  processing: 'Đang xử lý',
  completed: 'Đã phân tích',
  needs_review: 'Đã phân tích',
  approved: 'Đã được giảng viên duyệt',
  failed: 'Thất bại',
}[status] || status);

const getConfidenceLabel = (confidence: 'high' | 'medium' | 'low') => ({
  high: 'Cao',
  medium: 'Trung bình',
  low: 'Thấp',
}[confidence]);

interface ComparisonReference {
  source: 'answer' | 'submission';
  excerpt: string;
  page: number | null;
  url: string | null;
  loading: boolean;
  error: string | null;
}

interface LecturerAssignmentsProps {
  assignments: Assignment[];
  courses?: Course[];
  onCreateAssignment: (newAsg: Omit<Assignment, 'id'>) => Promise<string>;
  onUpdateAssignment?: (assignment: Assignment) => Promise<void>;
  onDeleteAssignment?: (assignmentId: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
  onGradeSubmission?: (asgId: string, studentId: string, score: number, feedback: string) => void | Promise<void>;
  onUploadAnswerKey?: (assignmentId: string, file: File) => Promise<void>;
  onGetAnswerKeyPdf?: (assignmentId: string) => Promise<Blob>;
  onUploadAssignmentPdf?: (assignmentId: string, file: File) => Promise<void>;
  onGetAssignmentPdf?: (assignmentId: string) => Promise<Blob>;
  onGetAIAnalysis?: (submissionId: string) => Promise<AIAnalysisRecord | null>;
  onAnalyzeSubmission?: (submissionId: string, force: boolean) => Promise<AIAnalysisRecord>;
  onApproveAIAnalysis?: (
    assignmentId: string,
    analysisId: string,
    score: number,
    feedback: string
  ) => Promise<void>;
  onGetSubmissionPdf?: (submissionId: string) => Promise<Blob>;
  onSearchSemanticReference?: (
    assignmentId: string,
    source: ComparisonReference['source'],
    submissionId: string,
    excerpt: string,
    page: number | null,
    ocrPages?: { page: number; text: string }[],
  ) => Promise<SemanticReferenceMatch | null>;
}

export const LecturerAssignments: React.FC<LecturerAssignmentsProps> = ({
  assignments,
  courses = [],
  onCreateAssignment,
  onUpdateAssignment,
  onDeleteAssignment,
  loading,
  error,
  onGradeSubmission,
  onUploadAnswerKey,
  onGetAnswerKeyPdf,
  onUploadAssignmentPdf,
  onGetAssignmentPdf,
  onGetAIAnalysis,
  onAnalyzeSubmission,
  onApproveAIAnalysis,
  onGetSubmissionPdf,
  onSearchSemanticReference,
}) => {
  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeViewingSubmissionsAsg, setActiveViewingSubmissionsAsg] = useState<Assignment | null>(null);
  const [activeGradingSub, setActiveGradingSub] = useState<{
    asg: Assignment;
    submission: AssignmentSubmission;
  } | null>(null);

  // Submissions search & filter state
  const [submissionsSearch, setSubmissionsSearch] = useState('');
  const [submissionsFilter, setSubmissionsFilter] = useState<'all' | 'needs_grading' | 'graded' | 'missing'>('all');

  // Form State for creating assignment
  const [title, setTitle] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [dueDateDate, setDueDateDate] = useState('2026-10-05');
  const [dueDateTime, setDueDateTime] = useState('23:59');
  const [weight, setWeight] = useState(20);
  const [maxScore, setMaxScore] = useState(10);
  const [description, setDescription] = useState('');
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);
  const [assignmentPdfFile, setAssignmentPdfFile] = useState<File | null>(null);
  const [creatingAssignmentId, setCreatingAssignmentId] = useState<string | null>(null);
  const [creatingAssignment, setCreatingAssignment] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (courses.length > 0 && !courses.some((course) => (course.code || course.class_code) === courseCode)) {
      setCourseCode(courses[0].code || courses[0].class_code);
    }
  }, [courses, courseCode]);

  // Grading Modal State
  const [gradeScore, setGradeScore] = useState<number>(9);
  const [gradeFeedback, setGradeFeedback] = useState<string>('');
  const [gradeSaved, setGradeSaved] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysisRecord | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [submissionPdfPage, setSubmissionPdfPage] = useState<number | null>(null);
  const [comparisonReference, setComparisonReference] = useState<ComparisonReference | null>(null);
  const comparisonRequestId = useRef(0);
  const comparisonCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comparisonObjectUrl = useRef<string | null>(null);
  const comparisonAnswerAssignmentId = useRef<string | null>(null);
  const [answerKeyStatus, setAnswerKeyStatus] = useState<Record<string, string>>({});
  const [assignmentPdfStatus, setAssignmentPdfStatus] = useState<Record<string, string>>({});
  const [answerPreviewUrl, setAnswerPreviewUrl] = useState<string | null>(null);
  const [answerPreviewError, setAnswerPreviewError] = useState<string | null>(null);
  const [assignmentPreviewUrl, setAssignmentPreviewUrl] = useState<string | null>(null);
  const [assignmentPreviewError, setAssignmentPreviewError] = useState<string | null>(null);

  useEffect(() => {
    const submissionId = activeGradingSub?.submission.id;
    if (!submissionId || !onGetAIAnalysis) {
      setAiAnalysis(null);
      return;
    }
    let cancelled = false;
    setAiAnalysis(null);
    setAiError(null);
    void onGetAIAnalysis(submissionId)
      .then((analysis) => {
        if (!cancelled) setAiAnalysis(analysis);
      })
      .catch((requestError) => {
        if (!cancelled) setAiError(requestError instanceof Error ? requestError.message : String(requestError));
      });
    return () => {
      cancelled = true;
    };
  }, [activeGradingSub?.submission.id]);

  useEffect(() => {
    const submissionId = activeGradingSub?.submission.id;
    if (!submissionId || !onGetAIAnalysis || aiAnalysis?.status !== 'processing') return;

    let cancelled = false;
    let timeout: number | undefined;
    const pollAnalysis = async () => {
      try {
        const analysis = await onGetAIAnalysis(submissionId);
        if (cancelled) return;
        setAiAnalysis(analysis);
        setAiError(null);
        if (analysis?.status === 'processing') {
          timeout = window.setTimeout(() => void pollAnalysis(), 1000);
        }
      } catch (requestError) {
        if (cancelled) return;
        setAiError(requestError instanceof Error ? requestError.message : String(requestError));
        timeout = window.setTimeout(() => void pollAnalysis(), 5000);
      }
    };
    timeout = window.setTimeout(() => void pollAnalysis(), 1000);
    return () => {
      cancelled = true;
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [activeGradingSub?.submission.id, aiAnalysis?.id, aiAnalysis?.status]);

  useEffect(() => {
    const submission = activeGradingSub?.submission;
    if (!submission?.pdfAvailable || !onGetSubmissionPdf) {
      setPdfUrl(null);
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    setPdfUrl(null);
    setPdfError(null);
    setSubmissionPdfPage(null);
    void onGetSubmissionPdf(submission.id)
      .then((file) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(file);
        setPdfUrl(objectUrl);
      })
      .catch((requestError) => {
        if (!cancelled) setPdfError(requestError instanceof Error ? requestError.message : String(requestError));
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeGradingSub?.submission.id]);

  useEffect(() => () => {
    if (answerPreviewUrl) URL.revokeObjectURL(answerPreviewUrl);
  }, [answerPreviewUrl]);

  useEffect(() => () => {
    if (assignmentPreviewUrl) URL.revokeObjectURL(assignmentPreviewUrl);
  }, [assignmentPreviewUrl]);

  // Handle Preset Deadlines
  const applyDeadlinePreset = (daysAhead: number, timeStr = '23:59') => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    const dateStr = d.toISOString().slice(0, 10);
    setDueDateDate(dateStr);
    setDueDateTime(timeStr);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingAssignment) return;
    if (!title.trim() || !description.trim()) return;

    const fullDueDate = `${dueDateDate} ${dueDateTime}`;
    const selectedCourse = courses.find(
      (course) => course.code === courseCode || course.class_code === courseCode
    );
    if (!selectedCourse) return;

    let assignmentCreated = Boolean(creatingAssignmentId);
    setCreatingAssignment(true);
    try {
      let assignmentId = creatingAssignmentId;
      if (!assignmentId) {
        assignmentId = await onCreateAssignment({
          courseId: selectedCourse.id,
          courseCode,
          courseTitle: selectedCourse.title || selectedCourse.class_name,
          title: title.trim(),
          description: description.trim(),
          dueDate: fullDueDate,
          weightPercent: Number(weight),
          maxScore: Number(maxScore),
          status: 'pending',
          totalSubmissions: 0,
          pendingGradingCount: 0,
          submissions: [],
        });
        assignmentCreated = true;
        setCreatingAssignmentId(assignmentId);
      }
      if (answerKeyFile) {
        if (!onUploadAnswerKey) throw new Error('Không thể tải đáp án PDF trong phiên này.');
        await onUploadAnswerKey(assignmentId, answerKeyFile);
      }
      if (assignmentPdfFile) {
        if (!onUploadAssignmentPdf) throw new Error('Không thể tải đề bài PDF trong phiên này.');
        await onUploadAssignmentPdf(assignmentId, assignmentPdfFile);
      }
      setShowCreateModal(false);
      setCreatingAssignmentId(null);
      setAnswerKeyFile(null);
      setAssignmentPdfFile(null);
      setCreateError(null);
      setTitle('');
      setDescription('');
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : String(submitError);
      setCreateError(assignmentCreated
        ? `Bài tập đã được tạo. Tải một trong các tệp PDF thất bại; hãy thử lại hoặc tải lên từ danh sách bài tập. ${message}`
        : message);
    } finally {
      setCreatingAssignment(false);
    }
  };

  const closeCreateModal = () => {
    if (creatingAssignment) return;
    setShowCreateModal(false);
    setCreatingAssignmentId(null);
    setAnswerKeyFile(null);
    setAssignmentPdfFile(null);
    setCreateError(null);
  };

  // Open grading modal for a student submission
  const openGradingModal = (asg: Assignment, sub: AssignmentSubmission) => {
    setActiveGradingSub({ asg, submission: sub });
    setGradeScore(sub.score !== undefined ? sub.score : 0);
    setGradeFeedback(sub.feedback || '');
    setGradeSaved(false);
    setGradeError(null);
    setAiError(null);
    setPdfError(null);
  };

  const requestAIAnalysis = async (force = false) => {
    if (!activeGradingSub || !onAnalyzeSubmission) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const analysis = await onAnalyzeSubmission(activeGradingSub.submission.id, force);
      setAiAnalysis(analysis);
    } catch (requestError) {
      setAiError(requestError instanceof Error ? requestError.message : String(requestError));
    } finally {
      setAiLoading(false);
    }
  };

  const uploadAnswerKey = async (assignmentId: string, file: File) => {
    if (!onUploadAnswerKey) return;
    setAnswerKeyStatus((previous) => ({ ...previous, [assignmentId]: 'Đang tải PDF đáp án...' }));
    try {
      await onUploadAnswerKey(assignmentId, file);
      setAnswerKeyStatus((previous) => ({ ...previous, [assignmentId]: `Đã lưu ${file.name}` }));
    } catch (uploadError) {
      setAnswerKeyStatus((previous) => ({
        ...previous,
        [assignmentId]: uploadError instanceof Error ? uploadError.message : String(uploadError),
      }));
    }
  };

  const uploadAssignmentPdf = async (assignmentId: string, file: File) => {
    if (!onUploadAssignmentPdf) return;
    setAssignmentPdfStatus((previous) => ({ ...previous, [assignmentId]: 'Đang tải đề bài PDF...' }));
    try {
      await onUploadAssignmentPdf(assignmentId, file);
      setAssignmentPdfStatus((previous) => ({ ...previous, [assignmentId]: `Đã lưu ${file.name}` }));
    } catch (uploadError) {
      setAssignmentPdfStatus((previous) => ({
        ...previous,
        [assignmentId]: uploadError instanceof Error ? uploadError.message : String(uploadError),
      }));
    }
  };

  const previewAssignmentPdf = async (assignmentId: string) => {
    if (!onGetAssignmentPdf) return;
    if (assignmentPreviewUrl) URL.revokeObjectURL(assignmentPreviewUrl);
    setAssignmentPreviewUrl(null);
    setAssignmentPreviewError(null);
    try {
      const file = await onGetAssignmentPdf(assignmentId);
      setAssignmentPreviewUrl(URL.createObjectURL(file));
    } catch (previewError) {
      setAssignmentPreviewError(previewError instanceof Error ? previewError.message : String(previewError));
    }
  };

  const previewAnswerKey = async (assignmentId: string) => {
    if (!onGetAnswerKeyPdf) return;
    if (answerPreviewUrl) URL.revokeObjectURL(answerPreviewUrl);
    setAnswerPreviewUrl(null);
    setAnswerPreviewError(null);
    try {
      const file = await onGetAnswerKeyPdf(assignmentId);
      setAnswerPreviewUrl(URL.createObjectURL(file));
    } catch (previewError) {
      setAnswerPreviewError(previewError instanceof Error ? previewError.message : String(previewError));
    }
  };

  const openSubmissionPdfReference = (page: number | null) => {
    setSubmissionPdfPage(page);
    document.getElementById('student-submission-pdf')?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  };

  const closeComparisonReference = () => {
    comparisonRequestId.current += 1;
    if (comparisonCloseTimer.current) {
      clearTimeout(comparisonCloseTimer.current);
      comparisonCloseTimer.current = null;
    }
    setComparisonReference(null);
  };

  const showComparisonReference = (source: ComparisonReference['source'], excerpt: string, page: number | null) => {
    if (!excerpt.trim()) return;
    if (comparisonCloseTimer.current) {
      clearTimeout(comparisonCloseTimer.current);
      comparisonCloseTimer.current = null;
    }
    const requestId = ++comparisonRequestId.current;
    const assignmentId = activeGradingSub?.asg.id ?? null;
    if (
      comparisonObjectUrl.current &&
      source === 'answer' &&
      comparisonAnswerAssignmentId.current !== assignmentId
    ) {
      URL.revokeObjectURL(comparisonObjectUrl.current);
      comparisonObjectUrl.current = null;
      comparisonAnswerAssignmentId.current = null;
    }
    const cachedAnswerUrl = source === 'answer' &&
      comparisonAnswerAssignmentId.current === assignmentId
      ? comparisonObjectUrl.current
      : null;

    const reference: ComparisonReference = {
      source,
      excerpt,
      page,
      url: source === 'submission' ? pdfUrl : cachedAnswerUrl,
      loading: source === 'answer' && !cachedAnswerUrl,
      error: null,
    };
    setComparisonReference(reference);

    if (source !== 'answer' || cachedAnswerUrl || !onGetAnswerKeyPdf || !assignmentId) return;
    void onGetAnswerKeyPdf(assignmentId)
      .then((file) => {
        if (requestId !== comparisonRequestId.current) return;
        const objectUrl = URL.createObjectURL(file);
        comparisonObjectUrl.current = objectUrl;
        comparisonAnswerAssignmentId.current = assignmentId;
        setComparisonReference((current) => current && requestId === comparisonRequestId.current
          ? { ...current, url: objectUrl, loading: false }
          : current);
      })
      .catch((requestError) => {
        if (requestId === comparisonRequestId.current) {
          setComparisonReference((current) => current && requestId === comparisonRequestId.current
            ? {
              ...current,
              loading: false,
              error: requestError instanceof Error ? requestError.message : String(requestError),
            }
            : current);
        }
      });
  };

  const scheduleComparisonReferenceClose = () => {
    if (comparisonCloseTimer.current) clearTimeout(comparisonCloseTimer.current);
    comparisonCloseTimer.current = setTimeout(closeComparisonReference, 900);
  };

  useEffect(() => () => {
    if (comparisonCloseTimer.current) clearTimeout(comparisonCloseTimer.current);
    if (comparisonObjectUrl.current) URL.revokeObjectURL(comparisonObjectUrl.current);
  }, []);

  // Save grade
  const handleSaveGrade = async () => {
    if (!activeGradingSub) return;
    const { asg, submission } = activeGradingSub;

    setGradeError(null);
    try {
      if (
        aiAnalysis &&
        ['completed', 'needs_review'].includes(aiAnalysis.status) &&
        onApproveAIAnalysis
      ) {
        await onApproveAIAnalysis(asg.id, aiAnalysis.id, Number(gradeScore), gradeFeedback.trim());
        setAiAnalysis({
          ...aiAnalysis,
          status: 'approved',
          official_score: Number(gradeScore),
          official_feedback: gradeFeedback.trim(),
          approved_at: new Date().toISOString(),
        });
      } else if (onGradeSubmission) {
        await onGradeSubmission(asg.id, submission.studentId, Number(gradeScore), gradeFeedback.trim());
      }
    } catch (saveError) {
      setGradeError(saveError instanceof Error ? saveError.message : String(saveError));
      return;
    }

    setGradeSaved(true);
    setTimeout(() => {
      // Update currently viewed assignment if active
      if (activeViewingSubmissionsAsg && activeViewingSubmissionsAsg.id === asg.id) {
        const updatedSubs = (activeViewingSubmissionsAsg.submissions || []).map((s) =>
          s.studentId === submission.studentId
            ? {
                ...s,
                status: 'graded' as const,
                score: Number(gradeScore),
                feedback: gradeFeedback.trim(),
                gradedAt: 'Just now',
                gradedBy: '',
              }
            : s
        );
        setActiveViewingSubmissionsAsg({
          ...activeViewingSubmissionsAsg,
          submissions: updatedSubs,
          pendingGradingCount: updatedSubs.filter((s) => s.status === 'submitted' || s.status === 'late').length,
        });
      }
      closeComparisonReference();
      setActiveGradingSub(null);
      setGradeSaved(false);
    }, 900);
  };

  // Helper stats across all assignments
  const totalAssignments = assignments.length;
  const totalPendingGrading = assignments.reduce((acc, a) => acc + (a.pendingGradingCount || 0), 0);
  const totalSubmissions = assignments.reduce((acc, a) => acc + (a.totalSubmissions || 0), 0);

  // If currently viewing submissions for a specific assignment:
  if (activeViewingSubmissionsAsg) {
    // Current assignment being viewed
    const curAsg =
      assignments.find((a) => a.id === activeViewingSubmissionsAsg.id) || activeViewingSubmissionsAsg;
    const subs = curAsg.submissions || [];

    const filteredSubs = subs.filter((sub) => {
      const matchSearch =
        sub.studentName.toLowerCase().includes(submissionsSearch.toLowerCase()) ||
        sub.studentId.includes(submissionsSearch) ||
        sub.studentEmail.toLowerCase().includes(submissionsSearch.toLowerCase());

      if (!matchSearch) return false;

      if (submissionsFilter === 'needs_grading') {
        return sub.status === 'submitted' || sub.status === 'late';
      }
      if (submissionsFilter === 'graded') {
        return sub.status === 'graded';
      }
      if (submissionsFilter === 'missing') {
        return sub.status === 'missing';
      }
      return true;
    });

    const enrolledTotal = subs.length;
    const submittedCount = subs.filter((s) => s.status !== 'missing').length;
    const needsGradingCount = subs.filter((s) => s.status === 'submitted' || s.status === 'late').length;
    const gradedCount = subs.filter((s) => s.status === 'graded').length;
    const gradedWithScore = subs.filter((s) => s.status === 'graded' && s.score !== undefined);
    const avgScore =
      gradedWithScore.length > 0
        ? Math.round(
            (gradedWithScore.reduce((acc, s) => acc + (s.score || 0), 0) / gradedWithScore.length) * 10
          ) / 10
        : 0;

    return (
      <div className="space-y-6">
        {loading && <div className="text-xs text-slate-500">Đang tải lại bài tập...</div>}
        {error && <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{error}</div>}
        {/* Back and Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              id="btn-back-to-assignments"
              onClick={() => {
                setActiveViewingSubmissionsAsg(null);
                setSubmissionsSearch('');
                setSubmissionsFilter('all');
              }}
              className="p-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-colors shadow-2xs"
              title="Back to assignments list"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-indigo-700 text-xs px-2 py-0.5 bg-indigo-50 rounded-md">
                  {curAsg.courseCode}
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-xs text-slate-500 font-medium">{curAsg.courseTitle}</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight mt-0.5">
                Bài nộp: {curAsg.title}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 px-3.5 py-2 rounded-xl">
            <Clock className="w-4 h-4 text-indigo-600" />
            <span>
              Hạn nộp: <strong className="text-slate-900">{curAsg.dueDate}</strong>
            </span>
          </div>
        </div>

        {/* Assignment Info Banner */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4.5 text-xs text-slate-700 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
              Mô tả bài tập và yêu cầu nộp bài
            </span>
            <div className="flex items-center gap-3 font-medium text-slate-600">
              <span>Trọng số: {curAsg.weightPercent}%</span>
              <span>•</span>
              <span>Điểm tối đa: {curAsg.maxScore}</span>
            </div>
          </div>
          <p className="leading-relaxed text-slate-600">{curAsg.description}</p>
        </div>

        {/* Submissions Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-medium text-slate-500 block">Danh sách đã đăng ký</span>
            <span className="text-xl font-black text-slate-900 mt-0.5 block">{enrolledTotal}</span>
            <span className="text-[10px] text-slate-400">Tổng sinh viên</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-medium text-blue-600 block">Đã nộp</span>
            <span className="text-xl font-black text-blue-900 mt-0.5 block">{submittedCount}</span>
            <span className="text-[10px] text-blue-500 font-medium">
              {enrolledTotal > 0 ? Math.round((submittedCount / enrolledTotal) * 100) : 0}% đã nộp
            </span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-medium text-amber-700 block">Cần chấm điểm</span>
            <span className="text-xl font-black text-amber-800 mt-0.5 block">{needsGradingCount}</span>
            <span className="text-[10px] text-amber-600 font-medium">Chờ duyệt</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-medium text-emerald-700 block">Đã chấm</span>
            <span className="text-xl font-black text-emerald-800 mt-0.5 block">{gradedCount}</span>
            <span className="text-[10px] text-emerald-600 font-medium">Đã công bố nhận xét</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs col-span-2 sm:col-span-1">
            <span className="text-[11px] font-medium text-indigo-700 block">Điểm trung bình</span>
            <span className="text-xl font-black text-indigo-900 mt-0.5 block">
              {avgScore > 0 ? `${avgScore} / ${curAsg.maxScore}` : 'Chưa có'}
            </span>
            <span className="text-[10px] text-indigo-500 font-medium">Kết quả lớp học</span>
          </div>
        </div>

        {/* Filter and Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              id="input-search-submissions"
              value={submissionsSearch}
              onChange={(e) => setSubmissionsSearch(e.target.value)}
              placeholder="Tìm sinh viên theo tên, mã sinh viên hoặc email..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500 text-slate-900"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: `Tất cả (${subs.length})` },
                { id: 'needs_grading', label: `Cần chấm (${needsGradingCount})` },
                { id: 'graded', label: `Đã chấm (${gradedCount})` },
                { id: 'missing', label: `Chưa nộp (${subs.filter((s) => s.status === 'missing').length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                id={`filter-submissions-${tab.id}`}
                onClick={() => setSubmissionsFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-all ${
                  submissionsFilter === tab.id
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Submissions Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3.5">Sinh viên</th>
                  <th className="px-4 py-3.5">Trạng thái nộp bài</th>
                  <th className="px-4 py-3.5">Tệp / bài nộp</th>
                  <th className="px-4 py-3.5">Thời gian nộp</th>
                  <th className="px-4 py-3.5">Điểm</th>
                  <th className="px-4 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-10 text-slate-400">
                      Không tìm thấy bài nộp phù hợp.
                    </td>
                  </tr>
                ) : (
                  filteredSubs.map((sub) => {
                    const isGraded = sub.status === 'graded';
                    const isSubmitted = sub.status === 'submitted';
                    const isLate = sub.status === 'late';
                    const isMissing = sub.status === 'missing';

                    return (
                      <tr key={sub.id} id={`sub-row-${sub.studentId}`} className="hover:bg-slate-50/70 transition-colors">
                        {/* Student Name & ID */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={
                                sub.avatarUrl ||
                                `https://ui-avatars.com/api/?name=${encodeURIComponent(sub.studentName || 'Sinh viên')}&background=6366f1&color=fff`
                              }
                              alt={sub.studentName}
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                            <div>
                              <span className="font-bold text-slate-900 block">{sub.studentName}</span>
                              <span className="text-[11px] text-slate-400 font-mono">
                                Mã SV: {sub.studentId} • {sub.studentEmail}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Status */}
                        <td className="px-4 py-3.5">
                          {isGraded && (
                            <Badge variant="emerald" size="sm">
                              Đã chấm
                            </Badge>
                          )}
                          {isSubmitted && (
                            <Badge variant="blue" size="sm">
                              Đã nộp
                            </Badge>
                          )}
                          {isLate && (
                            <Badge variant="amber" size="sm">
                              Nộp muộn
                            </Badge>
                          )}
                          {isMissing && (
                            <Badge variant="slate" size="sm">
                              Chưa nộp
                            </Badge>
                          )}
                        </td>

                        {/* Artifact */}
                        <td className="px-4 py-3.5">
                          {sub.fileName ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 font-mono text-indigo-700 font-semibold">
                                <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                <span className="truncate max-w-[170px]">{sub.fileName}</span>
                                {sub.fileSize && (
                                  <span className="text-[10px] text-slate-400 font-normal">
                                    ({sub.fileSize})
                                  </span>
                                )}
                              </div>
                              {sub.notes && (
                                <p className="text-[11px] text-slate-500 italic truncate max-w-[220px]">
                                  "{sub.notes}"
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 italic text-[11px]">Chưa tải tệp lên</span>
                          )}
                        </td>

                        {/* Submission Time */}
                        <td className="px-4 py-3.5">
                          {sub.submittedAt ? (
                            <div className="flex items-center gap-1 text-slate-600 font-medium">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              <span>{sub.submittedAt}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>

                        {/* Score */}
                        <td className="px-4 py-3.5">
                          {isGraded && sub.score !== undefined ? (
                            <div>
                              <span className="text-sm font-black text-slate-900">
                                {sub.score}
                                <span className="text-xs font-normal text-slate-400">/{curAsg.maxScore}</span>
                              </span>
                              {sub.feedback && (
                                <div className="text-[10px] text-emerald-700 truncate max-w-[150px] flex items-center gap-1 mt-0.5">
                                  <MessageSquare className="w-2.5 h-2.5 shrink-0" />
                                  <span>Đã thêm nhận xét</span>
                                </div>
                              )}
                            </div>
                          ) : isSubmitted || isLate ? (
                            <span className="text-amber-700 font-semibold text-[11px]">Chờ chấm điểm</span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right">
                          {!isMissing ? (
                            <button
                              id={`btn-grade-student-${sub.studentId}`}
                              onClick={() => openGradingModal(curAsg, sub)}
                              className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-colors ${
                                isGraded
                                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                  : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                              }`}
                            >
                              {isGraded ? 'Sửa điểm và nhận xét' : 'Chấm bài nộp'}
                            </button>
                          ) : (
                            <button
                              onClick={() => alert(`Đã gửi lời nhắc tự động đến ${sub.studentName} (${sub.studentEmail})`)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                            >
                              Gửi lời nhắc
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Evaluation / Grade Modal */}
        {activeGradingSub && (
          <Modal
            isOpen={!!activeGradingSub}
            onClose={() => {
              closeComparisonReference();
              setActiveGradingSub(null);
            }}
            title={`Đánh giá bài nộp: ${activeGradingSub.asg.title}`}
            subtitle={`${activeGradingSub.asg.courseCode} • Sinh viên: ${activeGradingSub.submission.studentName} (${activeGradingSub.submission.studentId})`}
            maxWidth="lg"
          >
            {gradeSaved ? (
              <div className="py-6 text-center space-y-3">
                <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h4 className="text-base font-bold text-slate-900">Đã công bố đánh giá & nhận xét!</h4>
                <p className="text-xs text-slate-500">
                  Sinh viên sẽ thấy điểm ({gradeScore}/{activeGradingSub.asg.maxScore}) và nhận xét trên trang cá nhân.
                </p>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                {/* Artifact Preview Card */}
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-800 block">Bài nộp:</span>
                      <span className="font-mono text-indigo-600 font-bold">
                        {activeGradingSub.submission.fileName || '—'}
                      </span>
                      {activeGradingSub.submission.fileSize && (
                        <span className="text-slate-400 text-[11px] ml-2">
                          ({activeGradingSub.submission.fileSize})
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => alert(`Downloading artifact: ${activeGradingSub.submission.fileName}`)}
                      className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-700 hover:bg-slate-100 shadow-2xs flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      Tải tệp xuống
                    </button>
                  </div>

                  {activeGradingSub.submission.notes && (
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="font-semibold text-slate-700 block text-[11px]">
                        Ghi chú của sinh viên / Liên kết kho mã nguồn:
                      </span>
                      <p className="text-slate-600 text-[11px] mt-0.5 font-mono break-all">
                        {activeGradingSub.submission.notes}
                      </p>
                    </div>
                  )}

                  <div className="text-[11px] text-slate-500 flex items-center gap-2">
                    <Clock className="w-3 h-3 text-slate-400" />
                    <span>Đã nộp: {activeGradingSub.submission.submittedAt || '—'}</span>
                  </div>
                  {pdfUrl && (
                    <iframe
                      id="student-submission-pdf"
                      title="PDF bài nộp của sinh viên"
                      src={submissionPdfPage ? `${pdfUrl}#page=${submissionPdfPage}` : pdfUrl}
                      className="w-full h-64 bg-white border border-slate-200 rounded-lg"
                    />
                  )}
                  {pdfError && <p className="text-[11px] text-rose-700">{pdfError}</p>}
                </div>

                {(activeGradingSub.submission.pdfAvailable ||
                  (activeGradingSub.asg.ai_quiz && Array.isArray(activeGradingSub.submission.answers))) &&
                  onAnalyzeSubmission && (
                  <section className="p-3.5 bg-violet-50 border border-violet-200 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-violet-950 flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4" />
                          AI hỗ trợ phân tích (điểm chưa chính thức)
                        </h4>
                        <p className="text-[11px] text-violet-800 mt-1">
                          Điểm và nhận xét chỉ trở thành chính thức sau khi giảng viên lưu xác nhận.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                          {onGetAnswerKeyPdf && (
                            <button
                              type="button"
                              onClick={() => void previewAnswerKey(activeGradingSub.asg.id)}
                              className="font-semibold text-violet-800 underline underline-offset-2"
                            >
                              Mở đáp án giảng viên
                            </button>
                          )}
                          {pdfUrl && (
                            <button
                              type="button"
                              onClick={() => openSubmissionPdfReference(null)}
                              className="font-semibold text-violet-800 underline underline-offset-2"
                            >
                              Mở bài nộp sinh viên
                            </button>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={aiLoading || aiAnalysis?.status === 'processing'}
                        onClick={() => {
                          const force = Boolean(aiAnalysis);
                          if (!force || window.confirm('Phân tích lại? Kết quả đã duyệt trước đó sẽ được giữ nguyên.')) {
                            void requestAIAnalysis(force);
                          }
                        }}
                        className="px-3 py-2 bg-violet-700 text-white font-bold rounded-lg disabled:opacity-50"
                      >
                        {aiLoading || aiAnalysis?.status === 'processing'
                          ? 'Đang phân tích...'
                          : aiAnalysis ? 'Phân tích lại' : 'Phân tích bài làm'}
                      </button>
                    </div>

                    {aiError && <p className="text-[11px] text-rose-700">{aiError}</p>}
                    {aiAnalysis?.error && <p className="text-[11px] text-rose-700">{aiAnalysis.error}</p>}
                    {aiAnalysis && (
                      <div className="text-[11px] text-violet-950">
                        <p className="font-semibold">
                          Trạng thái: {getAnalysisStatusLabel(aiAnalysis.status)}
                          {aiAnalysis.result?.suggested_total_score !== null &&
                            aiAnalysis.result?.suggested_total_score !== undefined &&
                            ` • Điểm AI đề xuất: ${aiAnalysis.result.suggested_total_score}/${aiAnalysis.result.max_score}`}
                          {activeGradingSub.submission.score !== undefined &&
                            ` • Điểm chính thức hiện tại: ${activeGradingSub.submission.score}/${activeGradingSub.asg.maxScore}`}
                        </p>

                        {aiAnalysis.result && (
                          <div className="mt-3 space-y-2">
                            {aiAnalysis.result.suggested_total_score === null && (
                              <p>AI không có điểm đề xuất cho kết quả phân tích này.</p>
                            )}
                            {aiAnalysis.result.questions.map((question, index) => {
                              const rubricItems = Array.isArray(question.rubric_items)
                                ? question.rubric_items
                                : [];
                              return (
                              <article key={`${question.question_id}-${index}`} className="p-2.5 bg-white border border-violet-100 rounded-lg space-y-1">
                                <p className="font-bold">
                                  {question.question_id || `Câu ${index + 1}`}
                                  {question.suggested_score !== null &&
                                    question.max_score !== null &&
                                    ` — AI: ${question.suggested_score}/${question.max_score}`}
                                  {` • Độ tin cậy: ${getConfidenceLabel(question.confidence)}`}
                                </p>
                                <p><strong>Bài làm nhận diện:</strong> {question.recognized_work || 'Không nhận diện được nội dung.'}</p>
                                <p><strong>Tiêu chí đối chiếu:</strong> {question.reference_criteria || 'Không có tiêu chí rõ.'}</p>
                                {rubricItems.length > 0 && (
                                  <div>
                                    <strong>Đối chiếu điểm theo đáp án:</strong>
                                    <ul className="list-disc pl-5">
                                      {rubricItems.map((item, rubricIndex) => (
                                        <li key={`rubric-${rubricIndex}`}>
                                          {item.criterion || item.rubric_excerpt}
                                          {' — '}
                                          {item.awarded_score !== null
                                            ? `${item.awarded_score}/${item.max_score ?? '—'} điểm`
                                            : 'Chưa thể xác nhận điểm'}
                                          {item.rubric_excerpt && (
                                            <span className="text-slate-600">
                                              {' · Trích đáp án: '}
                                              {onGetAnswerKeyPdf ? (
                                                <button
                                                  type="button"
                                                  onMouseEnter={() => showComparisonReference('answer', item.rubric_excerpt, item.answer_key_page ?? null)}
                                                  onMouseLeave={scheduleComparisonReferenceClose}
                                                  onFocus={() => showComparisonReference('answer', item.rubric_excerpt, item.answer_key_page ?? null)}
                                                  onBlur={scheduleComparisonReferenceClose}
                                                  className="rounded-sm text-left underline decoration-dotted underline-offset-2 hover:bg-yellow-200 focus:bg-yellow-200"
                                                  title={`Rê chuột để mở PDF đáp án${item.answer_key_page ? ` tại trang ${item.answer_key_page}` : ' và tìm trích dẫn'}`}
                                                >
                                                  {item.rubric_excerpt}
                                                </button>
                                              ) : item.rubric_excerpt}
                                              {onGetAnswerKeyPdf && (
                                                <>
                                                  {' '}
                                                  <button
                                                    type="button"
                                                    onClick={() => void previewAnswerKey(activeGradingSub.asg.id)}
                                                    className="font-semibold text-violet-700 underline underline-offset-2"
                                                  >
                                                    Mở PDF đáp án
                                                  </button>
                                                </>
                                              )}
                                            </span>
                                          )}
                                          {item.partial_credit_allowed && item.partial_credit_rule && (
                                            <span className="text-slate-600"> · Quy tắc điểm phần: {item.partial_credit_rule}</span>
                                          )}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {question.correct_parts.length > 0 && <p><strong>Đúng:</strong> {question.correct_parts.join('; ')}</p>}
                                {question.incorrect_parts.length > 0 && <p><strong>Sai:</strong> {question.incorrect_parts.join('; ')}</p>}
                                {question.missing_parts.length > 0 && <p><strong>Còn thiếu:</strong> {question.missing_parts.join('; ')}</p>}
                                {question.step_errors.length > 0 && <p><strong>Lỗi bước giải:</strong> {question.step_errors.join('; ')}</p>}
                                {question.score_reason && <p><strong>Lý do điểm:</strong> {question.score_reason}</p>}
                                {question.evidence.map((evidence, evidenceIndex) => (
                                  <p key={`evidence-${evidenceIndex}`} className="text-slate-600">
                                    <strong>Bằng chứng{evidence.page ? ` (trang ${evidence.page})` : ''}:</strong>
                                    {` ${evidence.location} `}
                                    {pdfUrl && (
                                      <button
                                        type="button"
                                        onMouseEnter={() => showComparisonReference('submission', evidence.excerpt, evidence.page)}
                                        onMouseLeave={scheduleComparisonReferenceClose}
                                        onFocus={() => showComparisonReference('submission', evidence.excerpt, evidence.page)}
                                        onBlur={scheduleComparisonReferenceClose}
                                        onClick={() => openSubmissionPdfReference(evidence.page)}
                                        className="rounded-sm text-left underline decoration-dotted underline-offset-2 hover:bg-yellow-200 focus:bg-yellow-200"
                                        title="Rê chuột để xem vùng này trong PDF; bấm để mở bài nộp"
                                      >
                                        {evidence.excerpt}
                                      </button>
                                    )}
                                    {pdfUrl && (
                                      <>
                                        {' '}
                                        <button
                                          type="button"
                                          onClick={() => openSubmissionPdfReference(evidence.page)}
                                          className="font-semibold text-violet-700 underline underline-offset-2"
                                        >
                                          Mở bài nộp{evidence.page ? ` trang ${evidence.page}` : ''}
                                        </button>
                                      </>
                                    )}
                                  </p>
                                ))}
                                {question.draft_feedback && (
                                  <p><strong>Nhận xét dự thảo:</strong> {question.draft_feedback}</p>
                                )}
                              </article>
                              );
                            })}
                            {aiAnalysis.result.suggested_total_score !== null &&
                              ['completed', 'needs_review'].includes(aiAnalysis.status) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGradeScore(Math.min(
                                      activeGradingSub.asg.maxScore,
                                      aiAnalysis.result!.suggested_total_score!
                                    ));
                                    setGradeFeedback(aiAnalysis.result!.questions
                                      .map((question) => question.draft_feedback)
                                      .filter(Boolean)
                                      .join('\n'));
                                  }}
                                  className="px-3 py-1.5 bg-white border border-violet-300 text-violet-800 font-bold rounded-lg"
                                >
                                  Dùng bản nháp AI để chỉnh sửa
                                </button>
                              )}
                          </div>
                        )}
                        {aiAnalysis.history?.filter((previous) => previous.status === 'approved').map((previous) => (
                          <details key={previous.id} className="mt-3 p-2.5 bg-white border border-emerald-200 rounded-lg">
                            <summary className="cursor-pointer font-bold text-emerald-800">
                              Kết quả AI đã duyệt trước đây — điểm chính thức {previous.official_score ?? '—'}
                            </summary>
                            <p className="mt-2 text-slate-700">
                              Nhận xét đã duyệt: {previous.official_feedback || 'Không có'}
                            </p>
                            {previous.result?.questions.map((question, index) => (
                              <p key={`${previous.id}-${question.question_id}-${index}`} className="mt-1 text-slate-600">
                                {question.question_id || `Câu ${index + 1}:`} {question.draft_feedback}
                              </p>
                            ))}
                          </details>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Score Input */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-slate-700">
                      Điểm số (trên thang điểm {activeGradingSub.asg.maxScore})
                    </label>
                    <span className="text-slate-500 font-medium text-[11px]">
                      {Math.round((gradeScore / activeGradingSub.asg.maxScore) * 100)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      id="input-grade-score"
                      min="0"
                      max={activeGradingSub.asg.maxScore}
                      value={gradeScore}
                      onChange={(e) => setGradeScore(Math.max(0, Math.min(activeGradingSub.asg.maxScore, Number(e.target.value))))}
                      className="w-32 p-2.5 text-base font-bold font-mono bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                    />
                    <span className="text-slate-400 text-xs font-semibold">/ {activeGradingSub.asg.maxScore} điểm tối đa</span>
                  </div>
                </div>

                {/* Feedback Input */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nhận xét và đánh giá của giảng viên
                  </label>
                  <textarea
                    rows={3}
                    id="textarea-grade-feedback"
                    value={gradeFeedback}
                    onChange={(e) => setGradeFeedback(e.target.value)}
                    placeholder="Nhận xét cụ thể về cách trình bày, phương pháp giải, các lỗi cần sửa và hướng cải thiện..."
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                  />

                </div>

                {/* Actions */}
                {gradeError && (
                  <p className="text-xs font-semibold text-rose-700" role="alert">{gradeError}</p>
                )}
                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      closeComparisonReference();
                      setActiveGradingSub(null);
                    }}
                    className="px-4 py-2 font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    id="btn-confirm-save-grade"
                    onClick={handleSaveGrade}
                    className="px-5 py-2 font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    Công bố điểm và nhận xét
                  </button>
                </div>
              </div>
            )}
          </Modal>
        )}
        {comparisonReference && createPortal(
          <aside
            className="fixed right-4 top-1/2 z-[70] flex h-[min(78vh,900px)] w-[min(42vw,560px)] min-w-[360px] -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl max-sm:inset-x-2 max-sm:bottom-2 max-sm:top-auto max-sm:h-[55vh] max-sm:w-auto max-sm:min-w-0 max-sm:translate-y-0"
            onMouseEnter={() => {
              if (comparisonCloseTimer.current) {
                clearTimeout(comparisonCloseTimer.current);
                comparisonCloseTimer.current = null;
              }
            }}
            onMouseLeave={scheduleComparisonReferenceClose}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 p-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">
                  Đối chiếu {comparisonReference.source === 'answer' ? 'đáp án giảng viên' : 'bài làm sinh viên'}
                  {comparisonReference.page ? ` · Trang ${comparisonReference.page}` : ''}
                </h3>
                <p className="mt-1 line-clamp-2 rounded bg-yellow-100 px-2 py-1 text-xs text-slate-800">
                  {comparisonReference.excerpt}
                </p>
                <p className="mt-1 text-[10px] text-slate-500">
                  Đoạn trích được tô vàng trực tiếp trên trang đáp án/bài làm.
                </p>
              </div>
              <button
                type="button"
                onClick={closeComparisonReference}
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                aria-label="Đóng cửa sổ đối chiếu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {comparisonReference.loading ? (
              <p className="p-4 text-sm text-slate-600">Đang tải PDF để đối chiếu...</p>
            ) : comparisonReference.error ? (
              <p className="p-4 text-sm text-rose-700" role="alert">{comparisonReference.error}</p>
            ) : comparisonReference.url ? (
              <PdfHighlightPreview
                url={comparisonReference.url}
                page={comparisonReference.page}
                excerpt={comparisonReference.excerpt}
                title={comparisonReference.source === 'answer' ? 'PDF đáp án' : 'PDF bài làm'}
                semanticSearch={onSearchSemanticReference && activeGradingSub
                  ? (excerpt, page, ocrPages) => onSearchSemanticReference(
                    activeGradingSub.asg.id,
                    comparisonReference.source,
                    activeGradingSub.submission.id,
                    excerpt,
                    page,
                    ocrPages,
                  )
                  : undefined}
              />
            ) : (
              <p className="p-4 text-sm text-slate-600">Không có PDF để đối chiếu.</p>
            )}
          </aside>,
          document.body,
        )}
      </div>
    );
  }

  // Primary View: All Assignments List
  return (
    <div className="space-y-6">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-slate-500 font-medium block">Tổng bài tập</span>
            <span className="text-xl font-black text-slate-900">{totalAssignments} đang mở</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Upload className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-slate-500 font-medium block">Tổng bài nộp</span>
            <span className="text-xl font-black text-slate-900">{totalSubmissions} đã nhận</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-slate-500 font-medium block">Cần chấm điểm</span>
            <span className="text-xl font-black text-amber-700">{totalPendingGrading} đang chờ</span>
          </div>
        </div>
      </div>

      {/* Assignments List */}
      <div className="space-y-3.5">
        {assignments.map((asg) => {
          const subs = asg.submissions || [];
          const submittedCount = subs.length > 0 ? subs.filter((s) => s.status !== 'missing').length : (asg.totalSubmissions || 0);
          const pendingCount = subs.length > 0 ? subs.filter((s) => s.status === 'submitted' || s.status === 'late').length : (asg.pendingGradingCount || 0);
          const gradedCount = subs.length > 0 ? subs.filter((s) => s.status === 'graded').length : 0;

          return (
            <div
              key={asg.id}
              id={`lec-assignment-${asg.id}`}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:shadow-sm transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-2 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-extrabold text-indigo-700 text-xs px-2 py-0.5 bg-indigo-50 rounded-md">
                    {asg.courseCode}
                  </span>
                  <span className="text-slate-300">•</span>
                  <h3 className="font-bold text-slate-900 text-sm">{asg.title}</h3>
                  <Badge variant="blue" size="sm">
                    Trọng số {asg.weightPercent}%
                  </Badge>
                </div>

                <p className="text-xs text-slate-600 line-clamp-2">{asg.description}</p>

                <div className="flex items-center gap-4 text-xs text-slate-500 pt-1 flex-wrap">
                  <span className="flex items-center gap-1.5 font-medium text-slate-800 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
                    <Clock className="w-3.5 h-3.5 text-indigo-600" />
                    <strong>Hạn nộp:</strong> {asg.dueDate}
                  </span>
                  <span>Điểm tối đa: {asg.maxScore}</span>
                  <span className="text-indigo-600 font-semibold flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {submittedCount} bài nộp ({pendingCount} chờ chấm)
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2.5 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                {onUploadAssignmentPdf && (
                  <div className="text-right">
                    <input
                      id={`assignment-pdf-upload-${asg.id}`}
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void uploadAssignmentPdf(asg.id, file);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => document.getElementById(`assignment-pdf-upload-${asg.id}`)?.click()}
                      className="px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 rounded-xl"
                    >
                      <Upload className="inline w-3.5 h-3.5 mr-1" />
                      Đề bài PDF
                    </button>
                    {asg.assignmentPdfAvailable && onGetAssignmentPdf && (
                      <button
                        type="button"
                        onClick={() => void previewAssignmentPdf(asg.id)}
                        className="ml-1 px-2 py-2 text-xs font-bold text-slate-700 bg-slate-100 rounded-xl"
                      >
                        <FileText className="inline w-3.5 h-3.5 mr-1" />
                        Xem đề
                      </button>
                    )}
                    {assignmentPdfStatus[asg.id] && (
                      <div className="mt-1 max-w-48 text-[10px] text-slate-500 break-words">
                        {assignmentPdfStatus[asg.id]}
                      </div>
                    )}
                  </div>
                )}
                {onUploadAnswerKey && (
                  <div className="text-right">
                    <input
                      id={`answer-key-upload-${asg.id}`}
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void uploadAnswerKey(asg.id, file);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => document.getElementById(`answer-key-upload-${asg.id}`)?.click()}
                      className="px-3 py-2 text-xs font-bold text-violet-700 bg-violet-50 rounded-xl"
                    >
                      <Upload className="inline w-3.5 h-3.5 mr-1" />
                      Đáp án PDF
                    </button>
                    {answerKeyStatus[asg.id] && (
                      <div className="mt-1 max-w-48 text-[10px] text-slate-500 break-words">
                        {answerKeyStatus[asg.id]}
                      </div>
                    )}
                  </div>
                )}
                {onGetAnswerKeyPdf && (
                  <button
                    type="button"
                    onClick={() => void previewAnswerKey(asg.id)}
                    className="px-3 py-2 text-xs font-bold text-violet-700 bg-violet-50 rounded-xl"
                  >
                    <FileText className="inline w-3.5 h-3.5 mr-1" />
                    Xem đáp án
                  </button>
                )}
                <button
                  id={`btn-view-submissions-${asg.id}`}
                  onClick={() => setActiveViewingSubmissionsAsg(asg)}
                  className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-xl transition-colors flex items-center gap-1.5 shadow-2xs"
                >
                  <Users className="w-3.5 h-3.5 text-indigo-600" />
                  Xem bài nộp ({submittedCount})
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                {onUpdateAssignment && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextTitle = window.prompt('Tên bài tập', asg.title);
                      if (nextTitle && nextTitle.trim() && onUpdateAssignment) {
                        void onUpdateAssignment({ ...asg, title: nextTitle.trim() });
                      }
                    }}
                    className="px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 rounded-xl"
                  >
                    Sửa
                  </button>
                )}
                {onDeleteAssignment && (
                  <button
                    type="button"
                    onClick={() => { void onDeleteAssignment(asg.id); }}
                    className="px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 rounded-xl"
                  >
                    Xóa
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        isOpen={Boolean(answerPreviewUrl || answerPreviewError)}
        onClose={() => {
          setAnswerPreviewUrl(null);
          setAnswerPreviewError(null);
        }}
        title="Đáp án chuẩn PDF"
        subtitle="Tài liệu riêng tư chỉ hiển thị cho giảng viên được phân quyền."
        maxWidth="xl"
      >
        {answerPreviewError ? (
          <p className="text-sm text-rose-700">{answerPreviewError}</p>
        ) : answerPreviewUrl ? (
          <iframe
            title="PDF đáp án chuẩn"
            src={answerPreviewUrl}
            className="w-full h-[70vh] border border-slate-200 rounded-lg"
          />
        ) : null}
      </Modal>

      <Modal
        isOpen={Boolean(assignmentPreviewUrl || assignmentPreviewError)}
        onClose={() => {
          if (assignmentPreviewUrl) URL.revokeObjectURL(assignmentPreviewUrl);
          setAssignmentPreviewUrl(null);
          setAssignmentPreviewError(null);
        }}
        title="Đề bài PDF"
      >
        {assignmentPreviewError ? (
          <p className="text-sm text-rose-700">{assignmentPreviewError}</p>
        ) : assignmentPreviewUrl ? (
          <iframe title="Đề bài PDF" src={assignmentPreviewUrl} className="w-full h-[70vh] rounded-lg" />
        ) : null}
      </Modal>

      {/* Create Assignment Modal */}
      {showCreateModal && (
        <Modal
          isOpen={showCreateModal}
          onClose={closeCreateModal}
          title="Tạo bài tập mới"
          subtitle="Nhập tên bài tập, mô tả và hạn nộp"
          maxWidth="lg"
        >
          <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
            {createError && (
              <p className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-700" role="alert">
                {createError}
              </p>
            )}
            {/* Target Course & Deadline */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Học phần</label>
                <select
                  id="select-assignment-course"
                  required
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                >
                  {courses.length === 0 ? (
                    <option value="">Chưa có lớp được phân công</option>
                  ) : (
                    courses.map((course) => (
                      <option key={course.id} value={course.code || course.class_code}>
                        {course.code || course.class_code} - {course.title || course.class_name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ngày & giờ hết hạn</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    id="input-assignment-duedate"
                    required
                    value={dueDateDate}
                    onChange={(e) => setDueDateDate(e.target.value)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                  />
                  <input
                    type="time"
                    id="input-assignment-duetime"
                    required
                    value={dueDateTime}
                    onChange={(e) => setDueDateTime(e.target.value)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Quick Deadline Presets */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-slate-400 font-medium">Mốc hạn nhanh:</span>
              <button
                type="button"
                onClick={() => applyDeadlinePreset(3, '23:59')}
                className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 rounded-lg text-[11px] font-medium transition-colors"
              >
                Sau 3 ngày (23:59)
              </button>
              <button
                type="button"
                onClick={() => applyDeadlinePreset(7, '23:59')}
                className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 rounded-lg text-[11px] font-medium transition-colors"
              >
                Sau 1 tuần (23:59)
              </button>
              <button
                type="button"
                onClick={() => applyDeadlinePreset(14, '23:59')}
                className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 rounded-lg text-[11px] font-medium transition-colors"
              >
                Sau 2 tuần (23:59)
              </button>
            </div>

            {/* Assignment Title */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tên bài tập</label>
              <input
                type="text"
                id="input-assignment-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Bài thực hành 4 — Cài đặt máy trạng thái đồng thuận"
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
              />
            </div>

            {/* Grade Weight & Max Score */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Trọng số điểm (%)</label>
                <input
                  type="number"
                  id="input-assignment-weight"
                  min="1"
                  max="50"
                  value={weight}
                  onChange={(e) => setWeight(Number(e.target.value))}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Điểm tối đa</label>
                <input
                  type="number"
                  id="input-assignment-maxscore"
                  min="0.1"
                  max="10"
                  step="0.1"
                  value={maxScore}
                  onChange={(e) => setMaxScore(Number(e.target.value))}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
                />
              </div>
            </div>

            {/* Assignment Description & Instructions */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Mô tả bài tập và hướng dẫn nộp bài
              </label>
              <textarea
                rows={4}
                id="textarea-assignment-description"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Nêu rõ yêu cầu kỹ thuật, cấu trúc bài nộp, sản phẩm cần hoàn thành và tiêu chí đánh giá..."
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-900"
              />
            </div>

            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
              <label htmlFor="input-assignment-pdf" className="block font-semibold text-indigo-950 mb-1">
                Đề bài PDF (tùy chọn)
              </label>
              <input
                id="input-assignment-pdf"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] || null;
                  event.currentTarget.value = '';
                  if (file && !file.name.toLowerCase().endsWith('.pdf')) {
                    setCreateError('Đề bài phải là tệp có phần mở rộng .pdf.');
                    return;
                  }
                  setCreateError(null);
                  setAssignmentPdfFile(file);
                }}
                className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:font-semibold file:text-indigo-700"
              />
              <p className="text-[11px] text-indigo-800 mt-1">
                Đề bài sẽ được lưu riêng tư và hiển thị cho giảng viên cùng sinh viên đã được duyệt vào lớp.
                {assignmentPdfFile ? ` Đã chọn: ${assignmentPdfFile.name}` : ''}
              </p>
            </div>

            <div className="p-3 bg-violet-50 border border-violet-200 rounded-xl">
              <label htmlFor="input-assignment-answer-key" className="block font-semibold text-violet-950 mb-1">
                Đáp án chuẩn PDF (tùy chọn)
              </label>
              <input
                id="input-assignment-answer-key"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] || null;
                  event.currentTarget.value = '';
                  if (file && !file.name.toLowerCase().endsWith('.pdf')) {
                    setCreateError('Đáp án chuẩn phải là tệp có phần mở rộng .pdf.');
                    return;
                  }
                  setCreateError(null);
                  setAnswerKeyFile(file);
                }}
                className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:font-semibold file:text-violet-700"
              />
              <p className="text-[11px] text-violet-800 mt-1">
                Tối đa 15 MiB và 100 trang. PDF sẽ được xác minh ở backend và lưu riêng tư.
                {answerKeyFile ? ` Đã chọn: ${answerKeyFile.name}` : ''}
              </p>
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeCreateModal}
                className="px-4 py-2 font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Hủy
              </button>
              <button
                type="submit"
                id="btn-confirm-create-assignment"
                disabled={creatingAssignment}
                className="px-5 py-2 font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs flex items-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {creatingAssignmentId
                  ? 'Thử tải lại tệp PDF'
                  : answerKeyFile || assignmentPdfFile
                    ? 'Tạo bài tập & tải PDF'
                    : 'Đăng bài tập'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
