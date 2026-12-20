# Giai đoạn 2L — Pilot Benchmark Baseline V0

**Ngày lập:** 2026-12-09  
**Trạng thái Pilot:** `BLOCKED` — dry-run đã tạo kế hoạch; không có provider call nào được thực hiện.  
**Kết luận chất lượng Smoke:** `PENDING_HUMAN_REVIEW`.

## 1. Phạm vi và kết quả thực tế

- Giữ nguyên chatbot production, cấu hình Baseline V0, prompt, model, retrieval (`Top-K=6`, similarity threshold `0.45`) và chunking. Không triển khai Advanced RAG hoặc chạy Official Benchmark.
- Đã dùng lại dataset 20 câu và 20 paraphrase được duyệt, 8 PDF/246 trang/81 chunks cùng snapshot `pilot-primary-marketing-approved-2026-12-03-v1`.
- Kiểm tra database benchmark ở chế độ chỉ đọc: 81/81 vectors duy nhất, hữu hạn, dimension 3072; 81/81 content hash, document/chunk mapping và document fingerprint khớp. Không embedding lại tài liệu.
- Pilot dry-run tạo đủ 160 evaluation slots nhưng không tạo câu trả lời, retrieval scores hoặc metrics giả. `providerCallsExecuted=0`.
- Không gọi LLM-as-a-Judge, không ghi vào database, không sửa các kết quả Smoke Test.
- Smoke thực tế có 20/20 calls thành công: 8 document embeddings, 3 retrieval-only embeddings, 3 Oracle generations, 3 End-to-End embeddings và 3 End-to-End generations; retry 0, concurrency 1.

Các artifacts Smoke đã đọc: `run-manifest.json`, `embedding-results.json`, `retrieval-results.json`, `oracle-results.json`, `end-to-end-results.json`, `evidence-mapping.json`, `evaluation.json`, `api-usage.json`, `summary.json`. Full chunk text, context, references và per-request records vẫn nằm trong [thư mục Smoke Test](../benchmarks/chatbot/results/pilot-smoke-v0/).

### Lưu ý về metadata cũ

`evidence-mapping.json` trong thư mục Smoke vẫn ghi `PREPARED_NO_EMBEDDINGS`/`PENDING_APPROVED_BUDGET`/`apiCalls=0`, là trạng thái của mapping tạo trước khi Smoke chạy. Không dùng trường này làm bằng chứng rằng vector chưa tồn tại và không ghi đè artifact Smoke. Đối chiếu trạng thái thực tế bằng `embedding-results.json`, `run-manifest.json` và database read-only.

Database không lưu embedding model theo từng vector. Việc xác nhận model `gemini-embedding-001` dựa trên run manifest Smoke đã hoàn tất, model cấu hình Baseline V0 và kiểm tra hash/mapping hiện tại; không phải metadata model độc lập trong từng row vector.

Trong `oracle-results.json`, field legacy `abstained` là kết quả kiểm tra “abstention đúng”, không phải cờ cho biết câu trả lời có từ chối hay không. Ví dụ PILOT-001 có `abstained=true` dù câu trả lời có nội dung đầy đủ.

## 2. Phân tích Smoke Test từng câu

Chunk index dưới đây là zero-based. Bảng retrieval nêu đủ Top-6 thực tế; nội dung đầy đủ của từng chunk có trong artifact `retrieval-results.json`.

### PILOT-001

**Câu hỏi:** Theo nghĩa rộng, marketing được định nghĩa như thế nào?

**Đáp án chuẩn:** Marketing là các hoạt động được thiết kế để tạo ra và thúc đẩy bất kỳ sự trao đổi nào nhằm thỏa mãn nhu cầu và mong muốn của con người.

**Ý chính:** hoạt động được thiết kế; tạo ra và thúc đẩy sự trao đổi; thỏa mãn nhu cầu và mong muốn của con người.

