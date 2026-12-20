# Báo cáo hoàn thiện Advanced RAG cho tài liệu môn học mới

## Trạng thái nghiệm thu

**BLOCKED cho nghiệm thu Gemini thật trên tài liệu môn học mới.** Phần thay đổi hiện tại chỉ được rà soát và kiểm thử offline; không gọi Gemini, không khởi động server, không đọc/ghi database và không kiểm tra quota. Vì vậy chưa có bằng chứng về chất lượng câu trả lời thực tế, độ ổn định, hoặc hoạt động end-to-end trên tài liệu mới.

Các số liệu trước đây về 81 Baseline vectors, 200 Advanced vectors của 7 tài liệu Marketing và 45 vectors còn thiếu là trạng thái lịch sử từ lần kiểm tra read-only trước đó; không được xác minh lại trong lượt này và không phải điều kiện để sử dụng tài liệu môn học mới.

## Checklist

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| Upload PDF, DOCX, PPTX qua giao diện giảng viên | Đã có | Backend trích xuất văn bản, kiểm tra MIME, chữ ký và nội dung đọc được. |
| Advanced Chunking và overlap | Đã có, dùng tự động khi `advanced-v1` | Tôn trọng ranh giới đoạn/câu/từ trong giới hạn chunk; giữ marker trang PDF và metadata trang nếu trích xuất được. |
| Không tạo Baseline embedding thừa khi Advanced bật | Đã bổ sung | Upload/thay tài liệu Advanced bỏ qua V0 chunks và embeddings; `embedding_status=not_required`. |
| Tạo và tiếp tục Advanced index | Đã có trong code | Chunks/vector được kiểm tra theo fingerprint, chunk ID/nội dung/thứ tự, dimension và giá trị hữu hạn. Lỗi quota giữ trạng thái pending và batch đã lưu. |
| Phát hiện bản sao trong cùng bài học | Đã bổ sung | So khớp fingerprint nội dung đã chuẩn hóa; trả lỗi 409 và hướng người dùng tới tài liệu hiện có. |
| Thay/xóa tài liệu an toàn với file lưu trữ | Đã bổ sung | File cũ chỉ được dọn sau khi API hoàn tất thành công; file mới bị dọn sau response lỗi. |
| Hybrid Search, BM25, RRF, heuristic reranking | Đã có trong code | Semantic cosine và BM25 unigram/bigram; RRF, khử chunk trùng và ưu tiên độ phủ từ khóa. Reranker là heuristic, không phải neural reranker. |
| Phân quyền retrieval | Có trong code và test logic offline | Lọc theo lớp, bài học, trạng thái công bố và tập tài liệu được phép trước khi xếp hạng. Chưa kiểm thử HTTP end-to-end ở lượt này. |
| Grounded generation và prompt injection | Đã có trong code | Prompt chỉ dẫn dùng context, coi tài liệu là dữ liệu không đáng tin cậy, không tự tạo nguồn và từ chối khi thiếu bằng chứng. Chưa xác nhận bằng Gemini thật. |
| Answer Verification và references | Đã có ở mức heuristic | Kiểm tra nguồn thuộc các chunk đã truy xuất và một số tín hiệu văn bản/số liệu/tên riêng/phủ định. Không phải xác minh ngữ nghĩa. |
| Chất lượng câu trả lời trên tài liệu môn học mới | Chưa xác nhận | Cần quota và kiểm tra thủ công bằng Gemini thật; không suy ra từ test mô phỏng hoặc dữ liệu Marketing. |
| Không thay đổi dữ liệu production / không gọi API | Đã tuân thủ trong lượt này | Không kết nối database, khởi động ứng dụng hoặc gọi provider. |

## Luồng xử lý hiện tại

