# Chuẩn bị Pilot Benchmark — phạm vi single-course

Tài liệu chuẩn bị Giai đoạn 2G trước đây được thay bằng trạng thái cập nhật của
Giai đoạn 2H. Chỉ dùng `primary-course`; tài liệu môn phụ không bắt buộc và không
là blocker. Kiểm thử quyền/truy xuất liên môn hiện là `NOT_EVALUATED`.

## Trạng thái hiện tại

- 8 PDF Marketing đã được xử lý offline: 246 trang, 82.540 ký tự, 81 chunk Baseline V0.
- Đã tạo 20 câu Pilot và 20 câu diễn đạt lại từ tài liệu thực tế.
- 20 câu và 20 paraphrase đều `PENDING_REVIEW`; split là 20 Development / 0 Test.
- Chưa có database benchmark riêng, ingestion, document ID production hay embedding.
- Không gọi Gemini/embedding, không chạy benchmark, không sửa production/database.
- Chi phí/token/quota hiện `UNKNOWN`; xem call plan trong báo cáo dữ liệu.

## Môi trường độc lập

Trước khi chạy live, cần phê duyệt và tạo database riêng, private file directory
riêng, tài khoản lecturer/student kiểm thử, một lớp môn chính và lesson riêng. Student
chỉ được enrollment vào lớp môn chính. Mỗi repeat dùng conversation độc lập. Không
thay đổi database production hoặc cơ chế phân quyền production. Môi trường hiện
`NOT_CONFIRMED`; dry-run chặn khi chưa xác nhận môi trường và chưa duyệt dataset.

## Review và bước tiếp theo

1. Rà soát từng câu, expected answer, evidence, PDF page, offline chunk ID và paraphrase.
2. Giữ mọi trạng thái `PENDING_REVIEW` cho tới khi reviewer có thẩm quyền xác nhận.
3. Sau phê duyệt riêng, ingestion tài liệu vào benchmark database và ánh xạ ID thực.
4. Phê duyệt quota, token/cost budget và kế hoạch retry trước provider calls.
5. Chỉ sau các gate trên mới xem xét chạy Pilot; không dùng dataset này làm Test Set cuối.

Artifacts:

- [Data report](chatbot-pilot-data-report.md)
- [Pilot review CSV](../benchmarks/chatbot/datasets/pilot-20.review.csv)
- [Pilot review Markdown](../benchmarks/chatbot/datasets/pilot-20.review.md)
- [Pilot draft JSON](../benchmarks/chatbot/datasets/pilot-20.draft.json)
- [Paraphrase draft JSON](../benchmarks/chatbot/datasets/pilot-paraphrase.draft.json)