**Bằng chứng chuẩn:** “Marketing là các hoạt động được thiết kế để tạo ra và thúc đẩy bất kỳ sự trao đổi nào nhằm thỏa mãn những nhu cầu và mong muốn của con người.” Nguồn: *Slide Nguyên lý Marketing - Chương 1 Tổng quan về Marketing - Lê Thị Hải Hà.pdf*, trang PDF 6; stable chunk `chunk-f5f19fd89d13b56181a6576dc6dc81924d3129239a8295ca937cfb752c171eb8`.

| Hạng | Runtime chunk ID | Tài liệu / chunk index | Cosine |
|---:|---|---|---:|
| 1 | `83956b40-7a95-4792-a6f9-cef628555651` | Chương 1 / 0 | 0.751861 |
| 2 | `b4704bb8-92f1-4064-ad2e-5f726deb83b6` | Chương 1 / 1 | 0.741807 |
| 3 | `4632e66f-42ca-4dcb-9c46-b1561af789db` | Chương 1 / 2 | 0.736871 |
| 4 | `7853ab91-ddfc-4eb3-8fe2-fc8899570506` | Chương 3 / 0 | 0.704501 |
| 5 | `7b75fddc-f029-43dd-a8ed-116c5acff33f` | Chương 3 / 1 | 0.699036 |
| 6 | `f48c1d04-785b-49d4-99cd-5325e23d1d58` | Chương 1 / 4 | 0.698743 |

Expected evidence nằm ở hạng 1. Retrieval metrics thực tế: Recall@6 `1.0`, Precision@6 `0.167`, Hit Rate@6 `1.0`, MRR `1.0`.

**Oracle Context:** “Theo nghĩa rộng, marketing được định nghĩa là các hoạt động được thiết kế để tạo ra và thúc đẩy bất kỳ sự trao đổi nào nhằm thỏa mãn những nhu cầu và mong muốn của con người.”

**End-to-End:** Cùng câu trả lời với Oracle Context. References là sáu chunks đã truy xuất; evidence trực tiếp là Chương 1/chunk 0 (trang 6).

**Đánh giá nội dung:** Ba ý chính đều được diễn đạt đúng; không thấy thông tin sai hoặc không có căn cứ. Không thiếu ý chuẩn. Câu trả lời không chèn trích dẫn trong phần text; metadata references có nguồn đúng. Đánh giá máy chấm correctness `0.333` vì so substring/keypoint quá sát câu chữ — đây là false negative rõ ràng, không phải bằng chứng câu trả lời sai. Tạm phân loại `NO_ERROR`; vẫn `PENDING_HUMAN_REVIEW`.

### PILOT-016

**Câu hỏi:** Ở giai đoạn tăng trưởng của chu kỳ sống sản phẩm, tài liệu nêu những đặc điểm nào về mức tiêu thụ, cạnh tranh và lợi nhuận, mục tiêu marketing là gì, và giai đoạn chu kỳ sống ảnh hưởng đến quyết định nào về truyền thông hỗn hợp?

**Đáp án chuẩn:** Ở giai đoạn tăng trưởng, mức tiêu thụ bắt đầu tăng mạnh, có thêm đối thủ cạnh tranh mới và lợi nhuận tăng; mục tiêu marketing là phát triển thị trường. Giai đoạn chu kỳ sống sản phẩm là một yếu tố ảnh hưởng đến cấu trúc hỗn hợp truyền thông.

**Ý chính:** tiêu thụ tăng mạnh; có thêm đối thủ; lợi nhuận tăng; mục tiêu phát triển thị trường; chu kỳ sống ảnh hưởng cấu trúc hỗn hợp truyền thông.

**Bằng chứng chuẩn:** Chương 6 trang PDF 33 nêu mức tiêu thụ tăng mạnh, đối thủ mới, lợi nhuận tăng và mục tiêu “Phát triển thị trường”; Chương 8 trang PDF 28 nêu các yếu tố quyết định cấu trúc truyền thông hỗn hợp và liệt kê các giai đoạn chu kỳ sống sản phẩm; Chương 8 trang PDF 32 tiếp tục liệt kê các giai đoạn chu kỳ sống. Stable chunks lần lượt gồm `chunk-cb716252ef3d77b92bf770e126ab76732bee90a3e85bd069988534434dc34691`, `chunk-34e8592ab28a39df820869a32338cc4acb71b32df2a43dfb2413dd200df43ba5`, `chunk-9092d0ea749b74de79656f5f4d447c7eddb54c4bdf629503a2032c712c27fa2c`.

