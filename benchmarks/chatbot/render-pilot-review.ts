import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { GoldenDataset, GoldenQuestion } from './types';

const directory = path.resolve('benchmarks/chatbot');
const approvedMode = process.argv.includes('--approved');
const datasetFile = approvedMode ? 'pilot-20.approved.json' : 'pilot-20.draft.json';
const paraphraseFile = approvedMode
  ? 'pilot-paraphrase.approved.json'
  : 'pilot-paraphrase.draft.json';
const datasetPath = path.join(directory, 'datasets', datasetFile);
const paraphrasePath = path.join(directory, 'datasets', paraphraseFile);
const evidenceMapPath = path.join(
  directory,
  'snapshots',
  approvedMode
    ? 'pilot-primary-marketing-approved-2026-12-03-v1'
    : 'pilot-primary-marketing-2026-12-03-v1',
  'evidence-map.json',
);
const reviewPrefix = approvedMode ? 'pilot-20.approved.review' : 'pilot-20.review';
const markdownPath = path.join(directory, 'datasets', `${reviewPrefix}.md`);
const csvPath = path.join(directory, 'datasets', `${reviewPrefix}.csv`);

const labels: Record<string, string> = {
  definition: 'Khái niệm',
  explanation: 'Giải thích',
  comparison: 'So sánh',
  application: 'Vận dụng',
  multi_source: 'Tổng hợp nhiều nguồn',
  formula_table: 'Công thức hoặc bảng biểu',
  out_of_scope: 'Ngoài phạm vi tài liệu',
};

const difficultyLabels: Record<string, string> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

const reviewNotes: Record<string, { findings: string[]; suggestions: string[] }> = {
  'PILOT-001': {
    findings: ['Định nghĩa và ba ý bắt buộc khớp với trích đoạn ở trang PDF 6; câu hỏi rõ, độ khó phù hợp.'],
    suggestions: [],
  },
  'PILOT-002': {
    findings: ['Đáp án bao quát các thành phần, quy trình và mục đích của MIS; độ dài phù hợp với định nghĩa nguồn ở trang PDF 4.'],
    suggestions: [],
  },
  'PILOT-003': {
    findings: ['Câu hỏi kiểm tra đúng khái niệm phân đoạn; bằng chứng ở trang PDF 9 hỗ trợ các nhóm khác biệt được nêu.'],
    suggestions: [],
  },
  'PILOT-004': {
    findings: ['Đáp án giữ đủ hai vế của định nghĩa định vị và trích đúng trang PDF 27.'],
    suggestions: [],
  },
  'PILOT-005': {
    findings: ['Năm bước được xác nhận đúng thứ tự theo các mũi tên trên slide gốc trang PDF 7; paraphrase vẫn yêu cầu cùng một trình tự.'],
    suggestions: [],
  },
  'PILOT-006': {
    findings: ['Ba tác dụng trong đáp án đều được hỗ trợ bởi các trích đoạn ở trang PDF 6.'],
    suggestions: [],
  },
  'PILOT-007': {
    findings: ['Danh sách yếu tố xã hội và lý do cần xét bối cảnh cộng đồng đều hiện diện ở trang PDF 16.'],
    suggestions: [],
  },
  'PILOT-008': {
    findings: ['Câu hỏi kết hợp quy trình chọn đoạn với ba tiêu chí; trang PDF 12–13 và chunk được dẫn chiếu tồn tại.'],
    suggestions: [],
  },
  'PILOT-009': {
    findings: ['Hai môi trường được so sánh theo đúng hai trục phạm vi và khả năng tác động; bằng chứng ở trang PDF 7.'],
    suggestions: [],
  },
  'PILOT-010': {
    findings: ['Câu hỏi phân biệt quảng cáo và quan hệ công chúng; các thuộc tính trong đáp án có bằng chứng tại trang PDF 21.'],
    suggestions: [],
  },
  'PILOT-011': {
    findings: ['Đáp án phân biệt giai đoạn giới thiệu và tăng trưởng theo tiêu thụ, lợi nhuận và mục tiêu marketing.'],
    suggestions: [],
  },
  'PILOT-012': {
    findings: ['Câu hỏi vận dụng yêu cầu phân loại tình huống theo tiêu chí đã nêu; câu trả lời không đòi hỏi thông tin ngoài corpus.'],
    suggestions: [],
  },
  'PILOT-013': {
    findings: ['Câu hỏi tập trung riêng vào giai đoạn giới thiệu và giải pháp P4; không còn trùng trọng tâm với PILOT-016 sau khi chỉnh câu 016 sang giai đoạn tăng trưởng.'],
    suggestions: [],
  },
  'PILOT-014': {
    findings: ['Tình huống ánh xạ trực tiếp tới bước tìm kiếm thông tin trong quy trình nghiên cứu; paraphrase giữ nguyên yêu cầu.'],
    suggestions: [],
  },
  'PILOT-015': {
    findings: ['Câu hỏi tổng hợp tiến trình marketing mục tiêu và mục tiêu định vị; bằng chứng nguồn và trang PDF được chỉ rõ.'],
    suggestions: [],
  },
  'PILOT-016': {
    findings: ['Đã tách trọng tâm khỏi PILOT-013 bằng cách hỏi về giai đoạn tăng trưởng và yếu tố chu kỳ sống trong cấu trúc truyền thông. Văn bản nguồn ghi “tiêu thu”; đáp án chuẩn chuẩn hóa chính tả thành “tiêu thụ”. Bằng chứng được giữ nguyên theo văn bản trích xuất.'],
    suggestions: [],
  },
  'PILOT-017': {
    findings: ['Phép tính nhất quán với ví dụ nguồn: 10 tỷ × 1,20 = 12 tỷ; 12 tỷ × 5% = 0,6 tỷ đồng (600 triệu). Trang PDF 34 chứa đầy đủ dữ kiện.'],
    suggestions: [],
  },
  'PILOT-018': {
    findings: ['Đã thay câu cân bằng cạnh tranh bằng câu tra cứu bảng thực sự ở trang PDF 29. Bảng trong PDF có hai cột; trích xuất giữ nội dung nhưng làm phẳng quan hệ hàng/cột, vì vậy đối chiếu trực quan cột “Hàng tư liệu sản xuất” đã được thực hiện.'],
    suggestions: [],
  },
  'PILOT-019': {
    findings: ['Câu hỏi hoàn toàn ngoài chủ đề Marketing; không có bằng chứng hoặc đáp án chuẩn khẳng định từ corpus. Paraphrase giữ cùng yêu cầu.'],
    suggestions: [],
  },
  'PILOT-020': {
    findings: ['Không tìm thấy số liệu thị phần Vinamilk trong văn bản trích xuất. Biểu đồ ở Chương 5, trang PDF 30 là “Top of mind” và con số 29% nói về nhận biết đầu tiên, không phải thị phần. Không dùng con số đó làm đáp án.'],
    suggestions: [],
  },
};

