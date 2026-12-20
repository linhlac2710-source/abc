import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const slidesDir = path.join(root, 'slides');
const skillRoot = 'C:\\Users\\Admin\\.agents\\skills\\huashu-design';

const C = {
  navy: '#10243E',
  blue: '#2468DB',
  mid: '#527092',
  light: '#EAF1FA',
  pale: '#F5F8FC',
  line: '#C6D2E0',
  gray: '#52647A',
  white: '#FFFFFF',
};

const esc = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

function shape(x, y, w, h, fill = 'transparent', border = null) {
  const borderStyle = border ? `border:${border.width ?? 1}pt solid ${border.color};` : '';
  return `<div style="position:absolute;left:${x}pt;top:${y}pt;width:${w}pt;height:${h}pt;background:${fill};${borderStyle}"></div>`;
}

function rule(x, y, w, color = C.line, h = 1) {
  return shape(x, y, w, h, color);
}

function text(x, y, w, h, value, options = {}) {
  const {
    size = 18,
    color = C.navy,
    weight = 400,
    align = 'left',
    lineHeight = 1.22,
    tag = 'p',
    family = 'Aptos',
  } = options;
  const content = esc(value).replaceAll('\n', '<br>');
  return `<${tag} style="position:absolute;left:${x}pt;top:${y}pt;width:${w}pt;height:${h}pt;margin:0;padding:0;font-family:'${family}','Segoe UI',sans-serif;font-size:${size}pt;font-weight:${weight};line-height:${lineHeight};text-align:${align};color:${color};">${content}</${tag}>`;
}

function heading(kicker, title, subtitle = '') {
  return [
    text(60, 25, 690, 20, kicker, { size: 12, color: C.mid, weight: 600 }),
    text(60, 48, 840, 64, title, { tag: 'h1', size: 28, weight: 700, lineHeight: 1.06 }),
    subtitle ? text(60, 118, 840, 34, subtitle, { size: 17, color: C.gray }) : '',
  ].join('');
}

function columns(items, top = 184, left = 60, totalWidth = 840, gap = 22) {
  const width = (totalWidth - gap * (items.length - 1)) / items.length;
  return items.map((item, index) => {
    const x = left + index * (width + gap);
    return [
      rule(x, top, width, index === 1 ? C.blue : C.line, 2),
      text(x, top + 18, width, 34, item.title, { size: 21, weight: 700 }),
      text(x, top + 62, width, item.height ?? 124, item.body, { size: item.size ?? 17, color: C.gray }),
      item.note ? text(x, top + (item.noteY ?? 204), width, 42, item.note, { size: 14, color: C.mid, weight: 600 }) : '',
    ].join('');
  }).join('');
}

function table(rows, x, y, widths, rowHeight, options = {}) {
  const { header = true, fontSize = 14, firstColumnBold = true } = options;
  let html = '';
  rows.forEach((row, rowIndex) => {
    let colX = x;
    row.forEach((cell, colIndex) => {
      const cellWidth = widths[colIndex];
      const isHeader = header && rowIndex === 0;
      const fill = isHeader ? C.light : (colIndex === row.length - 1 && options.highlightLast ? '#EEF4FE' : C.white);
      html += shape(colX, y + rowIndex * rowHeight, cellWidth, rowHeight, fill, { color: C.line, width: 0.6 });
      html += text(colX + 8, y + rowIndex * rowHeight + 5, cellWidth - 16, rowHeight - 8, cell, {
        size: isHeader ? fontSize : fontSize - 0.5,
        color: isHeader ? C.navy : (colIndex === 0 && firstColumnBold ? C.navy : C.gray),
        weight: isHeader || (colIndex === 0 && firstColumnBold) ? 700 : 400,
        lineHeight: 1.12,
      });
      colX += cellWidth;
    });
  });
  return html;
}

