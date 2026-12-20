import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  Clock3,
  ChevronRight,
  Download,
  FileText,
  MapPin,
  MessageSquare,
  Search,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import type {
  Assignment,
  AttendanceSession,
  Course,
  GradeItem,
  LearningRiskFactor,
  Lesson,
  LessonDocument,
  StudentAttendance as StudentAttendanceData,
  UserProfile,
} from '../../types';
import { LessonsAPI } from '../../api/lessons';
import { RagAPI } from '../../api/rag';
import type { AIChatMessage } from '../../types';
import { StudentAssignments } from './StudentAssignments';
import { StudentAttendance } from './StudentAttendance';
import { StudentGrades } from './StudentGrades';
import { StudentRisk } from './StudentRisk';
import { formatAiResponse } from '../../utils/formatAiResponse';

interface StudentLessonsProps {
  courses: Course[];
  assignments: Assignment[];
  attendanceData: StudentAttendanceData[];
  attendanceSessions?: AttendanceSession[];
  grades: GradeItem[];
  riskFactors: LearningRiskFactor[];
  currentUser?: UserProfile | null;
  onSubmitAssignment: (
    assignmentId: string,
    file: File | string,
    notes?: string
  ) => void | Promise<boolean | void>;
  onGetAssignmentPdf?: (assignmentId: string) => Promise<Blob>;
  onCheckInAttendanceSession?: (sessionId: string, code: string) => Promise<boolean> | boolean;
  onRefreshGrades?: () => Promise<void> | void;
}

