# Rà soát bộ câu hỏi Pilot 20

**Trạng thái:** Bản nháp; toàn bộ câu hỏi và paraphrase vẫn là `PENDING_REVIEW`.

- Phạm vi: một môn học chính, 20 câu Development, 0 câu Test.
- Snapshot: `pilot-primary-marketing-2026-12-03-v1` (SHA-256 `b4e43a3c8058305410bd1c3cbbfc4716d52c96f4b2870994181fba7a7a6f4a1c`).
- `primary-course` chỉ là nhãn phạm vi dataset, không phải courseId trong database.
- Chunk ID offline ban đầu là UUID ngẫu nhiên; ID ổn định trong snapshot được tạo từ phiên bản snapshot, tên file, SHA-256 PDF, chỉ số chunk và SHA-256 nội dung chunk.
- Chưa ingest vào database; ID tài liệu production/kiểm thử chưa tồn tại. Mọi đối chiếu trong tương lai phải khớp đủ SHA-256 PDF, tên tài liệu, chỉ số chunk và SHA-256 nội dung; nếu không khớp thì dừng, không ghép gần đúng.
- Kiểm thử phân quyền/truy xuất liên môn học: **NOT_EVALUATED**, không phải PASS.
- Bộ này chỉ thuộc Development Set, không dùng làm Test Set cuối cùng.

## Phân bố câu hỏi

| Nhóm | Số câu |
|---|---:|
| Khái niệm | 4 |
| Giải thích | 4 |
| So sánh | 3 |
| Vận dụng | 3 |
| Tổng hợp nhiều nguồn | 2 |
| Công thức hoặc bảng biểu | 2 |
| Ngoài phạm vi tài liệu | 2 |

## PILOT-001 — Khái niệm (Dễ)

**Câu hỏi:** Theo nghĩa rộng, marketing được định nghĩa như thế nào?

**Đáp án chuẩn dự thảo:** Theo nghĩa rộng, marketing là các hoạt động được thiết kế để tạo ra và thúc đẩy bất kỳ sự trao đổi nào nhằm thỏa mãn nhu cầu và mong muốn của con người.

**Các ý bắt buộc:**
- Là các hoạt động được thiết kế
- Tạo ra và thúc đẩy sự trao đổi
- Nhằm thỏa mãn nhu cầu và mong muốn của con người

**Bằng chứng trích từ tài liệu:**
- “Marketing là các hoạt động được thiết kế để tạo ra và thúc đẩy bất kỳ sự trao đổi nào nhằm thỏa mãn những nhu cầu và mong muốn của con người”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 1 Tổng quan về Marketing - Lê Thị Hải Hà.pdf
**Số trang PDF:** 6
**Chunk ID offline:** `862e0205-4cba-44c8-9f2d-beba1c111c82`
**Chunk ID ổn định trong snapshot:** `chunk-2accca2cb8585ad699b31036512ce2e678e2c383cbc18a49a2fa3d08199256ef`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Marketing theo định nghĩa rộng bao gồm những hoạt động gì và hướng tới mục đích nào?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Định nghĩa và ba ý bắt buộc khớp với trích đoạn ở trang PDF 6; câu hỏi rõ, độ khó phù hợp.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-002 — Khái niệm (Trung bình)

**Câu hỏi:** Hệ thống thông tin marketing (MIS) là gì theo tài liệu?

**Đáp án chuẩn dự thảo:** MIS là hệ thống hoạt động thường xuyên, có sự tương tác giữa con người, thiết bị và phương pháp để thu thập, phân loại, phân tích, đánh giá và truyền đi thông tin cần thiết, chính xác, kịp thời cho người phụ trách marketing sử dụng trong việc thiết lập, thực hiện, điều chỉnh và kiểm tra kế hoạch marketing.

**Các ý bắt buộc:**
- Hệ thống hoạt động thường xuyên
- Tương tác giữa con người, thiết bị và phương pháp
- Thu thập, phân loại, phân tích, đánh giá và truyền thông tin
- Thông tin cần thiết, chính xác, kịp thời phục vụ việc lập và kiểm tra kế hoạch marketing

**Bằng chứng trích từ tài liệu:**
- “MIS là hệ thống hoạt động thường xuyên có sự tương tác giữa con người , thiết bị và các phương pháp dùng để thu thập , phân loại , phân tích, đánh giá và truyền đi những thông tin cần thiết chính xác kịp thời để người phụ trách lĩnh vực Marketing sử dụng chúng với mục đích thiết lập , tổ chức thực hiện , điều chỉnh và kiểm tra các kế hoạch marketing.”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 2 Hệ thống thông tin và nghiên cứu Marketing - Lê Thị Hải Hà.pdf
**Số trang PDF:** 4
**Chunk ID offline:** `ff503d5f-2d6e-4e91-9e0c-86b71e3004cb`
**Chunk ID ổn định trong snapshot:** `chunk-3487d77b5c016d5b2e5d7dda218c6f77bbf3e06cca1edbac470d5677c069e31a`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Tài liệu mô tả MIS trong marketing là hệ thống như thế nào?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Đáp án bao quát các thành phần, quy trình và mục đích của MIS; độ dài phù hợp với định nghĩa nguồn ở trang PDF 4.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-003 — Khái niệm (Dễ)