function renderCover() {
  let out = '';
  out += rule(0, 0, 960, C.blue, 5);
  out += text(64, 54, 600, 24, 'Seminar về hệ thống phân tán', { size: 15, color: C.mid, weight: 600 });
  out += text(64, 130, 500, 140, 'LLM hỗ trợ\nhiểu log phân tán', { tag: 'h1', size: 42, weight: 700, lineHeight: 1.03 });
  out += text(66, 287, 460, 72, 'Từ sự kiện rời rạc đến ngữ cảnh có thể điều tra trong microservices', { size: 21, color: C.gray, lineHeight: 1.28 });
  out += rule(64, 391, 454, C.line, 1);
  out += text(64, 410, 450, 44, 'Phát hiện có kiểm soát · giải thích có bằng chứng · xác minh bởi con người', { size: 15, color: C.mid });
  out += shape(594, 118, 292, 274, C.pale, { color: C.line, width: 1 });
  out += shape(634, 157, 94, 48, C.white, { color: C.mid, width: 1 });
  out += shape(766, 157, 94, 48, C.light, { color: C.blue, width: 1 });
  out += shape(634, 277, 94, 48, C.light, { color: C.blue, width: 1 });
  out += shape(766, 277, 94, 48, C.white, { color: C.mid, width: 1 });
  out += rule(728, 179, 38, C.blue, 2);
  out += rule(681, 205, 2, C.blue, 72);
  out += rule(813, 205, 2, C.blue, 72);
  out += rule(728, 299, 38, C.blue, 2);
  out += text(638, 168, 86, 24, 'Gateway', { size: 15, weight: 600, align: 'center' });
  out += text(770, 168, 86, 24, 'Order', { size: 15, weight: 600, align: 'center' });
  out += text(638, 288, 86, 24, 'Inventory', { size: 14, weight: 600, align: 'center' });
  out += text(770, 288, 86, 24, 'Payment', { size: 15, weight: 600, align: 'center' });
  out += shape(718, 226, 86, 30, C.blue);
  out += text(721, 231, 80, 20, 'trace ID', { size: 13, color: C.white, weight: 700, align: 'center' });
  out += text(595, 360, 290, 22, 'Một request đi qua nhiều service', { size: 15, color: C.mid, align: 'center' });
  return out;
}

function renderThesis() {
  let out = heading('Luận điểm trung tâm', 'LLM không thay detector; nó giúp biến cảnh báo thành câu chuyện có thể kiểm chứng.');
  out += columns([
    { title: 'Tín hiệu', body: 'Thu logs, traces và metrics từ các service. Giữ timestamp, service name và context ID.' },
    { title: 'Ngữ cảnh', body: 'Chuẩn hóa schema và liên kết sự kiện thuộc cùng request trước khi đưa vào phân tích.' },
    { title: 'Hành động', body: 'Detector đánh dấu lệch chuẩn; LLM tóm tắt bằng chứng; người trực quyết định bước tiếp.' },
  ], 205);
  out += text(60, 468, 840, 32, 'Mục tiêu là giảm khoảng cách giữa “có bất thường” và “biết nên điều tra từ đâu”.', { size: 19, color: C.blue, weight: 700 });
  return out;
}

