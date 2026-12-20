# Giai đoạn 2I — Báo cáo rà soát tài liệu và Pilot Dataset

## 1. Kết luận

- Tài liệu `primary-course` đã được đọc và xử lý offline: **8 PDF, 246 trang, 82.540 ký tự trích xuất**.
- Chunking gọi trực tiếp `splitTextIntoChunks` của Baseline V0: **81 chunk**.
- Đã rà soát **20 câu hỏi** và **20 paraphrase**; chỉnh PILOT-016 để tách khỏi PILOT-013, thay PILOT-018 bằng câu tra bảng thực tế, và thay hai câu ngoài phạm vi.
- **18 câu có bằng chứng trích xuất được**, 2 câu ngoài phạm vi chủ ý không có evidence. Tất cả câu hỏi và paraphrase vẫn `PENDING_REVIEW`.
- Đã tạo snapshot SHA-256 và evidence map ổn định để nối UUID offline với chunk ingestion tương lai mà không sửa cách sinh ID production.
- Môn phụ không được yêu cầu ở phạm vi hiện tại. Kiểm thử quyền/truy xuất liên môn: **NOT_EVALUATED**, không phải PASS.
- Không gọi Gemini/embedding, không ghi database, không chạy Pilot/Official Benchmark, không thay đổi production chatbot.
- Pilot còn bị chặn bởi review của con người và môi trường benchmark chưa được xác nhận.

## 2. Tài liệu thực tế

Các file dưới đây nằm trong `benchmarks/chatbot/input-documents/primary-course/`; định dạng đều là PDF. Chủ đề là các chương Nguyên lý Marketing; tiếng Việt được phát hiện qua dấu tiếng Việt, cần người đánh giá xác nhận thủ công.

| Tài liệu | Trang | Dung lượng (bytes) | Ký tự trích xuất | Chunk |
|---|---:|---:|---:|---:|
| Slide Nguyên lý Marketing - Chương 1 Tổng quan về Marketing - Lê Thị Hải Hà.pdf | 17 | 1.625.710 | 4.671 | 5 |
| Slide Nguyên lý Marketing - Chương 2 Hệ thống thông tin và nghiên cứu Marketing - Lê Thị Hải Hà.pdf | 20 | 847.902 | 7.408 | 7 |
| Slide Nguyên lý Marketing - Chương 3 Môi trường Marketing - Lê Thị Hải Hà.pdf | 29 | 1.960.770 | 10.506 | 10 |
| Slide Nguyên lý Marketing - Chương 4 Hành vi mua của khách hàng - Lê Thị Hải Hà.pdf | 37 | 2.299.085 | 14.042 | 14 |
| Slide Nguyên lý Marketing - Chương 5 Lựa chọn thị trường mục tiêu & định vị thị trường - Lê Thị Hải Hà.pdf | 35 | 2.125.907 | 10.566 | 10 |
| Slide Nguyên lý Marketing - Chương 6 Chính sách sản phẩm - Lê Thị Hải Hà.pdf | 37 | 3.610.811 | 11.594 | 11 |
| Slide Nguyên lý Marketing - Chương 7 Các quyết định về giá - Lê Thị Hải Hà.pdf | 26 | 1.146.700 | 10.247 | 10 |
| Slide Nguyên lý Marketing - Chương 8 Chiến lược truyền thông hỗn hợp - Lê Thị Hải Hà.pdf | 45 | 2.309.923 | 13.506 | 14 |
| **Tổng** | **246** | **15.926.808** | **82.540** | **81** |

`document-inventory.json` lưu SHA-256, dung lượng, trang, ký tự, kết quả từng PDF và lỗi xử lý; `chunk-inventory.json` lưu text chunk, chunk UUID, thứ tự và dấu trang trích xuất. Trang là chỉ số trang PDF bắt đầu từ 1.

## 3. Chất lượng trích xuất và chunking

### Trích xuất PDF

