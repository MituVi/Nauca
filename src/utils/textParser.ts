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
 * Splits a definition or term into multiple meanings when separated by ';', ',' or '/'.
 * Preserves numeric fractions like "1/2" or "24/7" without splitting between digits.
 */
export function splitMeanings(text: string): string[] {
  const { cleanText } = extractParenthesesHints(text);
  const protectedSlash = cleanText.replace(/(\d)\s*\/\s*(\d)/g, '$1\u0000$2');
  const rawParts = protectedSlash
    .split(/[;,/]/)
    .map((part) => part.replace(/\u0000/g, '/').trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const uniqueParts: string[] = [];
  for (const part of rawParts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueParts.push(part);
    }
  }
  return uniqueParts.length > 0 ? uniqueParts : [cleanText];
}

export interface ImportedCardDraft {
  term: string;
  definition: string;
}

function unquoteCsvField(field: string): string {
  const trimmed = field.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/""/g, '"').trim();
  }
  return trimmed;
}

function findUnquotedSeparatorIndex(line: string, separator: string): number {
  if (!separator) return -1;
  let inQuotes = false;
  for (let i = 0; i <= line.length - separator.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && line.startsWith(separator, i)) {
      return i;
    }
  }
  return -1;
}

function splitCardsRespectingQuotes(rawText: string, cardSeparator: string): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!cardSeparator) return [normalized.trim()].filter(Boolean);

  const cards: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '"') {
      if (inQuotes && normalized[i + 1] === '"') {
        current += '""';
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (!inQuotes && normalized.startsWith(cardSeparator, i)) {
      const trimmed = current.trim();
      if (trimmed) cards.push(trimmed);
      current = '';
      i += cardSeparator.length - 1;
      continue;
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail) cards.push(tail);
  return cards;
}

function splitLineFallback(line: string): [string, string] | null {
  const tabIdx = findUnquotedSeparatorIndex(line, '\t');
  if (tabIdx > 0) {
    return [line.slice(0, tabIdx), line.slice(tabIdx + 1)];
  }

  // Try spaced dashes before ';' or ',' so multi-meaning cards like "a; b - c" split at " - "
  const dashMatch = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    return [dashMatch[1], dashMatch[2]];
  }

  const colonIdx = findUnquotedSeparatorIndex(line, ':');
  if (colonIdx > 0) {
    return [line.slice(0, colonIdx), line.slice(colonIdx + 1)];
  }

  const semiIdx = findUnquotedSeparatorIndex(line, ';');
  if (semiIdx > 0) {
    return [line.slice(0, semiIdx), line.slice(semiIdx + 1)];
  }

  const commaIdx = findUnquotedSeparatorIndex(line, ',');
  if (commaIdx > 0) {
    return [line.slice(0, commaIdx), line.slice(commaIdx + 1)];
  }

  return null;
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

  const lines = splitCardsRespectingQuotes(rawText, normalizedCardSep);
  const result: ImportedCardDraft[] = [];

  for (const line of lines) {
    const sepIndex = findUnquotedSeparatorIndex(line, normalizedTermSep);
    if (sepIndex === -1) {
      const fallback = splitLineFallback(line);
      if (fallback) {
        const term = unquoteCsvField(fallback[0]);
        const definition = unquoteCsvField(fallback[1]);
        if (term && definition) {
          result.push({ term, definition });
        }
      }
      continue;
    }

    const term = unquoteCsvField(line.slice(0, sepIndex));
    const definition = unquoteCsvField(line.slice(sepIndex + normalizedTermSep.length));
    if (term && definition) {
      result.push({ term, definition });
    }
  }

  return result;
}