function renderProblem() {
  let out = heading('Bối cảnh', 'Sự cố không dừng ở ranh giới của một service.', 'Một request có thể để lại nhiều mảnh log ở những tiến trình khác nhau.');
  const nodes = [
    { x: 70, y: 198, name: 'Gateway', msg: 'POST /checkout' },
    { x: 268, y: 198, name: 'Order', msg: 'inventory retry' },
    { x: 466, y: 198, name: 'Payment', msg: 'upstream timeout' },
  ];
  nodes.forEach((node, i) => {
    out += shape(node.x, node.y, 158, 64, i === 2 ? '#EAF1FA' : C.white, { color: i === 2 ? C.blue : C.line, width: 1 });
    out += text(node.x + 10, node.y + 8, 138, 22, node.name, { size: 17, weight: 700, align: 'center' });
    out += text(node.x + 8, node.y + 35, 142, 20, node.msg, { size: 13, color: C.gray, align: 'center' });
    if (i < nodes.length - 1) {
      out += rule(node.x + 158, node.y + 31, 40, C.blue, 2);
      out += text(node.x + 169, node.y + 15, 20, 28, '›', { size: 22, color: C.blue, weight: 700 });
    }
  });
  out += rule(110, 285, 488, C.blue, 2);
  out += text(226, 296, 260, 24, 'trace_id: tr-7a2  (ví dụ minh họa)', { size: 14, color: C.blue, weight: 600, align: 'center' });
  out += shape(640, 183, 250, 178, C.pale, { color: C.line, width: 1 });
  out += text(660, 199, 210, 27, 'Vì sao khó điều tra?', { size: 19, weight: 700 });
  out += text(660, 235, 210, 120, 'Log ở nhiều service\nSchema không đồng nhất\nRetry che lỗi gốc\nKhó tìm nguyên nhân gốc', { size: 15, color: C.gray });
  out += text(68, 418, 820, 32, 'Khi mất liên kết theo request, người trực phải tự ghép những mảnh ngữ cảnh thủ công.', { size: 18, color: C.navy, weight: 600 });
  out += text(68, 473, 820, 24, 'Tên service và sự kiện trong trang này là dữ liệu giả lập cho ví dụ.', { size: 12, color: C.mid });
  return out;
}

function renderSignals() {
  let out = heading('Nền tảng quan sát', 'Ba tín hiệu trả lời ba câu hỏi khác nhau.', 'Tương quan giữa chúng mới tạo nên bức tranh xuyên dịch vụ.');
  const items = [
    { title: 'Logs', body: 'Sự kiện cụ thể\n“Điều gì vừa xảy ra?”\n\nCần timestamp, mức độ, service và schema ổn định.', note: 'Chi tiết theo sự kiện' },
    { title: 'Traces', body: 'Đường đi của request\n“Nó đi qua đâu?”\n\nTrace ID và quan hệ span giúp nối hoạt động giữa tiến trình.', note: 'Ngữ cảnh xuyên service' },
    { title: 'Metrics', body: 'Tín hiệu tổng hợp\n“Có xu hướng nào đổi khác?”\n\nTỷ lệ lỗi, độ trễ và lưu lượng giúp phát hiện thay đổi ở mức hệ thống.', note: 'Xu hướng theo thời gian' },
  ];
  out += columns(items, 196);
  out += text(60, 468, 830, 34, 'OpenTelemetry hỗ trợ chuẩn hóa và liên kết telemetry; JSON hợp lệ chưa chắc đã có schema ổn định.', { size: 15, color: C.mid });
  return out;
}

function renderArchitecture() {
  let out = heading('Kiến trúc tham chiếu', 'Tách phát hiện khỏi diễn giải để hệ thống có thể kiểm soát.', 'LLM chỉ nhận context đã chọn lọc, không cần đọc toàn bộ log thô.');
  const stages = [
    ['Microservices', 'logs · traces'],
    ['Collector', 'receive · batch'],
    ['Chuẩn hóa', 'parse · redact'],
    ['Detector', 'rule / sequence'],
    ['Context', 'trace · baseline'],
    ['LLM hỗ trợ', 'evidence → summary'],
    ['SRE', 'verify · act'],
  ];
  const x0 = 42, y = 214, bw = 112, gap = 13, bh = 92;
  stages.forEach((stage, i) => {
    const x = x0 + i * (bw + gap);
    out += shape(x, y, bw, bh, i === 5 ? C.light : C.white, { color: i === 5 ? C.blue : C.line, width: 1 });
    out += text(x + 6, y + 15, bw - 12, 38, stage[0], { size: 15, weight: 700, align: 'center' });
    out += text(x + 7, y + 58, bw - 14, 32, stage[1], { size: 12, color: C.gray, align: 'center' });
    if (i < stages.length - 1) {
      out += rule(x + bw, y + 45, gap, C.blue, 2);
      out += text(x + bw + 1, y + 29, 13, 22, '›', { size: 18, color: C.blue, weight: 700 });
    }
  });
  out += rule(52, 338, 850, C.line, 1);
  out += text(60, 358, 255, 66, 'Collector\nRetries, batching, filtering và routing theo chính sách triển khai.', { size: 15, color: C.gray });
  out += text(350, 358, 255, 66, 'Lớp phân tích\nDetector phát hiện; context builder lấy log/span liên quan.', { size: 15, color: C.gray });
  out += text(646, 358, 255, 66, 'LLM và người\nTrả lời có dẫn chứng; thao tác vận hành cần người phê duyệt.', { size: 15, color: C.gray });
  out += text(60, 463, 830, 34, 'Collector là thành phần tùy chọn theo kiến trúc; pipeline có thể mở rộng nhiều backend.', { size: 14, color: C.mid });
  return out;
}