1. Giảng viên tải PDF, DOCX hoặc PPTX qua giao diện; backend trích xuất và chuẩn hóa văn bản.
2. Tài liệu rỗng hoặc không trích xuất được bị từ chối trước khi lập chỉ mục. Tài liệu scan/chỉ có hình ảnh nhận thông báo OCR chưa được hỗ trợ.
3. Với `RAG_PIPELINE=advanced-v1`, hệ thống lưu tệp và văn bản, tạo Advanced chunks/metadata rồi tự tạo embedding. Không tạo V0 chunks hoặc Baseline embeddings cho lượt upload này.
4. Nếu quota Gemini hết, tài liệu và các batch thành công được giữ; trạng thái Advanced là `pending`, lỗi hiển thị cho giảng viên. Nút **Tiếp tục xử lý** gọi lại cùng luồng resume, chỉ gửi các chunk thiếu hoặc không hợp lệ.
5. Sinh viên hỏi trong phạm vi lớp/bài học được phép. Hybrid retrieval chỉ dùng index đầy đủ và hợp lệ; nếu không có bằng chứng, chatbot abstain. Nguồn hiển thị được tạo từ chính các chunk đã truy xuất.
6. Thay thế tài liệu làm mất hiệu lực vectors của nội dung cũ; xóa file vật lý được hoãn đến sau khi database transaction thành công. Tài liệu cùng nội dung trong một bài học bị chặn như bản trùng.

Index readiness được xác định từ dữ liệu chunks/vectors khớp fingerprint, text, ID/thứ tự chunk, dimension 3072 và giá trị hữu hạn; không chỉ dựa vào cờ trạng thái. Vector không khớp hoặc tài liệu đã xóa không được đưa vào retrieval. Index Advanced chưa hoàn chỉnh không bị trộn vào kết quả như thể đã sẵn sàng.

## Các kỹ thuật và giới hạn

- **Chunking/metadata:** Advanced chunker tạo overlap và giữ trang PDF nếu có marker trang. DOCX/PPTX được trích xuất dạng text; cấu trúc bảng, công thức, bố cục và nội dung hình ảnh có thể mất. OCR chưa được triển khai.
- **Hybrid Search:** cosine similarity kết hợp BM25 tiếng Việt (unigram/bigram), hợp nhất thứ hạng bằng RRF. Chuẩn hóa truy vấn hiện dùng NFKC và chuẩn hóa khoảng trắng; tokenizer không có bộ phân đoạn từ tiếng Việt chuyên dụng.
- **Reranking/context:** heuristic phủ từ khóa, thứ hạng, khử trùng nội dung và giới hạn context. Không có mô hình reranker riêng.
- **Grounding/verification:** guard kiểm tra citation index có tồn tại trong kết quả truy xuất và các mẫu dễ nhận diện như số, tên viết hoa, phủ định, độ phủ từ. Lexical overlap không chứng minh hỗ trợ ngữ nghĩa; guard có thể bỏ sót mâu thuẫn hoặc từ chối câu trả lời đúng. Không có LLM-as-a-Judge hoặc lời gọi xác minh Gemini riêng.
- **References:** nguồn trả về được lấy từ các chunk hợp lệ trong phạm vi quyền và context hiện tại. Điều này xác nhận nguồn gốc/metadata, không xác nhận mọi nhận định trong câu trả lời là đúng.
- **Quota:** embedding có retry tự động bị tắt trong luồng tài liệu Advanced. Cần xác nhận hành vi với HTTP 429 thật sau khi quota được cấp lại; hiện chỉ có kiểm tra offline.
- **Rollback:** chuyển `RAG_PIPELINE` về `baseline-v0` giữ pipeline V0 độc lập. Tài liệu upload mới trong Advanced không có V0 vectors; rollback sang V0 có thể cần tạo Baseline embeddings và phát sinh Gemini calls.

## Bổ sung xử lý ý định hội thoại

Rà soát trường hợp người dùng chỉ nhập “Tóm tắt” cho thấy truy vấn ngắn trước đây đi qua retrieval hỏi-đáp thông thường. Việc có các chunk được truy xuất không chứng minh chúng bao quát nội dung cần tóm tắt, và việc câu trả lời bị từ chối không tự xác định được nguyên nhân. Chưa có bản ghi response/verification của lần chạy thực tế để kết luận vì sao câu từ chối người dùng thấy khác chuỗi abstention cố định trong code.