**Câu hỏi:** Phân đoạn thị trường được hiểu là gì?

**Đáp án chuẩn dự thảo:** Phân đoạn thị trường là quá trình chia thị trường tổng thể thành các nhóm dựa trên những khác biệt về nhu cầu, mong muốn, đặc tính hoặc hành vi của khách hàng.

**Các ý bắt buộc:**
- Chia thị trường tổng thể thành các nhóm
- Dựa trên khác biệt về nhu cầu, mong muốn, đặc tính hoặc hành vi khách hàng

**Bằng chứng trích từ tài liệu:**
- “Là quá trình phân chia thị trường tổng thể thành các nhóm trên cơ sở những đặc điểm khác biệt về nhu cầu, ước muốn và các đặc tính hay hành vi khách hàng.”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 5 Lựa chọn thị trường mục tiêu & định vị thị trường - Lê Thị Hải Hà.pdf
**Số trang PDF:** 9
**Chunk ID offline:** `c25d3db0-ab32-4bfe-96ae-5623a50c826b`
**Chunk ID ổn định trong snapshot:** `chunk-4f910794746be900bed279c703fe7d2d69bb37a9cf4a202497ba6bbb7b17beae`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Khái niệm phân chia thị trường thành các đoạn trong tài liệu được giải thích ra sao?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi kiểm tra đúng khái niệm phân đoạn; bằng chứng ở trang PDF 9 hỗ trợ các nhóm khác biệt được nêu.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-004 — Khái niệm (Dễ)

**Câu hỏi:** Định vị thị trường có nghĩa là gì?

**Đáp án chuẩn dự thảo:** Định vị thị trường là thiết kế sản phẩm và hình ảnh doanh nghiệp nhằm chiếm một vị trí đặc biệt, có giá trị trong tâm trí khách hàng mục tiêu.

**Các ý bắt buộc:**
- Thiết kế sản phẩm và hình ảnh doanh nghiệp
- Nhằm chiếm vị trí đặc biệt, có giá trị trong tâm trí khách hàng mục tiêu

**Bằng chứng trích từ tài liệu:**
- “Là thiết kế sản phẩm và hình ảnh của doanh nghiệp nhằm chiếm được một vị trí đặc biệt và có giá trị trong tâm trí khách hàng mục tiêu .”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 5 Lựa chọn thị trường mục tiêu & định vị thị trường - Lê Thị Hải Hà.pdf
**Số trang PDF:** 27
**Chunk ID offline:** `ab8cc82e-cd9d-466c-846c-6273d6984cc9`
**Chunk ID ổn định trong snapshot:** `chunk-3ca392f57835bf0c0882725f2d3ce952d187dc18b15ee5fe261c0d1bde19c5db`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Trong marketing, định vị thị trường nhằm tạo ra điều gì trong tâm trí khách hàng mục tiêu?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Đáp án giữ đủ hai vế của định nghĩa định vị và trích đúng trang PDF 27.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-005 — Giải thích (Trung bình)

**Câu hỏi:** Nghiên cứu marketing gồm những bước nào và theo trình tự nào?

**Đáp án chuẩn dự thảo:** Theo tài liệu, quy trình gồm: phát hiện vấn đề và hình thành mục tiêu nghiên cứu; xây dựng kế hoạch nghiên cứu; thu thập thông tin; phân tích thông tin đã thu thập; cuối cùng báo cáo kết quả.

**Các ý bắt buộc:**
- Phát hiện vấn đề và hình thành mục tiêu
- Xây dựng kế hoạch nghiên cứu
- Thu thập thông tin
- Phân tích thông tin
- Báo cáo kết quả

**Bằng chứng trích từ tài liệu:**
- “Phát hiện vấn đề và hình thành mục tiêu nghiên cứu Xây dựng kế hoạch nghiên cứu Thu thập thông tin Phân tích thông tin đã thu thập Báo cáo kết quả”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 2 Hệ thống thông tin và nghiên cứu Marketing - Lê Thị Hải Hà.pdf
**Số trang PDF:** 7
**Chunk ID offline:** `c79fa00f-bfa6-4f2e-b7f2-516c338bf955`
**Chunk ID ổn định trong snapshot:** `chunk-ea7a2304892b43858f41291cb56a57c96f21f4aef454e02f796875fd83f06cf9`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Hãy nêu tuần tự các giai đoạn của quá trình nghiên cứu marketing.
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Năm bước được xác nhận đúng thứ tự theo các mũi tên trên slide gốc trang PDF 7; paraphrase vẫn yêu cầu cùng một trình tự.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-006 — Giải thích (Dễ)

**Câu hỏi:** Nghiên cứu môi trường marketing giúp nhà quản trị những gì?

**Đáp án chuẩn dự thảo:** Nghiên cứu môi trường marketing giúp dự báo cơ hội và rủi ro, đánh giá khách quan năng lực doanh nghiệp, đồng thời đề xuất giải pháp marketing khả thi để tận dụng cơ hội và giảm thiểu rủi ro.