function renderNormalization() {
  let out = heading('Chất lượng dữ liệu', 'Chuẩn hóa trước khi suy luận.', 'Schema nhất quán giúp bộ phát hiện và LLM cùng nhìn một ngữ cảnh.');
  out += text(60, 160, 350, 28, 'Log thô', { size: 20, weight: 700 });
  out += shape(60, 194, 382, 148, C.pale, { color: C.line, width: 1 });
  out += text(78, 212, 350, 112, '[WARN] Payment call failed after retry\nservice=checkout\nrequestId=...\nmessage=upstream timeout', { size: 15, color: C.gray, family: 'Aptos Mono' });
  out += text(470, 246, 42, 30, '→', { size: 23, color: C.blue, weight: 700, align: 'center' });
  out += text(520, 160, 360, 28, 'Bản ghi chuẩn hóa', { size: 20, weight: 700 });
  out += shape(520, 194, 376, 148, C.white, { color: C.blue, width: 1 });
  const fields = [
    ['timestamp', 'ISO-8601'],
    ['service.name', 'checkout'],
    ['severity', 'WARN'],
    ['trace_id / span_id', 'liên kết request'],
    ['body', 'upstream timeout'],
  ];
  fields.forEach((field, i) => {
    const y = 204 + i * 25;
    out += text(536, y, 155, 22, field[0], { size: 13, color: C.mid, weight: 600 });
    out += text(688, y, 192, 22, field[1], { size: 13, color: C.navy });
    if (i < fields.length - 1) out += rule(534, y + 22, 344, C.line, 0.6);
  });
  out += text(60, 354, 830, 26, 'Kiểm tra tối thiểu', { size: 18, weight: 700 });
  out += columns([
    { title: 'Schema', body: 'Tên trường, kiểu dữ liệu và ý nghĩa phải nhất quán giữa service.', size: 15, height: 56 },
    { title: 'Correlation', body: 'Giữ trace_id/span_id để nối log với đường đi của request.', size: 15, height: 56 },
    { title: 'Privacy', body: 'Loại bỏ hoặc che dữ liệu nhạy cảm trước khi lưu trữ hay gửi vào mô hình.', size: 15, height: 56 },
  ], 386, 60, 840, 18);
  return out;
}

