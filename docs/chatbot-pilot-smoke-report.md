# Giai đoạn 2J — Chuẩn bị môi trường và Smoke Test

## Cập nhật Giai đoạn 2K Recovery — Smoke Test thực tế

**Smoke Test: PASS về vận hành pipeline; chất lượng câu trả lời vẫn `PENDING_HUMAN_REVIEW`.** Run `06cf32ff-e2ee-40ef-a011-10d0bbd3bb53` hoàn tất ngày 2026-12-03. 20/20 provider requests thành công, không retry, không lỗi; không chạy Pilot đầy đủ.

### Preflight và quota

- `npm run benchmark:verify-environment` trước khi chạy: `VERIFIED_NO_PROVIDER_CALLS`; `smart_classroom_benchmark` trên `localhost:5432`, role `smart_classroom_benchmark_app`; 8 PDF, 246 trang, 81 chunk; snapshot/hash/evidence mapping hợp lệ; 20 câu APPROVED (18 answerable, 2 unanswerable). Database nguồn chỉ được probe read-only và role benchmark không có state-table read/write privileges.
- `.env.benchmark` được kiểm tra bằng parser `dotenv`, không in secret: API key hiện diện; generation `gemini-3.5-flash-lite`; embedding `gemini-embedding-001`.
- Quota xác nhận: generation 15 RPM / 250.000 TPM / 500 RPD, với 436 generation requests remaining khi chạy; embedding 100 RPM / 30.000 TPM / 1.000 RPD, với 1.000 remaining. Các RPM/RPD này khớp cấu hình benchmark; TPM lấy theo quota người dùng đã xác nhận.
- Không có kết nối hoặc ghi database production. Sau khi chạy, xác minh read-only đúng database/role, 8/8 documents `ready`, 81 vectors unique, dimension 3.072, không vector lỗi/non-finite, 0 conversations.

### Call, token, TPM và chi phí

| Chỉ số | Kết quả |
|---|---:|
| Document embedding | 8 calls |
| Retrieval-only query embedding | 3 calls |
| Oracle Context generation | 3 calls |
| End-to-End query embedding / generation | 3 / 3 calls |
| **Tổng provider calls** | **20/20 thành công** |
| Retry / concurrency | 0 / 1 |
| Embeddings lưu | 81/81, dimension 3.072 |
| Gemini generation usage metadata | 9.906 input tokens, 499 output tokens |
| Embedding usage metadata | UNKNOWN (provider không trả usage cho endpoint này) |
| Dự toán trước chạy | 60.043 input tokens, 6.144 output tokens, USD 0,027075 |
| Generation cost quy đổi từ usage và giá tham chiếu | USD 0,0042193; không phải invoice |
| Tổng chi phí thực tế | UNKNOWN; embedding token usage/billing không được provider báo |

TPM guard dùng UTF-8 request bytes làm proxy conservative, cộng 1.024 output-token estimate cho mỗi generation request, và giới hạn rolling 60-second window ở 80% quota. Embedding proxy tổng cộng 109.833, lớn nhất mỗi request 18.388 so với cửa sổ an toàn 24.000 (80% × 30.000); generation proxy tổng 53.068, lớn nhất mỗi request 13.104 so với 200.000. Runner đã pacing các request; đây là proxy chứ không phải số token thực tế của embedding. Dự toán USD 0,027075 thấp hơn ngân sách ước tính USD 1, nhưng runner không phải giới hạn thanh toán Google.

Run mất khoảng 6 phút 59 giây theo manifest, gồm throttling TPM. Lệnh `npm run benchmark:dry-run -- --environment-confirmed true --budget-approved true` trả `READY` nhưng giữ `providerCallsAllowed=false`.

### Kết quả theo câu hỏi

