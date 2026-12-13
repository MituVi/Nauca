export interface ParsedTextWithHints {
  cleanText: string;
  hints: string[];
  fullText: string;
}

/**
 * Extracts parenthetical hints like "(rzeczownik)" or "(np. czasownik)" from text.
 * Returns the main text without parentheses and an array of extracted hints.
 */
export function extractParenthesesHints(text: string): ParsedTextWithHints {
  const hints: string[] = [];
  const cleanText = text
    .replace(/\(([^)]+)\)/g, (_match, inner: string) => {
      const trimmed = inner.trim();
      if (trimmed) {
        hints.push(trimmed);
      }
      return '';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    cleanText: cleanText || text.trim(),
    hints,
    fullText: text.trim(),
  };
}

/**
 * Splits a definition or term into multiple meanings when separated by ';' or ','.
 */
export function splitMeanings(text: string): string[] {
  const { cleanText } = extractParenthesesHints(text);
  const parts = cleanText
    .split(/[;,]/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [cleanText];
}

export interface ImportedCardDraft {
  term: string;
  definition: string;
}

/**
 * Parses pasted text into flashcard drafts using configurable term and card separators.
 */
export function parseImportText(
  rawText: string,
  termSeparator: string = '\t',
  cardSeparator: string = '\n'
): ImportedCardDraft[] {
  if (!rawText.trim()) return [];

  const normalizedCardSep = cardSeparator === '\\n' ? '\n' : cardSeparator;
  const normalizedTermSep = termSeparator === '\\t' ? '\t' : termSeparator;

  const lines = rawText
    .split(normalizedCardSep)
    .map((l) => l.trim())
    .filter(Boolean);

  const result: ImportedCardDraft[] = [];

  for (const line of lines) {
    const sepIndex = line.indexOf(normalizedTermSep);
    if (sepIndex === -1) {
      // Fallback: if tab wasn't found, try ' - ' or ';'
      const fallbackMatch = line.match(/^(.+?)(?:\s+-\s+|\t|;|:)(.+)$/);
      if (fallbackMatch) {
        const term = fallbackMatch[1].trim();
        const definition = fallbackMatch[2].trim();
        if (term && definition) {
          result.push({ term, definition });
        }
      }
      continue;
    }

    const term = line.slice(0, sepIndex).trim();
    const definition = line.slice(sepIndex + normalizedTermSep.length).trim();
    if (term && definition) {
      result.push({ term, definition });
    }
  }

  return result;
}