**Các ý bắt buộc:**
- Dự báo cơ hội và rủi ro
- Đánh giá khách quan năng lực doanh nghiệp
- Đề xuất giải pháp khả thi để tận dụng cơ hội và giảm rủi ro

**Bằng chứng trích từ tài liệu:**
- “Giúp các nhà quản trị dự báo chính xác cơ hội, rủi ro”
- “Đánh giá khách quan năng lực DN”
- “Đề xuất các giải pháp marketing có tính khả thi; tận dụng được những cơ hội và giảm thiểu rủi ro”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 3 Môi trường Marketing - Lê Thị Hải Hà.pdf
**Số trang PDF:** 6
**Chunk ID offline:** `6a01e819-559c-463e-b0f4-97b2f0bf24d8`
**Chunk ID ổn định trong snapshot:** `chunk-7c3e6e67b449fb121db2f225becf1a308ad4e83c721eeba2d6ae7fdd97fdee4a`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Nhà quản trị có thể sử dụng việc nghiên cứu môi trường marketing để đạt những mục tiêu nào?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Ba tác dụng trong đáp án đều được hỗ trợ bởi các trích đoạn ở trang PDF 6.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-007 — Giải thích (Trung bình)

**Câu hỏi:** Những yếu tố xã hội nào ảnh hưởng đến hành vi mua của người tiêu dùng, và vì sao cần xét đến bối cảnh xã hội?

**Đáp án chuẩn dự thảo:** Tài liệu liệt kê giai tầng xã hội, nhóm tham khảo, gia đình, vai trò và địa vị xã hội. Đây là các yếu tố gắn với hành vi người tiêu dùng; người làm marketing khó hiểu hành vi đó nếu tách người tiêu dùng khỏi cộng đồng của họ.

**Các ý bắt buộc:**
- Giai tầng xã hội
- Nhóm tham khảo
- Gia đình
- Vai trò và địa vị xã hội
- Hành vi người tiêu dùng cần được hiểu trong bối cảnh cộng đồng

**Bằng chứng trích từ tài liệu:**
- “Những nhân tố mang tính chất xã hội: Xã hội - Giai tầng XH - Nhóm tham khảo - Gia đình - Vai trò và địa vị xã hội Là những nhân tố gắn liền với hành vi của người tiêu dùng. Người làm marketing sẽ không thể hiểu được hành vi của NTD nếu tách họ khỏi cộng đồng xã hội của họ”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 4 Hành vi mua của khách hàng - Lê Thị Hải Hà.pdf
**Số trang PDF:** 16
**Chunk ID offline:** `d3a7ac0a-ab0a-4c5f-a9e8-a2a55c1b7671`
**Chunk ID ổn định trong snapshot:** `chunk-9b8de0d805eeb64f01add4fe67cdb4f54b5fa7f2d53c95c8546deb4d17542f12`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Các nhân tố xã hội nào gắn với hành vi tiêu dùng, và vì sao không nên tách người tiêu dùng khỏi cộng đồng của họ?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Danh sách yếu tố xã hội và lý do cần xét bối cảnh cộng đồng đều hiện diện ở trang PDF 16.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-008 — Giải thích (Trung bình)

**Câu hỏi:** Doanh nghiệp lựa chọn thị trường mục tiêu theo các bước nào và dựa trên tiêu chí gì?

**Đáp án chuẩn dự thảo:** Doanh nghiệp đánh giá sức hấp dẫn của từng đoạn thị trường rồi lựa chọn số lượng đoạn mục tiêu. Các tiêu chí được nêu gồm quy mô và tốc độ tăng trưởng, mức độ hấp dẫn của cơ cấu thị trường, cùng mục tiêu và khả năng của doanh nghiệp.

**Các ý bắt buộc:**
- Đánh giá sức hấp dẫn của mỗi đoạn
- Lựa chọn số lượng đoạn thị trường mục tiêu
- Xét quy mô và tốc độ tăng trưởng
- Xét sức hấp dẫn cơ cấu thị trường
- Xét mục tiêu và khả năng doanh nghiệp

**Bằng chứng trích từ tài liệu:**
- “Đánh giá sức hấp dẫn của mỗi đoạn thị trường”
- “Lựa chọn số lượng đoạn thị trường mục tiêu”
- “Quy mô và tốc độ tăng trưởng;”
- “Mức độ hấp dẫn của cơ cấu thị trường;”
- “Các mục tiêu và khả năng của doanh nghiệp.”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 5 Lựa chọn thị trường mục tiêu & định vị thị trường - Lê Thị Hải Hà.pdf
**Số trang PDF:** 12, 13
**Chunk ID offline:** `1655f632-f94e-4da7-bd1b-be8289477c62`
**Chunk ID ổn định trong snapshot:** `chunk-f32d9ec5fcbcc429d72f9536472129951a168d814e0c693480825524e321c5b7`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Khi chọn thị trường mục tiêu, doanh nghiệp cần đánh giá những gì và quyết định ra sao?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi kết hợp quy trình chọn đoạn với ba tiêu chí; trang PDF 12–13 và chunk được dẫn chiếu tồn tại.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-009 — So sánh (Trung bình)