function renderDetection() {
  let out = heading('Quy trình phát hiện', 'Phát hiện bất thường theo chuỗi bằng chứng.', 'Candidate anomaly được mở rộng bằng ngữ cảnh liên quan, rồi mới gửi yêu cầu diễn giải.');
  const stages = [
    ['Quan sát', 'Luồng log và trace'],
    ['So baseline', 'Rule hoặc sequence model'],
    ['Lấy context', 'Cửa sổ thời gian + trace'],
    ['LLM giải thích', 'Tóm tắt + giả thuyết'],
    ['SRE xác minh', 'Kiểm tra nguồn gốc'],
  ];
  const x0 = 60, y = 224, bw = 150, gap = 22, bh = 108;
  stages.forEach((stage, i) => {
    const x = x0 + i * (bw + gap);
    out += shape(x, y, bw, bh, i === 3 ? C.light : C.white, { color: i === 3 ? C.blue : C.line, width: 1 });
    out += text(x + 10, y + 16, 130, 28, stage[0], { size: 18, weight: 700, align: 'center' });
    out += text(x + 12, y + 55, 126, 48, stage[1], { size: 14, color: C.gray, align: 'center' });
    if (i < stages.length - 1) {
      out += rule(x + bw, y + 53, gap, C.blue, 2);
      out += text(x + bw + 4, y + 36, 16, 26, '›', { size: 19, color: C.blue, weight: 700 });
    }
  });
  out += shape(60, 372, 840, 70, C.pale, { color: C.line, width: 1 });
  out += text(78, 386, 112, 36, 'Ràng buộc', { size: 17, weight: 700, color: C.blue });
  out += text(196, 384, 680, 48, 'Detector tạo candidate; retrieval giới hạn dữ liệu; câu trả lời phải trỏ về log/span cụ thể; người vận hành quyết định hành động.', { size: 16, color: C.gray });
  return out;
}

function renderLLMRole() {
  let out = heading('Phạm vi của mô hình', 'LLM hữu ích nhất ở bước diễn giải, không phải làm nguồn sự thật.', 'Đầu ra cần có cấu trúc để kiểm tra, so sánh và ghi lại trong incident review.');
  out += rule(473, 183, 1, C.line, 238);
  out += text(60, 178, 370, 30, 'Có thể hỗ trợ', { size: 20, color: C.blue, weight: 700 });
  out += text(60, 218, 360, 174, 'Tóm tắt chuỗi sự kiện liên quan\nGiải thích stack trace và mã lỗi\nNêu giả thuyết cạnh bằng chứng\nGợi ý truy vấn hoặc bước kiểm tra tiếp theo', { size: 17, color: C.gray });
  out += text(510, 178, 360, 30, 'Không nên giao phó', { size: 20, weight: 700 });
  out += text(510, 218, 360, 174, 'Tự kết luận khi thiếu bằng chứng\nTự chạy remediation trong production\nNhận nguyên văn log chứa dữ liệu nhạy cảm\nBỏ qua kiểm soát truy cập và audit', { size: 17, color: C.gray });
  out += shape(60, 416, 840, 66, C.light, { color: '#B7CFF3', width: 1 });
  out += text(78, 426, 110, 24, 'Đầu ra', { size: 16, color: C.blue, weight: 700 });
  out += text(188, 426, 688, 42, 'summary · evidence[] · hypothesis · uncertainty · next_step', { size: 17, color: C.navy, family: 'Aptos Mono' });
  return out;
}

function renderWalkthrough() {
  let out = heading('Ví dụ xuyên dịch vụ', 'Một timeout có thể tạo ra nhiều triệu chứng phía sau.', 'Trace context giúp sắp xếp sự kiện theo cùng một request trước khi đưa ra giả thuyết.');
  const events = [
    ['Gateway', 'Nhận POST /checkout', 'trace_id = tr-demo-7a2'],
    ['Order', 'Gọi kiểm tra tồn kho', 'span con trong cùng trace'],
    ['Payment', 'Ghi nhận upstream timeout', 'candidate anomaly'],
    ['Order', 'Retry rồi trả lỗi cho gateway', 'triệu chứng downstream'],
  ];
  events.forEach((event, i) => {
    const y = 174 + i * 65;
    out += shape(72, y + 6, 14, 14, i === 2 ? C.blue : C.white, { color: C.blue, width: 1 });
    if (i < events.length - 1) out += rule(78, y + 20, 2, C.line, 52);
    out += text(104, y, 124, 26, event[0], { size: 17, weight: 700 });
    out += text(232, y, 330, 28, event[1], { size: 16, color: C.gray });
    out += text(232, y + 27, 330, 22, event[2], { size: 12, color: C.mid });
  });
  out += shape(600, 184, 292, 222, C.pale, { color: C.line, width: 1 });
  out += text(620, 202, 250, 28, 'Tóm tắt có thể kiểm tra', { size: 18, weight: 700 });
  out += text(620, 244, 250, 138, 'Bằng chứng: timeout xuất hiện ở payment trước khi order retry.\n\nGiả thuyết: lỗi downstream có thể bắt nguồn từ dependency chậm.\n\nBước tiếp: mở span payment và kiểm tra log nguồn.', { size: 14, color: C.gray });
  out += text(72, 462, 820, 26, 'Tình huống và trace ID là dữ liệu giả lập, chỉ minh họa cách liên kết bằng chứng.', { size: 12, color: C.mid });
  return out;
}

