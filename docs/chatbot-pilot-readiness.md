# Giai đoạn 2I — Rà soát và chuẩn bị Pilot Benchmark

## 1. Kết luận và trạng thái

- Phạm vi chỉ gồm môn chính `primary-course`: **8 PDF, 246 trang, 82.540 ký tự trích xuất, 81 chunk Baseline V0**.
- Bộ câu hỏi có **20 câu Development** theo đúng phân bố, cùng **20 paraphrase**. Có 18 câu trả lời được gắn bằng chứng; hai câu ngoài phạm vi được thiết kế không có bằng chứng.
- PILOT-016 đã được chuyển sang giai đoạn tăng trưởng để tránh trùng PILOT-013. PILOT-018 hiện hỏi trực tiếp nội dung bảng ở Chương 8 trang PDF 29. PILOT-019 và PILOT-020 lần lượt là câu ngoài Marketing và câu Marketing thiếu dữ liệu trong corpus.
- Toàn bộ câu hỏi và paraphrase vẫn là `PENDING_REVIEW`. **Chưa có câu nào được duyệt.**
- Snapshot/evidence map đã được tạo offline. Snapshot SHA-256: `b4e43a3c8058305410bd1c3cbbfc4716d52c96f4b2870994181fba7a7a6f4a1c`.
- Môi trường benchmark chưa được tạo hoặc xác nhận. Chưa ghi database, gọi Gemini/embedding, chạy Smoke Test, Pilot hay Official Benchmark.
- Single-course scope được giữ nguyên. Kiểm thử phân quyền/truy xuất liên môn: **NOT_EVALUATED**, không phải PASS.

## 2. Tài liệu và chất lượng trích xuất

Tất cả đầu vào là PDF tiếng Việt thuộc các chương Nguyên lý Marketing. Danh sách tên file, dung lượng, trang, ký tự, hash và chunk theo từng file nằm trong `benchmarks/chatbot/results/document-inventory.json`; chi tiết chunk nằm trong `benchmarks/chatbot/results/chunk-inventory.json`.

| Chỉ số | Kết quả |
|---|---:|
| PDF / trang | 8 / 246 |
| Ký tự trích xuất | 82.540 |
| Trang có image paint operators | 211/246 |
| Trang không có text layer | 2 |
| Chunk / độ dài trung bình | 81 / 1.017,35 ký tự |
| Chunk ngắn nhất / dài nhất | 10 / 1.198 ký tự |
| Chunk rỗng / trùng lặp | 0 / 0 |
| Embedding | Chưa tạo |

### Phát hiện cần lưu ý

- Chương 1, trang PDF 1 là bìa/ảnh, không có text layer. Chương 5, trang PDF 30 chứa biểu đồ “Top of mind” nhưng không có text layer; đối chiếu trực quan thấy Vinamilk 29% ở chỉ số nhận biết đầu tiên. **29% này không phải thị phần.** Pipeline hiện tại không OCR ảnh.
- Chương 8, trang PDF 29 có bảng hai cột “Hàng tiêu dùng”/“Hàng tư liệu sản xuất”. Text được trích xuất nhưng cấu trúc cột bị làm phẳng; đã đối chiếu trực quan để soạn PILOT-018, nhưng người duyệt vẫn cần xác nhận cách diễn giải.
- Inventory đánh dấu 5 trang có formula cue. Đọc nội dung cho thấy heuristic bắt được mũi tên `=>` hoặc dấu gạch dưới trong URL, không phải công thức toán được nhận diện. Ví dụ ngân sách Chương 8 trang PDF 34 được trích xuất dạng văn bản; chưa phát hiện công thức trình bày bằng ký hiệu để xác nhận.
- Đối chiếu ranh giới chunk với chính văn bản nguồn xác nhận 5 chỗ cắt giữa từ: Chương 1 “đầy đủ”; Chương 3 “tính chất”; Chương 5 “nhu cầu”; Chương 6 “đôi chút”; Chương 7 “khuyến khích”. Có 67 chunk kết thúc không bằng dấu câu theo heuristic, nhưng đó không phải 67 lỗi cắt câu. Không thay đổi chunker V0.
- Chunk 10 ký tự của Chương 4 chỉ là marker trang 37; chunk 86 ký tự của Chương 8 là slide kết thúc. Không dùng làm evidence.
- Không phát hiện ký tự thay thế U+FFFD. PDF.js có cảnh báo `TT: undefined function: 32` hai lần nhưng extraction hoàn tất. Chưa rà soát trực quan 5–10 chunk cho từng tài liệu; review file ghi rõ bằng chứng và người duyệt cần đối chiếu PDF trước khi phê duyệt.
- Poppler cảnh báo thiếu display font `Symbol` và `ArialUnicode` khi render một số trang mẫu; ảnh vẫn đọc được. Không quy kết cảnh báo renderer là lỗi font của PDF gốc.