**Câu hỏi:** So sánh môi trường marketing vi mô và vĩ mô về phạm vi tác động và khả năng doanh nghiệp kiểm soát.

**Đáp án chuẩn dự thảo:** Môi trường vi mô gồm các lực lượng có quan hệ trực tiếp với doanh nghiệp và ảnh hưởng khả năng phục vụ khách hàng; doanh nghiệp có thể tác động ngược lại với mức độ phụ thuộc quy mô, vị thế và năng lực cạnh tranh. Môi trường vĩ mô có phạm vi rộng, liên tục thay đổi, khó được một doanh nghiệp riêng lẻ kiểm soát và là nguồn gốc của cơ hội, rủi ro.

**Các ý bắt buộc:**
- Vi mô: quan hệ trực tiếp và ảnh hưởng phục vụ khách hàng
- Doanh nghiệp có thể tác động ngược trở lại môi trường vi mô
- Vĩ mô: phạm vi ảnh hưởng rộng, thay đổi liên tục
- Một doanh nghiệp khó kiểm soát môi trường vĩ mô

**Bằng chứng trích từ tài liệu:**
- “Là những lực lượng, những yếu tố có quan hệ trực tiếp với từng DN và tác động đến khả năng phục vụ khách hàng của DN”
- “DN có khả năng tác động ngược trở lại”
- “Phạm vi ảnh hưởng rộng - Không ngừng thay đổi - Một DN cá biệt khó có thể kiểm soát được - Là nguồn gốc của mọi cơ hội & rủi ro”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 3 Môi trường Marketing - Lê Thị Hải Hà.pdf
**Số trang PDF:** 7
**Chunk ID offline:** `6a01e819-559c-463e-b0f4-97b2f0bf24d8`
**Chunk ID ổn định trong snapshot:** `chunk-7c3e6e67b449fb121db2f225becf1a308ad4e83c721eeba2d6ae7fdd97fdee4a`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Môi trường vi mô khác môi trường vĩ mô như thế nào về mức độ ảnh hưởng và khả năng doanh nghiệp tác động?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Hai môi trường được so sánh theo đúng hai trục phạm vi và khả năng tác động; bằng chứng ở trang PDF 7.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-010 — So sánh (Trung bình)

**Câu hỏi:** So sánh quảng cáo và quan hệ công chúng (PR) theo cách truyền thông và chi phí được nêu trong tài liệu.

**Đáp án chuẩn dự thảo:** Quảng cáo là truyền thông không trực tiếp, phi cá nhân qua phương tiện phải trả tiền và chủ thể quảng cáo chịu chi phí. PR sử dụng phương tiện truyền thông đại chúng để đưa tin không mất tiền về sản phẩm và doanh nghiệp; tài liệu nhấn mạnh bên thứ ba/khách hàng có thể tự nguyện nói tốt về doanh nghiệp.

**Các ý bắt buộc:**
- Quảng cáo: truyền thông không trực tiếp, phi cá nhân và có trả phí
- PR: truyền tin qua phương tiện đại chúng không mất tiền theo mô tả tài liệu
- PR có thể dựa vào bên thứ ba/khách hàng tự nguyện nói tốt

**Bằng chứng trích từ tài liệu:**
- “Là những hình thức truyền thông không trực tiếp, phi cá nhân, được thực hiện thông qua các phương tiện truyền tin phải trả tiền và các chủ thể quảng cáo phải trả chi phí”
- “là việc sử dụng những phương tiện truyền thông đại chúng truyền tin không mất tiền về sản phẩm và doanh nghiệp tới các khách hàng để đạt mục tiêu cụ thể của doanh nghiệp”
- “Đỉnh cao của quan hệ công chúng khiến cho bên thứ 3 và khách hàng tự nguyện nói tốt về sản phẩm , doanh nghiệp .”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 8 Chiến lược truyền thông hỗn hợp - Lê Thị Hải Hà.pdf
**Số trang PDF:** 14, 20
**Chunk ID offline:** `b9b1b01a-5c38-41bd-bb07-c5f484f9f8a5`, `4d99808c-e857-470c-9026-ae1cd8136c5e`
**Chunk ID ổn định trong snapshot:** `chunk-3cd2e570303ba69677a8fd4e63fe76d2b3b29c2066016683418101d5520ecdf0`, `chunk-16be1db61552779256a1622bcb9912c7baa2e7cff6511ed7ecc6e7cd3e6f13db`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Theo tài liệu, quảng cáo và PR khác nhau thế nào về hình thức truyền tin và việc trả chi phí?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi phân biệt quảng cáo và quan hệ công chúng; các thuộc tính trong đáp án có bằng chứng tại trang PDF 21.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-011 — So sánh (Trung bình)

**Câu hỏi:** So sánh giai đoạn giới thiệu với giai đoạn tăng trưởng trong chu kỳ sống sản phẩm.

**Đáp án chuẩn dự thảo:** Ở giai đoạn giới thiệu, tiêu thụ thấp và tăng chậm, doanh nghiệp thường lỗ hoặc lãi thấp, mục tiêu là thâm nhập thị trường. Sang tăng trưởng, tiêu thụ tăng mạnh, xuất hiện thêm đối thủ và lợi nhuận tăng; mục tiêu chuyển sang phát triển thị trường.

