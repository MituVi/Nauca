import { extractParenthesesHints } from './textParser';

export interface LanguageOption {
  code: string;
  label: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'auto', label: 'Automatycznie (wykryj)' },
  { code: 'en-US', label: 'Angielski (US)' },
  { code: 'en-GB', label: 'Angielski (UK)' },
  { code: 'pl-PL', label: 'Polski' },
  { code: 'de-DE', label: 'Niemiecki' },
  { code: 'es-ES', label: 'Hiszpański' },
  { code: 'fr-FR', label: 'Francuski' },
  { code: 'it-IT', label: 'Włoski' },
  { code: 'pt-PT', label: 'Portugalski' },
  { code: 'uk-UA', label: 'Ukraiński' },
  { code: 'ja-JP', label: 'Japoński' },
  { code: 'ko-KR', label: 'Koreański' },
];

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeech(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }
}

export function detectLanguage(text: string, hintLang?: string): string {
  if (hintLang && hintLang !== 'auto') return hintLang;

  // Polish
  if (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text)) return 'pl-PL';
  // German
  if (/[äöüßÄÖÜ]/.test(text)) return 'de-DE';
  // French
  if (/[àâæçéèêëîïôœùûüÿÀÂÆÇÉÈÊËÎÏÔŒÙÛÜŸ]/.test(text)) return 'fr-FR';
  // Spanish
  if (/[ñáéíóúü¿¡Ñ]/.test(text)) return 'es-ES';
  // Cyrillic (Ukrainian / Russian)
  if (/[іїєґІЇЄҐ]/.test(text)) return 'uk-UA';
  if (/[а-яА-ЯёЁ]/.test(text)) return 'uk-UA';
  // Japanese (Hiragana / Katakana / Kanji)
  if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(text)) return 'ja-JP';
  // Korean (Hangul)
  if (/[\uac00-\ud7af]/.test(text)) return 'ko-KR';

  return 'en-US';
}

function findBestVoice(lang: string): SpeechSynthesisVoice | undefined {
  if (!isSpeechSupported()) return undefined;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return undefined;

  const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  if (exact) return exact;

  const base = lang.split('-')[0].toLowerCase();
  return voices.find((v) => v.lang.toLowerCase().startsWith(base));
}

export function speakText(text: string, langHint?: string, rate = 0.98): void {
  if (!isSpeechSupported() || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const { cleanText } = extractParenthesesHints(text);
    const resolvedLang = detectLanguage(cleanText, langHint);
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = resolvedLang;
    const voice = findBestVoice(resolvedLang);
    if (voice) {
      utterance.voice = voice;
    }
    utterance.rate = rate;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors
  }
}
