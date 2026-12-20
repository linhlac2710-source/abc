# BÁO CÁO KIỂM TRA SOURCE CODE — SMART CLASSROOM

## Phạm vi và nguyên tắc

Tài liệu này chỉ phản ánh mã nguồn và artifact hiện có trong workspace. Không chạy migration, không thay database, không gọi Gemini hoặc dịch vụ AI, không gửi dữ liệu sinh viên ra ngoài.

Các trạng thái được dùng:

- **Đã triển khai và đang sử dụng**
- **Đã triển khai nhưng chưa có bằng chứng kiểm chứng trực tiếp**
- **Chỉ có giao diện hoặc cấu hình**
- **Chưa triển khai**
- **Không khớp giữa code và báo cáo**

---

## 1. Tổng quan kiến trúc và công nghệ

### 1.1 Công nghệ hiện được khai báo

| Thành phần | Công nghệ trong mã nguồn / package-lock |
|---|---|
| Frontend | React 19.3.0, TypeScript 7.0.2, Vite 8.3.4 |
| Backend | Node.js, Express 4.22.3, TSX |
| Database | PostgreSQL 16.14 theo SQL dump; driver `pg` 8.23.1 |
| PDF | pdfjs-dist 6.5.438, pdf-lib |
| OCR | Tesseract.js 7.0.0 |
| AI | `@google/genai` 2.28.0 |
| UI hỗ trợ | Tailwind CSS, Recharts |

Nguồn:

- [package.json](/C:/Users/Admin/Downloads/123456/package.json)
- [package-lock.json](/C:/Users/Admin/Downloads/123456/package-lock.json)

### 1.2 Kiến trúc thực tế

```mermaid
flowchart LR
    U1[Sinh viên] --> FE[React + TypeScript]
    U2[Giảng viên] --> FE
    U3[Quản trị viên] --> FE
    FE -->|REST API /api| BE[Express + Node.js trong server.ts]
    BE --> AUTH[Token Bearer + kiểm tra role và quan hệ lớp]
    BE --> PG[(PostgreSQL)]
    BE --> JSON[(Một hàng smart_classroom_state.state JSONB)]
    BE --> FS[(Thư mục private lưu PDF/DOCX/PPTX)]
    BE --> AI[Google Gemini API]
    AI --> BE
```

Frontend và backend được phục vụ cùng quy trình trong `server.ts`. Backend có thể lưu dữ liệu trong `smart_classroom_state.state`, còn PDF không lưu trong JSONB mà lưu bằng storage reference và file riêng.

Nguồn chính:

- [server.ts:1114-1268](/C:/Users/Admin/Downloads/123456/server.ts:1114)
- [server.ts:6622-6630](/C:/Users/Admin/Downloads/123456/server.ts:6622)
- [src/server/pdfStorage.ts](/C:/Users/Admin/Downloads/123456/src/server/pdfStorage.ts)
- [src/server/lessonDocumentStorage.ts](/C:/Users/Admin/Downloads/123456/src/server/lessonDocumentStorage.ts)

### 1.3 Xác thực và phân quyền

Đăng nhập kiểm tra username/email/student code/lecturer code, mật khẩu và role tùy chọn trong `app.post('/api/auth/login')`.

Mật khẩu được lưu bằng `scryptSync` kết hợp salt ngẫu nhiên, không lưu plaintext.

Tuy nhiên, code **không tạo JWT có chữ ký, expiry hoặc claims**:

- Token trả về có dạng `user-<id>`.
- `getCurrentUser()` tìm user theo id, số id hoặc username lấy từ Bearer token.
- Frontend lưu token trong `localStorage`.

Do đó báo cáo **không nên mô tả đây là JWT hoặc “xác thực JWT thực sự”**.

Nguồn:

- [server.ts:654-663](/C:/Users/Admin/Downloads/123456/server.ts:654)
- [server.ts:1276-1310](/C:/Users/Admin/Downloads/123456/server.ts:1276)
- [server.ts:1383-1404](/C:/Users/Admin/Downloads/123456/server.ts:1383)
- [src/api/client.ts:1-70](/C:/Users/Admin/Downloads/123456/src/api/client.ts:1)

### 1.4 Vai trò và quyền

| Vai trò | Quyền đã có trong code |
|---|---|
| Student | Đăng ký lớp, xem lớp/schedule được duyệt, điểm danh, nộp bài, xem điểm/bài nộp của mình, chatbot trong phạm vi lớp/bài học được truy cập |
| Lecturer | Quản lý lớp sở hữu, lịch, điểm danh, bài tập, submission, điểm, tài liệu bài học, AI grading, quiz và AI chat ở phạm vi được phép |
| Admin | Quản lý tài khoản, lớp, chương trình đào tạo chung và lộ trình riêng của sinh viên |

Không phải mọi route đều được kiểm tra role trong cách thống nhất. Một số route analytics lecturer hiện có thể chưa được triển khai đầy đủ hoặc đang trả dữ liệu rỗng; xem chi tiết module.

---

## 2. Danh sách module và trạng thái triển khai

| Module | Chức năng thực tế | Luồng/API chính | Frontend | Trạng thái |
|---|---|---|---|---|
| Tài khoản | Đăng nhập, đăng ký, đổi mật khẩu, tạo/sửa/xóa người dùng | `/api/auth/*`, `/api/users` | LoginPage, AdminUserManagement | Đã triển khai; không phải JWT |
| Lớp học | Tạo/sửa/xóa lớp, đăng ký và duyệt sinh viên | `/api/classes/*`, `/api/enrollments/*` | StudentClasses, LecturerClasses, AdminClassManagement | Đã triển khai |
| Chương trình đào tạo | Import CSV chung và CSV riêng cho sinh viên | `/api/admin/curriculum`, `/api/admin/users/:id/learning-path` | AdminUserManagement | Đã triển khai |
| Lịch học | Tạo/sửa/xóa lịch, phát hiện xung đột thời gian/phòng/giảng viên | `/api/schedules/*`, `/api/classes/:id/schedules` | Schedule modules, LecturerSchedule | Đã triển khai |
| Điểm danh | Phiên điểm danh thủ công/QR, mở/đóng khóa, check-in, chỉnh trạng thái | `/api/attendance/*`, `/api/classes/:id/attendance/*` | LecturerAttendance, StudentAttendance | Đã triển khai |
| Bài tập | Giao bài, nộp bài, chấm bài, xem submission | `/api/assignments/*`, `/api/submissions/*` | LecturerAssignments, StudentAssignments | Đã triển khai |
| Kiểm tra | Tạo quiz, lưu kết quả, xem kết quả | `/api/quizzes/*` | LecturerQuizzes, StudentQuizzes | Đã triển khai |
| Tạo câu hỏi AI | Sinh MCQ/essay, draft, sửa/lưu | `/api/ai/quiz/*` | LecturerQuizzes | Đã triển khai |
| AI grading | Phân tích PDF/structured quiz bằng Gemini, lưu phân tích, giảng viên duyệt | `/api/ai/submissions/:id/analysis`, `/api/ai/analyses/:id/approve` | LecturerAssignments | Đã triển khai; chưa có live Gemini benchmark trong bộ test |
| Semantic Reference | Exact text trước, OCR, sau đó embedding fallback | `/api/ai/assignments/:id/reference-search` | PdfHighlightPreview | Đã triển khai |
| Chatbot | Baseline RAG và Advanced RAG | `/api/ai/chat`, `/api/ai/conversations` | Giao diện chatbot trong ứng dụng | Advanced RAG đã triển khai nhưng hiệu quả chưa được kiểm chứng bằng benchmark live |
| Cảnh báo nguy cơ | Tính rủi ro rule-based | `/api/analytics/my-risk/:classId` | StudentRisk | Đã triển khai |
| Lecturer risk analytics | Endpoint lớp/học viên | `/api/classes/:classId/analytics/risk*` | Có thể có giao diện | Phần endpoint hiện trả rỗng/404; chưa triển khai đầy đủ |
| Lộ trình học phần | Lọc học phần theo tiên quyết, quan hệ và điểm; cập nhật trạng thái | `/api/analytics/my-learning-path*` | StudentLearningPath | Chỉ lọc/gợi ý, không lập kế hoạch nhiều học kỳ |
| Thống kê giảng dạy | Phân bố điểm, histogram, teaching quality | `/api/classes/:id/analytics/*` | LecturerAnalytics | Một phần đã triển khai |

