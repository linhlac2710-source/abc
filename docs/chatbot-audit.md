# Báo cáo khảo sát chatbot / Advanced RAG

## 1. Phạm vi và trạng thái

- Giai đoạn: 1 - Khảo sát hệ thống hiện tại
- Mục tiêu: xác minh kiến trúc chatbot, luồng tài liệu, luồng hỏi đáp, phân quyền và các nguyên nhân tiềm ẩn
- Thực hiện: đọc source code và tài liệu dự án; chạy lint, unit test và build hiện có
- Không thực hiện: thay đổi code, cài thư viện, thay đổi database, gọi Gemini/OpenAI hoặc benchmark RAG

**Trạng thái: PASS** cho Giai đoạn 1 vì đã có bằng chứng source và kết quả kiểm thử hiện tại. Không kết luận chất lượng câu trả lời chatbot đã đạt hoặc chưa đạt, vì chưa có bộ benchmark baseline được xác nhận.

## 2. Kiến trúc hiện tại

Hệ thống là một Express monolith phục vụ cả REST API và frontend Vite. Trạng thái nghiệp vụ được lưu trong một row JSONB `smart_classroom_state`; vector chatbot cũng nằm trong chính JSONB state, không tồn tại bảng vector hoặc pgvector riêng.

```mermaid
flowchart LR
  U["Sinh viên / giảng viên"] --> F["React frontend"]
  F --> A["Express REST API<br/>server.ts"]
  A --> S["JSONB state store<br/>smart_classroom_state"]
  A --> FS["Private AI files<br/>AI_FILES_DIR"]
  A --> E["Gemini Embeddings API"]
  E --> A
  A --> G["Gemini text model"]
  G --> A
  A --> F
```

### Công nghệ chatbot đã xác minh

| Thành phần | Công nghệ / cấu hình |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL qua `pg`; JSONB-backed state |
| Vector search | Tự triển khai bằng cosine similarity trong bộ nhớ |
| Embedding | Google Gemini `gemini-embedding-001`, cấu hình bởi `GEMINI_EMBEDDING_MODEL` |
| Text generation | Google Gemini, mặc định `gemini-3.5-flash-lite`, cấu hình bởi `GEMINI_MODEL` |
| PDF | `pdfjs-dist` |
| DOCX | `mammoth` |
| PPTX | `jszip` và XML trích xuất thô |
| OCR | Tesseract trong frontend cho luồng tham chiếu bài làm; chưa áp dụng cho chatbot tài liệu bài học |

Không có bằng chứng source cho OpenAI SDK hoặc pgvector. Hệ thống hiện đang dùng Google Gemini, không dùng OpenAI. Vector không được lưu trong chỉ mục pgvector.

## 3. Danh sách file liên quan

### Backend và RAG

- [server.ts](../server.ts:257) - schema in-memory, JSONB state, API chatbot, tài liệu, lịch sử hội thoại và phân quyền.
- [ragChat.ts](../src/server/ragChat.ts:1) - cosine similarity, embedding client, ranking, prompt sinh câu trả lời.
- [lessonDocumentStorage.ts](../src/server/lessonDocumentStorage.ts:1) - lưu trữ riêng, trích xuất PDF/DOCX/PPTX và fixed-size chunking.
- [semanticReferenceSearch.ts](../src/server/semanticReferenceSearch.ts:1) - semantic search phục vụ tham chiếu bài làm/PDF, cache embedding tối đa 4 tài liệu.

### API và frontend

- [rag.ts](../src/api/rag.ts:1) - API client chatbot.
- [lessons.ts](../src/api/lessons.ts:1) - API tài liệu bài học.
- [StudentLessons.tsx](../src/components/student/StudentLessons.tsx:181) - giao diện chatbot sinh viên.
- [LecturerLessons.tsx](../src/components/lecturer/LecturerLessons.tsx:234) - giao diện chatbot giảng viên.
- [types.ts](../src/types.ts:69) - kiểu dữ liệu tài liệu, chunk và hội thoại.
- [client.ts](../src/api/client.ts:24) - lưu bearer token và gửi `Authorization`.
- [formatAiResponse.ts](../src/utils/formatAiResponse.ts:1) - chuẩn hóa Markdown/LaTeX hiển thị.

