export interface SampleCriterionGrade {
  criterion: string;
  maxScore: number;
  awardedScore: number;
  evidence: string;
}

export interface SampleQuestionFeedback {
  questionId: string;
  title: string;
  maxScore: number;
  awardedScore: number;
  criteria: SampleCriterionGrade[];
  comment: string;
}

export interface SampleManualGrade {
  studentNumber: number;
  studentCode: string;
  studentName: string;
  submissionId: number;
  totalScore: number;
  maxScore: number;
  questions: SampleQuestionFeedback[];
  overallComment: string;
}

type QuestionMode = 'correct' | 'calculation-error' | 'missing-conclusion' | 'wrong';

const criterion = (
  text: string,
  maxScore: number,
  passed: boolean,
  evidence: string
): SampleCriterionGrade => ({
  criterion: text,
  maxScore,
  awardedScore: passed ? maxScore : 0,
  evidence,
});

const makeQuestion = (
  questionId: string,
  title: string,
  criteria: SampleCriterionGrade[],
  comment: string
): SampleQuestionFeedback => ({
  questionId,
  title,
  maxScore: criteria.reduce((sum, item) => sum + item.maxScore, 0),
  awardedScore: criteria.reduce((sum, item) => sum + item.awardedScore, 0),
  criteria,
  comment,
});

const getQuestionModes = (studentNumber: number): [QuestionMode, QuestionMode, QuestionMode] => {
  if (studentNumber <= 15) return ['correct', 'correct', 'correct'];
  if (studentNumber <= 21) return ['calculation-error', 'correct', 'correct'];
  if (studentNumber <= 27) return ['correct', 'calculation-error', 'correct'];
  if (studentNumber <= 33) return ['correct', 'correct', 'calculation-error'];
  if (studentNumber <= 39) return ['correct', 'missing-conclusion', 'correct'];
  if (studentNumber <= 45) return ['correct', 'wrong', 'correct'];
  return ['wrong', 'wrong', 'wrong'];
};

const gradeQuestionOne = (mode: QuestionMode): SampleQuestionFeedback => {
  const firstCriterionPassed = mode !== 'wrong';
  const secondCriterionPassed = mode === 'correct';
  const thirdCriterionPassed = mode === 'correct';
  const evidence = mode === 'wrong'
    ? 'Em chuyển vế và tính 2x = 14, x = 7.'
    : mode === 'calculation-error'
      ? 'Trừ 3 hai vế: 2x = 8. Em tính x = 3.'
      : '2x = 11 - 3 = 8; x = 8/2 = 4; thử lại đúng và kết luận x = 4.';

  const comment = mode === 'wrong'
    ? 'Chuyển vế sai: từ 2x + 3 = 11 phải được 2x = 8, không phải 2x = 14. Vì các tiêu chí tiếp theo không đạt nên câu này được 0/3.'
    : mode === 'calculation-error'
      ? 'Phép trừ hai vế và kết quả 2x = 8 đúng. Bước chia phải cho x = 4; kết quả x = 3 nên không đạt tiêu chí tìm nghiệm và không có kết luận/thử lại đúng. Điểm câu là 1/3.'
      : 'Thực hiện phép trừ, chia hai vế và thử lại/kết luận nghiệm đúng theo đáp án.';

  return makeQuestion('Câu 1', 'Phương trình một ẩn', [
    criterion('Trừ 3 ở cả hai vế, được 2x = 8.', 1, firstCriterionPassed, evidence),
    criterion('Chia hai vế cho 2 và tìm được x = 4.', 1, secondCriterionPassed, evidence),
    criterion('Thử lại đúng hoặc nêu rõ kết luận x = 4.', 1, thirdCriterionPassed, evidence),
  ], comment);
};

