# Brief và các hướng thiết kế

## Brief chung

- **Chủ đề:** LLM-Assisted Log Understanding trong hệ thống Microservices.
- **Khán giả giả định:** kỹ sư phần mềm, SRE, học viên/người nghe seminar kỹ thuật.
- **Mục tiêu:** giải thích vấn đề log phân tán, kiến trúc xử lý, cách phát hiện bất thường có LLM hỗ trợ, lợi ích/giới hạn và lộ trình áp dụng.
- **Đầu ra:** deck 12–15 slide, tiếng Việt, 16:9; bản PPTX cuối có thể chỉnh sửa.
- **Giọng điệu:** học thuật, hiện đại, chuyên nghiệp; màu navy, trắng, xanh dương.
- **Nội dung chung dự kiến:** động lực và câu hỏi; thách thức log; kiến trúc; chuẩn hóa và tương quan; anomaly detection; vai trò LLM; human-in-the-loop; đánh giá; riêng tư/chi phí; bảng so sánh phương pháp; kết luận và tài liệu tham khảo.
- **Assumptions:** không có template/brand guide được cung cấp; tên dịch vụ và luồng dữ liệu trong sơ đồ chỉ là ví dụ khái niệm. Không dùng benchmark giả.
- **Form chung:** slide là bài giảng trên màn chiếu; người xem cách xa, nên tiêu đề lớn, câu kết luận rõ và mỗi slide một ý. Visual motif lấy từ quan hệ giữa event log, trace ID và các dịch vụ liên kết — chi tiết riêng của bài toán log phân tán.

## Sáu ứng viên đã cân nhắc

| Nhóm | Ứng viên | Cấu trúc / chất liệu chính | Quyết định |
|---|---|---|---|
| Tư duy nhà thiết kế | Lưới Thụy Sĩ kiểu Müller-Brockmann | Cột thẳng, nhịp điệu lưới, typography phân cấp | Chọn làm hướng A |
| Tư duy nhà thiết kế | Sơ đồ hệ thống kiểu Takram | Quan hệ dữ liệu thành sơ đồ trung tâm, nhãn gọn, nhiều khoảng thở | Chọn làm hướng B |
| Tham chiếu cùng thể loại | Dense Research Report | Câu kết luận + bảng/chart có chú thích nguồn | Chọn làm hướng C |
| Tham chiếu cùng thể loại | Assertion–Evidence | Mỗi trang là luận điểm và bằng chứng trực quan | Dự phòng D |
| Vòng quay phong cách | Editorial Longform, mẫu 17 | Trang sách kỹ thuật, nhịp chữ và hình bất đối xứng | Dự phòng E |
| Vòng quay phong cách | Scientific Figure Plate, mẫu 19 | Hình nghiên cứu nhiều phần, chú thích và đơn vị rõ | Dự phòng F |

Các hướng đều giữ palette theo brief; khác nhau ở ngữ pháp trang, không chỉ đổi màu. Đã xem trực tiếp các mẫu thư viện `huashu-design/assets/style-specimens/ppt/16-institutional-swiss.jpg`, `13-diagrammatic-minimalism.jpg`, `17-editorial-longform.jpg`, `19-dense-research-report.jpg`. D là phương án bố cục luận điểm–bằng chứng; F là mẫu figure khoa học cùng nhóm thư viện.

## Hướng A — Lưới học thuật

- **Nguồn tư duy:** Josef Müller-Brockmann, hệ lưới Thụy Sĩ; tham chiếu mẫu `Institutional Swiss`, style specimen 16.
- **Mượn quy tắc:** lề và cột nhất quán, căn trái, đường kẻ mảnh có chức năng, thứ bậc tiêu đề rõ.
- **Chất liệu chủ đạo:** sơ đồ dịch vụ và luồng sự kiện dạng vector hình học, như một figure trong bài báo.
- **Khung:** bìa bất đối xứng theo lưới; trang nội dung chia hai vùng với quy trình chạy ngang.
- **Điểm nhấn:** trace ID như một sợi liên kết xuyên qua các service.
- **Form từ nội dung:** correlation ID thật sự nối log rời rạc thành một request xuyên dịch vụ.

## Hướng B — Địa hình sự kiện

- **Nguồn tư duy:** Takram và cách trình bày speculative/system diagram; tham chiếu mẫu `Diagrammatic Minimalism`, style specimen 13.
- **Mượn quy tắc:** quan hệ là nhân vật chính; một sơ đồ lớn có phân lớp, nhãn ngắn, nhịp không gian rõ.
- **Chất liệu chủ đạo:** topology microservices, event stream và luồng quyết định như các đường nối có điểm bắt đầu/kết thúc rõ.
- **Khung:** nền navy; bìa là mạng dịch vụ nhìn từ trên xuống; trang hai là pipeline anomaly từ log thô tới điều tra.
- **Điểm nhấn:** các đường trace xanh sáng cho thấy một lỗi lan qua nhiều service.
- **Form từ nội dung:** một request đi qua nhiều service nên anomaly cần được đọc theo ngữ cảnh xuyên ranh giới.

## Hướng C — Bằng chứng nghiên cứu

- **Nguồn tham chiếu:** `Dense Research Report` (Meeker/CB Insights/McKinsey-style) và `Scientific Figure Plate`, style specimen 19.
- **Mượn quy tắc:** tiêu đề là một mệnh đề; so sánh bằng bảng/đồ thị có chú giải, nguồn, giới hạn; không trang trí bằng số liệu chưa có.
- **Chất liệu chủ đạo:** bảng so sánh phương pháp và biểu đồ minh họa được ghi rõ là sơ đồ khái niệm.
- **Khung:** nền trắng, tiêu đề kết luận ở trên, thân trang là các figure/đối chiếu có lề kẻ nhẹ.
- **Điểm nhấn:** cột LLM-assisted trong bảng được nhấn xanh và luôn đi kèm giới hạn/kiểm soát.
- **Form từ nội dung:** phân biệt “phát hiện” với “giải thích” bằng cách đặt phương pháp cạnh nhau.

## Form của hai trang mẫu

| Hướng | Trang mẫu 1 | Trang mẫu 2 |
|---|---|---|
| A | Bìa / mở luận điểm — khoảng nhìn 10m, nghiêm cẩn, 1 câu chủ đạo | Quy trình — giải thích cách chuẩn hóa và phát hiện theo một luồng |
| B | Bìa / sơ đồ topology — quan hệ hệ thống là hero, nền tối có kiểm soát | Phát hiện bất thường — luồng evidence qua correlation, scoring và LLM |
| C | Bìa / figure mở bài — tuyên bố ngắn, kết cấu như trang nghiên cứu | Bảng so sánh — đối chiếu rule, ML và LLM-assisted, không khẳng định số hiệu năng |