function renderComparison() {
  let out = heading('So sánh phương pháp', 'Mỗi phương pháp giải quyết một phần khác nhau của bài toán.', 'LLM-assisted thường bổ sung lớp giải thích lên trên detector và dữ liệu quan sát.');
  const rows = [
    ['Tiêu chí', 'Rule-based', 'ML / sequence', 'LLM-assisted'],
    ['Phát hiện', 'Ngưỡng và điều kiện', 'Sai lệch khỏi mẫu học', 'Thường nhận candidate từ detector'],
    ['Giải thích', 'Rõ theo rule', 'Phụ thuộc mô hình', 'Tóm tắt ngữ cảnh bằng ngôn ngữ'],
    ['Ưu thế', 'Dễ audit, gọn nhẹ', 'Học mẫu lặp', 'Kết nối bằng chứng, gợi ý điều tra'],
    ['Rủi ro', 'Drift, nhiều rule', 'Dữ liệu và drift', 'Ảo giác, riêng tư, latency/cost'],
    ['Kiểm soát', 'Review rule', 'Đánh giá theo môi trường', 'Nguồn dẫn, redaction, human review'],
  ];
  out += table(rows, 60, 177, [134, 218, 218, 270], 48, { fontSize: 13, highlightLast: true });
  out += text(60, 480, 840, 24, 'So sánh định tính; không biểu thị benchmark hay kết quả đo.', { size: 12, color: C.mid });
  return out;
}

function renderChart() {
  let out = heading('Đọc tín hiệu', 'Một điểm bất thường là điểm bắt đầu điều tra, không phải kết luận.', 'Ví dụ minh họa cách một detector đánh dấu cửa sổ vượt ngưỡng.');
  const chartX = 88, chartY = 192, chartW = 520, chartH = 230;
  out += rule(chartX, chartY + chartH, chartW, C.navy, 1);
  out += rule(chartX, chartY, 1, C.navy, chartH);
  const vals = [1, 1, 2, 2, 5, 8, 3, 2];
  const labels = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
  const max = 9, barW = 34, step = 60;
  const thresholdY = chartY + chartH - (5 / max) * chartH;
  out += rule(chartX, thresholdY, chartW, C.blue, 1);
  out += text(chartX + chartW - 118, thresholdY - 23, 112, 20, 'Ngưỡng cảnh báo', { size: 12, color: C.blue, weight: 700, align: 'right' });
  vals.forEach((value, i) => {
    const x = chartX + 24 + i * step;
    const barH = (value / max) * chartH;
    out += shape(x, chartY + chartH - barH, barW, barH, value >= 5 ? C.blue : '#AFC2DB');
    out += text(x - 2, chartY + chartH + 8, barW + 4, 18, labels[i], { size: 12, color: C.gray, align: 'center' });
  });
  out += text(646, 210, 230, 30, 'Cách đọc', { size: 19, weight: 700 });
  out += text(646, 252, 228, 146, 'Điểm tăng vượt ngưỡng tạo candidate.\n\nBước kế tiếp: mở rộng trace, xem log gốc, rồi mới nhờ LLM tóm tắt bằng chứng.', { size: 16, color: C.gray });
  out += text(88, 470, 810, 26, 'Dữ liệu giả lập để minh họa ngưỡng; không đại diện benchmark hoặc hệ thống thực.', { size: 12, color: C.mid });
  return out;
}

