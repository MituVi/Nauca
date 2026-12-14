export type UiLanguage = 'pl' | 'en' | 'fr' | 'de' | 'es' | 'ko';

export type ThemeMode = 'dark' | 'light';

export type AccentColor = 'indigo' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan';

export interface Flashcard {
  id: string;
  term: string;
  definition: string;
  starred: boolean;
  imageUrl?: string;
}

export interface FlashcardSet {
  id: string;
  title: string;
  description: string;
  termLang?: string;
  definitionLang?: string;
  isPrivate?: boolean;
  customOptions?: StudyOptions;
  cards: Flashcard[];
  createdAt: number;
  updatedAt: number;
}

export type StudyMode = 'learn' | 'write' | 'spell' | 'review' | 'game';

export type TaskType = 'choice' | 'written' | 'flashcard';

export type QuestionType = 'choice' | 'written' | 'flashcard' | 'spell';

export type AnswerDirection = 'definition' | 'term' | 'both';

export type GradingStrictness = 'strict' | 'moderate' | 'loose';

export type MultipleMeaningsChoiceMode = 'single_meaning' | 'all_meanings';

export interface StudyOptions {
  uiLanguage: UiLanguage;
  theme: ThemeMode;
  accentColor: AccentColor;
  shuffle: boolean;
  starredOnly: boolean;
  soundEffects: boolean;
  ttsEnabled: boolean;
  ttsAutoPlay: boolean;
  ttsAutoPlayAnswer: boolean;
  enabledTasks: {
    choice: boolean;
    written: boolean;
    flashcard: boolean;
  };
  /** Progression order from stage 1 to later stages */
  taskOrder: TaskType[];
  randomTaskOrder: boolean;
  multipleMeanings: boolean;
  multipleMeaningsChoiceMode: MultipleMeaningsChoiceMode;
  answerDirection: AnswerDirection;
  showImagesInPrompt: boolean;
  showImagesInOptions: boolean;
  gradingStrictness: GradingStrictness;
  retypeOnMistake: boolean;
  roundSize: number;
  includeProblemReinforcement: boolean;
}

export interface CardProgress {
  cardId: string;
  /** 0 = new / reset after mistake, 1 = passed stage 1 (familiar), 2 = mastered */
  level: 0 | 1 | 2;
  attempts: number;
  mistakes: number;
  lastResult?: 'correct' | 'incorrect';
}

/** Persistent cross-session memory per user & card */
export interface CardMemory {
  cardId: string;
  setId: string;
  lapses: number;
  streak: number;
  easeFactor: number;
  intervalDays: number;
  nextReviewAt: number;
  lastReviewedAt: number;
}

export interface QuestionOption {
  id: string;
  text: string;
  imageUrl?: string;
  isCorrect: boolean;
}

export interface GeneratedQuestion {
  id: string;
  card: Flashcard;
  type: QuestionType;
  /** Which side is shown as the prompt */
  promptSide: 'term' | 'definition';
  /** Which side the user must answer with */
  answerSide: 'term' | 'definition';
  promptText: string;
  promptHints: string[];
  promptMeanings: string[];
  promptImageUrl?: string;
  expectedAnswer: string;
  expectedCleanAnswer: string;
  expectedHints: string[];
  expectedMeanings: string[];
  options?: QuestionOption[];
  isReinforcement?: boolean;
}

export type SessionPhase = 'studying' | 'round_summary' | 'completed';

export interface RoundHistoryItem {
  cardId: string;
  questionType: QuestionType;
  isCorrect: boolean;
  userAnswer?: string;
  durationMs?: number;
}

export interface StudySession {
  setId: string;
  mode: StudyMode;
  roundNumber: number;
  phase: SessionPhase;
  progressMap: Record<string, CardProgress>;
  queue: GeneratedQuestion[];
  currentIndex: number;
  roundHistory: RoundHistoryItem[];
  totalQuestionsAnswered: number;
  activeCardIds: string[];
  elapsedMs: number;
  questionTimingsMs: number[];
  savedAt: number;
}

export interface UserStats {
  totalAnswered: number;
  totalCorrect: number;
  totalTimeMs: number;
  setsCompleted: number;
  bestMatchTimesMs: Record<string, number>;
  dailyGoal: number;
  activityByDate: Record<string, number>;
}

export interface UserProfile {
  id: string;
  name: string;
  avatarColor: string;
  createdAt: number;
  stats: UserStats;
  optionsUpdatedAt?: number;
  dailyGoalUpdatedAt?: number;
  hasPassword?: boolean;
  passwordSalt?: string;
  passwordVerifier?: string;
}
