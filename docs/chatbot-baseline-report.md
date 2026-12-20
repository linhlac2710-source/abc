# Báo cáo Giai đoạn 2 - Benchmark infrastructure

## 1. Trạng thái

- Giai đoạn: 2A-2F
- Trạng thái: **BLOCKED** đối với live benchmark và official baseline
- Trạng thái dry-run: **PASS** cho runner/schema/evaluator fixtures
- Không chạy Pilot hoặc Official baseline
- Không gọi Gemini/embedding API
- Không thay đổi chatbot production

## 2. Công việc đã thực hiện

- Đọc lại `docs/chatbot-audit.md`.
- Khảo sát PostgreSQL state hiện tại ở chế độ read-only.
- Thiết kế Golden Dataset schema.
- Tạo dữ liệu mẫu dựa trực tiếp trên một tài liệu thực tế; không tạo câu trả lời giả.
- Xây dựng benchmark runner hỗ trợ dry-run, mode và giới hạn.
- Xây dựng evaluator deterministic cho correctness, key-point coverage, faithfulness,
  consistency, citation coverage và abstention.
- Thêm fixtures evaluator và security cases.
- Viết unit tests và protocol.

## 3. Inventory dữ liệu thực tế

| Mục | Kết quả |
|---|---|
| Số môn học | 3 |
| Số bài học | 2 |
| Số tài liệu lesson | 1 |
| Định dạng | DOCX 1 |
| Số chunk | 1 |
| Trạng thái embedding | ready |
| Trạng thái tài liệu | ready |
| Văn bản trích xuất | 538 ký tự |
| Ngôn ngữ | Tiếng Việt |
| Trang PDF | Không xác định; tài liệu là DOCX |
| Công thức/bảng/hình | Tài liệu có công thức, không có metadata trang |

Tài liệu thực tế:

- ID 1
- `tai-lieu-phuong-trinh-ham-so.docx`
- Lớp: `MATH1001`
- Bài học: ID 1
- Chunk 1
- Embedding model hiện tại đã sẵn sàng

Không dùng dữ liệu sinh viên nhạy cảm trong benchmark dataset.

Các PDF dưới `sample-ai-grading/` là dữ liệu bài tập/grading và không được xem là tài liệu
môn học duy nhất cho chatbot. Chúng không được dùng làm ground truth lesson chatbot mà
chỉ được inventory riêng.

## 4. Golden Dataset

Dataset hiện tại có:

- 10 câu khởi tạo.
- 9 câu answerable.
- 1 câu out-of-scope.
- 0 câu Development.
- 0 câu Test.
- 10 câu `PENDING_REVIEW`.

Do đó, chưa đạt cấu trúc 100 câu:

| Loại | Yêu cầu | Hiện có |
|---|---:|---:|
| Định nghĩa | 20 | chưa đủ |
| Giải thích | 20 | chưa đủ |
| So sánh | 15 | chưa đủ |
| Vận dụng | 15 | chưa đủ |
| Tổng hợp | 10 | chưa đủ |
| Công thức/bảng | 10 | chưa đủ |
| Không có đáp án | 10 | 1 sơ bộ |

Các câu PENDING_REVIEW chỉ dùng để xác thực kỹ thuật runner/evaluator. Chúng không phải
gold ground truth và không thể dùng trong Pilot hoặc Official baseline.

## 5. Benchmark Runner

File và thư mục:

- `benchmarks/chatbot/runner.ts`
- `benchmarks/chatbot/evaluator.ts`
- `benchmarks/chatbot/cli.ts`
- `benchmarks/chatbot/types.ts`
- `benchmarks/chatbot/configs/v0.json`
- `benchmarks/chatbot/evaluation-protocol.md`

Runner hỗ trợ:

- chọn mode, dataset, course, câu hỏi, repeats;
- concurrency, max calls/tokens/budget;
- dry-run;
- resume;
- retry design trong cấu trúc, chưa kích hoạt live;
- độc lập conversation cho mỗi repeat;
- lưu schema record đầy đủ cho run.

Runner mặc định không gọi AI và CLI từ chối `--execute`.

## 6. Evaluation Service

Evaluator hiện cung cấp:

- key-point correctness;
- claim-level heuristic faithfulness;
- consistency theo kết luận/key points;
- hallucination flag sơ bộ;
- citation coverage;
- abstention accuracy;
- fixtures cho supported, unsupported và out-of-scope.

LLM-as-Judge chưa được kích hoạt. Kết quả faithfulness deterministic là thô và cần
đối chiếu thủ công trước khi dùng làm baseline chính thức.

## 7. Protocol ba chế độ