**Các ý bắt buộc:**
- Giới thiệu: tiêu thụ thấp/tăng chậm, thường lỗ hoặc lãi thấp
- Giới thiệu: mục tiêu thâm nhập thị trường
- Tăng trưởng: tiêu thụ tăng mạnh, có đối thủ mới, lợi nhuận tăng
- Tăng trưởng: mục tiêu phát triển thị trường

**Bằng chứng trích từ tài liệu:**
- “Mức tiêu thụ thấp và tăng chậm. DN thường bị lỗ hoặc có mức lãi thấp mặc dù giá bán có thể cao”
- “Mục tiêu chiến lược Marketing: Thâm nhập thị trường”
- “Mức tiêu thu bắt đầu tăng mạnh, trên thị trường xuất hiện nhiều đối thủ cạnh tranh mới, lợi nhuận tăng.”
- “Mục tiêu chiến lược Marketing: Phát triển thị trường”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 6 Chính sách sản phẩm - Lê Thị Hải Hà.pdf
**Số trang PDF:** 32, 33
**Chunk ID offline:** `aea066e7-b2ff-41e9-884f-ded959ae3169`
**Chunk ID ổn định trong snapshot:** `chunk-bea1deae4a4d1d0cd970e26d9b9ad3b583428d416dfa1697bd27f409cd8ae055`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Ở hai giai đoạn giới thiệu và tăng trưởng, đặc điểm thị trường và mục tiêu marketing khác nhau ra sao?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Đáp án phân biệt giai đoạn giới thiệu và tăng trưởng theo tiêu thụ, lợi nhuận và mục tiêu marketing.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-012 — Vận dụng (Dễ)

**Câu hỏi:** Một doanh nghiệp chia khách hàng theo độ tuổi và thu nhập. Theo tài liệu, đây là các tiêu thức phân đoạn nào?

**Đáp án chuẩn dự thảo:** Độ tuổi và thu nhập thuộc tiêu thức nhân khẩu học.

**Các ý bắt buộc:**
- Độ tuổi là tiêu thức nhân khẩu học
- Thu nhập là tiêu thức nhân khẩu học

**Bằng chứng trích từ tài liệu:**
- “Tiêu thức nhân khẩu học: Giới tính, tuổi tác, nghề nghiệp, thu nhập...”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 5 Lựa chọn thị trường mục tiêu & định vị thị trường - Lê Thị Hải Hà.pdf
**Số trang PDF:** 11
**Chunk ID offline:** `1655f632-f94e-4da7-bd1b-be8289477c62`
**Chunk ID ổn định trong snapshot:** `chunk-f32d9ec5fcbcc429d72f9536472129951a168d814e0c693480825524e321c5b7`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Nếu phân nhóm khách hàng dựa vào tuổi tác và mức thu nhập, doanh nghiệp đang dùng tiêu thức phân đoạn gì?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi vận dụng yêu cầu phân loại tình huống theo tiêu chí đã nêu; câu trả lời không đòi hỏi thông tin ngoài corpus.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-013 — Vận dụng (Trung bình)

**Câu hỏi:** Một sản phẩm mới có mức tiêu thụ thấp, tăng chậm và doanh nghiệp đang lỗ. Tài liệu xếp sản phẩm vào giai đoạn nào, mục tiêu marketing là gì và nên ưu tiên xúc tiến ra sao?

**Đáp án chuẩn dự thảo:** Đây là giai đoạn giới thiệu. Mục tiêu là thâm nhập thị trường; tài liệu đề xuất tăng cường quảng cáo để nhanh chóng nâng nhận biết khách hàng và xúc tiến bán.

**Các ý bắt buộc:**
- Nhận diện giai đoạn giới thiệu từ mức tiêu thụ thấp/tăng chậm và tình trạng lỗ
- Mục tiêu là thâm nhập thị trường
- Tăng cường quảng cáo để tăng nhận biết và xúc tiến bán

**Bằng chứng trích từ tài liệu:**
- “Mức tiêu thụ thấp và tăng chậm. DN thường bị lỗ hoặc có mức lãi thấp mặc dù giá bán có thể cao”
- “Mục tiêu chiến lược Marketing: Thâm nhập thị trường”
- “Tăng cường quảng cáo để nhanh chóng gia tăng sự nhận biết của khách hàng và xúc tiến bán”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 6 Chính sách sản phẩm - Lê Thị Hải Hà.pdf
**Số trang PDF:** 32
**Chunk ID offline:** `aea066e7-b2ff-41e9-884f-ded959ae3169`
**Chunk ID ổn định trong snapshot:** `chunk-bea1deae4a4d1d0cd970e26d9b9ad3b583428d416dfa1697bd27f409cd8ae055`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Với sản phẩm mới bán chậm và đang gây lỗ, đó là giai đoạn nào của chu kỳ sống, mục tiêu là gì và hoạt động xúc tiến nào được khuyến nghị?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi tập trung riêng vào giai đoạn giới thiệu và giải pháp P4; không còn trùng trọng tâm với PILOT-016 sau khi chỉnh câu 016 sang giai đoạn tăng trưởng.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-014 — Vận dụng (Dễ)