const gradeQuestionTwo = (mode: QuestionMode): SampleQuestionFeedback => {
  const passedCount = mode === 'correct' ? 6 : mode === 'calculation-error' ? 3 : mode === 'missing-conclusion' ? 4 : 0;
  const evidence = mode === 'wrong'
    ? 'Em trừ hai phương trình và ghi -x = 2, suy ra x = -2; sau đó tìm y = 9.'
    : mode === 'calculation-error'
      ? 'Cộng hai phương trình: 3x = 12, nên x = 4. Thay vào 4 + y = 7, em tính y = 2 và kết luận (x,y)=(4,2).'
      : mode === 'missing-conclusion'
        ? 'Cộng hai phương trình được 3x = 12, suy ra x = 4; thay vào 4 + y = 7 và tìm y = 3.'
        : 'Cộng được 3x = 12; tìm x = 4, y = 3; nêu nghiệm (4,3) và thử lại cả hai phương trình.';

  const comment = mode === 'wrong'
    ? 'Phép trừ được ghi không đúng và không khử được ẩn y. Theo đáp án cần cộng hai phương trình để được 3x = 12; các kết quả sau đó cũng không đúng, nên câu này được 0/4.'
    : mode === 'calculation-error'
      ? 'Phép cộng, tìm x và thay vào phương trình thứ nhất đều đúng. Sai ở phép tính y = 7 - 4 (phải bằng 3, không phải 2); nghiệm và kết quả thử lại vì vậy không đạt. Áp dụng lưu ý trong đáp án, cho 2/4 điểm cho ba tiêu chí đầu, không trừ lặp lỗi ở các bước phụ thuộc.'
      : mode === 'missing-conclusion'
        ? 'Các phép biến đổi và giá trị x, y đều đúng. Bài chưa nêu nghiệm có thứ tự (x,y)=(4,3) và chưa thử lại trong cả hai phương trình; đạt 3/4 điểm.'
        : 'Giải hệ đúng theo từng tiêu chí, có nghiệm đúng và thử lại trong cả hai phương trình.';

  return makeQuestion('Câu 2', 'Hệ phương trình', [
    criterion('Cộng hai phương trình đúng, được 3x = 12.', 0.5, passedCount >= 3 || mode === 'correct', evidence),
    criterion('Giải đúng x = 4.', 0.5, passedCount >= 3 || mode === 'correct', evidence),
    criterion('Thay x = 4 vào x + y = 7, được 4 + y = 7.', 1, passedCount >= 3 || mode === 'correct', evidence),
    criterion('Tính đúng y = 3.', 1, mode === 'correct' || mode === 'missing-conclusion', evidence),
    criterion('Nêu đúng nghiệm có thứ tự (x, y) = (4, 3).', 0.5, mode === 'correct', evidence),
    criterion('Thử lại đúng trong cả hai phương trình ban đầu.', 0.5, mode === 'correct', evidence),
  ], comment);
};

const gradeQuestionThree = (mode: QuestionMode): SampleQuestionFeedback => {
  const firstAndSecondPassed = mode !== 'wrong';
  const factorizationPassed = mode === 'correct';
  const evidence = mode === 'wrong'
    ? 'a) f(3) = 10. b) x^2 - 2x + 1 = (x + 1)^2.'
    : mode === 'calculation-error'
      ? 'a) f(3) = 3^2 - 2 * 3 + 1 = 9 - 6 + 1 = 4. b) x^2 - 2x + 1 = (x + 1)^2.'
      : 'Thay x = 3 và tính f(3) = 4; phân tích x^2 - 2x + 1 = (x - 1)^2.';
  const comment = mode === 'wrong'
    ? 'Giá trị đúng là f(3)=9-6+1=4; phân tích đúng là (x-1)^2. Cả hai kết quả bài làm nêu đều sai, nên câu này được 0/3.'
    : mode === 'calculation-error'
      ? 'Phần tính f(3)=4 đúng. Phân tích nhân tử sai: (x+1)^2 khai triển thành x^2+2x+1, không phải đa thức đã cho; đáp án là (x-1)^2. Điểm câu là 2/3.'
      : 'Thay giá trị, tính f(3) và phân tích đa thức đúng theo đáp án.';

  return makeQuestion('Câu 3', 'Giá trị và phân tích đa thức', [
    criterion('Thay x = 3 đúng vào biểu thức f(x).', 1, firstAndSecondPassed, evidence),
    criterion('Tính đúng f(3) = 4.', 1, firstAndSecondPassed, evidence),
    criterion('Phân tích đúng x^2 - 2x + 1 = (x - 1)^2.', 1, factorizationPassed, evidence),
  ], comment);
};

export const getSampleManualGrade = (studentNumber: number): SampleManualGrade => {
  if (!Number.isInteger(studentNumber) || studentNumber < 1 || studentNumber > 50) {
    throw new RangeError('Student number must be an integer from 1 to 50.');
  }
  const studentCode = `D82DC6C${String(studentNumber).padStart(3, '0')}`;
  const modes = getQuestionModes(studentNumber);
  const questions = [
    gradeQuestionOne(modes[0]),
    gradeQuestionTwo(modes[1]),
    gradeQuestionThree(modes[2]),
  ];
  const totalScore = questions.reduce((sum, question) => sum + question.awardedScore, 0);

  return {
    studentNumber,
    studentCode,
    studentName: `Sinh viên Demo ${String(studentNumber).padStart(3, '0')}`,
    submissionId: 53 + studentNumber,
    totalScore,
    maxScore: 10,
    questions,
    overallComment: totalScore === 10
      ? 'Bài làm đáp ứng đầy đủ các tiêu chí trong đáp án.'
      : totalScore === 0
        ? 'Các kết quả chính chưa đúng với đáp án; cần xem lại phép biến đổi và kiểm tra kết quả từng câu.'
        : 'Bài làm có phần đúng và phần cần sửa. Các điểm được cộng theo từng tiêu chí trong đáp án; xem nhận xét của từng câu để biết nội dung cần cải thiện.',
  };
};

export const getAllSampleManualGrades = (): SampleManualGrade[] =>
  Array.from({ length: 50 }, (_, index) => getSampleManualGrade(index + 1));