const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`;
const displayOrNone = (values: string[]) => values.length ? values.join('; ') : 'Không có';

const dataset = JSON.parse(await readFile(datasetPath, 'utf8')) as GoldenDataset;
const paraphraseData = JSON.parse(await readFile(paraphrasePath, 'utf8')) as {
  pairs: Array<{
    questionId: string;
    paraphrase: string;
    reviewStatus: string;
  }>;
};
const evidenceMap = JSON.parse(await readFile(evidenceMapPath, 'utf8')) as {
  snapshotVersion: string;
  snapshotSha256: string;
  questions: Array<{
    questionId: string;
    expectedOfflineChunkIds: string[];
    expectedStableChunkIds: string[];
  }>;
};
const paraphrases = new Map(paraphraseData.pairs.map((pair) => [pair.questionId, pair]));
const evidenceByQuestion = new Map(evidenceMap.questions.map((question) => [question.questionId, question]));

const questionMarkdown = (question: GoldenQuestion) => {
  const pair = paraphrases.get(question.questionId);
  const mapping = evidenceByQuestion.get(question.questionId);
  const notes = reviewNotes[question.questionId];
  if (!pair || !mapping || !notes) throw new Error(`Missing review material for ${question.questionId}.`);
  const evidence = question.expectedEvidence.length
    ? question.expectedEvidence.map((quote) => `- “${quote}”`).join('\n')
    : '- Không có; câu hỏi được thiết kế là không thể trả lời từ tài liệu.';
  const documents = question.expectedSourceDocuments?.length
    ? question.expectedSourceDocuments.map((name) => `- ${name}`).join('\n')
    : '- Không có tài liệu hỗ trợ được gán.';
  const pages = question.expectedPageNumbers.length
    ? question.expectedPageNumbers.map((page) => page === null ? 'không xác định' : String(page)).join(', ')
    : 'Không có trang bằng chứng';
  const offlineIds = mapping.expectedOfflineChunkIds.length
    ? mapping.expectedOfflineChunkIds.map((id) => `\`${id}\``).join(', ')
    : 'Không có';
  const stableIds = mapping.expectedStableChunkIds.length
    ? mapping.expectedStableChunkIds.map((id) => `\`${id}\``).join(', ')
    : 'Không có';
  const suggestions = notes.suggestions.length
    ? notes.suggestions.map((suggestion) => `- ${suggestion}`).join('\n')
    : '- Không đề xuất chỉnh thêm trong lượt rà soát này.';

  return [
    `## ${question.questionId} — ${labels[question.questionType]} (${difficultyLabels[question.difficulty]})`,
    '',
    `**Câu hỏi:** ${question.question}`,
    '',
    `**Đáp án chuẩn dự thảo:** ${question.expectedAnswer}`,
    '',
    '**Các ý bắt buộc:**',
    ...question.expectedKeyPoints.map((point) => `- ${point}`),
    '',
    '**Bằng chứng trích từ tài liệu:**',
    evidence,
    '',
    '**Tài liệu nguồn:**',
    documents,
    `**Số trang PDF:** ${pages}`,
    `**Chunk ID offline:** ${offlineIds}`,
    `**Chunk ID ổn định trong snapshot:** ${stableIds}`,
    '**ID tài liệu trong database kiểm thử:** Chưa có; chưa ingest và chưa được phê duyệt.',
    `**Có thể trả lời từ tài liệu:** ${question.answerable ? 'Có' : 'Không'}`,
    '',
    `**Câu diễn đạt lại:** ${pair.paraphrase}`,
    `**Trạng thái cặp paraphrase:** ${pair.reviewStatus}${approvedMode ? ' — đã được người dùng phê duyệt.' : ' — cần người đánh giá xác nhận tương đương.'}`,
    '',
    '**Vấn đề/nhận xét khi rà soát:**',
    ...notes.findings.map((finding) => `- ${finding}`),
    '',
    '**Đề xuất chỉnh sửa:**',
    suggestions,
    '',
    `**Trạng thái câu hỏi:** ${question.reviewStatus}`,
    `**Ghi chú người đánh giá:** ${approvedMode ? 'Đã được người dùng phê duyệt trong Giai đoạn 2J.' : '_(để người đánh giá ghi nhận)_'}`,
    '',
  ].join('\n');
};