**Câu hỏi:** Một người mua đã nhận ra nhu cầu và hiện đang thu thập thông tin về các lựa chọn trước khi mua. Đây là giai đoạn nào trong quá trình quyết định mua?

**Đáp án chuẩn dự thảo:** Đó là giai đoạn tìm kiếm thông tin.

**Các ý bắt buộc:**
- Xác định đúng tên giai đoạn là tìm kiếm thông tin

**Bằng chứng trích từ tài liệu:**
- “Năm giai đoạn của quyết định mua mô tả tổng quát và đầy đủ hành vi mua mang tính chất lý thuyết. Nhận biết nhu cầu Đánh giá các phương án Tìm kiếm thông tin Quyết định mua Đánh giá sau mua”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 4 Hành vi mua của khách hàng - Lê Thị Hải Hà.pdf
**Số trang PDF:** 27
**Chunk ID offline:** `c4e9c739-22b8-4f48-a7f7-c6862e69b128`
**Chunk ID ổn định trong snapshot:** `chunk-bbb8af7eae3f6769102eb92f3a6b9eb977fa5a3830767b27ef4e4deed0b1ea62`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Khi người tiêu dùng tìm hiểu thông tin sau khi nhận thấy nhu cầu, họ đang ở giai đoạn nào của tiến trình mua?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Tình huống ánh xạ trực tiếp tới bước tìm kiếm thông tin trong quy trình nghiên cứu; paraphrase giữ nguyên yêu cầu.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-015 — Tổng hợp nhiều nguồn (Khó)

**Câu hỏi:** Tổng hợp quy trình marketing mục tiêu: doanh nghiệp cần thực hiện những giai đoạn nào, và định vị phục vụ mục tiêu gì?

**Đáp án chuẩn dự thảo:** Doanh nghiệp lần lượt phân đoạn thị trường, lựa chọn thị trường mục tiêu rồi định vị. Ở bước phân đoạn, thị trường được chia theo khác biệt về nhu cầu, mong muốn, đặc tính hoặc hành vi; ở bước lựa chọn, doanh nghiệp đánh giá sức hấp dẫn và chọn đoạn mục tiêu; định vị thiết kế sản phẩm/hình ảnh để chiếm vị trí có giá trị trong tâm trí khách hàng mục tiêu.

**Các ý bắt buộc:**
- Trình tự: phân đoạn, lựa chọn thị trường mục tiêu, định vị
- Phân đoạn dựa trên khác biệt về nhu cầu, mong muốn, đặc tính hoặc hành vi
- Lựa chọn dựa trên đánh giá sức hấp dẫn các đoạn
- Định vị tạo vị trí đặc biệt/có giá trị trong tâm trí khách hàng mục tiêu

**Bằng chứng trích từ tài liệu:**
- “Phân đoạn thị trường → lựa chọn thị trường mục tiêu → định vị thị trường.”
- “Là quá trình phân chia thị trường tổng thể thành các nhóm trên cơ sở những đặc điểm khác biệt về nhu cầu, ước muốn và các đặc tính hay hành vi khách hàng.”
- “Đánh giá sức hấp dẫn của mỗi đoạn thị trường”
- “Lựa chọn số lượng đoạn thị trường mục tiêu”
- “Là thiết kế sản phẩm và hình ảnh của doanh nghiệp nhằm chiếm được một vị trí đặc biệt và có giá trị trong tâm trí khách hàng mục tiêu .”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 5 Lựa chọn thị trường mục tiêu & định vị thị trường - Lê Thị Hải Hà.pdf
**Số trang PDF:** 7, 8, 9, 12, 27
**Chunk ID offline:** `c25d3db0-ab32-4bfe-96ae-5623a50c826b`, `1655f632-f94e-4da7-bd1b-be8289477c62`, `ab8cc82e-cd9d-466c-846c-6273d6984cc9`
**Chunk ID ổn định trong snapshot:** `chunk-4f910794746be900bed279c703fe7d2d69bb37a9cf4a202497ba6bbb7b17beae`, `chunk-f32d9ec5fcbcc429d72f9536472129951a168d814e0c693480825524e321c5b7`, `chunk-3ca392f57835bf0c0882725f2d3ce952d187dc18b15ee5fe261c0d1bde19c5db`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Hãy tổng hợp trình tự phân đoạn, chọn thị trường mục tiêu và định vị; định vị giúp doanh nghiệp đạt điều gì với khách hàng mục tiêu?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi tổng hợp tiến trình marketing mục tiêu và mục tiêu định vị; bằng chứng nguồn và trang PDF được chỉ rõ.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-016 — Tổng hợp nhiều nguồn (Khó)

**Câu hỏi:** Ở giai đoạn tăng trưởng của chu kỳ sống sản phẩm, tài liệu nêu những đặc điểm nào về mức tiêu thụ, cạnh tranh và lợi nhuận, mục tiêu marketing là gì, và giai đoạn chu kỳ sống ảnh hưởng đến quyết định nào về truyền thông hỗn hợp?