function renderGuardrails() {
  let out = heading('An toàn và vận hành', 'Chất lượng câu trả lời bắt đầu từ chất lượng ranh giới.', 'Bảo vệ dữ liệu và khả năng audit là yêu cầu của pipeline, không phải tùy chọn của prompt.');
  const rows = [
    ['Rủi ro', 'Biện pháp kiểm soát'],
    ['PII / secret trong log', 'Redact trước retrieval; giới hạn quyền truy cập và thời gian lưu.'],
    ['Prompt injection qua log', 'Coi nội dung log là dữ liệu không tin cậy; không thực thi chỉ thị trong log.'],
    ['Giải thích sai / thiếu căn cứ', 'Yêu cầu trích dẫn event/span; nêu rõ độ không chắc chắn; human review.'],
    ['Chi phí và độ trễ', 'Giới hạn context, cache khi phù hợp, fallback sang rule và detector.'],
    ['Drift và thay đổi schema', 'Theo dõi chất lượng, version prompt/model/schema, có rollback.'],
  ];
  out += table(rows, 60, 177, [255, 585], 48, { fontSize: 14 });
  out += text(60, 480, 840, 24, 'Không gửi secrets hoặc dữ liệu cá nhân vào dịch vụ mô hình nếu chưa có chính sách được phê duyệt.', { size: 12, color: C.mid });
  return out;
}

function renderRoadmap() {
  let out = heading('Lộ trình áp dụng', 'Bắt đầu bằng khả năng quan sát; tăng tự động hóa sau khi có bằng chứng.', 'Triển khai theo từng cổng kiểm soát để đo chất lượng trước khi mở rộng.');
  const stages = [
    ['01', 'Chuẩn hóa', 'Schema log, trace context, redaction và ownership.'],
    ['02', 'Đánh giá offline', 'Replay dữ liệu đã xử lý; đo precision, recall và false positive.'],
    ['03', 'Shadow mode', 'So sánh gợi ý với kết quả on-call; chưa tự động hành động.'],
    ['04', 'Hỗ trợ có kiểm soát', 'Tích hợp incident workflow, audit log và cơ chế rollback.'],
  ];
  const x0 = 60, gap = 20, w = 195;
  stages.forEach((stage, i) => {
    const x = x0 + i * (w + gap);
    out += rule(x, 206, w, i === 2 ? C.blue : C.line, 3);
    out += text(x, 224, 52, 34, stage[0], { size: 23, color: C.blue, weight: 700 });
    out += text(x, 269, w, 34, stage[1], { size: 20, weight: 700 });
    out += text(x, 314, w, 104, stage[2], { size: 15, color: C.gray });
    if (i < stages.length - 1) out += text(x + w + 3, 198, 15, 28, '›', { size: 20, color: C.blue, weight: 700 });
  });
  out += shape(60, 448, 840, 42, C.light);
  out += text(76, 456, 810, 27, 'Cổng mở rộng: dữ liệu hợp lệ · lợi ích đo được · kiểm soát rủi ro · người chịu trách nhiệm', { size: 14, color: C.navy, weight: 600 });
  return out;
}

