export const isQuizAnswerMissing = (answer: string | number | undefined) =>
  answer === undefined || (typeof answer === 'string' && !answer.trim());