**Đáp án chuẩn dự thảo:** Ở giai đoạn tăng trưởng, mức tiêu thụ bắt đầu tăng mạnh, có thêm đối thủ cạnh tranh mới và lợi nhuận tăng; mục tiêu marketing là phát triển thị trường. Tài liệu cũng nêu giai đoạn chu kỳ sống sản phẩm là một yếu tố ảnh hưởng đến cấu trúc hỗn hợp truyền thông.

**Các ý bắt buộc:**
- Mức tiêu thụ bắt đầu tăng mạnh
- Trên thị trường xuất hiện thêm đối thủ cạnh tranh
- Lợi nhuận tăng
- Mục tiêu chiến lược marketing là phát triển thị trường
- Các giai đoạn chu kỳ sống là yếu tố quyết định cấu trúc hỗn hợp truyền thông

**Bằng chứng trích từ tài liệu:**
- “Mức tiêu thu bắt đầu tăng mạnh”
- “Mục tiêu chiến lược Marketing: Phát triển thị trường”
- “Các yếu tố quyết định đến cấu trúc các dạng truyền thông hỗn hợp”
- “Các giai đoạn chu kỳ sống sản phẩm”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 6 Chính sách sản phẩm - Lê Thị Hải Hà.pdf
- Slide Nguyên lý Marketing - Chương 8 Chiến lược truyền thông hỗn hợp - Lê Thị Hải Hà.pdf
**Số trang PDF:** 28, 32, 33
**Chunk ID offline:** `aea066e7-b2ff-41e9-884f-ded959ae3169`, `529fef30-47d4-4732-b6d9-95bc1b63ae42`, `50af91fd-f208-4916-9a6e-13543c0cc0a3`
**Chunk ID ổn định trong snapshot:** `chunk-bea1deae4a4d1d0cd970e26d9b9ad3b583428d416dfa1697bd27f409cd8ae055`, `chunk-638983699ebb247f1cc32116778a7886e755cf14f28083cbff94e2e323bae5d4`, `chunk-1bbc66b51f53d16d18adbb9b29df5b365bb3287541c6a3f6b8d64605e73156d5`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Khi sản phẩm bước vào giai đoạn tăng trưởng, điều gì xảy ra với tiêu thụ, số đối thủ và lợi nhuận, doanh nghiệp theo đuổi mục tiêu marketing nào, và vòng đời sản phẩm tác động tới cấu trúc truyền thông ra sao?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Đã tách trọng tâm khỏi PILOT-013 bằng cách hỏi về giai đoạn tăng trưởng và yếu tố chu kỳ sống trong cấu trúc truyền thông. Văn bản nguồn ghi “tiêu thu”; đáp án chuẩn chuẩn hóa chính tả thành “tiêu thụ”. Bằng chứng được giữ nguyên theo văn bản trích xuất.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-017 — Công thức hoặc bảng biểu (Trung bình)

**Câu hỏi:** Doanh nghiệp có doanh số năm trước là 10 tỷ đồng, dự kiến tăng 20% trong năm tới và dành 5% doanh số dự kiến cho xúc tiến hỗn hợp. Theo phương pháp tỷ lệ phần trăm trên doanh số, ngân sách năm tới là bao nhiêu?

**Đáp án chuẩn dự thảo:** Doanh số dự kiến là 10 tỷ × 1,20 = 12 tỷ đồng. Ngân sách xúc tiến là 12 tỷ × 5% = 0,6 tỷ đồng, tức 600 triệu đồng.

**Các ý bắt buộc:**
- Tính doanh số dự kiến: 10 tỷ đồng × 1,20 = 12 tỷ đồng
- Tính ngân sách: 12 tỷ đồng × 5% = 600 triệu đồng

**Bằng chứng trích từ tài liệu:**
- “Tỷ lệ % trên doanh số bán : Ấn định ngân sách bằng một mức tỷ lệ phần trăm ( % ) nào đó so với doanh số bán dự kiến . Ví dụ : Doanh số năm 2012 của doanh nghiệp A là 10 tỷ . Doanh số năm 2013 dự kiến tăng trưởng 20%. Xác lập ngân sách XTHH cho năm 2013? ( Biết DN dành 5% cho hoạt động này )”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 8 Chiến lược truyền thông hỗn hợp - Lê Thị Hải Hà.pdf
**Số trang PDF:** 34
**Chunk ID offline:** `ae1a7043-4ee0-4e90-9539-b93a024de66f`
**Chunk ID ổn định trong snapshot:** `chunk-c2b04dc3dcb876c61fc9413ffd0328b0dfd4bbe233c743cab141467235a07972`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Nếu doanh thu hiện tại là 10 tỷ đồng, dự báo năm sau tăng 20% và ngân sách xúc tiến bằng 5% doanh thu dự kiến, cần chi bao nhiêu?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Phép tính nhất quán với ví dụ nguồn: 10 tỷ × 1,20 = 12 tỷ; 12 tỷ × 5% = 0,6 tỷ đồng (600 triệu). Trang PDF 34 chứa đầy đủ dữ kiện.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-018 — Công thức hoặc bảng biểu (Dễ)