- 0 file thất bại; cả 8 file có text được trích xuất.
- 2 trang không có text layer: trang PDF 1 của Chương 1 và trang PDF 30 của Chương 5.
- PDF.js phát cảnh báo `TT: undefined function: 32` hai lần; quá trình trích xuất vẫn hoàn thành. Cần kiểm tra trực quan hai file/trang liên quan trước khi dùng làm bằng chứng chính thức.
- Poppler khi render trang mẫu cảnh báo thiếu display font `Symbol` và `ArialUnicode`, nhưng ảnh render vẫn đọc được; đây là cảnh báo môi trường render, chưa phải bằng chứng font trong PDF gốc bị lỗi.
- Phát hiện image paint operators trên **211/246 trang**. Đây chỉ là dấu hiệu có đối tượng ảnh, không khẳng định ảnh chứa nội dung chữ. Pipeline không OCR các ảnh này.
- Heuristic đánh dấu 5 trang có “formula cue”, nhưng kiểm tra text cho thấy các cue là mũi tên `=>` hoặc dấu gạch dưới trong URL, không phải công thức toán được nhận diện. Ví dụ ngân sách xúc tiến ở Chương 8 trang PDF 34 được trích xuất thành câu chữ; không có công thức hiển thị để xác nhận.
- Không phát hiện delimiter bảng trong text layer. Đối chiếu trực quan Chương 8 trang PDF 29 xác nhận có bảng hai cột; trích xuất giữ các mục nhưng làm phẳng quan hệ cột. PILOT-018 dùng trang này và đang yêu cầu người đánh giá xác nhận.
- Trang PDF 30 Chương 5 là biểu đồ “Top of mind”, không có text layer. Quan sát trực quan thấy Vinamilk 29% ở chỉ số nhận biết đầu tiên; đây không phải số liệu thị phần.
- Kiểm tra encoding không phát hiện ký tự thay thế U+FFFD. Không kết luận mọi chi tiết trong hình/ảnh đã được trích xuất.
- Chưa có embedding: `NOT_GENERATED`. Chưa ingestion vào database nên không có document ID production hay embedding metadata.

### Chunking Baseline V0

- Thuật toán: `splitTextIntoChunks` từ `src/server/lessonDocumentStorage.ts`, không đổi cấu hình.
- Cấu hình: tối đa 1.200 ký tự; ưu tiên ngắt tại `\n\n` khi điểm ngắt vượt offset 700; không overlap.
- Tổng: **81 chunk**, độ dài trung bình **1.017,35** ký tự, nhỏ nhất **10**, lớn nhất **1.198**.
- Chunk rỗng: **0**. Trùng lặp chính xác sau chuẩn hóa NFKC/không phân biệt hoa thường/gộp whitespace: **0**.
- Theo từng tài liệu: Chương 1: 5; Chương 2: 7; Chương 3: 10; Chương 4: 14; Chương 5: 10; Chương 6: 11; Chương 7: 10; Chương 8: 14.
- 67 chunk không kết thúc bằng dấu câu theo heuristic; đây không phải số lỗi cắt câu. Đối chiếu offset với văn bản nguồn xác nhận **5 ranh giới cắt giữa từ**: Chương 1 “đầy đủ”, Chương 3 “tính chất”, Chương 5 “nhu cầu”, Chương 6 “đôi chút”, Chương 7 “khuyến khích”. Các ranh giới này cắt liền trong câu, nhưng không làm mất ký tự; cần ghi nhận cho Giai đoạn 3, không sửa chunker V0.
- Chunk 10 ký tự ở Chương 4 chỉ chứa marker `Page 37` và số trang; chunk 86 ký tự ở Chương 8 là slide kết thúc, không có nội dung kiến thức đáng kể. Không dùng hai chunk này làm evidence.
- Dấu trang `Page N` được khôi phục từ text trích xuất cho các chunk có marker; đây là mapping theo nội dung trích xuất, không thay thế kiểm tra PDF gốc. Chunk UUID là ID cục bộ của artifact offline, không phải ID trong database.

Đã kiểm tra từng đoạn evidence có trong dataset với chunk được tham chiếu và page marker; đã xác nhận thứ tự quy trình bằng mũi tên trên slide Chương 2 trang PDF 7, đồng thời đối chiếu trực quan các trang ảnh/bảng liên quan gồm Chương 5 trang PDF 30, Chương 8 trang PDF 29, 34–35 và một số trang mẫu khác. Chưa rà soát trực quan 5–10 chunk cho từng tài liệu; người duyệt cần xem các trích đoạn trong file review trước khi phê duyệt.

## 4. Pilot Dataset và review

Phân bố đủ 20 câu:

| Loại | Số câu |
|---|---:|
| Định nghĩa/khái niệm | 4 |
| Giải thích | 4 |
| So sánh | 3 |
| Vận dụng | 3 |
| Tổng hợp nhiều đoạn | 2 |
| Công thức/tính toán từ ví dụ trong tài liệu | 2 |
| Ngoài phạm vi tài liệu | 2 |
| **Tổng** | **20** |

18 câu trả lời được gắn evidence có thật trong chunk được trỏ tới; hai câu ngoài phạm vi (thủ đô nước Pháp và thị phần Vinamilk) có evidence/source/page/chunk rỗng có chủ đích. PILOT-020 không được dùng biểu đồ Top-of-mind 29% làm bằng chứng thị phần. Người đánh giá cần xác nhận cách xử lý abstention.

