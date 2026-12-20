export const formatAiResponse = (content: string) => {
  const withoutLatex = content
    .replace(/\\(?:left|right)\b\s*/g, '')
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\mathbb\s*\{R\}/g, 'ℝ')
    .replace(/\\(?:text|mathrm|operatorname)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:neq|ne)\b/g, '≠')
    .replace(/\\leq\b/g, '≤')
    .replace(/\\geq\b/g, '≥')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\(?:rightarrow|to)\b/g, '→')
    .replace(/\\quad\b/g, ' ')
    .replace(/\\[,;!]/g, ' ')
    .replace(/\\([{}])/g, '$1')
    .replace(/\\(?:begin|end)\s*\{[^}]*\}/g, '')
    .replace(/\$+/g, '');

  return withoutLatex
    .replace(/```[\w-]*\s*/g, '')
    .replace(/```/g, '')
    .replace(/(^|\n)([ \t]*)#{1,6}[ \t]+/g, '$1$2')
    .replace(/(^|\n)([ \t]*)[*+-][ \t]+/g, '$1$2• ')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/__([\s\S]*?)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
