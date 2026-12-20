# Cơ sở nội dung đã kiểm chứng

Ngày kiểm tra: 31-10-2026

## Nguồn và các mệnh đề có thể dùng

- **OpenTelemetry Logs** — log là bản ghi sự kiện có dấu thời gian; schema ổn định giúp xác thực, phân tích, chuẩn hóa và liên kết với traces/metrics. JSON không tự động đồng nghĩa với schema ổn định.  
  Nguồn: https://opentelemetry.io/docs/concepts/signals/logs/
- **OpenTelemetry Collector** — thành phần trung lập nhà cung cấp để nhận, xử lý và xuất telemetry; có thể triển khai dạng agent hoặc collector và dùng cho logs, metrics, traces. Collector có thể hỗ trợ batching, retry, mã hóa và lọc dữ liệu nhạy cảm.  
  Nguồn: https://opentelemetry.io/docs/collector/
- **OpenTelemetry Traces** — trace mô tả đường đi của một request; spans có quan hệ cha-con, chung trace ID và có thể được liên kết qua context propagation.  
  Nguồn: https://opentelemetry.io/docs/concepts/signals/traces/
- **LogBERT: Log Anomaly Detection via BERT** — công trình đề xuất khung tự giám sát dựa trên BERT để học chuỗi log bình thường và phát hiện sai lệch; báo cáo đánh giá trên ba bộ dữ liệu log. Không suy diễn kết quả đó thành bảo đảm hiệu quả trong mọi môi trường microservices.  
  Nguồn: https://arxiv.org/abs/2103.04475

## Phạm vi diễn giải

- “LLM-assisted” trong bài trình bày là mô hình hỗ trợ diễn giải ngữ cảnh, gom nhóm bằng chứng, tạo giả thuyết và tóm tắt; không thay thế bộ phát hiện, chính sách vận hành hoặc quyết định của con người.
- Hình kiến trúc và luồng phát hiện trong bản xem trước là sơ đồ khái niệm, không phải một triển khai cụ thể.
- Mọi biểu đồ trong bản xem trước nếu có số minh họa sẽ được ghi rõ là dữ liệu giả lập; không dùng số hiệu năng như kết quả thực nghiệm.
- Các lựa chọn công nghệ, ngưỡng cảnh báo, độ trễ và chi phí cần được xác định theo dữ liệu và môi trường triển khai thực tế.
