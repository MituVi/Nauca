import { GradingStrictness } from '../types';
import { extractParenthesesHints, splitMeanings } from './textParser';

export function removeDiacritics(str: string): string {
  return str
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeStrict(str: string): string {
  const { cleanText } = extractParenthesesHints(str);
  return cleanText
    .toLowerCase()
    .replace(/[.,!?;:'"„”«»\-–\u2014_/\\()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeModerate(str: string): string {
  return removeDiacritics(normalizeStrict(str));
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

export interface ValidationResult {
  isCorrect: boolean;
  reason?: string;
}

function getModerateMaxDistance(len: number): number {
  if (len <= 3) return 0;
  if (len <= 7) return 1;
  return 2;
}

export function validateWrittenAnswer(
  userInput: string,
  expectedRaw: string,
  strictness: GradingStrictness,
  multipleMeanings = true
): ValidationResult {
  const trimmedInput = userInput.trim();
  if (!trimmedInput) {
    return { isCorrect: false, reason: 'Brak odpowiedzi' };
  }

  const meanings = multipleMeanings ? splitMeanings(expectedRaw) : [extractParenthesesHints(expectedRaw).cleanText];
  const fullNormalizedStrict = normalizeStrict(expectedRaw);
  const inputStrict = normalizeStrict(trimmedInput);

  if (strictness === 'strict') {
    if (inputStrict === fullNormalizedStrict) {
      return { isCorrect: true };
    }
    if (multipleMeanings && meanings.length > 1) {
      for (const meaning of meanings) {
        if (inputStrict === normalizeStrict(meaning)) {
          return { isCorrect: true };
        }
      }
    }
    return { isCorrect: false, reason: 'Wymagane dokładne dopasowanie' };
  }

  const inputMod = normalizeModerate(trimmedInput);
  const fullMod = normalizeModerate(expectedRaw);

  if (strictness === 'moderate') {
    const candidates =
      multipleMeanings && meanings.length > 1 ? [fullMod, ...meanings.map(normalizeModerate)] : [fullMod];
    for (const candidate of candidates) {
      if (!candidate) continue;
      if (inputMod === candidate) {
        return { isCorrect: true };
      }
      const dist = levenshteinDistance(inputMod, candidate);
      if (dist <= getModerateMaxDistance(candidate.length)) {
        return { isCorrect: true, reason: dist > 0 ? 'Zaakceptowano drobną literówkę' : undefined };
      }
    }
    return { isCorrect: false, reason: 'Zbyt duża różnica względem poprawnej odpowiedzi' };
  }

  // Loose mode
  const candidates =
    multipleMeanings && meanings.length > 1 ? [fullMod, ...meanings.map(normalizeModerate)] : [fullMod];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (inputMod === candidate) {
      return { isCorrect: true };
    }

    if (
      inputMod.length >= 4 &&
      (candidate.includes(inputMod) || inputMod.includes(candidate)) &&
      Math.min(inputMod.length, candidate.length) / Math.max(inputMod.length, candidate.length) >= 0.5
    ) {
      return { isCorrect: true, reason: 'Zaakceptowano częściowe dopasowanie' };
    }

    const maxLooseDist = candidate.length <= 3 ? 1 : Math.max(2, Math.floor(candidate.length * 0.3));
    if (levenshteinDistance(inputMod, candidate) <= maxLooseDist) {
      return { isCorrect: true, reason: 'Zaakceptowano w trybie luźnym' };
    }

    const inputTokens = inputMod.split(' ').filter((t) => t.length >= 2);
    const candidateTokens = candidate.split(' ').filter((t) => t.length >= 2);
    if (inputTokens.length > 0 && candidateTokens.length > 0) {
      let matched = 0;
      for (const ct of candidateTokens) {
        if (inputTokens.some((it) => it === ct || (ct.length >= 4 && levenshteinDistance(it, ct) <= 1))) {
          matched++;
        }
      }
      if (matched / candidateTokens.length >= 0.5) {
        return { isCorrect: true, reason: 'Zaakceptowano słowa kluczowe' };
      }
    }
  }

  return { isCorrect: false, reason: 'Odpowiedź nie pasuje do słów kluczowych' };
}