### Retrieval-only

Không gọi generation. Chỉ gọi embedding query nếu chạy live.

### Oracle Context

Giữ Gemini V0 và prompt V0. Chỉ cung cấp evidence đã được reviewer xác nhận.
Không đưa đáp án chuẩn hoặc expectedKeyPoints vào prompt.

### End-to-End

Giữ nguyên pipeline production V0:

`Question -> retrieval -> context -> Gemini -> Answer`

Mỗi repeat dùng conversation mới.

## 8. Dry-run

Lệnh:

```powershell
npm run benchmark:dry-run
```

Kết quả:

- trạng thái `BLOCKED`;
- không gọi AI;
- 0 câu approved;
- 0 selected live question;
- 0 live call;
- phát hiện split chưa hoàn thành;
- phát hiện tất cả câu hiện tại đang PENDING_REVIEW.

## 9. Ước tính API cho Pilot

Không có thông tin giá và quota live nên không tính USD chính xác.

Pilot 10 câu, 3 repeat:

- 30 End-to-End lượt;
- 30 embedding query calls;
- 30 generation calls;
- 60 live provider calls tối đa;
- Oracle/Retrieval tính riêng;
- evaluation LLM: chưa kích hoạt.

Official 100 câu, 5 repeat:

- 500 End-to-End lượt;
- 500 embedding query calls;
- 500 generation calls;
- 1000 live provider calls tối đa;
- retrieval-only và oracle-context cộng thêm theo protocol khi được phê duyệt.

Số gọi thực tế có thể giảm khi cache/rate limit/resume; số gọi thực tế phải ghi lại.

## 10. Kết quả kiểm thử

- `npm run lint`: PASS
- `npm run build`: PASS
- `npm test`: PASS, 89 tests
- `npm run benchmark:dry-run`: PASS ở vai trò validation và trả trạng thái BLOCKED

Hai fixture test ban đầu đã fail do kỳ vọng sai; đã chỉnh test để phản ánh
PENDING_REVIEW và hallucination dựa trên claim không có căn cứ.

## 11. File đã tạo/chỉnh sửa

Tạo:

- `benchmarks/chatbot/datasets/golden-dataset.schema.json`
- `benchmarks/chatbot/datasets/golden-dataset.json`
- `benchmarks/chatbot/datasets/README.md`
- `benchmarks/chatbot/types.ts`
- `benchmarks/chatbot/evaluator.ts`
- `benchmarks/chatbot/runner.ts`
- `benchmarks/chatbot/cli.ts`
- `benchmarks/chatbot/fixtures/evaluator-fixtures.json`
- `benchmarks/chatbot/fixtures/security-cases.json`
- `benchmarks/chatbot/configs/v0.json`
- `benchmarks/chatbot/evaluation-protocol.md`
- `benchmarks/chatbot/README.md`
- `benchmarks/chatbot/results/README.md`
- `tests/chatbotBenchmark.test.ts`

Chỉnh:

- `package.json`: thêm `benchmark:dry-run` và test benchmark.

Không chỉnh production chatbot hoặc database.

## 12. Câu lệnh đã thực hiện

```powershell
npm run benchmark:dry-run
npm run lint
npm test
npm run build
```

## 13. Vấn đề còn tồn tại

- Chưa có 100 câu approved.
- Chưa có Development/Test split.
- Chưa có đủ tài liệu môn học thực tế.
- Chưa xác định số trang tài liệu DOCX.
- Chưa có token/cost live.
- Chưa chạy LLM-as-Judge.
- Chưa thực hiện live security test.

## 14. Rủi ro

- Dataset quá nhỏ không đại diện các loại câu hỏi hoặc môn học.
- Faithfulness heuristic chưa phải ground truth.
- Không có page metadata cho DOCX.
- Chi phí live chưa thể tính chính xác.
- Mẫu PENDING_REVIEW không được dùng để so sánh baseline.

## 15. Tiêu chí nghiệm thu

PASS:

- không thay đổi production chatbot;
- không gọi live AI;
- runner dry-run hoạt động;
- fixture/evaluator được kiểm thử;
- lint/build đã chạy.

BLOCKED:

- dataset chưa có 100 câu approved;
- chưa chạy Pilot;
- chưa có baseline measurement;
- chưa có số liệu cost thực tế.

## 16. Đề xuất tiếp theo

Dừng lại và chờ phê duyệt. Cần cung cấp thêm tài liệu lesson thực tế hoặc xác nhận
dữ liệu benchmark có thể dùng. Sau đó reviewer phải APPROVE câu hỏi/đáp án và khóa
Development/Test split trước khi chạy Pilot.