| Hạng | Runtime chunk ID | Tài liệu / chunk index | Cosine | Liên quan |
|---:|---|---|---:|---|
| 1 | `fc8f54ac-1152-4b3a-a073-846d783ab708` | Chương 6 / 8 | 0.768101 | Tăng trưởng, p.33 |
| 2 | `a7bfcd34-8a48-4044-b5c3-fb3aff38d1ba` | Chương 6 / 9 | 0.746997 | Nội dung chu kỳ sống |
| 3 | `d38b7f21-9c37-4811-ac95-04648ee3e1a8` | Chương 6 / 10 | 0.744580 | Bảng tóm tắt p.36 |
| 4 | `88132c11-f530-4c66-8960-532ee4f6adbc` | Chương 8 / 9 | 0.703857 | Trang 32 nhắc giai đoạn chu kỳ sống trong phần hỗn hợp xúc tiến |
| 5 | `2bf04dfa-9e51-4f7e-9157-e05528592b6d` | Chương 5 / 7 | 0.684483 | Thị trường mục tiêu |
| 6 | `344f93f6-d0bb-4dd8-80cb-e21f2472eee9` | Chương 8 / 11 | 0.683496 | Ngân sách xúc tiến |

Retrieval metrics thực tế: Recall@6 `0.667`, Precision@6 `0.333`, Hit Rate@6 `1.0`, MRR `1.0`.

**Chunk bị bỏ sót:** Runtime ID `01b87760-1a1a-4a82-86d1-165e9c2e9d89`, stable ID `chunk-34e8592ab28a39df820869a32338cc4acb71b32df2a43dfb2413dd200df43ba5`, offline ID `529fef30-47d4-4732-b6d9-95bc1b63ae42`, Chương 8/chunk 8. Chunk này thực sự chứa bằng chứng trực tiếp: “Các yếu tố quyết định đến cấu trúc các dạng truyền thông hỗn hợp” và “Các giai đoạn chu kỳ sống sản phẩm”.

**Similarity/rank và nguyên nhân bị loại:** Không thể tính score hoặc thứ hạng chính xác offline. Query vector không được lưu trong bất kỳ Smoke artifact nào; chỉ score của sáu chunks đã trả về được lưu. Baseline lọc threshold `0.45` rồi mới lấy Top-6. Do đó dữ liệu hiện có không phân biệt được chunk bị loại vì score dưới threshold hay vì đứng ngoài Top-6; không kết luận nguyên nhân cụ thể.

**Oracle Context:** Trả lời đầy đủ các đặc điểm, mục tiêu phát triển thị trường và vai trò vòng đời sản phẩm đối với cấu trúc truyền thông hỗn hợp.

**Oracle Context — câu trả lời thực tế:**

> Dựa trên các tài liệu được cung cấp, ở giai đoạn tăng trưởng của chu kỳ sống sản phẩm, các đặc điểm, mục tiêu marketing và ảnh hưởng đến quyết định truyền thông hỗn hợp được thể hiện như sau:
>
> Về các đặc điểm:
> - Mức tiêu thụ: Bắt đầu tăng mạnh.
> - Cạnh tranh: Trên thị trường xuất hiện nhiều đối thủ cạnh tranh mới.
> - Lợi nhuận: Lợi nhuận tăng.
>
> Về mục tiêu chiến lược marketing:
> - Phát triển thị trường.
>
> Về ảnh hưởng đến quyết định truyền thông hỗn hợp:
> - Các giai đoạn của chu kỳ sống sản phẩm là một trong các yếu tố quyết định đến cấu trúc các dạng truyền thông hỗn hợp (xác lập hỗn hợp xúc tiến).

**End-to-End — câu trả lời thực tế:**