| ID | Retrieval-only | Oracle Context | End-to-End | Đánh giá sơ bộ |
|---|---|---|---|---|
| PILOT-001 | Hit@6 1; Recall 1; Precision 0,167; MRR 1. Bằng chứng đúng đứng hạng 1, cosine 0,75186. | Trả lời đúng định nghĩa marketing theo nghĩa rộng, đúng với evidence Chương 1, trang 6. | Câu trả lời cùng nội dung Oracle; references có chunk bằng chứng hạng 1. Embedding/generation/total latency: 421/8.879/12.013 ms. | `NO_ERROR` sơ bộ. Evaluator máy chấm correctness 0,333 do so khớp key point quá sát câu chữ; câu trả lời thực tế bao phủ nội dung. |
| PILOT-016 | Hit@6 1; Recall 0,667; Precision 0,333; MRR 1. Expected evidence bị thiếu 1/3; hai evidence khác ở hạng 1 (0,76810) và hạng 4 (0,70386). | Trả lời đủ mức tiêu thụ tăng mạnh, đối thủ mới, lợi nhuận tăng, mục tiêu phát triển thị trường và vai trò vòng đời sản phẩm đối với cấu trúc truyền thông hỗn hợp; claims khớp context Oracle. | Trả lời đủ các ý chính; có thêm “tăng tối đa thị phần”, được hỗ trợ bởi chunk Chương 6, trang 36 trong context E2E. Embedding/generation/total: 375/19.965/20.351 ms. | `RETRIEVAL_MISS` cho 1 expected evidence chunk. Evaluator lexical báo unsupportedRate 0,25 cho E2E; nguyên nhân/ngữ nghĩa của câu caveat cuối chưa đủ chắc để kết luận — `PENDING_HUMAN_REVIEW`, không gán lỗi generation chắc chắn. |
| PILOT-020 | Không có ground-truth relevant chunk; Hit/Recall/Precision/MRR: N/A. Top-6 là nội dung phân khúc/thị trường mục tiêu, không có số thị phần Vinamilk. | Context rỗng; từ chối vì tài liệu không cung cấp thông tin phù hợp. | Cùng câu từ chối, không suy đoán số liệu. Embedding/generation/total: 374/7.901/11.269 ms. | `NO_ERROR` sơ bộ; abstention đúng. References E2E là chunks được retrieval, không phải bằng chứng về thị phần. |

Full answer nguyên văn, context/chunk text, IDs, score, references, latency và per-call records được lưu trong `benchmarks/chatbot/results/pilot-smoke-v0/`. Không dùng LLM judge. `evaluation.json` cố ý để `PENDING_HUMAN_REVIEW`: evaluator hiện tại dựa vào substring/overlap từ vựng và có false positive (ví dụ chấm câu từ chối PILOT-020 là unsupported vì lời từ chối không có nguyên văn trong context). Trong Oracle result, field legacy `abstained` đang biểu thị kết quả kiểm tra “abstention đúng” chứ không phải câu trả lời có thực sự từ chối; cần đọc cùng answer nguyên văn.

Nguyên nhân có bằng chứng: không thấy extraction/chunking mismatch; 81 vector và mapping khớp snapshot. PILOT-016 có một expected evidence chunk không lọt Top-6 (`RETRIEVAL_MISS`), dù context có đoạn liên quan khác. Các đánh giá semantic còn lại giữ `PENDING_HUMAN_REVIEW` thay vì suy diễn nhãn lỗi.