### Cấu hình và kiểm thử

- [.env.example](../.env.example:1) - biến môi trường Gemini và thư mục file.
- [package.json](../package.json:1) - dependency và script.
- [ragChat.test.ts](../tests/ragChat.test.ts:1) - test ranking/context/prompt cơ bản.
- [lessonDocumentStorage.test.ts](../tests/lessonDocumentStorage.test.ts:1) - test chunking và trích xuất PPTX.
- [semanticReferenceSearch.test.ts](../tests/semanticReferenceSearch.test.ts:1) - test embedding và ranking tham chiếu.

## 4. Luồng xử lý tài liệu

```mermaid
flowchart TD
  L["Giảng viên upload PDF/DOCX/PPTX"] --> V["Xác thực size, extension, MIME, signature"]
  V --> X["Trích xuất text<br/>PDF theo trang; DOCX raw text; PPTX slide XML"]
  X --> C["Fixed-size chunk ~1200 ký tự<br/>ưu tiên ngắt đoạn trống"]
  C --> P["Lưu file private ngoài application root"]
  C --> J["Lưu extracted text và chunks trong JSONB"]
  J --> E["Gemini RETRIEVAL_DOCUMENT embedding batch 16"]
  E --> W["Lưu vector + metadata trong aiVectors"]
  W --> R["Chatbot chỉ nhận các vector thuộc lớp/bài học được phép"]
```

Chi tiết đã xác minh:

- Tài liệu chỉ hỗ trợ PDF, DOCX, PPTX; giới hạn 15 MiB.
- PDF trích mỗi trang thành `Page n` nhưng sau đó gộp và chunk toàn bộ text, nên metadata trang có thể bị mất ở chunk.
- DOCX dùng `mammoth.extractRawText`.
- PPTX giải nén XML và giữ nhãn `Slide n`.
- Fixed chunk khoảng 1200 ký tự, không overlap; cố gắng ngắt tại `\n\n`, ngưỡng tối thiểu 700 ký tự.
- Embedding gửi `passage: ...` với task type `RETRIEVAL_DOCUMENT`.
- Vector, fingerprint, document/lesson/class/subject/chunk metadata nằm trong JSONB state.
- Upload thay thế xóa vector cũ và tạo embedding mới; xóa tài liệu xóa file private và vector.

## 5. Luồng hỏi đáp

```mermaid
sequenceDiagram
  participant S as Sinh viên
  participant UI as React chatbot
  participant API as POST /api/ai/chat
  participant Auth as Permission check
  participant V as aiVectors
  participant Emb as Gemini Embedding
  participant LLM as Gemini Text

  S->>UI: Nhập câu hỏi
  UI->>API: question, scope, lesson/class, conversation id
  API->>Auth: xác thực và kiểm tra quyền lớp/bài
  API->>V: lấy tài liệu/lesson/class được phép
  API->>Emb: embedding query
  Emb-->>API: query vector
  API->>V: cosine similarity, lọc >= 0.45, Top-K 6
  V-->>API: nguồn và chunk text
  API->>LLM: prompt + tối đa 6 chunk
  LLM-->>API: câu trả lời tiếng Việt
  API->>API: lưu tối đa 40 message trong hội thoại
  API-->>UI: answer + conversationId + sources
```

Chi tiết đã xác minh:

- Câu hỏi có giới hạn 4000 ký tự.
- Có hai scope: lesson và subject.
- Conversation được gắn user ID, scope và class/lesson.
- Conversation id phải khớp user, scope và lesson/class.
- Có giới hạn 20 yêu cầu/phút cho mỗi user.
- Tài liệu chỉ lấy khi `status=ready`.
- Embedding query dùng task type `RETRIEVAL_QUERY`.
- Lọc cosine similarity `>=0.45`, Top-K 6.
- Context được kiểm theo thứ tự similarity và đưa thêm similarity text.
- Không gọi AI hay sinh câu trả lời nếu không có chunk đạt ngưỡng.
- Prompt yêu cầu trả lời bằng tiếng Việt, không dùng bịa đặt, và từ chối nếu thiếu nguồn.
- Không cấu hình temperature, seed hoặc top-p; không có structured output riêng cho câu trả lời.
- Không lưu lịch sử hội thoại vào prompt. Mặc dù hội thoại được lưu, endpoint hiện tại chỉ gửi câu hỏi hiện tại cùng context tài liệu.
- Không có retry AI nội bộ, reranking, query rewrite, keyword search, answer verification hoặc citation verification.