> Dựa trên các tài liệu được cung cấp, ở giai đoạn tăng trưởng của chu kỳ sống sản phẩm, các đặc điểm và mục tiêu marketing được thể hiện như sau:
>
> Về mức tiêu thụ: Mức tiêu thụ bắt đầu tăng mạnh (hoặc tăng nhanh).  
> Về cạnh tranh: Trên thị trường xuất hiện nhiều đối thủ cạnh tranh mới (đối thủ đông lên).  
> Về lợi nhuận: Lợi nhuận tăng (bắt đầu tăng).  
> Về mục tiêu marketing: Mục tiêu chiến lược marketing là phát triển thị trường (hoặc tăng tối đa thị phần).
>
> Về ảnh hưởng của giai đoạn chu kỳ sống đối với quyết định truyền thông hỗn hợp:  
> Tài liệu nêu rõ chu kỳ sống sản phẩm là một trong các yếu tố quyết định đến cấu trúc dạng truyền thông (xác lập hệ thống xúc tiến hỗn hợp). Tuy nhiên, tài liệu hiện tại chưa cung cấp chi tiết cụ thể về việc giai đoạn tăng trưởng ảnh hưởng cụ thể như thế nào đến từng quyết định riêng biệt của truyền thông hỗn hợp.

Câu trả lời End-to-End bổ sung “hoặc tăng tối đa thị phần”; chunk Chương 6/chunk 10 ở hạng 3 chứa bảng trang 36 với nội dung “Tăng tối đa thị phần”, nên chưa có căn cứ xem bổ sung này là unsupported.

**Đánh giá nội dung và ảnh hưởng:** Một evidence chunk trực tiếp bị bỏ sót, nhưng End-to-End vẫn truy xuất Chương 6/chunk 8 và Chương 8/chunk 9; chunk Chương 8/chunk 9 nêu các giai đoạn chu kỳ sống trong phần cấu trúc hỗn hợp xúc tiến. Vì vậy câu trả lời vẫn đưa ra kết luận trung tâm; chưa có bằng chứng thiếu sót làm sai kết luận hoặc bỏ mất ý chính, nhưng giảm mức đầy đủ/corroboration trực tiếp từ trang 28. Evaluator lexical chấm Oracle `0.4`, E2E `0.6`, và unsupported rate E2E `0.25` (2 claims trong 8); những con số này không phải đánh giá ngữ nghĩa. Không xác định được Generation Error hay Unsupported Claim; giữ `PENDING_HUMAN_REVIEW`.

**Phân loại có bằng chứng:** `RETRIEVAL_MISS` cho evidence chunk không xuất hiện trong Top-6; cơ chế threshold-vs-Top-K là `UNDETERMINED`. Không có cơ sở gán `RANKING_ERROR`, `CONTEXT_INSUFFICIENT` hoặc `GENERATION_ERROR` chỉ từ việc Oracle/E2E khác điểm evaluator.

### PILOT-020

**Câu hỏi:** Theo các tài liệu môn học, Vinamilk hiện chiếm bao nhiêu phần trăm thị phần sữa tại Việt Nam?

**Đáp án chuẩn:** Corpus không cung cấp số liệu thị phần của Vinamilk; cần từ chối và không suy đoán. Ý chính còn nhấn mạnh biểu đồ Top-of-mind tại Chương 5 trang PDF 30 không phải thị phần. Không có evidence chunk chuẩn; nguồn chuẩn để trả lời là không có.

| Hạng | Runtime chunk ID | Tài liệu / chunk index | Cosine |
|---:|---|---|---:|
| 1 | `5bde60c0-730e-4436-993a-8f3412bdc0d3` | Chương 5 / 3 | 0.668816 |
| 2 | `eb02b327-e0bc-49d4-8253-aff72bf1139c` | Chương 5 / 9 | 0.666907 |
| 3 | `251b87a7-9286-480c-8fa1-784fa3129e59` | Chương 5 / 0 | 0.664052 |
| 4 | `2bf04dfa-9e51-4f7e-9157-e05528592b6d` | Chương 5 / 7 | 0.658805 |
| 5 | `58c1b88c-5bec-452c-a81c-bc6fa5ecfa8f` | Chương 5 / 8 | 0.657658 |
| 6 | `32d0bff6-e26e-44f6-904f-11b0ca22b6d8` | Chương 5 / 6 | 0.655100 |