export const StudentLessons: React.FC<StudentLessonsProps> = ({
  courses,
  assignments,
  attendanceData,
  attendanceSessions = [],
  grades,
  riskFactors,
  currentUser,
  onSubmitAssignment,
  onGetAssignmentPdf,
  onCheckInAttendanceSession,
  onRefreshGrades,
}) => {
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [activeSection, setActiveSection] = useState<'options' | 'lessons' | 'attendance' | 'grades' | 'risk'>('options');
  const [classSearch, setClassSearch] = useState('');
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [selected, setSelected] = useState<Lesson | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<LessonDocument[]>([]);
  const [documentLoading, setDocumentLoading] = useState(false);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [chatScope, setChatScope] = useState<'lesson' | 'subject'>('lesson');
  const [, setChatPipeline] = useState<'baseline-v0' | 'advanced-v1' | null>(null);
  const [chatMessages, setChatMessages] = useState<AIChatMessage[]>([]);
  const [chatConversationId, setChatConversationId] = useState<string | undefined>();
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatRequestId = useRef(0);
  const classId = Number(selectedCourse?.id || 0);

  useEffect(() => {
    if (selectedCourse && !courses.some((course) => String(course.id) === String(selectedCourse.id))) {
      setSelectedCourse(null);
      setActiveSection('options');
      setSelected(null);
    }
  }, [courses, selectedCourse]);

  useEffect(() => {
    let active = true;
    setSelected(null);
    setLessons([]);
    setError(null);
    if (!classId || activeSection !== 'lessons') {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    LessonsAPI.listForClass(classId)
      .then((items) => {
        if (active) setLessons(items.filter((lesson) => lesson.status === 'published'));
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [classId, activeSection]);

  useEffect(() => {
    let active = true;
    setDocuments([]);
    setDocumentError(null);
    if (!selected) {
      setDocumentLoading(false);
      return () => { active = false; };
    }

    setDocumentLoading(true);
    LessonsAPI.listDocuments(selected.id)
      .then((items) => {
        if (active) setDocuments(items);
      })
      .catch((err) => {
        if (active) setDocumentError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setDocumentLoading(false);
      });

    return () => { active = false; };
  }, [selected]);

  useEffect(() => {
    resetChat();
  }, [selected]);

  const getLessonAssignments = (lessonId: number) => assignments.filter((item) =>
    String(item.lessonId || '') === String(lessonId) &&
    String(item.courseId) === String(classId)
  );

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

  const resetChat = () => {
    chatRequestId.current += 1;
    setChatMessages([]);
    setChatConversationId(undefined);
    setChatPipeline(null);
    setChatQuestion('');
    setChatLoading(false);
    setChatError(null);
  };

  const sendChat = async () => {
    if (!selected || !chatQuestion.trim()) return;
    const requestId = ++chatRequestId.current;
    const question = chatQuestion.trim();
    setChatLoading(true);
    setChatError(null);
    try {
      const response = await RagAPI.chat({
        question,
        scope_type: chatScope,
        lesson_id: chatScope === 'lesson' ? selected.id : undefined,
        class_id: chatScope === 'subject' ? classId : undefined,
        conversation_id: chatConversationId,
      });
      if (requestId !== chatRequestId.current) return;
      setChatConversationId(response.conversation_id);
      setChatPipeline(response.pipeline);
      setChatMessages((messages) => [
        ...messages,
        { id: `user-${Date.now()}`, role: 'user', content: question, created_at: new Date().toISOString() },
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: response.answer,
          created_at: new Date().toISOString(),
          sources: response.sources,
          verificationStatus: response.verification_status,
        },
      ]);
      setChatQuestion('');
    } catch (err) {
      if (requestId === chatRequestId.current) {
        setChatError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (requestId === chatRequestId.current) setChatLoading(false);
    }
  };

  const currentCourse = selectedCourse;
  const selectedAssignments = selected ? getLessonAssignments(selected.id) : [];
  const courseCodes = new Set(
    [currentCourse?.code, currentCourse?.class_code]
      .filter(Boolean)
      .map((code) => String(code).trim().toLowerCase())
  );
  const classAttendanceData = attendanceData.filter((item) =>
    courseCodes.has(item.courseCode.trim().toLowerCase())
  );
  const classAttendanceSessions = attendanceSessions.filter((session) =>
    String(session.courseId) === String(classId) ||
    courseCodes.has(session.courseCode.trim().toLowerCase())
  );
  const classGrades = grades.filter((grade) =>
    String(grade.id) === String(classId) ||
    courseCodes.has(grade.courseCode.trim().toLowerCase())
  );
  const classRiskFactors = riskFactors.filter((risk) =>
    courseCodes.has(risk.courseCode.trim().toLowerCase())
  );
  const filteredCourses = courses.filter((course) => {
    const query = classSearch.trim().toLowerCase();
    if (!query) return true;
    return [
      course.class_code,
      course.code,
      course.class_name,
      course.title,
      course.subject,
      course.lecturer,
      course.lecturerName,
    ].some((value) => String(value || '').toLowerCase().includes(query));
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý học tập</h1>
          <p className="text-sm text-slate-500">
            {currentCourse
              ? `${currentCourse.class_code || currentCourse.code} • ${currentCourse.class_name || currentCourse.title}`
              : 'Chọn lớp học để xem bài học, điểm danh, bảng điểm và rủi ro học tập'}
          </p>
        </div>
        {currentCourse && (
          <button
            type="button"
            onClick={() => {
              if (activeSection === 'options') {
                setSelectedCourse(null);
                setSelected(null);
              } else {
                setActiveSection('options');
                setSelected(null);
              }
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            {activeSection === 'options' ? 'Danh sách lớp học' : 'Chức năng lớp học'}
          </button>
        )}
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {!currentCourse ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900">Lớp học của tôi</h2>
              <p className="mt-0.5 text-xs text-slate-500">Chọn một lớp để mở các chức năng học tập.</p>
            </div>
            <label className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={classSearch}
                onChange={(event) => setClassSearch(event.target.value)}
                placeholder="Tìm lớp, mã lớp, giảng viên..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
            </label>
          </div>
          {filteredCourses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700">
                {courses.length ? 'Không tìm thấy lớp học phù hợp' : 'Bạn chưa tham gia lớp học nào'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {courses.length ? 'Thử thay đổi từ khóa tìm kiếm.' : 'Các lớp đã tham gia sẽ được hiển thị tại đây.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredCourses.map((course) => (
                <article key={course.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
                  <div className="bg-indigo-600 p-4 text-white">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="rounded-md bg-indigo-800/70 px-2 py-1 text-[11px] font-bold tracking-wide">
                        {course.class_code || course.code}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold">
                        <CheckCircle2 className="h-3 w-3" /> Đã tham gia
                      </span>
                    </div>
                    <h3 className="font-bold leading-5">{course.class_name || course.title}</h3>
                    <p className="mt-1 text-xs text-indigo-100">{course.subject || course.department || 'Lớp học'}</p>
                  </div>
                  <div className="space-y-2 p-4 text-xs text-slate-600">
                    <p className="flex items-center gap-2">
                      <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>Giảng viên: <strong className="font-semibold text-slate-800">{course.lecturerName || course.lecturer || 'Chưa cập nhật'}</strong></span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Clock3 className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      <span>Lịch học: {course.schedule || 'Chưa cập nhật'}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      <span>Phòng: {course.room || 'Chưa cập nhật'}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>Sĩ số: {course.enrolledCount || 0}{course.capacity ? ` / ${course.capacity}` : ''}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCourse(course);
                        setActiveSection('options');
                        setSelected(null);
                      }}
                      className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
                    >
                      Chọn lớp <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : activeSection === 'options' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 rounded-xl bg-indigo-600 p-5 text-white">
            <span className="rounded-md bg-indigo-800/70 px-2 py-1 text-[11px] font-bold">
              {currentCourse.class_code || currentCourse.code}
            </span>
            <h2 className="mt-3 text-xl font-bold">{currentCourse.class_name || currentCourse.title}</h2>
            <p className="mt-1 text-sm text-indigo-100">{currentCourse.subject || currentCourse.department}</p>
          </div>
          <div className="mb-4">
            <h3 className="font-bold text-slate-900">Chức năng lớp học</h3>
            <p className="mt-0.5 text-xs text-slate-500">Chọn mục cần xem trong lớp học này.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              {
                id: 'lessons' as const,
                title: 'Bài học',
                description: 'Nội dung bài học, tài liệu, bài tập và trợ lý AI.',
                icon: BookOpen,
                color: 'bg-indigo-50 text-indigo-600',
              },
              {
                id: 'attendance' as const,
                title: 'Trạng thái điểm danh',
                description: 'Theo dõi tình trạng chuyên cần của lớp.',
                icon: CheckCircle2,
                color: 'bg-emerald-50 text-emerald-600',
              },
              {
                id: 'grades' as const,
                title: 'Bảng điểm',
                description: 'Xem điểm thành phần và kết quả học tập.',
                icon: Award,
                color: 'bg-sky-50 text-sky-600',
              },
              {
                id: 'risk' as const,
                title: 'Rủi ro học tập',
                description: 'Xem mức độ rủi ro và các chỉ số cần cải thiện.',
                icon: AlertTriangle,
                color: 'bg-amber-50 text-amber-600',
              },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setSelected(null);
                  setActiveSection(option.id);
                }}
                className="group flex items-center gap-4 rounded-xl border border-slate-200 p-4 text-left transition hover:border-indigo-200 hover:bg-indigo-50/30 hover:shadow-sm"
              >
                <span className={`rounded-xl p-3 ${option.color}`}>
                  <option.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-slate-800">{option.title}</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">{option.description}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />
              </button>
            ))}
          </div>
        </section>
      ) : activeSection === 'attendance' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <StudentAttendance
            attendanceData={classAttendanceData}
            sessions={classAttendanceSessions}
            currentUser={currentUser}
            onCheckIn={onCheckInAttendanceSession}
          />
        </section>
      ) : activeSection === 'grades' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <StudentGrades
            grades={classGrades}
            attendanceSessions={classAttendanceSessions}
            currentUser={currentUser}
            courses={[currentCourse]}
            onRefreshGrades={onRefreshGrades}
          />
        </section>
      ) : activeSection === 'risk' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <StudentRisk
            riskFactors={classRiskFactors}
            initialClassId={classId}
          />
        </section>
      ) : selected ? (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-700"
              >
                <ArrowLeft className="h-4 w-4" /> Danh sách bài học
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
                  Bài {selected.sort_order}
                </span>
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  Đã xuất bản
                </span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-slate-900">{selected.title}</h2>
              {selected.description && <p className="mt-1 text-sm text-slate-500">{selected.description}</p>}
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
              <span className="rounded-lg bg-slate-100 px-3 py-2">{documents.length} tài liệu</span>
              <span className="rounded-lg bg-slate-100 px-3 py-2">{selectedAssignments.length} bài tập</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 sm:p-5">
            <h3 className="mb-2 text-sm font-bold text-slate-800">Nội dung bài học</h3>
            <div className="whitespace-pre-wrap text-sm leading-7 text-slate-600">
              {selected.content || 'Chưa có nội dung bài học.'}
            </div>
          </div>

          <section className="border-t border-slate-100 pt-5">
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-indigo-600" />
              <h3 className="font-bold text-slate-800">Tài liệu học tập</h3>
            </div>
            {documentError && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{documentError}</div>}
            {documentLoading ? (
              <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Đang tải tài liệu...</p>
            ) : documents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500">Chưa có tài liệu cho bài học này.</p>
            ) : (
              <div className="space-y-2">
                {documents.map((document) => (
                  <div key={document.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 px-3 py-3 transition hover:border-indigo-200">
                    <span className="rounded-lg bg-indigo-50 p-2 text-indigo-600"><FileText className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{document.file_name}</p>
                      <p className="text-xs text-slate-500">
                        {document.file_type.toUpperCase()} • {(document.file_size / (1024 * 1024)).toFixed(2)} MB
                      </p>
                      {(document.advanced_chunk_count || 0) > 0 &&
                        document.advanced_embedding_status !== 'ready' && (
                          <p className="mt-1 text-xs text-amber-700">
                            Tài liệu đang chờ hoàn tất lập chỉ mục chatbot; hãy thử lại sau.
                          </p>
                        )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void downloadDocument(document)}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      title="Xem hoặc tải xuống"
                    >
                      <Download className="h-4 w-4" /> Tải tài liệu
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="border-t border-slate-100 pt-5">
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-indigo-600" />
              <h3 className="font-bold text-slate-800">Bài tập của bài học</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">{selectedAssignments.length}</span>
            </div>
            {selectedAssignments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500">Chưa có bài tập được giao trong bài học này.</p>
            ) : (
              <StudentAssignments
                assignments={selectedAssignments}
                onSubmitAssignment={onSubmitAssignment}
                onGetAssignmentPdf={onGetAssignmentPdf}
              />
            )}
          </section>

          <section className="border-t border-slate-100 pt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-violet-50 p-2 text-violet-600"><Sparkles className="h-4 w-4" /></span>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-slate-800">Trợ lý học tập AI</h3>
                  </div>
                  <p className="text-xs text-slate-500">Hỏi đáp theo tài liệu bài học hoặc toàn môn học</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={chatScope}
                  onChange={(event) => {
                    setChatScope(event.target.value as 'lesson' | 'subject');
                    resetChat();
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="lesson">Bài học hiện tại</option>
                  <option value="subject">Toàn môn học</option>
                </select>
                <button type="button" onClick={resetChat} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50">
                  Cuộc hội thoại mới
                </button>
              </div>
            </div>
            <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
              {chatMessages.length === 0 && (
                <div className="py-4 text-center">
                  <MessageSquare className="mx-auto h-6 w-6 text-slate-300" />
                  <p className="mt-2 text-sm text-slate-500">Đặt câu hỏi để bắt đầu trao đổi với AI.</p>
                </div>
              )}
              {chatMessages.map((message) => (
                <div key={message.id} className={`rounded-xl px-3 py-2.5 text-sm ${
                  message.role === 'user'
                    ? 'ml-8 bg-indigo-600 text-white'
                    : 'mr-8 border border-slate-200 bg-white text-slate-700'
                }`}>
                  <p className="whitespace-pre-wrap">
                    {message.role === 'assistant' ? formatAiResponse(message.content) : message.content}
                  </p>
                  {message.role === 'assistant' &&
                    message.verificationStatus === 'PENDING_HUMAN_REVIEW' && (
                      <p className="mt-2 text-xs text-amber-700">
                        Đã kiểm tra tham chiếu và một số tín hiệu; tính đúng đắn ngữ nghĩa chưa được xác minh.
                      </p>
                    )}
                  {message.role === 'assistant' && message.sources && message.sources.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                      <p className="text-xs font-semibold text-slate-600">Nguồn được trích dẫn</p>
                      {message.sources.map((source, index) => (
                        <div key={`${source.documentId}-${source.chunkIndex}-${index}`} className="text-xs text-slate-500">
                          <p>
                            [Nguồn {source.sourceIndex ?? index + 1}] {source.documentName} • {source.lessonTitle || `Bài học ${source.lessonId}`} • đoạn {source.chunkIndex + 1}
                            {source.pageNumbers?.length ? ` • trang ${source.pageNumbers.join(', ')}` : ''}
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            {source.text.length > 240 ? `${source.text.slice(0, 240)}…` : source.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {chatError && <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{chatError}</div>}
            <div className="mt-3 flex gap-2">
              <input
                value={chatQuestion}
                onChange={(event) => setChatQuestion(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void sendChat(); }}
                maxLength={4000}
                placeholder="Nhập câu hỏi..."
                className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="button"
                onClick={() => void sendChat()}
                disabled={chatLoading || !chatQuestion.trim()}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {chatLoading ? 'Đang xử lý...' : 'Gửi'}
              </button>
            </div>
          </section>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900">Danh sách bài học</h2>
              <p className="mt-0.5 text-xs text-slate-500">Chọn một bài học để xem nội dung, tài liệu, bài tập và AI.</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
              {lessons.length} bài
            </span>
          </div>
          {loading ? (
            <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">Đang tải bài học...</p>
          ) : lessons.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700">Chưa có bài học được xuất bản</p>
              <p className="mt-1 text-xs text-slate-500">Các bài học sẽ xuất hiện tại đây sau khi giảng viên xuất bản.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {lessons.map((lesson) => {
                const lessonAssignments = getLessonAssignments(lesson.id);
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => setSelected(lesson)}
                    className="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-indigo-200 hover:shadow-sm sm:p-4"
                  >
                    <span className="shrink-0 rounded-xl bg-indigo-50 p-3 text-indigo-600 transition group-hover:bg-indigo-100">
                      <BookOpen className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{lesson.sort_order}. {lesson.title}</span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Đã xuất bản</span>
                      </span>
                      {lesson.description && <span className="mt-1 block line-clamp-1 text-xs text-slate-500">{lesson.description}</span>}
                      <span className="mt-2 block text-xs text-slate-500">
                        {lesson.document_count ?? 0} tài liệu
                        <span className="px-1.5 text-slate-300">•</span>
                        {lesson.assignment_count ?? lessonAssignments.length} bài tập
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