## 6. Database và lưu trữ

- PostgreSQL được dùng qua JSONB single-state row [server.ts](../server.ts:1025).
- Không phát hiện DDL cho document/chunk/vector chuẩn hóa hoặc pgvector.
- Tài liệu lưu trong:
  - `lessonDocuments`: metadata, extracted text, chunks, storage key, trạng thái embedding.
  - `aiVectors`: một vector cho mỗi chunk.
  - `aiConversations`: hội thoại, tối đa 40 messages.
- Khi PostgreSQL không cấu hình, hệ thống dùng mock in-memory.
- File binary lưu ngoài application root trong `AI_FILES_DIR`, mặc định là thư mục sibling của project.
- Cập nhật tài liệu thay thế extracted text/chunks và xóa vector cũ.
- Xóa tài liệu xóa vector và file private.

Không cần migration cho Giai đoạn 1.

## 7. Bảng cấu hình hiện tại

| Cấu hình | Giá trị mặc định / hành vi |
|---|---|
| Embedding model | `gemini-embedding-001` |
| Text model | `gemini-3.5-flash-lite` |
| Document chunk | tối đa khoảng 1200 ký tự, cố gắng ngắt `\n\n`, không overlap |
| Embedding batch | 16 chunks |
| Query/document task | `RETRIEVAL_QUERY` / `RETRIEVAL_DOCUMENT` |
| Retrieval | cosine, không pgvector/FTS/RRF |
| Minimum similarity | 0.45 |
| Retrieval Top-K | 6 |
| Conversation history | 40 messages trong state |
| Chat history dùng prompt | Không dùng |
| Chat question | tối đa 4000 ký tự |
| Rate limit | 20 requests/user/phút |
| Tài liệu | tối đa 15 MiB; PDF/DOCX/PPTX |
| AI response | text tự do, `store:false` |
| Temperature/seed/top-p | không cấu hình rõ |

## 8. Xác thực và phân quyền

- Bearer token được gửi từ frontend [client.ts](../src/api/client.ts:58).
- Server nhận token dạng `user-<id>`, số ID hoặc username; code không tạo/xác minh chữ ký JWT.
- `canReadClass` cho phép admin, lecturer sở hữu lớp, hoặc student có enrollment APPROVED.
- Lecture upload/replace/delete tài liệu kiểm tra ownership lớp.
- Student chỉ xem tài liệu của lesson `published`.
- Scope lesson/subject lọc document và vector theo class và lesson.
- Conversation chỉ truy xuất nếu đúng user và scope.

**Rủi ro xác thực:** README mô tả JWT nhưng source hiện tại không xác minh JWT signature hoặc expiry. Đây là chênh lệch kiến trúc cần xác minh trước Giai đoạn 9.

## 9. Danh sách vấn đề tiềm ẩn