Đã bổ sung routing theo ý định tiếng Việt cho hỏi đáp, tóm tắt, giải thích, liệt kê, so sánh, tổng hợp, ví dụ và câu hỏi tiếp nối:

- Với tóm tắt, liệt kê và tổng hợp, backend bỏ qua query embedding và chọn context rộng từ các chunk Advanced hợp lệ trong phạm vi lớp/bài học được phép. Dùng toàn bộ chunk đã khử trùng nếu vừa ngân sách 18.000 ký tự; nếu vượt giới hạn thì lấy mẫu theo thứ tự và phân bố tài liệu, đồng thời prompt được yêu cầu không khẳng định đã bao quát toàn bộ.
- Với so sánh, backend lấy tối đa 24 ứng viên từ hybrid ranking rồi ưu tiên chunk có bằng chứng cho từng vế được nhận diện, tối đa 10 chunk. Đây là chọn/rerank heuristic dựa trên độ phủ từ khóa trong tập ứng viên semantic + BM25/RRF, không phải đánh giá ngữ nghĩa; nếu thiếu vế, prompt yêu cầu nêu rõ giới hạn.
- Với câu hỏi tiếp nối, câu hỏi người dùng trước đó chỉ giúp làm rõ ý được nhắc tới và được ghép vào truy vấn; câu trả lời AI trước không được dùng làm bằng chứng.
- Câu trả lời Advanced chỉ trả về các nguồn được câu trả lời trích dẫn và vượt qua guard kiểm tra nguồn/chỉ dấu đơn giản. Guard không xác minh ngữ nghĩa; câu trả lời được chấp nhận vẫn mang trạng thái `PENDING_HUMAN_REVIEW`, và giao diện nêu rõ giới hạn này.

Các cơ chế trên có test offline cho nhận diện ý định, chọn context tóm tắt, phủ hai vế so sánh, trích dẫn không hợp lệ và câu trả lời có chỉ dấu không được nguồn hỗ trợ. Chúng chưa chứng minh chất lượng đầu ra từ Gemini thật.

## Thay đổi trong lượt này

- Thêm routing ý định cho câu hỏi tự nhiên; tóm tắt/ liệt kê/ tổng hợp lấy context rộng trong phạm vi được phép thay vì tìm từ khóa của yêu cầu trong tài liệu.
- So sánh ưu tiên ứng viên có bằng chứng cho từng vế; follow-up dùng câu hỏi trước của người dùng, không dùng câu trả lời AI làm bằng chứng.
- Nguồn trong câu trả lời Advanced chỉ hiển thị khi citation hợp lệ và được guard chấp nhận; trạng thái semantic review vẫn là pending human review.
- Advanced upload/replace không còn tạo Baseline chunks/embeddings không cần thiết.
- Thêm kiểm tra tài liệu trùng nội dung trong cùng bài học.
- Dời dọn file của upload/thay/xóa tài liệu và xóa bài học tới sau response/transaction thành công.
- Bảo đảm ID tài liệu không tái sử dụng sau khi xóa, kể cả qua các lần lưu database.
- Siết điều kiện coi vector/index là hợp lệ; retrieval loại vectors sai fingerprint, nội dung, thứ tự chunk, dimension hoặc giá trị.
- Khi hết quota, trạng thái xử lý được giữ là `pending`; giao diện giảng viên ghi rõ “không áp dụng”, “đang chờ xử lý”, “sẵn sàng” hoặc “lỗi”, và cho tiếp tục index.
- Giao diện sinh viên cảnh báo khi Advanced index của tài liệu đang chờ hoàn tất.
- Nhãn pipeline trong giao diện chat chỉ xác nhận `Advanced RAG` hoặc `Baseline V0` sau khi backend trả mode thực tế; không mặc định hiển thị V0 trước câu hỏi đầu tiên.
- Bổ sung kiểm tra resume loại vector có chunk index sai.