**Phạm vi kiểm tra trang gốc:** đã xác nhận thứ tự quy trình nghiên cứu bằng mũi tên trên slide Chương 2 trang PDF 7; đối chiếu thêm Chương 5 trang PDF 30 và Chương 8 trang PDF 29, 34–35 cùng một số trang mẫu khác. Đây không phải xác nhận toàn bộ ảnh hoặc mọi trang đã được OCR.

## 3. Rà soát Pilot Dataset

| Nhóm | Số câu |
|---|---:|
| Định nghĩa/khái niệm | 4 |
| Giải thích | 4 |
| So sánh | 3 |
| Vận dụng | 3 |
| Tổng hợp nhiều đoạn | 2 |
| Công thức hoặc bảng biểu | 2 |
| Ngoài phạm vi tài liệu | 2 |
| **Tổng** | **20** |

- Bằng chứng của 18 câu trả lời được kiểm tra với chunk được tham chiếu; số trang được đối chiếu với page markers của các chunk. Snapshot generator cũng dừng nếu thiếu chunk/evidence, nếu trang hoặc tài liệu không thuộc chunk đã dẫn, hoặc nguồn PDF thay đổi.
- PILOT-013 tập trung vào giai đoạn giới thiệu. PILOT-016 tập trung vào giai đoạn tăng trưởng và ảnh hưởng của giai đoạn vòng đời tới cấu trúc truyền thông. Hai câu không còn trùng trọng tâm.
- PILOT-017 là phép tính theo ví dụ phần trăm doanh số ở Chương 8 trang PDF 34: `10 tỷ × 1,20 = 12 tỷ`, rồi `12 tỷ × 5% = 0,6 tỷ` (600 triệu).
- PILOT-018 hỏi liệt kê bốn công cụ trong cột hàng tư liệu sản xuất tại Chương 8 trang PDF 29. Cấu trúc cột bị làm phẳng khi trích xuất; cần người duyệt xác nhận bằng PDF gốc.
- PILOT-019 hỏi thủ đô nước Pháp, hoàn toàn ngoài chủ đề Marketing; đáp án chuẩn dự thảo yêu cầu từ chối vì corpus không cung cấp căn cứ.
- PILOT-020 hỏi thị phần Vinamilk tại Việt Nam. Corpus không cung cấp tỷ lệ thị phần cụ thể của Vinamilk. Biểu đồ Chương 5 trang PDF 30 là top-of-mind awareness; không được dùng 29% làm đáp án.
- 20 paraphrase là biến thể kiểm tra diễn đạt, không phải câu hỏi Golden độc lập. Tính tương đương và toàn bộ đáp án vẫn cần người đánh giá xác nhận.

## 4. Snapshot và ánh xạ evidence

Artifact:

- `benchmarks/chatbot/snapshots/pilot-primary-marketing-2026-12-03-v1/manifest.json`
- `benchmarks/chatbot/snapshots/pilot-primary-marketing-2026-12-03-v1/evidence-map.json`
- `benchmarks/chatbot/create-pilot-snapshot.ts`

Manifest cố định hash 8 PDF, inventory, 81 chunk, dataset, paraphrase, thuật toán/cấu hình chunking V0, cấu hình V0 và mã nguồn trích xuất/RAG/runner hiện tại. SHA-256 snapshot: `b4e43a3c8058305410bd1c3cbbfc4716d52c96f4b2870994181fba7a7a6f4a1c`.

Chunk UUID trong inventory được sinh bằng `randomUUID()` và không ổn định giữa các lần extraction. Stable chunk ID benchmark được tạo từ snapshot version, tên file, SHA-256 PDF, `chunkIndex` và SHA-256 nội dung chunk; không thay đổi ID production. Evidence map lưu cả UUID offline hiện tại và stable ID cho từng câu.

Sau khi có phê duyệt ingestion vào DB benchmark, chỉ ánh xạ document/chunk thật nếu khớp đủ:

1. SHA-256 PDF gốc;
2. tên file/tài liệu;
3. chỉ số chunk;
4. SHA-256 nội dung chunk.

Nếu một điều kiện không khớp, dừng đối chiếu và điều tra; không dùng fuzzy matching. Production dùng UUID ngẫu nhiên nên ID database chưa tồn tại trước ingestion. Offline và production hiện dùng cùng cách trích xuất PDF.js và `splitTextIntoChunks`; vẫn phải xác minh hash trên chunk sau ingestion trước khi dùng evidence.

## 5. Cấu hình Baseline V0 được kiểm tra

| Tham số | Hiện trạng |
|---|---|
| Generation model | `gemini-3.5-flash-lite` (giá trị cấu hình môi trường hiện tại) |
| Embedding model | `gemini-embedding-001` (mặc định trong mã khi không override) |
| Embedding dimension | Không đặt `outputDimensionality`; chiều vector thực tế **UNKNOWN** đến khi có response API |
| Temperature / max output tokens | Không đặt tường minh |
| Timeout Gemini | Không đặt tường minh; SDK hiện cài không có client timeout mặc định |
| Retry | Không truyền `httpOptions.retryOptions`; SDK `@google/genai` 2.30.0 không retry khi thiếu cấu hình retry |
| Retrieval | Cosine, Top-K 6, similarity threshold 0,45 |
| Chunking | tối đa 1.200 ký tự, ưu tiên `\n\n` sau offset 700, overlap 0 |
| Embedding batch | 16 chunk mỗi request, xử lý riêng từng tài liệu |
| Reranking / Hybrid / Verification | Tắt |
| Prompt version | `V0-RAGCHAT-1`; prompt lấy từ `src/server/ragChat.ts` |

Không thay đổi model, prompt, retrieval hay chunking. Không đọc hoặc in API key. Tokenizer, usage metadata, giới hạn quota và giá API không thể xác định offline.

Lưu ý tái lập: trường `promptHash` hiện được tạo từ nhãn phiên bản `V0-RAGCHAT-1`, không phải hash của toàn bộ system/user prompt đã gửi. Snapshot ghi SHA-256 mã nguồn `ragChat.ts` để khóa baseline; trước live run cần lưu hash prompt thực tế hoặc dùng mã nguồn đã được snapshot xác nhận.

## 6. Môi trường benchmark độc lập

Chưa tạo DB, role, tài khoản, lớp, lesson, file store hay hội thoại. Phương án đề xuất sau khi được duyệt:

1. Dùng PostgreSQL instance và database riêng cho benchmark, ưu tiên instance không dùng chung với production; role riêng chỉ có quyền trên DB benchmark.
2. Launcher chỉ nhận `BENCHMARK_DATABASE_URL` và file directory benchmark riêng; không fallback sang `DATABASE_URL`/`.env` của production. So khớp host/database với allowlist đã được người phụ trách phê duyệt, không in credential.
3. App tự nạp `.env`; `initializeDatabase()` khi start tạo bảng `smart_classroom_state` và có thể insert state. Do đó chỉ khởi động server khi URL test đã được kiểm tra; dừng nếu kết nối không đúng hoặc rơi về in-memory store.
4. Tạo lecturer/student test accounts, một lớp Marketing và lessons riêng trong DB test. Tài liệu chỉ được upload qua pipeline trong môi trường này sau khi đã duyệt API budget. Upload hiện gọi embedding đồng bộ theo từng batch.
5. Student test account chỉ được cấp quyền lớp/môn chính; dùng hội thoại mới cho mỗi repeat. Không tạo tài khoản hoặc sửa quyền production.

Chưa chuẩn bị hoặc chạy script tạo DB vì chưa có host/database/allowlist được phê duyệt. Ràng buộc này ngăn việc giả định một target an toàn khi server có thể ghi DB ngay lúc khởi động.

## 7. Smoke Test đề xuất — chưa chạy

Chỉ chạy sau khi câu hỏi được duyệt, DB test được xác nhận và ngân sách được duyệt:

1. Một câu định nghĩa: PILOT-001.
2. Một câu tổng hợp: PILOT-016.
3. Một câu không có đáp án trong corpus: PILOT-020.

Với toàn bộ corpus 8 PDF và một lượt mỗi câu:

| Hoạt động Smoke Test | Embedding calls | Generation calls |
|---|---:|---:|
| Ingest 8 PDF, một batch/tài liệu | 8 | 0 |
| Retrieval-only cho 3 câu | 3 | 0 |
| Oracle context (hai câu có nguồn và một câu empty-context để kiểm abstention) | 0 | 3 |
| End-to-End cho 3 câu | 3 | 3 |
| Local evaluation | 0 | 0 |
| **Tổng kế hoạch Smoke Test** | **14** | **6** |

Tổng cộng **20 provider calls cơ sở**, không có paraphrase hoặc LLM judge. Retry hiện cấu hình là 0. Mỗi repeat End-to-End dùng conversation riêng. Đây là kế hoạch, không phải kết quả chạy.

## 8. Kế hoạch API cho Pilot đầy đủ

Vì server chia batch theo từng PDF, số batch tài liệu là tổng của `ceil(chunkCount_mỗi_tài_liệu / 16)`, không phải `ceil(81 / 16)`.

| Hoạt động | Embedding calls | Generation calls |
|---|---:|---:|
| Embedding tài liệu (5, 7, 10, 14, 10, 11, 10, 14 chunk) | 8 | 0 |
| Retrieval-only, 20 câu | 20 | 0 |
| Oracle Context, 20 × 3 | 0 | 60 |
| End-to-End, 20 × 3 | 60 | 60 |
| Paraphrase, 20 cặp × 1 | 20 | 20 |
| Local evaluator / LLM judge | 0 | 0 |
| **Tổng cơ sở** | **108** | **140** |

- **248 provider calls cơ sở**, cộng **0 retry theo cấu hình hiện tại**, tổng kế hoạch hiện tại **248**.
- Token input/output: **UNKNOWN**. 82.540 ký tự tài liệu không thay thế token count; generation không đặt max output tokens.
- Chi phí USD, quota và rate limit: **UNKNOWN**. Cần bảng giá cho hai model, quyền/quota của project, token usage hoặc tokenizer ước lượng, và ngân sách trần được người dùng phê duyệt. Không gọi API để tra giá.
- Dry-run có tham số `maxTokens` và `maxBudgetUsd`, nhưng live execution đang bị chặn và hiện chưa có cơ chế thực thi kill switch ngân sách. Các tham số dry-run không phải bằng chứng về giới hạn runtime.
- Nếu retry được bật về sau, phải xác nhận policy, cập nhật tests/call plan và xin duyệt lại số calls/token/cost trước lần gọi đầu tiên.

## 9. Kiểm thử và blockers

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | PASS |
| `npm test` | PASS, 93 tests |
| `npm run build` | PASS; Vite cảnh báo bundle lớn |
| `npm run benchmark:dry-run` | Lệnh PASS; benchmark `BLOCKED`, 20 câu pending, môi trường `NOT_CONFIRMED`, 0 câu được chọn và 0 API calls |

Dry-run vẫn chặn đúng như yêu cầu; live execution tiếp tục bị tắt.

### Cần người dùng/người duyệt xác nhận

1. Review từng câu, bằng chứng, page, paraphrase trong `pilot-20.review.md` hoặc CSV. Chưa tự duyệt bất kỳ câu nào.
2. Phê duyệt chính xác PostgreSQL instance/database test, allowlist host/database, role, private file directory, lecturer/student test accounts và lớp/lesson.
3. Phê duyệt ngân sách tối đa USD/token và quota/rate limit trước API call đầu tiên.
4. Sau phê duyệt môi trường, xác minh ingestion khớp snapshot bằng hash trước khi ánh xạ evidence.
5. Cross-course authorization/retrieval vẫn **NOT_EVALUATED** trong phạm vi một môn; security tests production hiện có không bị thay đổi.

## 10. Các file review và trạng thái

- Review tiếng Việt từng câu: `benchmarks/chatbot/datasets/pilot-20.review.md`
- CSV rà soát: `benchmarks/chatbot/datasets/pilot-20.review.csv`
- Dataset nháp: `benchmarks/chatbot/datasets/pilot-20.draft.json`
- Paraphrase nháp: `benchmarks/chatbot/datasets/pilot-paraphrase.draft.json`
- Báo cáo kiểm kê/extraction/chunking: `docs/chatbot-pilot-data-report.md`

Không gọi Gemini/embedding, không tạo hoặc sửa database, không chạy Smoke Test/Pilot/Official Benchmark và không thay đổi chatbot production.