function renderReferences() {
  let out = rule(0, 0, 960, C.blue, 5);
  out += text(64, 48, 820, 92, 'Kết luận: ngữ cảnh tốt hơn\nmở đường cho điều tra tốt hơn.', { tag: 'h1', size: 34, weight: 700, lineHeight: 1.08 });
  out += text(66, 154, 820, 38, 'LLM hỗ trợ diễn giải các tín hiệu đã được liên kết; detector và con người vẫn giữ vai trò quyết định.', { size: 18, color: C.gray });
  out += rule(66, 220, 822, C.line, 1);
  out += text(66, 242, 810, 26, 'Tài liệu tham khảo', { size: 20, weight: 700, color: C.blue });
  const refs = [
    'OpenTelemetry, Logs: opentelemetry.io/docs/concepts/signals/logs/',
    'OpenTelemetry, Collector: opentelemetry.io/docs/collector/',
    'OpenTelemetry, Traces: opentelemetry.io/docs/concepts/signals/traces/',
    'Yuan et al., LogBERT: Log Anomaly Detection via BERT, arXiv:2103.04475 (2021).',
  ];
  refs.forEach((ref, i) => {
    out += text(76, 288 + i * 43, 810, 34, ref, { size: 15, color: C.gray });
  });
  out += shape(66, 470, 822, 38, C.pale, { color: C.line, width: 1 });
  out += text(80, 477, 792, 24, 'Các sơ đồ minh họa là khái niệm; kết quả cần được xác nhận trên dữ liệu và môi trường thực tế.', { size: 12, color: C.mid });
  return out;
}

const slides = [
  { file: '01-cover.html', label: 'Mở đầu', body: renderCover() },
  { file: '02-thesis.html', label: 'Luận điểm', body: renderThesis() },
  { file: '03-problem.html', label: 'Log phân tán', body: renderProblem() },
  { file: '04-signals.html', label: 'Logs, traces, metrics', body: renderSignals() },
  { file: '05-architecture.html', label: 'Kiến trúc tham chiếu', body: renderArchitecture() },
  { file: '06-normalization.html', label: 'Chuẩn hóa log', body: renderNormalization() },
  { file: '07-detection.html', label: 'Quy trình phát hiện', body: renderDetection() },
  { file: '08-llm-role.html', label: 'Vai trò LLM', body: renderLLMRole() },
  { file: '09-walkthrough.html', label: 'Ví dụ xuyên dịch vụ', body: renderWalkthrough() },
  { file: '10-comparison.html', label: 'So sánh phương pháp', body: renderComparison() },
  { file: '11-evaluation-chart.html', label: 'Đọc tín hiệu', body: renderChart() },
  { file: '12-guardrails.html', label: 'An toàn và vận hành', body: renderGuardrails() },
  { file: '13-rollout.html', label: 'Lộ trình áp dụng', body: renderRoadmap() },
  { file: '14-references.html', label: 'Kết luận và tài liệu', body: renderReferences() },
];

function pageHtml(slide, index) {
  const bg = C.white;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(slide.label)}</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0;overflow:hidden}
body{position:relative;width:960pt;height:540pt;background:${bg};font-family:"Aptos","Segoe UI",sans-serif}
h1,h2,h3,p{margin:0;padding:0}
</style>
</head>
<body>
${slide.body}
</body>
</html>`;
}

await fs.mkdir(slidesDir, { recursive: true });
for (let i = 0; i < slides.length; i++) {
  await fs.writeFile(path.join(slidesDir, slides[i].file), pageHtml(slides[i], i), 'utf8');
}

const manifest = slides.map((slide) => `    { file: "slides/${slide.file}", label: "${slide.label}" }`).join(',\n');
const templatePath = path.join(skillRoot, 'assets', 'deck_index.html');
let indexHtml = await fs.readFile(templatePath, 'utf8');
indexHtml = indexHtml
  .replace('<html lang="zh-CN">', '<html lang="vi">')
  .replace('<title>Deck · Multi-file Slide Index</title>', '<title>LLM-Assisted Log Understanding · Trình chiếu</title>')
  .replace(/window\.DECK_MANIFEST\s*=\s*\[[\s\S]*?\];/, `window.DECK_MANIFEST = [\n${manifest}\n  ];`)
  .replace('window.DECK_WIDTH = 1920;', 'window.DECK_WIDTH = 1280;')
  .replace('window.DECK_HEIGHT = 1080;', 'window.DECK_HEIGHT = 720;');
await fs.writeFile(path.join(root, 'index.html'), indexHtml, 'utf8');

console.log(`Generated ${slides.length} editable HTML slide sources and index.html in ${root}`);
