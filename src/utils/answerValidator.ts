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

export type MatchQuality = 'exact' | 'approximate';
export type ValidationReasonKey = 'diacritics' | 'typo' | 'partial' | 'loose' | 'keywords';

export interface ValidationResult {
  isCorrect: boolean;
  matchQuality?: MatchQuality;
  reasonKey?: ValidationReasonKey;
  reason?: string;
}

function getModerateMaxDistance(len: number): number {
  if (len <= 3) return 0;
  if (len <= 7) return 1;
  return 2;
}

function matchMeaningParts(
  inputParts: string[],
  targetMeanings: string[],
  strictness: GradingStrictness
): ValidationResult | null {
  if (inputParts.length < 2 || targetMeanings.length < 2 || inputParts.length > targetMeanings.length) {
    return null;
  }

  const used = new Set<number>();
  let allExact = true;
  let worstReasonKey: ValidationReasonKey = 'diacritics';

  for (const part of inputParts) {
    const partStrict = normalizeStrict(part);
    const partMod = normalizeModerate(part);
    if (!partStrict) return null;

    let matchedIdx = -1;
    let matchedExact = false;
    let matchedReason: ValidationReasonKey = 'diacritics';

    // Prefer exact match first
    for (let i = 0; i < targetMeanings.length; i++) {
      if (used.has(i)) continue;
      if (partStrict === normalizeStrict(targetMeanings[i])) {
        matchedIdx = i;
        matchedExact = true;
        break;
      }
    }

    if (matchedIdx === -1 && strictness !== 'strict') {
      // Diacritic-insensitive match
      for (let i = 0; i < targetMeanings.length; i++) {
        if (used.has(i)) continue;
        if (partMod === normalizeModerate(targetMeanings[i])) {
          matchedIdx = i;
          matchedReason = 'diacritics';
          break;
        }
      }
    }

    if (matchedIdx === -1 && strictness !== 'strict') {
      // Minor typo match
      for (let i = 0; i < targetMeanings.length; i++) {
        if (used.has(i)) continue;
        const candMod = normalizeModerate(targetMeanings[i]);
        const maxDist =
          strictness === 'loose'
            ? candMod.length <= 3
              ? 1
              : Math.max(2, Math.floor(candMod.length * 0.3))
            : getModerateMaxDistance(candMod.length);
        if (levenshteinDistance(partMod, candMod) <= maxDist) {
          matchedIdx = i;
          matchedReason = 'typo';
          break;
        }
      }
    }

    if (matchedIdx === -1) return null;
    used.add(matchedIdx);
    if (!matchedExact) {
      allExact = false;
      if (matchedReason === 'typo') worstReasonKey = 'typo';
    }
  }

  if (allExact) {
    return { isCorrect: true, matchQuality: 'exact' };
  }
  return {
    isCorrect: true,
    matchQuality: 'approximate',
    reasonKey: worstReasonKey,
    reason:
      worstReasonKey === 'typo'
        ? 'Zaakceptowano drobną literówkę'
        : 'Zaakceptowano bez znaków diakrytycznych',
  };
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

  const meanings = multipleMeanings
    ? splitMeanings(expectedRaw)
    : [extractParenthesesHints(expectedRaw).cleanText];
  const fullNormalizedStrict = normalizeStrict(expectedRaw);
  const inputStrict = normalizeStrict(trimmedInput);
  const inputMeanings = multipleMeanings ? splitMeanings(trimmedInput) : [];

  // 1. Exact matches (case, punctuation, and (...) hints ignored)
  if (inputStrict === fullNormalizedStrict) {
    return { isCorrect: true, matchQuality: 'exact' };
  }
  if (multipleMeanings && meanings.length > 1) {
    for (const meaning of meanings) {
      if (inputStrict === normalizeStrict(meaning)) {
        return { isCorrect: true, matchQuality: 'exact' };
      }
    }
    const multiExact = matchMeaningParts(inputMeanings, meanings, 'strict');
    if (multiExact) {
      return multiExact;
    }
  }

  if (strictness === 'strict') {
    return { isCorrect: false, reason: 'Wymagane dokładne dopasowanie' };
  }

  const inputMod = normalizeModerate(trimmedInput);
  const fullMod = normalizeModerate(expectedRaw);
  const candidates =
    multipleMeanings && meanings.length > 1 ? [fullMod, ...meanings.map(normalizeModerate)] : [fullMod];

  // 2. Diacritic-insensitive match (marked approximate so user sees exact accents)
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (inputMod === candidate) {
      return {
        isCorrect: true,
        matchQuality: 'approximate',
        reasonKey: 'diacritics',
        reason: 'Zaakceptowano bez znaków diakrytycznych',
      };
    }
  }

  // 3. Moderate mode: typos or multi-meaning combinations
  if (strictness === 'moderate') {
    if (multipleMeanings && meanings.length > 1) {
      const multiMod = matchMeaningParts(inputMeanings, meanings, 'moderate');
      if (multiMod) return multiMod;
    }

    for (const candidate of candidates) {
      if (!candidate) continue;
      const dist = levenshteinDistance(inputMod, candidate);
      if (dist <= getModerateMaxDistance(candidate.length)) {
        return {
          isCorrect: true,
          matchQuality: 'approximate',
          reasonKey: 'typo',
          reason: 'Zaakceptowano drobną literówkę',
        };
      }
    }
    return { isCorrect: false, reason: 'Zbyt duża różnica względem poprawnej odpowiedzi' };
  }

  // 4. Loose mode
  if (multipleMeanings && meanings.length > 1) {
    const multiLoose = matchMeaningParts(inputMeanings, meanings, 'loose');
    if (multiLoose) return multiLoose;
  }

  for (const candidate of candidates) {
    if (!candidate) continue;

    if (
      inputMod.length >= 4 &&
      (candidate.includes(inputMod) || inputMod.includes(candidate)) &&
      Math.min(inputMod.length, candidate.length) / Math.max(inputMod.length, candidate.length) >= 0.5
    ) {
      return {
        isCorrect: true,
        matchQuality: 'approximate',
        reasonKey: 'partial',
        reason: 'Zaakceptowano częściowe dopasowanie',
      };
    }

    const maxLooseDist = candidate.length <= 3 ? 1 : Math.max(2, Math.floor(candidate.length * 0.3));
    if (levenshteinDistance(inputMod, candidate) <= maxLooseDist) {
      return {
        isCorrect: true,
        matchQuality: 'approximate',
        reasonKey: 'loose',
        reason: 'Zaakceptowano w trybie luźnym',
      };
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
        return {
          isCorrect: true,
          matchQuality: 'approximate',
          reasonKey: 'keywords',
          reason: 'Zaakceptowano słowa kluczowe',
        };
      }
    }
  }

  return { isCorrect: false, reason: 'Odpowiedź nie pasuje do słów kluczowych' };
}