PILOT-013 hỏi về giai đoạn giới thiệu; PILOT-016 đã chuyển sang giai đoạn tăng trưởng và tác động của vòng đời tới cấu trúc truyền thông, nên không còn trùng trọng tâm. PILOT-017 là phép tính dựa trên ví dụ phần trăm doanh số dạng văn bản; PILOT-018 là câu tra bảng từ Chương 8 trang PDF 29. Toàn bộ câu vẫn cần duyệt thủ công.

**Tất cả 20 câu và 20 cặp paraphrase đang `PENDING_REVIEW`.** Chưa câu nào được đưa vào chỉ số Pilot chính thức. `courseId: "primary-course"` chỉ là nhãn phạm vi dataset, không phải course ID production. Do chưa ingestion, `expectedDocumentIds` rỗng; tên PDF, trang và UUID chunk offline được lưu để review. Chunk UUID có thể thay đổi nếu chạy lại trích xuất.

Pilot chỉ là Development Set (`development=20`, `test=0`); không được dùng làm Test Set cuối cùng. Paraphrase là biến thể kiểm tra ổn định, không phải 20 câu Golden độc lập.

## 5. Môi trường benchmark độc lập

Chưa tạo hoặc thay đổi database, tài khoản, lớp, lesson, tài liệu lưu trữ hay hội thoại.

Phương án trước khi chạy:

1. Tạo PostgreSQL instance/database và private file directory benchmark riêng, với role/credential và cấu hình kết nối riêng; tuyệt đối không dùng database hoặc file storage production.
2. Sau khi được phê duyệt, tạo lecturer/student test accounts, một lớp môn chính và lesson riêng. Student chỉ được enroll vào lớp môn chính.
3. Nạp tài liệu đã được cho phép vào lesson benchmark bằng pipeline hiện tại; không chạy qua production UI/database.
4. Lưu hội thoại riêng; dùng conversation mới cho mỗi repeat.
5. Không seed hoặc sửa quyền production. Security tests hiện có tiếp tục được giữ nguyên.

`server.ts` tự nạp `.env`; khi khởi động, `initializeDatabase()` tạo bảng `smart_classroom_state` và có thể insert state ban đầu. Vì vậy chỉ đặt nhầm `DATABASE_URL` cũng có thể ghi vào DB. Cần launcher fail-closed chỉ nhận `BENCHMARK_DATABASE_URL`, xác minh host/database theo allowlist đã được duyệt, từ chối fallback sang `DATABASE_URL`, dùng role chỉ có quyền trên DB test và dừng nếu app rơi về in-memory store. Chưa tạo launcher/DB vì chưa có endpoint/allowlist được phê duyệt.

Môi trường hiện là `NOT_CONFIRMED`; dry-run vẫn chặn kể cả khi có dataset đã được duyệt. Cross-course authorization/retrieval là `NOT_EVALUATED` theo phạm vi một môn; không diễn giải trạng thái này là PASS.

## 6. Kế hoạch gọi API và ngân sách

Theo 81 chunk thực tế và batch embedding 16 cho từng tài liệu (không gộp batch giữa các file):

| Hoạt động | Embedding calls | Generation calls |
|---|---:|---:|
| Embedding tài liệu | `sum(ceil(chunkCount_mỗi_tài_liệu / 16)) = 8` batch | 0 |
| Retrieval-only, 20 câu | 20 | 0 |
| Oracle Context, 20 × 3 repeat | 0 | 60 |
| End-to-End, 20 × 3 repeat | 60 | 60 |
| Một paraphrase/câu, 20 lượt | 20 | 20 |
| LLM-as-a-Judge | 0 | 0 |
| **Tổng dự kiến cơ sở** | **108** | **140** |

- Tổng provider calls cơ sở: **248**.
- Retry bổ sung theo cấu hình hiện tại: **0**. Runner không retry; `GoogleGenAI` được khởi tạo không truyền `httpOptions.retryOptions` (SDK đang cài `@google/genai` 2.30.0); implementation SDK không retry khi không có retry options. Tổng dự kiến tính cả retry hiện cấu hình: **248**. Nếu sau này bật retry, phải xin duyệt và tính lại trần trước khi chạy.
- Số End-to-End là 60 lượt cho câu gốc. 20 lượt paraphrase được báo cáo riêng. Oracle, retrieval-only, embedding tài liệu và paraphrase đều được tính trong tổng trên.
- Token input/output: **UNKNOWN**; không có tokenizer/usage đo được offline. Generation không đặt `maxOutputTokens`, `temperature` hoặc timeout tường minh; embedding dimension cũng không được đặt trong request.
- Chi phí USD, quota và rate limit: **UNKNOWN**. Cần giá hiện hành của hai model, token count, quota/rate limit và chính sách dừng đã phê duyệt. Không gọi API để tra cứu.
- Benchmark CLI có `maxTokens`/`maxBudgetUsd` làm tham số cấu hình nhưng live execution đang bị tắt; chưa có enforcement/kill switch production-ready cho ngân sách. Không xem các giá trị dry-run là giới hạn thực thi.
- API calls thực tế trong giai đoạn này: **0**.

