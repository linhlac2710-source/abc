export interface PdfTextSpan {
  str: string;
  transform: number[];
  width: number;
}

export interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

const normalizeForSearch = (text: string) =>
  text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

const normalizeForLocation = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/đ/gu, 'd')
    .replace(/[^\p{L}\p{N}]/gu, '');

const normalizeOcrText = (text: string, preserveUnknownCharacters = false) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gu, 'd')
    .toLocaleLowerCase()
    .replace(
      preserveUnknownCharacters ? /[^\p{L}\p{N}?]/gu : /[^\p{L}\p{N}]/gu,
      '',
    );

export const findMatchingPdfTextSpanIndexes = (spans: PdfTextSpan[], excerpt: string): number[] => {
  const searchText = normalizeForSearch(excerpt);
  if (!searchText) return [];

  let documentText = '';
  const charToSpan: number[] = [];

  for (let spanIndex = 0; spanIndex < spans.length; spanIndex += 1) {
    const normalizedSpan = normalizeForSearch(spans[spanIndex].str);
    if (!normalizedSpan) continue;

    if (documentText && !documentText.endsWith(' ')) {
      documentText += ' ';
      charToSpan.push(spanIndex);
    }

    for (const character of normalizedSpan) {
      documentText += character;
      charToSpan.push(spanIndex);
    }
  }

  const matchStart = documentText.indexOf(searchText);
  if (matchStart >= 0) {
    const matchEnd = matchStart + searchText.length;
    return [...new Set(charToSpan.slice(matchStart, matchEnd))].sort((left, right) => left - right);
  }

  const locationQuery = normalizeForLocation(excerpt);
  if (!locationQuery) return [];
  let locationText = '';
  const locationCharToSpan: number[] = [];
  spans.forEach((span, spanIndex) => {
    const normalized = normalizeForLocation(span.str);
    for (const character of normalized) {
      locationText += character;
      locationCharToSpan.push(spanIndex);
    }
  });
  const locationStart = locationText.indexOf(locationQuery);
  if (locationStart < 0) return [];
  return [...new Set(
    locationCharToSpan.slice(locationStart, locationStart + locationQuery.length),
  )].sort((left, right) => left - right);
};

const editDistance = (left: string, right: string, questionMarkIsWildcard = false): number => {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (
          left[leftIndex - 1] === right[rightIndex - 1] ||
          (questionMarkIsWildcard && (left[leftIndex - 1] === '?' || right[rightIndex - 1] === '?'))
            ? 0
            : 1
        ),
      );
    }
    previous = current;
  }
  return previous[right.length];
};

export const findMatchingOcrWordIndexes = (words: OcrWord[], excerpt: string): number[] => {
  const searchText = normalizeOcrText(excerpt);
  if (!searchText) return [];

  let pageText = '';
  const characterWordIndexes: number[] = [];
  const normalizedWords = words.map((word, wordIndex) => {
    const normalized = normalizeOcrText(word.text, true);
    for (let index = 0; index < normalized.length; index += 1) {
      pageText += normalized[index];
      characterWordIndexes.push(wordIndex);
    }
    return normalized;
  });
  const includeBetweenSymbols = (matchedWordIndexes: number[]) => {
    const matched = new Set(matchedWordIndexes);
    if (matched.size === 0) return [];
    const first = Math.min(...matched);
    const last = Math.max(...matched);
    for (let wordIndex = first; wordIndex <= last; wordIndex += 1) {
      if (!normalizedWords[wordIndex] && /[\p{S}\p{P}]/u.test(words[wordIndex].text)) {
        matched.add(wordIndex);
      }
    }
    return [...matched].sort((left, right) => left - right);
  };

  for (let exactMatchStart = 0; exactMatchStart <= pageText.length - searchText.length; exactMatchStart += 1) {
    const matchEnd = exactMatchStart + searchText.length;
    const matchesText = [...searchText].every((character, characterIndex) => {
      const pageCharacter = pageText[exactMatchStart + characterIndex];
      return pageCharacter === '?' || pageCharacter === character;
    });
    const startsAtWordBoundary = exactMatchStart === 0 ||
      characterWordIndexes[exactMatchStart - 1] !== characterWordIndexes[exactMatchStart];
    const endsAtWordBoundary = matchEnd === pageText.length ||
      characterWordIndexes[matchEnd - 1] !== characterWordIndexes[matchEnd];
    if (matchesText && startsAtWordBoundary && endsAtWordBoundary) {
      return includeBetweenSymbols(characterWordIndexes.slice(exactMatchStart, matchEnd));
    }
  }

  const searchTokens = excerpt
    .normalize('NFKC')
    .toLocaleLowerCase()
    .split(/\s+/)
    .map((token) => normalizeOcrText(token))
    .filter(Boolean);
  if (searchTokens.length === 0) return [];
  if (searchTokens.length < 5) return [];

  const tokens = normalizedWords
    .flatMap((text, wordIndex) => text ? [{ text, wordIndex }] : []);
  const allowedErrors = Math.max(1, Math.min(2, Math.floor(searchTokens.length * 0.12)));
  if (tokens.length === 0) return [];

  let best: { start: number; end: number; distance: number } | null = null;
  for (let start = 0; start < tokens.length; start += 1) {
    for (
      let length = Math.max(1, searchTokens.length - allowedErrors);
      length <= searchTokens.length + allowedErrors && start + length <= tokens.length;
      length += 1
    ) {
      let previous = Array.from({ length: length + 1 }, (_, index) => index);
      for (let searchIndex = 1; searchIndex <= searchTokens.length; searchIndex += 1) {
        const current = [searchIndex];
        for (let tokenIndex = 1; tokenIndex <= length; tokenIndex += 1) {
          const queryToken = searchTokens[searchIndex - 1];
          const pageToken = tokens[start + tokenIndex - 1].text;
          const substitutionCost = queryToken === pageToken
            ? 0
            : Math.min(
              editDistance(queryToken, pageToken, true) / Math.max(queryToken.length, pageToken.length),
              1,
            );
          current[tokenIndex] = Math.min(
            current[tokenIndex - 1] + 1,
            previous[tokenIndex] + 1,
            previous[tokenIndex - 1] + substitutionCost,
          );
        }
        previous = current;
      }

      const distance = previous[length];
      if (distance <= allowedErrors && (!best || distance < best.distance)) {
        best = { start, end: start + length, distance };
      }
    }
  }

  if (!best) return [];
  return includeBetweenSymbols(tokens.slice(best.start, best.end).map(({ wordIndex }) => wordIndex));
};