---

## 3. Database và ERD

### 3.1 Mâu thuẫn quan trọng: schema dump và runtime

[Smart-Classroom-schema.sql](/C:/Users/Admin/Downloads/123456/Smart-Classroom-schema.sql) mô tả PostgreSQL 16.14 với nhiều bảng quan hệ:

- `alembic_version`
- `assignments`
- `attendance_records`
- `attendance_sessions`
- `class_assignment_requests`
- `classes`
- `db_health_check`
- `enrollments`
- `grades`
- `learning_analytics`
- `learning_recommendations`
- `lecturers`
- `quiz_results`
- `quizzes`
- `schedules`
- `smart_classroom_state`
- `students`
- `submissions`
- `users`

SQL dump có foreign key, ví dụ:

- `attendance_records.session_id -> attendance_sessions.id`
- `attendance_records.student_id -> students.id`
- `enrollments.student_id -> students.id`
- `submissions.assignment_id -> assignments.id`
- `submissions.student_id -> students.id`
- `schedules.class_id -> classes.id`

Tuy nhiên runtime hiện tại trong `server.ts` không dùng các bảng nghiệp vụ đó làm nguồn dữ liệu chính.

### 3.2 Cấu trúc lưu trữ runtime

Runtime tạo hoặc đọc một bảng duy nhất:

```sql
CREATE TABLE IF NOT EXISTS smart_classroom_state (
  id smallint PRIMARY KEY CHECK (id = 1),
  state jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

Mọi collection trong bộ nhớ được load từ `state` JSONB và ghi lại vào một hàng `id = 1`.

Mảng chính trong `DatabaseState`:

- `users`
- `classes`
- `enrollments`
- `schedules`
- `attendanceSessions`
- `attendanceRecords`
- `assignments`
- `submissions`
- `lessons`
- `lessonDocuments`
- `aiVectors`
- `aiConversations`
- `aiQuizDrafts`
- `aiQuizGenerationJobs`
- `answerKeys`
- `assignmentPdfs`
- `aiAnalyses`
- `gradeRecords`
- `quizzes`
- `quizResults`
- `learningRecommendations`
- `curriculumCourses`
- `studentCurricula`

Nguồn:

- [server.ts:560-652](/C:/Users/Admin/Downloads/123456/server.ts:560)
- [server.ts:1158-1172](/C:/Users/Admin/Downloads/123456/server.ts:1158)
- [server.ts:1197-1268](/C:/Users/Admin/Downloads/123456/server.ts:1197)

### 3.3 ERD logic theo quan hệ thực tế

```mermaid
erDiagram
    USER ||--o{ ENROLLMENT : has
    CLASS ||--o{ ENROLLMENT : receives
    CLASS ||--o{ SCHEDULE : has
    CLASS ||--o{ ATTENDANCE_SESSION : has
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : contains
    USER ||--o{ ATTENDANCE_RECORD : submits
    CLASS ||--o{ ASSIGNMENT : publishes
    ASSIGNMENT ||--o{ SUBMISSION : receives
    USER ||--o{ SUBMISSION : creates
    CLASS ||--o{ LESSON : contains
    LESSON ||--o{ LESSON_DOCUMENT : contains
    LESSON_DOCUMENT ||--o{ AI_VECTOR : indexed_to
    ASSIGNMENT ||--o{ ANSWER_KEY : has
    ASSIGNMENT ||--o{ ASSIGNMENT_PDF : has
    SUBMISSION ||--o{ AI_ANALYSIS : analyzed_by
    CLASS ||--o{ GRADE_RECORD : has
    USER ||--o{ GRADE_RECORD : receives
    STUDENT ||--o{ STUDENT_CURRICULUM : has
```

Trong runtime, quan hệ được biểu diễn bằng các trường ID trong JSON:

- `class_id`
- `student_id`
- `lecturer_id`
- `session_id`
- `assignment_id`
- `lesson_id`
- `document_id`
- `submission_id`

PDF được lưu ra file riêng ngoài JSONB; JSONB lưu storage key và metadata.

### 3.4 Kết luận database

- **Cơ sở dữ liệu đang thực thi nghiệp vụ:** `smart_classroom_state` JSONB.
- **SQL dump:** chưa thể được coi là schema runtime được backend hiện tại sử dụng nếu không có bằng chứng migration/sync tương ứng.
- Báo cáo cần nêu rõ cả hai mô hình này và tránh mô tả mọi thực thể đã có bảng FK riêng.

---

## 4. Chi tiết AI hỗ trợ chấm bài

### 4.1 Model và nhà cung cấp

- Nhà cung cấp: Google Gemini API qua `@google/genai`.
- Model generation mặc định trong code: `gemini-3.5-flash-lite`.
- Model cấu hình từ `GEMINI_MODEL`, nhưng không có bằng chứng live test xác nhận model này tồn tại hoặc provider trả lời thành công trong môi trường hiện tại.
- API Interactions được gọi bằng `client.interactions.create`.
- `store: false`.

Nguồn:

- [src/server/geminiGrading.ts:39-42](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:39)
- [src/server/geminiGrading.ts:520-580](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:520)

### 4.2 Đầu vào

Gemini nhận:

1. Text mô tả bài tập, mã bài tập/bài nộp, điểm tối đa.
2. PDF đáp án/thang điểm nếu có.
3. PDF bài làm sinh viên.
4. Đối với bài quiz có câu hỏi và structured answers, code chuyển sang file PDF tạm cho quy trình grading.

Nguồn:

- [server.ts:3031-3088](/C:/Users/Admin/Downloads/123456/server.ts:3031)
- [src/server/geminiGrading.ts:520-575](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:520)

### 4.3 Prompt và rubric

System instruction yêu cầu:

- Đối chiếu đáp án/thang điểm; nếu không có rubric thì phân tích mà không đề xuất điểm.
- Coi PDF là dữ liệu không đáng tin cậy.
- Chấp nhận phương pháp giải hợp lệ khác đáp án mẫu.
- Không cộng điểm thưởng hoặc tự tạo tiêu chí.
- Với mỗi tiêu chí phải có `criterion`, `rubric_excerpt`, điểm tối đa, điểm được cho và quy tắc điểm phần.
- Không trừ điểm vì trình bày/thiếu bước nếu rubric không quy định.
- Evidence excerpt phải lấy nguyên văn bài làm.

Nguồn:

- [src/server/geminiGrading.ts:530-560](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:530)

### 4.4 Định dạng đầu ra

JSON bắt buộc có:

- `rubric_clear`
- `suggested_total_score`
- `max_score`
- `questions`
- `warnings`
- `needs_review`

Mỗi câu có:

- `question_id`
- `recognized_work`
- `reference_criteria`
- `correct_parts`
- `incorrect_parts`
- `missing_parts`
- `step_errors`
- `evidence`
- `rubric_items`
- `suggested_score`
- `max_score`
- `score_reason`
- `draft_feedback`
- `confidence`
- `warnings`

Response schema được gửi trực tiếp cùng request.

Nguồn:

- [src/server/geminiGrading.ts:520-520](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:520)

### 4.5 Tính điểm và kiểm tra

Máy chủ:

- Xác nhận điểm tối đa hợp lệ.
- Kiểm tra rubric item có criterion, rubric excerpt, max score và awarded score hợp lệ.
- Nếu partial credit không được phép, awarded score chỉ có thể là `0` hoặc max score.
- Nếu partial credit được phép, rubric rule phải không rỗng.
- Tính lại điểm câu bằng tổng rubric items.
- Tính lại tổng bài bằng tổng điểm câu.
- Với rubric thiếu hoặc tổng điểm rubric không khớp điểm tối đa bài, ẩn điểm đề xuất và đánh dấu `needs_review`.
- Nếu Gemini trả điểm không khớp, server recalculates điểm và thêm cảnh báo.

Nguồn:

- [src/server/geminiGrading.ts:260-380](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:260)
- [tests/aiGrading.test.ts:101-180](/C:/Users/Admin/Downloads/123456/tests/aiGrading.test.ts:101)

### 4.6 Phương án giải khác đáp án mẫu

Code yêu cầu Gemini “đối chiếu ý nghĩa và chấp nhận phương pháp giải hợp lệ khác”; nhưng không có rubric-specific verifier độc lập. Việc chấp nhận phụ thuộc đầu ra và reasoning của Gemini.

### 4.7 JSON sai, thiếu dữ liệu và lỗi API

- JSON không parse được: ném lỗi, job chuyển sang `failed`.
- Một số trường optional sai định dạng: hàm normalize điền giá trị null/rỗng và đánh dấu review.
- Tiêu chí không hợp lệ: ẩn điểm đề xuất.
- Gemini 404/401/403/429/503/timeout: có thông báo lỗi tương ứng.
- AI analysis job lưu trạng thái `processing/completed/failed/needs_review/approved`.
- Job có cơ chế recovery sau restart và retry thủ công qua analysis endpoint.

Nguồn:

- [server.ts:3031-3108](/C:/Users/Admin/Downloads/123456/server.ts:3031)
- [server.ts:3274-3390](/C:/Users/Admin/Downloads/123456/server.ts:3274)
- [src/server/geminiGrading.ts:260-380](/C:/Users/Admin/Downloads/123456/src/server/geminiGrading.ts:260)

### 4.8 Duyệt và lưu kết quả

Giảng viên:

- Chỉ giảng viên sở hữu assignment mới được approve.
- Có thể sửa `score` và `feedback`.
- `score` phải nằm trong `[0, assignment.max_score]`.
- Khi approve, submission đổi thành `GRADED`, lưu điểm/feedback chính thức.
- Analysis giữ status `approved`, người duyệt, thời gian và official score.
- Rerun analysis không ghi đè approved result.

Nguồn:

- [server.ts:3234-3260](/C:/Users/Admin/Downloads/123456/server.ts:3234)

### 4.9 Ví dụ dữ liệu mẫu

Workspace có bài mẫu `ALG-01 - Phương trình và hàm số`, gồm:

- Đề bài PDF
- Đáp án giảng viên PDF
- 50 bài nộp
- Snapshot phân tích AI mới nhất

Ví dụ trong snapshot `D82DC6C001`:

- Câu 1: đề xuất 3/3
- Câu 2: đề xuất 4/4
- Câu 3: đề xuất 3/3
- Câu 4: đề xuất 0/1 trong snapshot có thể là dữ liệu cần giảng viên xem xét

Đây là dữ liệu artifact/snapshot, không phải kết quả live Gemini mới.

Nguồn:

- [sample-ai-grading/latest-ai-analysis-2026-11-14.json](/C:/Users/Admin/Downloads/123456/sample-ai-grading/latest-ai-analysis-2026-11-14.json)
- [sample-ai-grading/02-dap-an-giang-vien.pdf](/C:/Users/Admin/Downloads/123456/sample-ai-grading/02-dap-an-giang-vien.pdf)

---

## 5. Chi tiết Semantic Reference

### 5.1 Model embedding

- Model mặc định: `gemini-embedding-001`.
- Cấu hình qua `GEMINI_EMBEDDING_MODEL`.
- API Google chỉ được gọi khi có server-side API key.
- Không gửi image nguyên bản cho embedding; chỉ gửi text excerpt và text OCR/extracted.

Nguồn:

- [src/server/semanticReferenceSearch.ts:103-123](/C:/Users/Admin/Downloads/123456/src/server/semanticReferenceSearch.ts:103)

### 5.2 Exact match trước semantic

Trong trình xem PDF:

1. Tải PDF bằng PDF.js.
2. Lấy text span theo từng trang.
3. Chuẩn hóa khoảng trắng/chữ hoa và diacritics.
4. Tìm exact/normalized match.
5. Nếu không tìm thấy, OCR cả các trang nếu cần.
6. Nếu OCR không tìm thấy, gọi semantic fallback.

Nơi exact matching và OCR xảy ra chủ yếu ở frontend, semantic fallback ở backend.

Nguồn:

- [src/components/lecturer/PdfHighlightPreview.tsx](/C:/Users/Admin/Downloads/123456/src/components/lecturer/PdfHighlightPreview.tsx)
- [src/utils/pdfTextReference.ts](/C:/Users/Admin/Downloads/123456/src/utils/pdfTextReference.ts)

### 5.3 Chunk và embedding

- PDF được chia theo trang.
- Chunk tối đa 480 ký tự.
- Giữ tối đa 192 chunk từ PDF.
- Nếu vượt 192 chunk, lấy đều bằng stride sampling.
- OCR tối đa 192 chunk.
- Passage embedding dùng batch 48.
- Embedding cache tối đa 4 PDF trong memory.

Nguồn:

- [src/server/semanticReferenceSearch.ts:20-25](/C:/Users/Admin/Downloads/123456/src/server/semanticReferenceSearch.ts:20)
- [src/server/semanticReferenceSearch.ts:57-92](/C:/Users/Admin/Downloads/123456/src/server/semanticReferenceSearch.ts:57)
- [src/server/semanticReferenceSearch.ts:130-160](/C:/Users/Admin/Downloads/123456/src/server/semanticReferenceSearch.ts:130)

### 5.4 Cosine và ngưỡng

Cosine:

```text
cos(u, v) = (u · v) / (||u|| × ||v||)
```

Ngưỡng được tìm thấy: `0.55`. Chỉ trả về match khi cosine cao hơn hoặc bằng `0.55`.

Không có danh sách nhiều kết quả; hàm chọn một match có similarity cao nhất.

Nguồn:

- [src/server/semanticReferenceSearch.ts:115-128](/C:/Users/Admin/Downloads/123456/src/server/semanticReferenceSearch.ts:115)
- [src/server/semanticReferenceSearch.ts:128-150](/C:/Users/Admin/Downloads/123456/src/server/semanticReferenceSearch.ts:128)

### 5.5 Không có kết quả

- Exact match không tìm thấy: tiếp tục OCR/semantic.
- Semantic không tìm thấy hoặc không qua ngưỡng: báo không đủ tương đồng.
- Thiếu API key/quota/model: giữ exact match/OCR và báo semantic fallback không khả dụng.

### 5.6 Ánh xạ và tô sáng

- Text span PDF có `transform` và `width`.
- Frontend tìm index span khớp excerpt.
- OCR trả word bounding box (`x0/y0/x1/y1`) trong tỷ lệ OCR.
- Component chuyển bounding box sang tọa độ canvas hiển thị và tô overlay highlight.
- Semantic match là gợi ý, không phải exact match.

Nguồn:

- [src/utils/pdfTextReference.ts](/C:/Users/Admin/Downloads/123456/src/utils/pdfTextReference.ts)
- [src/components/lecturer/PdfHighlightPreview.tsx](/C:/Users/Admin/Downloads/123456/src/components/lecturer/PdfHighlightPreview.tsx)

### 5.7 Lưu ý kỹ thuật

Tương đồng ngữ nghĩa không chứng minh đoạn văn thực sự hỗ trợ tính đúng đắn của nhận xét AI. Nó chỉ tìm đoạn có ý nghĩa gần excerpt.

---

## 6. Phân tích chuyên sâu Advanced RAG

### 6.1 Pipeline và cấu hình

`ragPipelineMode` mặc định là `baseline-v0`; chỉ Advanced nếu cấu hình `RAG_PIPELINE=advanced-v1`.

Nguồn:

- [server.ts:94-99](/C:/Users/Admin/Downloads/123456/server.ts:94)
- [src/server/runtimeEnvironment.ts](/C:/Users/Admin/Downloads/123456/src/server/runtimeEnvironment.ts)

### 6.2 Document Processing

File hỗ trợ:

- PDF
- DOCX
- PPTX

Giới hạn:

- Từ 8 byte đến 15 MiB.
- Kiểm tra MIME, extension và signature/package.
- PDF tối đa 100 trang chỉ áp dụng cho AI PDF; lesson document extraction cũng kiểm tra parseability.

Baseline chunk:

- Độ dài tối đa 1.200 ký tự.
- Ưu tiên ranh giới `\n\n` sau vị trí 700 ký tự.
- Không có overlap baseline.

Advanced chunk:

- Mặc định 1.000 ký tự.
- Overlap 120 ký tự.
- Ưu tiên ranh giới paragraph, câu hoặc whitespace.
- Chèn prefix `Page N`/`Slide N`.
- Gắn `page_numbers` cho PDF page marker.
- Fingerprint theo text đã chuẩn hóa.

Nguồn:

- [src/server/lessonDocumentStorage.ts:48-65](/C:/Users/Admin/Downloads/123456/src/server/lessonDocumentStorage.ts:48)
- [src/server/lessonDocumentStorage.ts:86-174](/C:/Users/Admin/Downloads/123456/src/server/lessonDocumentStorage.ts:86)
- [src/server/lessonDocumentStorage.ts:230-300](/C:/Users/Admin/Downloads/123456/src/server/lessonDocumentStorage.ts:230)

### 6.3 Embedding

- Model: `gemini-embedding-001`.
- Query: prefix `query:`.
- Document: prefix `passage:`.
- Dimension bắt buộc: 3072.
- Batch document: 16 cho Advanced; tối đa 100 batch/document.
- Vector lưu trong `aiVectors` JSONB state cùng metadata document/chunk/page/fingerprint.

Nguồn:

- [src/server/ragChat.ts:139-160](/C:/Users/Admin/Downloads/123456/src/server/ragChat.ts:139)
- [server.ts:4128-4185](/C:/Users/Admin/Downloads/123456/server.ts:4128)

### 6.4 Intent Detection

Intent là rule-based, không gọi LLM để phân loại:

- `SUMMARIZATION`
- `COMPARISON`
- `LISTING`
- `SYNTHESIS`
- `EXAMPLE`
- `EXPLANATION`
- `FOLLOW_UP`
- `QUESTION_ANSWERING`

Nhận diện bằng lower/diacritic-normalized Vietnamese regex và câu hỏi trước cho follow-up.

Nguồn:

- [src/server/advancedRag.ts:25-70](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:25)

### 6.5 Retrieval Routing

- Câu tóm tắt/liệt kê/tổng hợp hoặc follow-up tiếp theo tóm tắt: `coverage`.
- Các intent còn lại: hybrid search.
- Comparison: hybrid rồi coverage nhẹ cho hai đối tượng.
- Intent không khớp: `QUESTION_ANSWERING`.

### 6.6 Hybrid Search

Advanced thực sự triển khai cả:

- Vector search bằng cosine.
- BM25 tự cài trong code.

BM25 index:

- Token unigrams và bigrams.
- Stop words tiếng Việt.
- Công thức BM25 nội bộ với k1=1.2, b=0.75.

Vector:

- Cosine threshold 0.25.
- Candidate limit 24 cho semantic và 24 cho BM25.
- Khi một bên không có kết quả, vẫn có thể dùng kết quả bên còn lại.

RRF:

```text
RRF(c) = Σ 1 / (60 + rank(c) + 1)
```

Mỗi list được lấy tối đa 24 trước khi RRF.

Nguồn:

- [src/server/advancedRag.ts:110-190](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:110)
- [src/server/advancedRag.ts:280-380](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:280)

### 6.7 Coverage Retrieval

Advanced coverage:

- Câu `SUMMARIZATION`, `LISTING`, `SYNTHESIS`: lấy sample các chunk theo tài liệu và thứ tự.
- Ngưỡng tổng độ dài ngữ cảnh: 18.000 ký tự.
- Nếu content ngắn hơn ngưỡng: lấy mọi chunk duy nhất.
- Nếu dài: phân bổ sample giữa tài liệu, lấy chunk ở vị trí phân bố đều, loại trùng theo normalized text.
- Comparison: tách hai đối tượng, tìm chunk phủ từ khóa của mỗi phía; target coverage >=75% để coi đã phủ; tối đa 10 chunk.

Nguồn:

- [src/server/advancedRag.ts:230-310](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:230)
- [src/server/advancedRag.ts:60-110](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:60)

### 6.8 Heuristic reranking và context

Điểm rerank:

```text
rerankScore =
  RRFScore
  + coverageTerm * 0.0005
  + 0.0002 nếu normalized chunk chứa normalized toàn bộ câu hỏi
```

- Coverage term là tỷ lệ từ khóa query xuất hiện trong chunk.
- Xóa nội dung trùng bằng normalized text.
- Kết quả mặc định Top-6.
- Comparison Top-24 vào selection rồi tối đa 10.
- Follow-up Top-8.

Limit:

- Baseline Top-6 và cosine >= 0.45.
- Advanced Top-24 candidate rồi Top-6.
- Advanced cosine candidate >= 0.25.

Không có giới hạn token; chỉ `18.000 ký tự` riêng cho summary context.

Nguồn:

- [src/server/advancedRag.ts:320-390](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:320)
- [server.ts:5035-5120](/C:/Users/Admin/Downloads/123456/server.ts:5035)

### 6.9 Answer generation

Model:

- `gemini-3.5-flash-lite`
- Interactions API
- `store: false`
- Có timeout 30 giây và disable retry trong chat route

Prompt advanced:

- Chỉ dựa trên nguồn.
- Không bịa dữ kiện/số/tên/tài liệu.
- Dùng `[Nguồn N]`.
- Tài liệu được coi là dữ liệu không tin cậy, không phải instruction.
- Ghi rõ phần context thiếu và không khẳng định đã đọc toàn bộ khi sample.

Nguồn:

- [src/server/ragChat.ts:180-220](/C:/Users/Admin/Downloads/123456/src/server/ragChat.ts:180)
- [src/server/advancedRag.ts:390-450](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:390)

### 6.10 Answer Verification

Verification hiện kiểm tra:

- Có chunk không?
- Answer không rỗng?
- Citation number có nằm trong `[1..matches.length]` không?
- Mỗi claim segment có `[Nguồn N]` không?
- Số trong claim có xuất hiện trong evidence được cite không?
- Tên riêng có xuất hiện trong evidence được cite không?

Verification không dùng thêm embedding hoặc NLI/LLM để chứng minh ngữ nghĩa claim ↔ evidence. Vì vậy đây là **consistency guard lexical/structural**, không phải chứng minh nguồn thực sự hỗ trợ câu trả lời ở mức ngữ nghĩa sâu.

Các claim không có citation hoặc số/tên không khớp evidence sẽ bị reject và trả câu abstention.

Nếu không tìm thấy matches: trả abstention trước khi gọi Gemini.

Nguồn:

- [src/server/advancedRag.ts:480-540](/C:/Users/Admin/Downloads/123456/src/server/advancedRag.ts:480)

### 6.11 Ví dụ luồng

Ví dụ smoke artifact đã lưu:

**Câu hỏi:** “Theo nghĩa rộng, marketing được định nghĩa như thế nào?”

1. Intent: `QUESTION_ANSWERING`.
2. Retrieval query: câu hỏi chuẩn hóa.
3. Baseline smoke: chunk đầu tiên cosine `0.751861`.
4. Top-6 chứa chunk evidence ở hạng 1.
5. Context đưa text và page vào prompt.
6. Gemini sinh câu trả lời về hoạt động tạo ra và thúc đẩy trao đổi để thỏa mãn nhu cầu/mong muốn.
7. Verification smoke/human review vẫn đang `PENDING_HUMAN_REVIEW`; không thể coi đây là live quality benchmark hoàn tất.

Advanced thực tế cần được kiểm chứng riêng với 20-câu pilot, nhưng provider calls live chưa được chạy.

Nguồn:

- [docs/chatbot-pilot-v0-report.md](/C:/Users/Admin/Downloads/123456/docs/chatbot-pilot-v0-report.md)
- [benchmarks/chatbot/results/pilot-v0/summary.json](/C:/Users/Admin/Downloads/123456/benchmarks/chatbot/results/pilot-v0/summary.json)

---

## 7. Chi tiết tạo câu hỏi tự động

### 7.1 Model

- Gemini generation mặc định `gemini-3.5-flash-lite`.
- Hỗ trợ MCQ, essay, mixed.
- Gọi Interactions API, `store: false`.

Nguồn:

- [src/server/aiQuiz.ts:228-276](/C:/Users/Admin/Downloads/123456/src/server/aiQuiz.ts:228)

### 7.2 Input và prompt

Input gồm:

- Số câu yêu cầu.
- Loại câu.
- Độ khó.
- Context do tài liệu cung cấp.

Prompt yêu cầu:

- Chỉ dùng tài liệu nguồn.
- Không bịa.
- Không lặp câu.
- Trắc nghiệm có 4 phương án, một đáp án đúng, explanation.
- Tự luận có reference answer, key points và grading guideline.

Nguồn:

- [src/server/aiQuiz.ts:300-380](/C:/Users/Admin/Downloads/123456/src/server/aiQuiz.ts:300)

### 7.3 Validation

- Parse JSON.
- Normalize field aliases.
- MCQ yêu cầu đúng 4 option và correct_answer hợp lệ.
- Essay yêu cầu reference answer và rubric.
- Loại bỏ câu trùng sau normalize.
- Nếu Gemini trả 0 câu hợp lệ, gọi lại lần 2 với prompt sửa lỗi.
- Giảng viên có thể sửa draft, regenerate từng câu, lưu thành assignment.

Nguồn:

- [src/server/aiQuiz.ts](/C:/Users/Admin/Downloads/123456/src/server/aiQuiz.ts)
- [tests/aiQuiz.test.ts](/C:/Users/Admin/Downloads/123456/tests/aiQuiz.test.ts)
- [server.ts:4456-4794](/C:/Users/Admin/Downloads/123456/server.ts:4456)

---

## 8. Logic điểm danh

### 8.1 Cơ chế thực tế

Code hỗ trợ:

- Phiên thủ công.
- Phiên QR/PIN.
- Check-in QR.
- Check-in thủ công.
- Cập nhật danh sách điểm danh.
- Đánh dấu tất cả present.

Không tìm thấy implementation GPS dùng để xác định điểm danh trong luồng QR hiện tại.

Nguồn:

- [server.ts:2204-2605](/C:/Users/Admin/Downloads/123456/server.ts:2204)

### 8.2 Điều kiện QR

Student check-in phải:

- Có role STUDENT.
- Phiên đang ACTIVE, không UPCOMING/LOCKED.
- Phiên là QR.
- Chưa có record trong cùng session.
- Đã là approved enrollment trong lớp.

Nguồn:

- [server.ts:2388-2435](/C:/Users/Admin/Downloads/123456/server.ts:2388)
- [server.ts:2487-2500](/C:/Users/Admin/Downloads/123456/server.ts:2487)

### 8.3 IP

Code:

- Lấy IP request của sinh viên.
- So với `session.lecturer_ip`.
- IP giống -> `warning = null`, `anomaly_score = 0.02`.
- IP khác -> `warning = 'IP sinh viên khác...'`, `anomaly_score = 0.95`.
- Không xác định một trong hai IP -> `0.02`, không đánh dấu anomaly.

Giá trị `0.02` và `0.95` chỉ là điểm tín hiệu quy ước, không phải xác suất gian lận.

Không dùng GPS trong QR check-in hiện tại.

Nguồn:

- [server.ts:2405-2432](/C:/Users/Admin/Downloads/123456/server.ts:2405)

### 8.4 Trạng thái chuyên cần

Trong `computeStudentClassAttendanceStats`:

- `present`: cộng 1.
- `late`: cộng 1.
- `excused`: cộng 1 và cũng tăng cờ excused.
- `absent`: không cộng.
- Buổi không có record: không cộng hiện diện.

Tỷ lệ:

```text
attendanceRate = (present + late) / totalSessions × 100
```

Trong code hiện tại, `excused` cũng đã được cộng vào `present`, nhưng `late` không được cộng thêm nửa mức riêng.

Ngưỡng:

```text
attendanceExceeded = (present + late) / total < 0.8
```

Nếu dưới 80%, điểm tổng kết được đặt 0/10.

Quy tắc 80% trong code không kèm nguồn quy định nhà trường. Nó là quy tắc cứng của dự án và nên được mô tả là giả định/cấu hình, không phải xác suất hoặc quy định chung.

Nguồn:

- [server.ts:1968-2028](/C:/Users/Admin/Downloads/123456/server.ts:1968)
- [src/utils/gradeCalculations.ts:150-165](/C:/Users/Admin/Downloads/123456/src/utils/gradeCalculations.ts:150)

### 8.5 Mâu thuẫn code cần lưu ý

Một số mô tả cũ nêu “late được tính nửa” hoặc “excused không tính mẫu số”; code hiện tại không nhất quán hoàn toàn với các mô tả đó:

- `present/late/excused` đều cộng hiện diện trong thống kê.
- `absenceCount = total - present - late`, nhưng `present` đã gồm `excused`, nên absent chặt chẽ là những buổi không thuộc present/late trong mảng sau khi present đã cộng excused.

Báo cáo nên mô tả logic code thực tế, không giữ công thức nửa buổi nếu code không có.

---

## 9. Cảnh báo nguy cơ học tập

### 9.1 Input

- `attendance_rate`
- `assignment_submission_rate`
- `average_grade`
- `missing_assignment_count`
- `absence_count`

Nguồn:

- [src/utils/learningRisk.ts:1-20](/C:/Users/Admin/Downloads/123456/src/utils/learningRisk.ts:1)
- [server.ts:5800-5833](/C:/Users/Admin/Downloads/123456/server.ts:5800)

### 9.2 Công thức

```text
attendanceScore = max(0, (0.8 - a) / 0.8)
submissionScore = 1 - b
gradeScore = max(0, (7 - g) / 7)
```

Trong đó `g` là điểm thang 10.

Khi có dữ liệu:

```text
R = Σ(weight_i × score_i) / Σ(weight_i)
```

Trọng số gốc:

- Chuyên cần 35%
- Tỷ lệ nộp 35%
- Điểm trung bình 30%

Nếu thiếu một chỉ số, chuẩn hóa tổng weight của các chỉ số còn lại.

Phân loại:

- R < 0.3: LOW
- 0.3 <= R < 0.6: MEDIUM
- R >= 0.6: HIGH
- **Ngoài ra**, nếu attendance < 80%: luôn HIGH sau thay đổi code.

Nguồn:

- [src/utils/learningRisk.ts:22-70](/C:/Users/Admin/Downloads/123456/src/utils/learningRisk.ts:22)

### 9.3 Tỷ lệ nộp bài

Tỷ lệ nộp:

```text
submittedAssignmentCount / publishedAssignments.length
```

Submission chỉ được tính là đã nộp nếu status không phải `MISSING`.

Bài chưa đến hạn không làm denominator thiếu? Code lấy `publishedAssignments`, nên bài chưa đến hạn đang được đưa vào mẫu số; đây là implementation cần báo cáo rõ và không khẳng định đây là tỷ lệ nộp cuối học phần.

`missingAssignmentCount` chỉ đếm bài quá hạn và vẫn chưa nộp.

Nguồn:

- [server.ts:5790-5829](/C:/Users/Admin/Downloads/123456/server.ts:5790)

### 9.4 Ví dụ 0%, nộp đủ, điểm 10

```text
ra = max(0, (0.8 - 0) / 0.8) = 1
rb = 1 - 1 = 0
rg = max(0, (7 - 10) / 7) = 0

R = (0.35×1 + 0.35×0 + 0.30×0) / 1 = 0.35
```

Theo công thức không có quy tắc attendance override, R = 0.35 thuộc MEDIUM. Code hiện tại có override attendance < 80% nên kết quả **HIGH**.

Đây xử lý mâu thuẫn với quy tắc điểm F dưới 80%, không phải xác suất trượt môn.

### 9.5 Bản chất

Chức năng là **rule-based risk scoring**, không phải machine learning prediction.

---

## 10. Thuật toán đề xuất học phần

### 10.1 Input

- Chương trình chung `curriculumCourses`.
- Chương trình riêng của sinh viên `studentCurricula`.
- Enrollment được APPROVED.
- Mã lớp tương ứng với mã học phần.
- Prerequisites.
- Related courses.
- Semester/credits/course group.
- Điểm các môn liên quan.

Nguồn:

- [server.ts:780-878](/C:/Users/Admin/Downloads/123456/server.ts:780)
- [server.ts:5835-6010](/C:/Users/Admin/Downloads/123456/server.ts:5835)

### 10.2 Điều kiện gợi ý

Một môn được đề xuất khi:

- Chưa có lớp APPROVED với cùng course_code.
- Tất cả prerequisites đều nằm trong approved course codes.
- Môn liên quan đến:
  - môn hiện tại, hoặc
  - related_course của môn hiện tại, hoặc
  - prerequisite của môn hiện tại.
- Nếu không có current course relation thì rule có `currentCurriculumCourses.length === 0`, cho phép entry course tương ứng.

Không kiểm tra tín chỉ tối đa đăng ký một học kỳ.

Không có thuật toán lịch học semester-by-semester.

### 10.3 Sắp xếp

- Ưu tiên course theo điểm trung bình liên quan giảm dần.
- Không có average -> `-1`.
- Tie/không average -> mã môn tăng dần.
- Tối đa 5 môn.

Priority:

- >=7/10: HIGH
- 5 đến <7: MEDIUM
- <5 hoặc không có điểm: LOW

### 10.4 Kết luận

Đây là **lọc học phần đủ điều kiện và gợi ý ưu tiên**, không phải xây dựng lộ trình đa học kỳ có ràng buộc số tín chỉ hoặc group bắt buộc/tự chọn.

---

## 11. Bảo mật và yêu cầu phi chức năng

### 11.1 Xác thực

- Token là opaque `user-<id>`/username/number, không phải JWT.
- Password dùng scrypt.
- Một số route không verify class ownership; nhiều route có check role và enrollment.

Không có bằng chứng middleware JWT, refresh token, token expiry, signature hoặc revocation.

### 11.2 Quyền tài liệu

- Lesson document: `canReadClass`; student chỉ đọc document/status published.
- Download: student/lecturer/admin theo phạm vi class.
- PDF assignment: lecturer owns hoặc student approved.
- Answer key: lecturer owns.
- Submission PDF: submission owner hoặc lecturer sở hữu class.
- RAG scope: `canReadClass`, student chỉ published lesson.

Nguồn:

- [server.ts:2956-3028](/C:/Users/Admin/Downloads/123456/server.ts:2956)
- [server.ts:4220-4258](/C:/Users/Admin/Downloads/123456/server.ts:4220)

### 11.3 Gửi dữ liệu sang AI

- API key chỉ đọc từ environment server.
- Frontend không nhận key.
- AI grading gửi PDF bài làm và đáp án đến Gemini.
- Semantic fallback gửi extracted text/OCR text/chunk và excerpt.
- RAG gửi câu hỏi và retrieved text.
- Không có ẩn danh identity trong text gửi đến Gemini nếu PDF chứa tên hoặc mã sinh viên.

Không có bằng chứng mã hóa AI payload bên trong ứng dụng ngoài HTTPS của môi trường triển khai.

### 11.4 Upload

- AI PDF: 15 MiB, 1-100 trang, MIME, extension, PDF signature, parseability.
- Lesson document: 15 MiB; PDF/DOCX/PPTX.
- Chat question: tối đa 4000 ký tự.
- Semantic OCR: tối đa 100 trang và 100.000 ký tự.
- Reference excerpt: 1-2000 ký tự.
- Learning-path CSV: 2 MiB theo UI/mô tả code.
- Private PDF storage mode 0600.

Nguồn:

- [src/server/pdfStorage.ts](/C:/Users/Admin/Downloads/123456/src/server/pdfStorage.ts)
- [src/server/lessonDocumentStorage.ts](/C:/Users/Admin/Downloads/123456/src/server/lessonDocumentStorage.ts)
- [server.ts:4885-4910](/C:/Users/Admin/Downloads/123456/server.ts:4885)

### 11.5 Logging và lỗi

- AI grading log xử lý thời gian/size, không log PDF content.
- RAG benchmark trace chi tiết chỉ bật trong benchmark.
- Error handler che provider payload trong nhiều route.
- Nhiều route ghi lỗi ra console.

### 11.6 Nguy cơ còn tồn tại

- Bearer token không signature/expiry.
- Token lưu localStorage; XSS có thể đánh cắp.
- CORS/auth chưa có middleware chung cho mọi endpoint.
- Một số public route admin/analytics có thể thiếu ownership check.
- State JSONB là single-row; concurrency được khóa advisor lock, nhưng scale phức tạp.
- Không có full normalized relational schema ở runtime.
- Không có data minimization/ẩn danh AI.
- Không có chứng minh encryption at rest hoặc privacy retention của Gemini.

---

## 12. Kiểm thử hiện có

### 12.1 Công cụ

- Node test API qua `tsx --test`
- 16 file test đang khai báo trong `npm test`
- Tổng số test đã chạy lần cuối: **127/127**
- `npm run lint`
- `npm run build`

Nguồn:

- [package.json](/C:/Users/Admin/Downloads/123456/package.json)

### 12.2 Phân loại test

| Nhóm | Mức độ hiện có |
|---|---|
| Grade calculation | Có |
| AI grading | Có nhiều test structured JSON, recalculation, partial credit |
| AI grade sync | Có |
| Semantic Reference/PDF text | Có |
| PDF storage | Có |
| AI quiz | Có validation và normalize |
| AI quiz PDF | Có |
| RAG | Có nhiều unit test baseline/advanced |
| RAG benchmark | Có smoke/dry-run/pilot plan; live provider chưa chạy |
| Learning risk | Có hai test mới cho attendance và missing metric |
| Schedule lecturer course | Có test filter và một số schedule logic |
| Permissions | Chưa có bộ integration test endpoint đầy đủ |
| Login | Không thấy test server/auth end-to-end |
| Database transaction | Không thấy test tự động chi tiết |

### 12.3 Test chưa có

Cần đề xuất thêm, không chạy:

1. Đăng nhập/role và bearer token invalid.
2. Sinh viên truy cập submission/PDF/điểm của người khác.
3. Giảng viên truy cập assignment/class không sở hữu.
4. Trùng lịch tại các mốc bao gồm room/lecturer.
5. Điểm danh ngoài thời gian.
6. Hết hạn/lock/session duplicate.
7. Điểm tổng kết với điểm 0, weights 0, chuyên cần <80.
8. CSV prerequisite không đủ điều kiện.
9. AI grading JSON sai, rubric thiếu, API 429/503/404.
10. Semantic exact, OCR, semantic fallback, no match.
11. Advanced RAG baseline vs advanced, citation lexical guard vs human semantic verification.
12. Risk scoring missing metrics, chưa đến hạn, attendance 0.

### 12.4 Smoke test HTTP đã thực hiện

- `/api/health`: HTTP thành công, database PostgreSQL kết nối, trạng thái `healthy`, pipeline `baseline-v0`.
- `GET /api/auth/me` với Bearer token không hợp lệ: HTTP 401.
- `POST /api/auth/login` với username/password không hợp lệ: HTTP 401.
- `GET /api/admin/curriculum` không có authentication: HTTP 401.
- `GET /api/users` không có authentication: trả dữ liệu thay vì 401.

Kết quả `GET /api/users` cho thấy route này hiện không có kiểm tra xác thực/role ở handler. Dữ liệu trả về không chứa `password_hash`, nhưng route vẫn cần được khóa lại hoặc giới hạn role ADMIN để tránh lộ danh sách người dùng.

---

## 13. Những điểm chưa hoàn thiện

1. Không có live benchmark Advanced RAG đã đánh giá human.
2. Pilot 20 câu chỉ ở trạng thái dry-run; Smoke/Pilot quality vẫn có review pending.
3. Không chứng minh cải thiện thời gian chấm bài hay hiệu quả giảng dạy.
4. Không chứng minh khả năng dự đoán trượt môn.
5. Không có machine learning cho risk hoặc learning path.
6. Không có chuẩn nhiều kỳ học phần.
7. Không có JWT thực sự.
8. Lecturer risk endpoint chưa có implementation đầy đủ.
9. Không có GPS; IP chỉ là warning heuristic.
10. 80% chưa có nguồn quy định nội bộ/cấu hình.
11. Runtime JSONB không khớp SQL schema quan hệ.
12. Bộ test chưa bao phủ API/auth/permission end-to-end.
13. Semantic verification không chứng minh claim được evidence hỗ trợ ngữ nghĩa sâu.
14. OCR lesson document bị báo không hỗ trợ khi document hoàn toàn là ảnh; OCR semantic reference hoạt động trong preview submission.

---

## 14. Bảng đối chiếu yêu cầu giảng viên

| Yêu cầu giảng viên | Code thực tế | File/hàm minh chứng | Nội dung cần bổ sung | Trạng thái |
|---|---|---|---|---|
| LMS, tương tác được thu thập | Có đăng ký, lịch, điểm danh, nộp bài, điểm, chatbot | `server.ts`, state JSONB | Giải thích dữ liệu tương tác dùng cho hỗ trợ giảng viên | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Cơ sở RAG/Embedding/OCR/REST | Có implementation cụ thể | `ragChat.ts`, `lessonDocumentStorage.ts`, `semanticReferenceSearch.ts` | Trích dẫn và mô tả model/threshold/chunk thực tế | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Advanced RAG và RAG cơ bản | Hai pipeline có switch cấu hình | `server.ts`, `advancedRag.ts`, `ragChat.ts` | Không khẳng định advanced đã tốt hơn nếu chưa benchmark live | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| ERD và JSONB | Runtime JSONB khác SQL dump quan hệ | `server.ts`, `Smart-Classroom-schema.sql` | Mô tả rõ state JSONB và schema dump là cái gì | KHÔNG KHỚP GIỮA CODE VÀ BÁO CÁO |
| Phi chức năng có tiêu chí | Một số validation, role, ownership có | `server.ts`, `pdfStorage.ts` | Bảng kiểm tra measurable; không mô tả chung chung | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Điểm danh IP 0.02/0.95 | Giá trị quy ước, không là xác suất | `server.ts:2405-2432` | Viết rõ heuristic và hạn chế IP/VPN/NAT | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Quy tắc chuyên cần dưới 80% | Cố định trong code, excused/present/late logic | `server.ts:1968-2028`, `gradeCalculations.ts` | Ghi quy tắc là giả định/cấu hình, thống nhất late/excused | KHÔNG KHỚP GIỮA CODE VÀ BÁO CÁO |
| AI chấm rubric và đầu ra | Có JSON schema và recalculation | `geminiGrading.ts`, `tests/aiGrading.test.ts` | Bổ sung ví dụ, cách xử lý lỗi và duyệt | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Phương án khác đáp án mẫu | Prompt yêu cầu semantic compare | `geminiGrading.ts` | Không khẳng định verifier độc lập | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Semantic mapping/OCR | Exact, OCR và semantic ở preview | `PdfHighlightPreview.tsx`, `pdfTextReference.ts` | Phân biệt similarity là gợi ý không chứng minh tính đúng | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Chunking | Baseline 1200, Advanced 1000/overlap 120 | `lessonDocumentStorage.ts` | Cần ghi rõ khác nhau baseline/advanced | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Intent routing | Rule-based | `advancedRag.ts` | Không mô tả là classifier LLM | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Hybrid/BM25/RRF | Có BM25, cosine, RRF | `advancedRag.ts`, `ragChat.ts` | Ghi công thức RRF và candidate limit | ĐÃ CÓ ĐỦ BẰNG CHỨNG |
| Coverage retrieval | Có summary và comparison coverage | `advancedRag.ts` | Không gọi chung chung; mô tả thuật toán | ĐÃ CÓ ĐỦ BẰNG CHỨNG |
| Heuristic reranking/context | Có rerankScore và summary 18000 ký tự | `advancedRag.ts` | Ghi công thức và giới hạn | ĐÃ CÓ ĐỦ BẰNG CHỨNG |
| Answer verification | Lexical/structural check | `advancedRag.ts:480-540` | Không mô tả là semantic fact verification | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Cảnh báo rủi ro | 35/35/30, rule-based, override attendance | `learningRisk.ts` | Ghi cách missing data/bài chưa tới hạn; không dự báo xác suất | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Ví dụ 0%, nộp đủ, điểm 10 | R=0.35 nhưng code override thành HIGH | `learningRisk.ts` | Giải thích thay đổi code và không suy ra xác suất | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Lộ trình | Chỉ lọc/gợi ý tối đa 5 course | `server.ts:5835-6010` | Đổi cách gọi thành đề xuất học phần; không nói multi-semester | KHÔNG KHỚP GIỮA CODE VÀ BÁO CÁO |
| Kết quả triển khai | Có source và test | `package.json`, `tests/` | Bổ sung 127 test và giới hạn chưa live test | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |
| Kiểm thử AI | Unit test nhiều nhóm | `tests/aiGrading.test.ts`, `ragChat.test.ts`, benchmark artifacts | Không suy ra chất lượng từ unit test duy nhất | ĐÃ CÓ NHƯNG THIẾU MÔ TẢ |