| Tầng | Vấn đề / bằng chứng | Nguyên nhân | Ảnh hưởng | Hướng khắc phục | Trạng thái |
|---|---|---|---|---|---|
| Authentication | `getCurrentUser` chỉ map bearer token sang user ID/name [server.ts](../server.ts:1140) | Không có token signature/expiry rõ trong source | Cao | Xác minh cơ chế thực tế; chuyển sang JWT opaque session hoặc signed token nếu cần migration | Đã xác minh là giả thực; cần xác minh môi trường |
| Document Processing | PDF chỉ lấy text layer, không OCR trong luồng chatbot [lessonDocumentStorage.ts](../src/server/lessonDocumentStorage.ts:47) | Không xử lý trang scan | Cao | OCR có kiểm soát chỉ cho PDF scan hoặc tài liệu không có text | Xác minh |
| Document Processing | DOCX raw text; PPTX XML không giữ bảng/hình/trình bày phức tạp [lessonDocumentStorage.ts](../src/server/lessonDocumentStorage.ts:68) | Trích xuất dạng text thô | Cao | Trích xuất cấu trúc bảng/hình công thức và OCR hình theo nhu cầu | Xác minh |
| Metadata/Page | Chunk gộp toàn bộ trang rồi split không lưu page/chapter/section [lessonDocumentStorage.ts](../src/server/lessonDocumentStorage.ts:32) | Chunk metadata thiếu vị trí trang | Cao | Thêm page/section trong metadata không thay contract hiện tại; quy ước source nội bộ | Xác minh |
| Chunking | 1200 ký tự, không overlap [lessonDocumentStorage.ts](../src/server/lessonDocumentStorage.ts:32) | Có thể cắt công thức hoặc câu đang liên kết | Cao | Thử fixed/recursive/semantic và overlap bằng benchmark | Xác minh |
| Chunking | Không phân biệt heading, bảng, công thức, danh sách | Chunk có thể mất ngữ cảnh | Cao | Chuẩn hóa block và chunk theo cấu trúc; tránh cắt bảng/công thức | Giả thuyết |
| Embedding | Vector của mọi model/hai chế độ cùng không gian | Không có model/version namespace | Trung bình/Cao | Lưu embedding model/version; không trộn vector | Xác minh |
| Retrieval | Chỉ cosine trên scan toàn bộ vector [ragChat.ts](../src/server/ragChat.ts:31) | Không có FTS/hybrid/rerank | Cao | Đo baseline trước; thử hybrid + rerank trên Development | Xác minh |
| Retrieval | Threshold 0.45 và Top-K 6 hardcode [server.ts](../server.ts:4454) | Chưa tối ưu/đo trên dữ liệu thực | Cao | Cân bằng threshold/top-k bằng benchmark; không tự động chọn tham số | Xác minh |
| Retrieval | Không deduplicate/chọn chunk liền kề | Có thể nhồi context trùng hoặc thiếu ngữ cảnh | Trung bình | Deduplicate và bổ sung adjacent chunks có kiểm soát | Giả thuyết |
| Query | Không normalize/query rewrite/follow-up [server.ts](../server.ts:4370) | Câu hỏi tiếp nối hoặc thiếu ngữ cảnh có thể truy xuất sai | Cao | Query preprocessing và rewriting có đánh giá | Xác minh |
| Conversation | Conversation lưu lịch sử nhưng không đưa vào prompt [server.ts](../server.ts:4474) | Câu hỏi tiếp nối thiếu thông tin ngữ cảnh | Cao | Bổ sung lịch sử có giới hạn sau khi benchmark | Xác minh |
| Prompt | Không có structured output; answer là text tự do [ragChat.ts](../src/server/ragChat.ts:106) | Khó kiểm tra trạng thái, source và missing evidence | Cao | Giữ answer hiện tại; thêm schema nội bộ, ánh xạ sang API contract | Xác minh |
| Generation | Không temperature/seed/top-p hay model config frozen [ragChat.ts](../src/server/ragChat.ts:114) | Có thể làm thay đổi/không nhất quán kết luận | Cao | Chốt model/version/prompt và tham số; vẫn không cam kết giống nhau tuyệt đối | Xác minh |
| Verification | Không tách claim, xác minh supported/contradicted [server.ts](../server.ts:4470) | Hallucination có thể đi qua trả lời | Cao | Thêm verification hậu sinh cẩn thận với claim evidence | Xác minh |
| Citation | Source là chunk nội bộ, không page/section/evidence mở tài liệu [types.ts](../src/types.ts:88) | Citation chưa đủ chính xác và không nhấp được đến vị trí | Cao | Metadata page/section/chunk/evidence và deep link PDF | Xác minh |
| Citation | UI chỉ hiển thị tên tài liệu/chunk, không đoạn evidence [StudentLessons.tsx](../src/components/student/StudentLessons.tsx:574) | Sinh viên khó kiểm chứng nguồn | Cao | Hiển thị evidence và link, giữ nguồn hiện có | Xác minh |
| Cost/Latency | Một embedding query + một generation trên mỗi request; không ghi latency/token/cost [server.ts](../server.ts:4454) | Không đo/kiểm soát chi phí hiệu quả | Trung bình/Cao | Thêm telemetry và benchmark trước, không ghi nội dung nhạy cảm | Xác minh |
| Error/Retry | Không retry generation/RAG; API provider lỗi được map chung | Latency, trải nghiệm lỗi không ổn định | Trung bình | Retry có giới hạn cho transient error, timeout, circuit breaker | Xác minh |
| Storage | Vector/metadata trong một JSONB state [server.ts](../server.ts:510) | Không phù hợp truy vấn vector quy mô lớn hoặc filter phức tạp | Cao | Chỉ chuyển sang schema vector nếu benchmark và migration được phê duyệt | Xác minh |
| Concurrency | Toàn bộ state JSONB lock transaction [server.ts](../server.ts:1052) | Vector update/chat có thể chịu contention | Trung bình | Benchmark concurrency; xem xét tách dữ liệu vector sau giai đoạn benchmark | Xác minh |
| Security | Prompt injection trong tài liệu không được lọc riêng | Tài liệu có thể yêu cầu model làm trái prompt | Cao | Treat document as untrusted; thêm prompt guard và verification | Giả thuyết |
| Insufficient Evidence | Nếu không có match, trả một thông báo cố định | Luôn có abstention theo threshold nhưng chưa đo chất lượng | Trung bình | Thu thập abstention accuracy trên tập đánh giá | Xác minh |