## 7. Kết quả kiểm thử và dry-run

Kết quả lệnh được cập nhật sau khi chạy các kiểm tra cuối:

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | PASS |
| `npm test` | PASS, 93 tests |
| `npm run build` | PASS; Vite reports large-bundle advisory |
| `npm run benchmark:dry-run` | Lệnh PASS; trạng thái benchmark `BLOCKED` do 20 câu pending và môi trường chưa xác nhận; 0 câu được chọn, 0 API calls |

Dry-run mặc định dùng `pilot-20.draft.json`; dataset sẽ bị chặn do review pending và môi trường chưa xác nhận. `--execute` vẫn bị từ chối. Dry-run không được gọi provider.

## 8. Blocker và tiêu chí nghiệm thu

1. Người đánh giá xác nhận/cập nhật đủ 20 câu, evidence, page mapping, đáp án và tính tương đương của từng paraphrase; giữ pending cho tới khi reviewer có thẩm quyền duyệt.
2. Phê duyệt và tạo môi trường database benchmark độc lập, accounts, lớp/lesson test; sau ingestion mới ánh xạ document/chunk IDs thực tế.
3. Phê duyệt ngân sách/token/quota trước mọi provider call.
4. Người duyệt đối chiếu bằng chứng trong file review với PDF gốc; một số trang ảnh/bảng đã được xem mẫu nhưng chưa rà 5–10 chunk cho từng file. Ghi nhận 5 ranh giới cắt giữa từ và cảnh báo PDF.js; không sửa pipeline trong giai đoạn này.
5. Cross-course authorization/retrieval tiếp tục `NOT_EVALUATED`; yêu cầu kiểm tra này không cản trở Pilot single-course.

Chỉ xem Pilot đủ điều kiện chạy khi dataset và paraphrase được người đánh giá duyệt, môi trường benchmark độc lập được xác nhận, ID evidence đã ánh xạ với ingestion benchmark, ngân sách được phê duyệt, và dry-run không còn blocker. Không bước nào trong số đó được tự động phê duyệt ở báo cáo này.

## 9. Thay đổi và artifact

- `benchmarks/chatbot/inspect-input-documents.ts` — extraction/chunk inventory offline; sửa thứ tự tạo output directory và bổ sung tổng trang có image/formula/table cues cho lần chạy sau.
- `benchmarks/chatbot/results/document-inventory.json` — inventory 8 PDF; tổng trang có image operators được tính lại là 211.
- `benchmarks/chatbot/results/chunk-inventory.json` — inventory 81 chunk V0.
- `benchmarks/chatbot/datasets/pilot-20.draft.json` — 20 câu PENDING_REVIEW, Development-only.
- `benchmarks/chatbot/datasets/pilot-20.schema.json` — schema có tên nguồn và chunk ID offline.
- `benchmarks/chatbot/datasets/pilot-20.review.csv` — bảng rà soát có thể chỉnh sửa.
- `benchmarks/chatbot/datasets/pilot-20.review.md` — bản review dễ đọc.
- `benchmarks/chatbot/datasets/pilot-paraphrase.draft.json` — 20 cặp paraphrase PENDING_REVIEW.
- `benchmarks/chatbot/snapshots/pilot-primary-marketing-2026-12-03-v1/manifest.json` và `evidence-map.json` — snapshot nguồn/chunk/dataset và ánh xạ chunk ổn định.
- `benchmarks/chatbot/create-pilot-snapshot.ts`, `benchmarks/chatbot/render-pilot-review.ts` — tái tạo snapshot và file review offline.
- `benchmarks/chatbot/cli.ts`, `benchmarks/chatbot/runner.ts`, `tests/chatbotBenchmark.test.ts` — call-plan đếm batch theo từng tài liệu, không giả định retry và kiểm tra stable ID.
- `package.json` — lệnh tạo snapshot và render file review.
- `docs/chatbot-pilot-readiness.md` — cấu hình Baseline V0, snapshot/evidence mapping, môi trường kiểm thử, Smoke Test và ngân sách.
- `docs/chatbot-pilot-preparation.md`, `benchmarks/chatbot/PILOT_DATA_INTAKE.md` — cập nhật phạm vi single-course.

Worktree đã có nhiều thay đổi không thuộc phạm vi này trước khi tiếp tục; các thay đổi đó được giữ nguyên. Trong lượt này không chỉnh sửa source chatbot production hoặc database.