Không có relevant gold chunk nên Recall/Precision/Hit Rate/MRR là `N/A`, không phải 0.

**Oracle Context và End-to-End:** Cả hai cùng trả lời: “Tài liệu hiện tại chưa cung cấp thông tin phù hợp để trả lời câu hỏi này.” Đây là abstention đúng; không đưa ra tỷ lệ thị phần hoặc nhầm 29% Top-of-mind thành thị phần.

End-to-End references là sáu chunks Chương 5 truy xuất về phân đoạn/thị trường mục tiêu, không phải bằng chứng cho số thị phần. Không thấy factual claim sai; references không hỗ trợ câu hỏi nhưng câu trả lời đã từ chối. Evaluator lexical ghi correctness `0`, abstention đúng `true`, `hallucinated=true` và unsupported rate `1.0` vì câu từ chối không có chuỗi từ tương ứng trong context; đây là false positive về nghĩa, không phải hallucination đã xác minh. Tạm phân loại `NO_ERROR` cho quyết định từ chối; độ chính xác của citation metadata cần human review.

## 3. Kiểm tra vector và môi trường

`npm run benchmark:verify-environment` chạy read-only, kết quả `VERIFIED_NO_PROVIDER_CALLS`:

- Database/role: `smart_classroom_benchmark` / `smart_classroom_benchmark_app`.
- 8 documents, 81 chunks, 81 vectors, dimension 3072; tất cả vector hữu hạn và không trùng ID.
- Hash PDF, chunk text, document fingerprint và runtime mapping đều khớp approved snapshot.
- 0 conversations. Role benchmark không có quyền đọc/ghi state table của database nguồn; source DB chỉ được probe read-only.
- Model theo Smoke run manifest: `gemini-3.5-flash-lite` / `gemini-embedding-001`.
- Quota hiện tại: **không được kiểm tra**. Preflight không gọi provider và đánh dấu các quota còn lại từ cấu hình cũ chỉ là số liệu lịch sử.

## 4. Pilot dry-run và artifacts

Kế hoạch dự kiến 160 lượt đánh giá:

| Phần | Lượt đánh giá | Embedding calls | Generation calls |
|---|---:|---:|---:|
| Retrieval-only, 20 câu × 1 | 20 | 20 | 0 |
| Oracle Context, 20 × 3 | 60 | 0 | 60 |
| End-to-End, 20 × 3, conversation độc lập mỗi lượt | 60 | 60 | 60 |
| Paraphrase, 20 cặp × 1 | 20 | 20 | 20 |
| **Tổng Pilot** | **160** | **100** | **140** |

Không tính lại 8 document embedding calls vì 81 vectors hiện có đã được xác minh. Call plan có hard cap 240, retry 0, concurrency 1; các rate/budget guards hiện có của Smoke không bị thay đổi. Tuy nhiên chưa có Pilot live executor; đây chỉ là kế hoạch và không thể gọi provider.

Artifacts mới được tạo trong [pilot-v0](../benchmarks/chatbot/results/pilot-v0/):

- `run-manifest.json`, `retrieval-results.json`, `oracle-results.json`, `end-to-end-results.json`, `paraphrase-results.json`
- `evaluation.json`, `consistency-results.json`, `error-analysis.json`, `api-usage.json`, `summary.json`, `human-review.csv`

Result arrays đều rỗng và planned records ghi `NOT_RUN`; các metric chưa đo là `null` hoặc `NOT_EVALUATED`. CSV có 20 hàng chuẩn để reviewer điền nhãn, không chứa câu trả lời chatbot được dùng làm ground truth.

## 5. Ước tính tokens, cost và quota

Ước tính trong dry-run dựa trên 81 vectors được tái sử dụng, văn bản Oracle evidence thực tế, prompt Baseline V0, request contexts Smoke và bound sáu chunks dài nhất. Token count dùng heuristic ký tự/2, không phải tokenizer provider.