const markdown = [
  '# Rà soát bộ câu hỏi Pilot 20',
  '',
  approvedMode
    ? '**Trạng thái:** Bản đã được người dùng phê duyệt cho Pilot; mọi câu hỏi và paraphrase là `APPROVED`. Chưa có benchmark nào được chạy.'
    : '**Trạng thái:** Bản nháp; toàn bộ câu hỏi và paraphrase vẫn là `PENDING_REVIEW`.',
  '',
  `- Phạm vi: một môn học chính, 20 câu Development, 0 câu Test.`,
  `- Snapshot: \`${evidenceMap.snapshotVersion}\` (SHA-256 \`${evidenceMap.snapshotSha256}\`).`,
  '- `primary-course` chỉ là nhãn phạm vi dataset, không phải courseId trong database.',
  '- Chunk ID offline ban đầu là UUID ngẫu nhiên; ID ổn định trong snapshot được tạo từ phiên bản snapshot, tên file, SHA-256 PDF, chỉ số chunk và SHA-256 nội dung chunk.',
  '- Chưa ingest vào database; ID tài liệu production/kiểm thử chưa tồn tại. Mọi đối chiếu trong tương lai phải khớp đủ SHA-256 PDF, tên tài liệu, chỉ số chunk và SHA-256 nội dung; nếu không khớp thì dừng, không ghép gần đúng.',
  '- Kiểm thử phân quyền/truy xuất liên môn học: **NOT_EVALUATED**, không phải PASS.',
  '- Bộ này chỉ thuộc Development Set, không dùng làm Test Set cuối cùng.',
  '',
  '## Phân bố câu hỏi',
  '',
  '| Nhóm | Số câu |',
  '|---|---:|',
  ...Object.entries(labels).map(([type, label]) => `| ${label} | ${dataset.questions.filter((question) => question.questionType === type).length} |`),
  '',
  ...dataset.questions.map(questionMarkdown),
].join('\n');

const csvHeaders = [
  'Mã câu hỏi',
  'Câu hỏi',
  'Loại câu hỏi',
  'Độ khó',
  'Đáp án chuẩn dự thảo',
  'Các ý bắt buộc',
  'Bằng chứng',
  'Tài liệu nguồn',
  'Trang PDF',
  'Chunk ID offline',
  'Chunk ID ổn định',
  'Câu paraphrase',
  'Trạng thái câu hỏi',
  'Trạng thái paraphrase',
  'Nhận xét rà soát',
  'Đề xuất chỉnh sửa',
  'Ghi chú người đánh giá',
  'Answerable',
  'Dataset split',
];
const csvRows = dataset.questions.map((question) => {
  const pair = paraphrases.get(question.questionId)!;
  const mapping = evidenceByQuestion.get(question.questionId)!;
  const notes = reviewNotes[question.questionId];
  return [
    question.questionId,
    question.question,
    labels[question.questionType],
    difficultyLabels[question.difficulty],
    question.expectedAnswer,
    question.expectedKeyPoints.join(' | '),
    question.expectedEvidence.join(' | '),
    (question.expectedSourceDocuments ?? []).join(' | '),
    question.expectedPageNumbers.join(' | '),
    mapping.expectedOfflineChunkIds.join(' | '),
    mapping.expectedStableChunkIds.join(' | '),
    pair.paraphrase,
    question.reviewStatus,
    pair.reviewStatus,
    notes.findings.join(' | '),
    notes.suggestions.join(' | '),
    approvedMode ? 'Được người dùng phê duyệt trong Giai đoạn 2J ngày 2026-12-03.' : '',
    String(question.answerable),
    question.datasetSplit,
  ].map(csvCell).join(',');
});

await writeFile(markdownPath, `${markdown}\n`, 'utf8');
await writeFile(csvPath, `${csvHeaders.map(csvCell).join(',')}\n${csvRows.join('\n')}\n`, 'utf8');
console.log(`Updated ${path.relative(process.cwd(), markdownPath)} and ${path.relative(process.cwd(), csvPath)}.`);