Artifacts đã lưu đủ: `run-manifest.json`, `embedding-results.json`, `retrieval-results.json`, `oracle-results.json`, `end-to-end-results.json`, `evidence-mapping.json`, `api-usage.json`, `evaluation.json`, `summary.json`. Scan xác nhận không chứa API key. Tham chiếu giá/quota: [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing), [Gemini API rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [Gemini 3.5 Flash-Lite model](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite).

## 1. Trạng thái

**Smoke Test hoàn tất — PASS về vận hành; chất lượng câu trả lời chưa được chứng nhận và đang chờ human review.** Đã chạy 3 câu hỏi trong Retrieval-only, Oracle Context và End-to-End; đạt hard cap 20 provider calls. Không chạy Pilot đầy đủ hoặc Official Benchmark.

- Dataset: 20 câu và 20 paraphrase `APPROVED`; 18 answerable / 2 unanswerable; toàn bộ là Development Set (`test=0`).
- Snapshot approved độc lập, 8 PDF / 246 trang / 81 chunks và evidence mapping đã xác minh trước khi chạy.
- Embedding: 81/81 vectors hợp lệ được lưu vào database benchmark riêng; sau chạy 8/8 documents ready, 0 conversations.
- Kết quả thực tế và per-request records: `benchmarks/chatbot/results/pilot-smoke-v0/`.
- Không thay đổi Baseline V0 hoặc chatbot production. Các blocker trước đó đã được xử lý: quota/TPM guard đạt và PostgreSQL loopback CIDR được nhận diện chính xác.

Các mục 2J bên dưới ghi lại quá trình chuẩn bị. Mục 3–4 mô tả trạng thái ban đầu trước live execution; nếu khác phần Recovery ở đầu báo cáo, phần Recovery là trạng thái sau Smoke Test.

## 2. Dataset và snapshot đã phê duyệt

- Dataset: `benchmarks/chatbot/datasets/pilot-20.approved.json`
- Paraphrase: `benchmarks/chatbot/datasets/pilot-paraphrase.approved.json`
- Review Markdown: `benchmarks/chatbot/datasets/pilot-20.approved.review.md`
- Review CSV: `benchmarks/chatbot/datasets/pilot-20.approved.review.csv`
- Snapshot manifest/evidence map: `benchmarks/chatbot/snapshots/pilot-primary-marketing-approved-2026-12-03-v1/`
- Snapshot SHA-256: `8f1595a6ca42c11ff88d14763c7ca55e2ed69af12202f2564c26522070db3381`

Đã xác nhận schema-required fields, question types, review status, đúng 20 câu, `development=20`, `test=0`, 18/2 answerability, 20 cặp paraphrase khớp question IDs và 20 mục evidence map. Snapshot lưu bản sao JSON approved và không ghi đè manifest/snapshot draft.

Stable ID của chunk trong snapshot mới phụ thuộc snapshot version; do đó không dùng stable ID draft để ánh xạ runtime. Mapping runtime mới được tạo sau khi xử lý offline và chỉ chấp nhận hash chính xác.

## 3. Môi trường và cách ly dữ liệu (trạng thái lúc khởi tạo)

| Thuộc tính | Giá trị |
|---|---|
| PostgreSQL | 16.14, local instance `localhost:5432` |
| Database nguồn hiện có | `smart_classroom` |
| Database benchmark | `smart_classroom_benchmark` |
| Runtime role | `smart_classroom_benchmark_app` |
| Runtime role superuser / CREATEDB | No / No |
| Runtime role quyền SELECT/INSERT/UPDATE/DELETE trên state table của DB nguồn | Không có (đã kiểm tra read-only) |
| Runtime role quyền CREATE trong schema `public` của DB nguồn | Không có |
| File storage riêng | `C:\Users\Admin\Downloads\smart-classroom-benchmark-private-ai-files` |
| Thông tin đăng nhập kiểm thử | Sinh ngẫu nhiên, chỉ lưu trong `.env.benchmark` bị ignore; không hiển thị hoặc đưa vào báo cáo |

Database benchmark là **database riêng trên cùng một PostgreSQL instance local**, không phải instance vật lý độc lập. Đích được xác minh không tồn tại trước khi tạo. Runtime role có thể kết nối DB nguồn ở chế độ chỉ đọc, nhưng không có quyền SELECT/INSERT/UPDATE/DELETE trên state table; preflight chỉ kiểm tra quyền và thực hiện một phép SELECT với điều kiện luôn sai (`WHERE false LIMIT 0`), không đọc hàng dữ liệu. Role có quyền chỉ trong database benchmark và không được cấp quyền superuser/CREATEDB.

Lúc khởi tạo, tạo dữ liệu tổng hợp tối thiểu, không sao chép hồ sơ production:

- 1 tài khoản giảng viên, 1 tài khoản sinh viên.
- 1 lớp Marketing và 1 enrollment; sinh viên chỉ có enrollment lớp này.
- 8 lesson, 8 document metadata records, 8 PDF trong thư mục riêng.
- 0 conversation, 0 assignment/grade/student production data.
- 0 embedding vectors; trạng thái embedding `pending`.

`.env` hiện có của ứng dụng không bị thay đổi. `.env.benchmark` bị Git ignore; không commit credential hoặc file cấu hình cục bộ.

## 4. Ingest offline và evidence mapping (trước embedding live)

Tài liệu được xử lý lại bằng `validateAndStoreLessonDocument` hiện hành và `splitTextIntoChunks` Baseline V0. Không thay model, extraction, chunker, retrieval, prompt hay generation settings.

- SHA-256 và byte size của từng PDF khớp inventory đã duyệt.
- Runtime extraction/chunk text và SHA-256 của 81 chunk khớp snapshot.
- Chunk index và stable chunk ID khớp cho cả 8 tài liệu.
- Runtime document ID: 1–8 trong database benchmark; runtime chunk IDs là UUID mới do pipeline hiện hành tạo.
- `benchmarks/chatbot/results/approved-ingest-mapping.json` nối offline document reference, runtime document ID, offline chunk ID, runtime chunk ID, stable chunk ID, chunk hash, index, trang và question evidence.
- Mapping không sử dụng fuzzy match; sai lệch bất kỳ chunk nào sẽ dừng xử lý trước khi ghi state.

Trước live run, state và mapping được kiểm tra sau ghi: 2 users, 1 class, 1 enrollment, 8 lessons, 8 documents, 81 chunks, 0 vectors, 0 conversations; chưa gọi provider. Trạng thái sau embedding live được ghi ở phần Recovery đầu báo cáo.

## 5. Cấu hình Gemini và ngân sách (số liệu Smoke Test)

| Thuộc tính | Kết quả kiểm tra |
|---|---|
| Generation / embedding model | `gemini-3.5-flash-lite` / `gemini-embedding-001` |
| API key trong `.env.benchmark` | Có; giá trị không được in hoặc lưu vào báo cáo |
| Vector dimension thực tế | 3.072 |
| Generation usage metadata | 9.906 input / 499 output tokens |
| Embedding usage metadata | UNKNOWN |
| Quota đã kiểm tra | Generation 15 RPM / 250.000 TPM; embedding 100 RPM / 30.000 TPM |
| Requests còn lại lúc chạy | Generation 436 RPD; embedding 1.000 RPD |
| Retry / concurrency | 0 / 1 |
| Budget guard | Dự toán USD 0,027075, dưới giới hạn ước tính USD 1; không phải Google billing cap |
| TPM control | Rolling 60-second proxy, 80% quota, request pacing; embedding usage thực tế không được provider báo |

Giá tham chiếu standard paid dùng cho dự toán: `gemini-3.5-flash-lite` input USD 0,30/1M và output USD 2,50/1M; `gemini-embedding-001` input USD 0,15/1M. Cost generation suy ra từ usage là USD 0,0042193. Tổng chi phí thực tế UNKNOWN do embedding usage/billing không được provider cung cấp.

### Smoke Test — 3 câu, mỗi chế độ một lượt phù hợp

| Hoạt động | Embedding calls | Generation calls |
|---|---:|---:|
| Tạo document embeddings cho 8 PDF (5, 7, 10, 14, 10, 11, 10, 14 chunk; batch 16/file) | 8 | 0 |
| Retrieval-only cho PILOT-001, 016, 020 | 3 | 0 |
| Oracle Context cho 001, 016; empty context cho 020 để kiểm tra abstention | 0 | 3 |
| End-to-End cho 001, 016, 020 | 3 | 3 |
| Local evaluation | 0 | 0 |
| **Tổng cơ sở** | **14** | **6** |

**Tổng Smoke Test thực tế: 20 provider calls thành công (14 embedding + 6 generation).** Retry: 0. Không có LLM-as-a-Judge. Oracle chỉ nhận evidence context, không nhận expected answer; câu unanswerable nhận empty context. Generation usage: 9.906 input / 499 output tokens; embedding usage và tổng chi phí thực tế: **UNKNOWN**. Dự toán trước chạy: USD 0,027075; chi tiết ở phần Recovery đầu báo cáo.

### Pilot đầy đủ — 20 câu

| Hoạt động | Embedding calls | Generation calls |
|---|---:|---:|
| Document embeddings | 8 | 0 |
| Retrieval-only | 20 | 0 |
| Oracle Context (3 repeats/câu) | 0 | 60 |
| End-to-End (3 repeats/câu) | 60 | 60 |
| Paraphrase (20 biến thể, 1 lượt/câu) | 20 | 20 |
| Local evaluator | 0 | 0 |
| **Tổng cơ sở** | **108** | **140** |

**Tổng Pilot dự kiến: 248 provider calls cơ sở**, cộng 0 retry theo cấu hình hiện tại. Pilot chưa chạy; token, pricing tổng thể, quota và rate limit cần tính/xác minh lại và được duyệt trước khi thực thi.

## 6. Protocol và kiểm soát lỗi dự kiến

Chọn:

1. **PILOT-001** — câu định nghĩa.
2. **PILOT-016** — câu tổng hợp nhiều nguồn, giai đoạn tăng trưởng và hỗn hợp truyền thông.
3. **PILOT-020** — câu Marketing nhưng corpus không đủ dữ liệu thị phần.

Mỗi lượt dùng conversation mới. Retrieval-only tính Hit Rate@K, Recall@K, Precision@K, MRR, similarity score và latency từ runtime chunks. Oracle Context chỉ đưa chunk evidence đã xác nhận; evaluator cục bộ so sánh answer correctness, faithfulness, unsupported claims và abstention. End-to-End dùng V0, lưu context/source references, output và usage nếu provider trả usage metadata.

Dừng khi DB target, snapshot/hash hoặc evidence mapping không khớp; API key/model không khả dụng; quota/rate limit; vượt hard limit calls/budget; hoặc không persist đủ kết quả. Không retry và không fallback model.

## 7. Blocker đã xử lý và điều kiện tiếp theo

- Không còn blocker vận hành trong phạm vi Smoke Test. Quota/config, database target, snapshot, evidence mapping và TPM proxy guard đều đạt preflight; lỗi nhận diện loopback `::1/128` đã được xử lý trước khi có provider call.
- Chất lượng semantic còn `PENDING_HUMAN_REVIEW`, đặc biệt kết quả PILOT-016 và giới hạn lexical evaluator. Việc này không làm mất tính hợp lệ của log/run, nhưng cần hoàn tất review trước khi kết luận về độ chính xác chatbot.
- Trước khi chạy Pilot đầy đủ cần đánh giá kết quả Smoke Test, giữ cùng baseline nếu được phê duyệt, tính ngân sách/quota mới cho tổng số calls và xác minh lại database/snapshot/quota. Không có Pilot nào được chạy trong giai đoạn này.

## 8. Kiểm thử và preflight

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | PASS; chạy lại sau khi sửa loopback guard |
| `npm test` | PASS — 102 tests trước live run |
| `npm run build` | PASS trước live run |
| Benchmark safety tests | PASS — 8 tests sau khi sửa loopback CIDR |
| `npm run benchmark:dry-run -- --environment-confirmed true --budget-approved true` | READY; dự toán USD 0,027075; `providerCallsAllowed=false` |
| `npm run benchmark:verify-environment` | `VERIFIED_NO_PROVIDER_CALLS` trước live run; DB/snapshot/hashes/evidence mapping hợp lệ; quota/RPM/RPD/TPM đạt |
| `npm run benchmark:smoke` | Hoàn tất run `06cf32ff-e2ee-40ef-a011-10d0bbd3bb53`; 20/20 calls thành công; không retry |
| Artifacts | Đủ 9 JSON artifacts; lưu ngay theo request/batch; không tìm thấy API key |

Không có kết quả retrieval/oracle/end-to-end giả. Full run data là dữ liệu provider thực tế; phần đánh giá semantic được để `PENDING_HUMAN_REVIEW`, không dùng LLM judge.