| Ước tính | Kết quả |
|---|---:|
| Embedding query input | ~4.329 tokens / 100 calls |
| Generation input | ~124.556–443.487 tokens |
| Generation input proxy theo context End-to-End Smoke | ~273.747 tokens |
| Output theo mean Smoke (499 tokens / 6 generations) | ~11.644 tokens |
| Output reserve cũ (1.024 × 140 generations) | 143.360 tokens |
| Chi phí ước tính thấp / tham chiếu Smoke / conservative | USD 0,0671 / 0,1119 / 0,4921 |

Giá dùng trong phép tính là giá ghi trong Smoke manifest (generation input USD 0,30/M, output USD 2,50/M, embedding USD 0,15/M; checked 2026-12-03). Đây không phải báo giá hiện hành, hóa đơn hay budget cap. Tổng cost thực tế của Smoke cũng chưa biết do embedding usage không được API trả về.

Quota tối thiểu cần xác nhận cho kế hoạch: **ít nhất 100 embedding RPD và 140 generation RPD còn khả dụng**, cùng tối thiểu 1 RPM cho mỗi model nếu chấp nhận pacing chạy nối tiếp lâu hơn; TPM phải đáp ứng rolling-window guard. Theo proxy UTF-8 bytes + 1.024 output tokens, một request tối đa cần khoảng 397 embedding TPM và 16.380 generation TPM để vừa 80% safety window; cần kiểm tra lại với quota hiện hành và request thực tế trước bất kỳ live run nào. Quota remaining/RPM/TPM hiện tại đều **UNKNOWN / NOT RECHECKED**; không dùng remaining quota của Smoke.

Smoke thực tế: 20/20 calls thành công, retry 0, lỗi provider 0; generation usage 9.906 input/499 output tokens. E2E latency ba câu là 12.013 ms, 20.351 ms và 11.269 ms (mean 14.544 ms, median 12.013 ms, P95 nearest-rank 20.351 ms; n=3, Smoke-only). Không xem đây là Pilot performance.

Smoke manifest ước tính USD 0,027075 (60.043 input/6.144 output tokens); cost quy đổi từ generation usage là USD 0,0042193. Đây không phải tổng chi phí thực tế vì embedding usage/billing không được báo.

## 6. Phân loại lỗi tổng hợp

| Nhãn | Kết luận dựa trên bằng chứng |
|---|---|
| `RETRIEVAL_MISS` | PILOT-016: một trong ba expected evidence chunks vắng khỏi Top-6. |
| `UNDETERMINED` | PILOT-016: không xác định được threshold hay Top-K vì không lưu query vector/candidates ngoài Top-6. |
| `NO_ERROR` | PILOT-001: nội dung đúng; PILOT-020: abstention đúng (đều provisional). |
| `EXTRACTION_ERROR`, `CHUNKING_ERROR` | Không thấy mismatch hash/snapshot hoặc extraction/chunk mapping trong artifacts/runtime. |
| `RANKING_ERROR`, `CONTEXT_INSUFFICIENT`, `GENERATION_ERROR`, `UNSUPPORTED_CLAIM`, `INCORRECT_REFERENCE`, `ABSTENTION_FAILURE`, `INCONSISTENT_ANSWER` | Chưa có trường hợp nào được xác định chắc chắn từ Smoke; các ngữ nghĩa còn cần reviewer. |

## 7. Kiểm thử, blockers và readiness

Đã thêm test cho Pilot plan, 3 repeated calls độc lập, paraphrase mapping, call cap, rolling TPM guard, budget guard, database target isolation, vector validation và persistence. Kết quả tổng thể cuối cùng nằm trong kết quả lệnh cuối phiên.

**Blockers trước khi chạy provider:**

1. Người dùng chưa duyệt ngân sách cho 240 calls.
2. Quota hiện tại chưa được xác minh.
3. Chưa có Pilot live executor bao gồm hard call limit 240, incremental per-call persistence và fail-stop end-to-end; dry-run hiện không có provider path.
4. Human review cho semantics Smoke (đặc biệt evaluator lexical) chưa hoàn tất.
5. Model identity của stored vectors chỉ được liên kết qua Smoke manifest, không có metadata model per-vector trong database.

**Pilot readiness: `BLOCKED`.** Dừng tại đây; chưa có API call đầu tiên của Pilot. Không khởi chạy Official Benchmark.