## 10. Chức năng đã có và còn thiếu

### Đã có

- Upload và quản lý PDF/DOCX/PPTX theo lesson.
- Lưu private file và extracted text.
- Chunk/index in-memory và JSONB.
- Gemini embeddings và cosine retrieval.
- Lesson/subject scope.
- Authorization theo class/user.
- Conversation theo user và scope.
- Cơ chế từ chối khi không có chunk đạt threshold.
- Hiển thị tên tài liệu, bài học và số chunk.
- Loading/error state cơ bản.
- Formatting câu trả lời.
- Unit tests cho chunking, ranking, source context, document upload.

### Còn thiếu

- Hybrid search, pgvector/FTS/RRF.
- Reranking.
- Query rewrite và phân tách câu hỏi.
- Chunk metadata page/section và adjacent chunk.
- Semantic chunking tối ưu thực nghiệm.
- OCR riêng trong chatbot lesson documents.
- Xử lý bảng/hình/công thức có cấu trúc.
- Prompt model config cố định và structured output.
- Answer verification/citation verification.
- Evidence text và link xem tài liệu.
- Telemetry token usage/cost/latency.
- Benchmark baseline và dataset xác nhận.
- Tập Development/Test độc lập.
- Feature flag rollback chatbot.

## 11. Đề xuất kiến trúc cải thiện

Giữ monolith và REST API contract hiện tại; bổ sung service boundaries nội bộ thay vì viết lại.

```mermaid
flowchart TD
  U["Upload"] --> DP["Document ingestion"]
  DP --> EX["Text/table/image extraction"]
  EX --> CK["Structural chunking + metadata"]
  CK --> EM["Embedding versioned"]
  EM --> IDX["PostgreSQL FTS/vector hoặc benchmark index hiện có"]

  Q["Question"] --> QP["Normalize / rewrite / follow-up"]
  QP --> HS["Hybrid retrieval"]
  HS --> RR["Rerank Top-K"]
  RR --> CS["Context selection + dedupe"]
  CS --> AC["Constrained answer generation"]
  AC --> AV["Claim-to-evidence verification"]
  AV --> RF["Reference resolution + abstention"]
  RF --> UI["Existing frontend / enhanced source UI"]
```

Nguyên tắc triển khai: không thay đổi contract, không migration trước khi có benchmark, không đổi embedding model trước khi có dữ liệu so sánh, không fine-tuning.