## Kiểm tra offline và bằng chứng

**Trong lượt này:** không có provider call, database query, server startup, mock API end-to-end hay benchmark. Bộ test offline có các test fixture/mock sẵn có; chúng không gọi Gemini thật.

- `npm run lint`: PASS (`tsc --noEmit`).
- `npm test`: PASS, 125 tests.
- `npm run build`: PASS. Vite vẫn cảnh báo một số bundle lớn hơn 500 kB; không phát sinh lỗi build.
- `git diff --check`: PASS; chỉ có cảnh báo Git về chuyển đổi LF/CRLF trên Windows.

Không có câu trả lời mới hoặc số liệu so sánh giả. Kết quả trước đó của Smoke Test/Baseline chỉ có thể dùng đối chứng khi tài liệu, prompt, cấu hình và điều kiện chạy tương đương; chưa tạo kết quả so sánh Advanced cho tài liệu mới.

## Hướng dẫn nghiệm thu khi quota được cấp lại

Chỉ dùng môi trường thử nghiệm với database và thư mục tài liệu riêng; không trỏ tới production. Không đưa API key/mật khẩu vào lệnh, log hoặc chat.

1. Trong file `.env` cục bộ/được bảo vệ, cấu hình `DATABASE_URL` tới database thử nghiệm đã xác nhận, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL` và `AI_FILES_DIR` ở ngoài thư mục ứng dụng. Không dùng hoặc ghi đè database production.
2. Mở PowerShell tại thư mục ứng dụng và bật Advanced:

   ```powershell
   $env:RAG_PIPELINE = 'advanced-v1'
   npm run dev
   ```

3. Kiểm tra `/api/health` xác nhận database/pipeline đúng môi trường trước khi đăng nhập. Nếu thông tin đích không đúng, dừng server; không upload/re-index.
4. Đăng nhập bằng tài khoản giảng viên thử nghiệm, mở một bài học thuộc môn khác, rồi tải tài liệu PDF/DOCX/PPTX mới qua giao diện. Không chạy script benchmark hoặc re-index Marketing làm bước bắt buộc.
5. Xác nhận tài liệu được lưu và chuyển `Advanced: sẵn sàng`. Nếu đang `pending`, đợi quota hợp lệ rồi dùng **Tiếp tục xử lý**; không tải lại bản sao. Xác nhận số vectors đã lập chỉ mục bằng số chunks Advanced.
6. Đăng nhập sinh viên thuộc lớp được phép và hỏi 3–5 câu có đáp án trong tài liệu, hỏi lại một câu, rồi hỏi câu không có bằng chứng. Kiểm tra thủ công nội dung, kết luận, abstention và nguồn/trang. Kiểm tra tài khoản lớp khác không thể truy xuất tài liệu.
7. Xác nhận response chat ghi `pipeline: advanced-v1`, references trỏ đúng tài liệu/chunk được phép, rồi kiểm tra lỗi API/429 không tạo vòng gọi lại và không làm mất vectors đã lưu.
8. Để rollback trong PowerShell, dừng ứng dụng, đặt `$env:RAG_PIPELINE = 'baseline-v0'` rồi chạy lại `npm run dev`. Baseline embedding cho tài liệu mới có thể cần API; không thực hiện khi quota/ngân sách chưa được kiểm tra. Đóng terminal hoặc chạy `Remove-Item Env:RAG_PIPELINE` để bỏ override.

## File được cập nhật

- `server.ts`
- `src/server/lessonDocumentStorage.ts`
- `src/server/advancedRag.ts`
- `src/components/lecturer/LecturerLessons.tsx`
- `src/components/student/StudentLessons.tsx`
- `src/types.ts`
- `tests/lessonDocumentStorage.test.ts`
- `tests/ragChat.test.ts`
- `docs/chatbot-advanced-rag-report.md`