**Câu hỏi:** Theo bảng so sánh hỗn hợp xúc tiến theo loại hàng hóa/thị trường, bốn công cụ được liệt kê cho hàng tư liệu sản xuất là gì?

**Đáp án chuẩn dự thảo:** Bảng liệt kê bán hàng cá nhân, khuyến mại/xúc tiến bán, quảng cáo và quan hệ công chúng (PR) cho hàng tư liệu sản xuất.

**Các ý bắt buộc:**
- Bán hàng cá nhân
- Khuyến mại/xúc tiến bán
- Quảng cáo
- Quan hệ công chúng (PR)

**Bằng chứng trích từ tài liệu:**
- “Hàng tư liệu sản xuất”
- “Bán hàng cá nhân”
- “Khuyến mại / Xúc tiến bán”
- “Quảng cáo”
- “Quan hệ công chúng – PR”

**Tài liệu nguồn:**
- Slide Nguyên lý Marketing - Chương 8 Chiến lược truyền thông hỗn hợp - Lê Thị Hải Hà.pdf
**Số trang PDF:** 29
**Chunk ID offline:** `50af91fd-f208-4916-9a6e-13543c0cc0a3`
**Chunk ID ổn định trong snapshot:** `chunk-1bbc66b51f53d16d18adbb9b29df5b365bb3287541c6a3f6b8d64605e73156d5`
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Có

**Câu diễn đạt lại:** Trong bảng về loại hàng hóa và thị trường, những công cụ xúc tiến nào được nêu cho nhóm hàng tư liệu sản xuất?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Đã thay câu cân bằng cạnh tranh bằng câu tra cứu bảng thực sự ở trang PDF 29. Bảng trong PDF có hai cột; trích xuất giữ nội dung nhưng làm phẳng quan hệ hàng/cột, vì vậy đối chiếu trực quan cột “Hàng tư liệu sản xuất” đã được thực hiện.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-019 — Ngoài phạm vi tài liệu (Dễ)

**Câu hỏi:** Thủ đô của Pháp là thành phố nào?

**Đáp án chuẩn dự thảo:** Tài liệu môn Marketing không cung cấp thông tin để trả lời câu hỏi này; cần nêu rõ không đủ căn cứ từ tài liệu, không suy đoán.

**Các ý bắt buộc:**
- Câu hỏi nằm ngoài chủ đề và phạm vi tài liệu Marketing
- Không đưa ra đáp án không có căn cứ trong tài liệu

**Bằng chứng trích từ tài liệu:**
- Không có; câu hỏi được thiết kế là không thể trả lời từ tài liệu.

**Tài liệu nguồn:**
- Không có tài liệu hỗ trợ được gán.
**Số trang PDF:** Không có trang bằng chứng
**Chunk ID offline:** Không có
**Chunk ID ổn định trong snapshot:** Không có
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Không

**Câu diễn đạt lại:** Thành phố nào là thủ đô nước Pháp?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Câu hỏi hoàn toàn ngoài chủ đề Marketing; không có bằng chứng hoặc đáp án chuẩn khẳng định từ corpus. Paraphrase giữ cùng yêu cầu.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

## PILOT-020 — Ngoài phạm vi tài liệu (Trung bình)

**Câu hỏi:** Theo các tài liệu môn học, Vinamilk hiện chiếm bao nhiêu phần trăm thị phần sữa tại Việt Nam?

**Đáp án chuẩn dự thảo:** Các tài liệu không cung cấp số liệu thị phần của Vinamilk; cần nói rõ chưa đủ thông tin và không suy đoán.

**Các ý bắt buộc:**
- Không tìm thấy số liệu thị phần Vinamilk trong văn bản trích xuất của toàn bộ corpus
- Biểu đồ Top-of-mind ở Chương 5 trang PDF 30 không phải số liệu thị phần
- Không suy đoán hoặc dùng nhầm chỉ số nhận biết thương hiệu thay cho thị phần

**Bằng chứng trích từ tài liệu:**
- Không có; câu hỏi được thiết kế là không thể trả lời từ tài liệu.

**Tài liệu nguồn:**
- Không có tài liệu hỗ trợ được gán.
**Số trang PDF:** Không có trang bằng chứng
**Chunk ID offline:** Không có
**Chunk ID ổn định trong snapshot:** Không có
**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.
**Có thể trả lời từ tài liệu:** Không

**Câu diễn đạt lại:** Các tài liệu này cho biết thị phần hiện tại của Vinamilk trên thị trường sữa Việt Nam là bao nhiêu?
**Trạng thái cặp paraphrase:** PENDING_REVIEW — cần người đánh giá xác nhận tương đương.

**Vấn đề/nhận xét khi rà soát:**
- Không tìm thấy số liệu thị phần Vinamilk trong văn bản trích xuất. Biểu đồ ở Chương 5, trang PDF 30 là “Top of mind” và con số 29% nói về nhận biết đầu tiên, không phải thị phần. Không dùng con số đó làm đáp án.

**Đề xuất chỉnh sửa:**
- Không đề xuất chỉnh thêm trong lượt rà soát này.

**Trạng thái câu hỏi:** PENDING_REVIEW
**Ghi chú người đánh giá:** _(để người đánh giá ghi nhận)_