## 12. Kế hoạch Giai đoạn 2 trở đi

1. Giai đoạn 2: xin/chuẩn bị dataset thực tế; chỉ viết cấu trúc nếu thiếu tài liệu/đáp án xác nhận. Xây runner baseline, không điều chỉnh config theo Test.
2. Giai đoạn 3: chọn extraction/chunk/embedding bằng Development, cùng tài liệu và model sinh.
3. Giai đoạn 4: thử hybrid/rerank/context selection.
4. Giai đoạn 5: chốt prompt, structured output, model config.
5. Giai đoạn 6: verification/citation; không cho AI tạo document/page/chunkId.
6. Giai đoạn 7: cập nhật UI source/evidence/evidence link.
7. Giai đoạn 8: so sánh V0-V5 trên Test khóa.
8. Giai đoạn 9: integration/security/regression và feature flag.

Mỗi giai đoạn cần được phê duyệt riêng trước khi triển khai.

## 13. Kết quả kiểm thử Giai đoạn 1

| Kiểm tra | Kết quả |
|---|---|
| `npm run lint` | PASS |
| `npm test` | PASS, 80 tests |
| `npm run build` | PASS; có cảnh báo bundle > 500 kB |
| Gemini live API | Không gọi |
| Library installation | Không thực hiện |
| Database migration/change | Không thực hiện |
| Source code change | Không thực hiện |

Các test hiện có chưa bao gồm benchmark chatbot thực tế hoặc bộ câu hỏi/đáp án xác nhận. Vì vậy không được đánh giá PASS về chất lượng retrieval/answer.

## 14. Lệnh đã thực hiện

```powershell
git --no-pager status --short
git --no-pager branch --show-current
git --no-pager log -1 --oneline
npm run lint
npm test
npm run build
```

## 15. File đã đọc / tạo

- Đọc các file kiến trúc, API, chatbot, tài liệu, auth, test và README nêu trên.
- Tạo [chatbot-audit.md](chatbot-audit.md).
- Không chỉnh sửa source hoặc database.

## 16. Vấn đề còn tồn tại

- Không có đủ bằng chứng live để đánh giá chatbot.
- Không có bộ 100 câu hỏi và đáp án chuẩn được giảng viên xác nhận.
- Không xác nhận được cơ chế Bearer/JWT thực tế trong môi trường triển khai.
- Không xác nhận chất lượng PDF scan, bảng, công thức, hình ảnh trong tài liệu thực.
- Không có metric latency/tokens/cost thực tế.

## 17. Rủi ro và hạn chế

- Cosine similarity không thay thế answer correctness.
- Threshold 0.45 không chứng minh recall/precision phù hợp.
- Model Gemini có thể thay đổi chất lượng theo phiên bản dù model name cố định.
- Temperature không cấu hình: không thể chứng minh kết quả giống nhau tuyệt đối.
- JSONB state không được xem là PostgreSQL vector index.
- Một chunk có thể thiếu page/section; citation hiện tại chưa đủ vị trí.
- Unit test không đại diện cho benchmark RAG theo môn học thực tế.

## 18. Tiêu chí nghiệm thu Giai đoạn 1

- Đã xác định frontend, API, controller/service, dữ liệu và auth liên quan chatbot.
- Đã xác định luồng upload/trích xuất/chunk/embedding/index/hỏi đáp.
- Đã có sơ đồ Mermaid cho tài liệu và chat.
- Đã phân loại vấn đề theo từng tầng với bằng chứng và trạng thái xác minh.
- Đã liệt kê cấu hình hiện tại.
- Đã tạo báo cáo tại `docs/chatbot-audit.md`.
- Không sửa code, database hoặc gọi API AI.

## 19. Rollback

Giai đoạn 1 không thay đổi code, database, dependency hay file runtime. Vì vậy không cần rollback.

## 20. Đề xuất công việc tiếp theo

Dừng tại Giai đoạn 1 và chờ phê duyệt. Sau phê duyệt, bắt đầu Giai đoạn 2 để xác nhận tài liệu thực tế, tạo dataset và benchmark baseline V0. Không thay đổi hệ thống trước bước này.
