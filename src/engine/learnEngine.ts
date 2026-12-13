import {
  CardMemory,
  CardProgress,
  Flashcard,
  FlashcardSet,
  GeneratedQuestion,
  QuestionOption,
  QuestionType,
  StudyMode,
  StudyOptions,
  StudySession,
  TaskType,
} from '../types';
import { extractParenthesesHints, splitMeanings } from '../utils/textParser';
import { memoryKey } from '../utils/storage';

export const DEFAULT_STUDY_OPTIONS: StudyOptions = {
  uiLanguage: 'en',
  theme: 'dark',
  accentColor: 'indigo',
  shuffle: true,
  starredOnly: false,
  soundEffects: true,
  ttsEnabled: true,
  ttsAutoPlay: false,
  ttsAutoPlayAnswer: false,
  enabledTasks: {
    choice: true,
    written: true,
    flashcard: false,
  },
  taskOrder: ['choice', 'written', 'flashcard'],
  randomTaskOrder: false,
  multipleMeanings: true,
  multipleMeaningsChoiceMode: 'single_meaning',
  answerDirection: 'definition',
  showImagesInPrompt: true,
  showImagesInOptions: true,
  gradingStrictness: 'moderate',
  retypeOnMistake: true,
  roundSize: 7,
  includeProblemReinforcement: true,
};

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickPromptAndAnswerSides(direction: StudyOptions['answerDirection']): {
  promptSide: 'term' | 'definition';
  answerSide: 'term' | 'definition';
} {
  if (direction === 'term') {
    return { promptSide: 'definition', answerSide: 'term' };
  }
  if (direction === 'definition') {
    return { promptSide: 'term', answerSide: 'definition' };
  }
  const showTerm = Math.random() < 0.5;
  return showTerm
    ? { promptSide: 'term', answerSide: 'definition' }
    : { promptSide: 'definition', answerSide: 'term' };
}

export function getActiveTaskOrder(options: StudyOptions): TaskType[] {
  const ordered = options.taskOrder.filter((t) => options.enabledTasks[t]);
  if (ordered.length > 0) return ordered;
  const fallback = (['choice', 'written', 'flashcard'] as TaskType[]).filter(
    (t) => options.enabledTasks[t]
  );
  return fallback.length > 0 ? fallback : ['choice', 'written'];
}

function pickQuestionType(
  level: 0 | 1 | 2,
  options: StudyOptions,
  mode: StudyMode
): QuestionType {
  if (mode === 'write') return 'written';
  if (mode === 'spell') return 'spell';

  const activeOrder = getActiveTaskOrder(options);
  if (options.randomTaskOrder) {
    return activeOrder[Math.floor(Math.random() * activeOrder.length)];
  }

  if (level === 0) {
    return activeOrder[0];
  }
  // Level 1 (or reinforcement check) uses the second task in user's configured order, or first if only one enabled
  return activeOrder[1] ?? activeOrder[0];
}

function buildChoiceOptions(
  card: Flashcard,
  allCards: Flashcard[],
  answerSide: 'term' | 'definition',
  options: StudyOptions
): QuestionOption[] {
  const correctRaw = answerSide === 'definition' ? card.definition : card.term;
  const { cleanText: correctClean } = extractParenthesesHints(correctRaw);
  const meanings = options.multipleMeanings ? splitMeanings(correctRaw) : [correctClean];

  // Pick correct display text according to multiplicity setting
  const correctDisplay =
    options.multipleMeanings &&
    options.multipleMeaningsChoiceMode === 'single_meaning' &&
    meanings.length > 1
      ? meanings[Math.floor(Math.random() * meanings.length)]
      : correctRaw;

  // Exclude any distractor that overlaps with any valid meaning of this card
  const forbiddenSet = new Set(
    [correctClean.toLowerCase(), ...meanings.map((m) => m.toLowerCase())]
  );

  const distractorPool = shuffleArray(
    allCards.filter((c) => {
      if (c.id === card.id) return false;
      const text = answerSide === 'definition' ? c.definition : c.term;
      const clean = extractParenthesesHints(text).cleanText.toLowerCase();
      if (forbiddenSet.has(clean)) return false;
      if (options.multipleMeanings) {
        const otherMeanings = splitMeanings(text).map((m) => m.toLowerCase());
        if (otherMeanings.some((m) => forbiddenSet.has(m))) return false;
      }
      return true;
    })
  );

  const uniqueDistractors: { id: string; text: string; imageUrl?: string }[] = [];
  const seen = new Set<string>(forbiddenSet);

  for (const candidate of distractorPool) {
    const raw = answerSide === 'definition' ? candidate.definition : candidate.term;
    const candidateMeanings = options.multipleMeanings
      ? splitMeanings(raw)
      : [extractParenthesesHints(raw).cleanText];

    const displayText =
      options.multipleMeanings &&
      options.multipleMeaningsChoiceMode === 'single_meaning' &&
      candidateMeanings.length > 1
        ? candidateMeanings[0]
        : raw;

    const norm = extractParenthesesHints(displayText).cleanText.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      uniqueDistractors.push({
        id: `opt-${candidate.id}`,
        text: displayText,
        imageUrl: options.showImagesInOptions ? candidate.imageUrl : undefined,
      });
    }
    if (uniqueDistractors.length === 3) break;
  }

  const choiceOptions: QuestionOption[] = [
    {
      id: `opt-${card.id}`,
      text: correctDisplay,
      imageUrl: options.showImagesInOptions ? card.imageUrl : undefined,
      isCorrect: true,
    },
    ...uniqueDistractors.map((d) => ({ ...d, isCorrect: false })),
  ];

  return shuffleArray(choiceOptions);
}

export function generateQuestionForCard(
  card: Flashcard,
  allCards: Flashcard[],
  level: 0 | 1 | 2,
  options: StudyOptions,
  mode: StudyMode,
  isReinforcement = false
): GeneratedQuestion {
  const { promptSide, answerSide } =
    mode === 'spell'
      ? { promptSide: 'term' as const, answerSide: 'term' as const }
      : pickPromptAndAnswerSides(options.answerDirection);

  const promptRaw = promptSide === 'term' ? card.term : card.definition;
  const expectedRaw = answerSide === 'definition' ? card.definition : card.term;

  const parsedPrompt = extractParenthesesHints(promptRaw);
  const parsedExpected = extractParenthesesHints(expectedRaw);

  const promptMeanings = options.multipleMeanings ? splitMeanings(promptRaw) : [parsedPrompt.cleanText];
  const expectedMeanings = options.multipleMeanings
    ? splitMeanings(expectedRaw)
    : [parsedExpected.cleanText];

  const type = pickQuestionType(level, options, mode);

  const questionOptions =
    type === 'choice' ? buildChoiceOptions(card, allCards, answerSide, options) : undefined;

  return {
    id: `q-${card.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    card,
    type,
    promptSide,
    answerSide,
    promptText: parsedPrompt.cleanText,
    promptHints: parsedPrompt.hints,
    promptMeanings,
    promptImageUrl: options.showImagesInPrompt ? card.imageUrl : undefined,
    expectedAnswer: expectedRaw,
    expectedCleanAnswer: parsedExpected.cleanText,
    expectedHints: parsedExpected.hints,
    expectedMeanings,
    options: questionOptions,
    isReinforcement,
  };
}

export function getEligibleCards(
  set: FlashcardSet,
  options: StudyOptions,
  mode: StudyMode,
  memory: Record<string, CardMemory> = {},
  now = Date.now()
): Flashcard[] {
  const base = options.starredOnly ? set.cards.filter((c) => c.starred) : set.cards;
  if (mode !== 'review') return base;

  const dueOrProblem = base.filter((c) => {
    const rec = memory[memoryKey(set.id, c.id)];
    return rec && (rec.nextReviewAt <= now || rec.lapses > 0);
  });

  if (dueOrProblem.length > 0) {
    // Sort highest lapses / oldest review first
    return [...dueOrProblem].sort((a, b) => {
      const ra = memory[memoryKey(set.id, a.id)];
      const rb = memory[memoryKey(set.id, b.id)];
      return (rb?.lapses ?? 0) - (ra?.lapses ?? 0) || (ra?.nextReviewAt ?? 0) - (rb?.nextReviewAt ?? 0);
    });
  }

  return base;
}

/**
 * Builds a round of up to roundSize cards.
 * Solves the "150-card 0% issue" by promoting level-1 cards to level-2 in every round
 * alongside new level-0 cards, and silently injecting problem reinforcement cards.
 */
export function buildRoundQueue(
  eligibleCards: Flashcard[],
  allCards: Flashcard[],
  progressMap: Record<string, CardProgress>,
  options: StudyOptions,
  mode: StudyMode,
  setId: string,
  memory: Record<string, CardMemory> = {},
  roundNumber = 1
): GeneratedQuestion[] {
  const roundSize = Math.max(1, options.roundSize);
  const unmastered = eligibleCards.filter((card) => (progressMap[card.id]?.level ?? 0) < 2);
  if (unmastered.length === 0) return [];

  const level1 = unmastered.filter((c) => (progressMap[c.id]?.level ?? 0) === 1);
  const level0 = unmastered.filter((c) => (progressMap[c.id]?.level ?? 0) === 0);

  // Sort level 0 so cards with recent mistakes or historical lapses appear earlier
  const sortedLevel0 = options.shuffle
    ? shuffleArray(level0).sort((a, b) => {
        const ma = (progressMap[a.id]?.mistakes ?? 0) + (memory[memoryKey(setId, a.id)]?.lapses ?? 0);
        const mb = (progressMap[b.id]?.mistakes ?? 0) + (memory[memoryKey(setId, b.id)]?.lapses ?? 0);
        // Only boost cards that actually have problems (> 0)
        return (mb > 0 ? 1 : 0) - (ma > 0 ? 1 : 0);
      })
    : level0;

  const orderedLevel1 = options.shuffle ? shuffleArray(level1) : level1;

  // Reserve up to 1 slot for a silent reinforcement check on a previously mastered problem card
  let reinforcementCard: Flashcard | null = null;
  if (
    options.includeProblemReinforcement &&
    roundNumber >= 2 &&
    mode === 'learn' &&
    roundSize >= 4
  ) {
    const masteredProblemCards = eligibleCards.filter((c) => {
      if ((progressMap[c.id]?.level ?? 0) !== 2) return false;
      const hadMistake = (progressMap[c.id]?.mistakes ?? 0) > 0;
      const hadLapse = (memory[memoryKey(setId, c.id)]?.lapses ?? 0) > 0;
      return hadMistake || hadLapse;
    });
    if (masteredProblemCards.length > 0 && Math.random() < 0.65) {
      reinforcementCard =
        masteredProblemCards[Math.floor(Math.random() * masteredProblemCards.length)];
    }
  }

  const targetCoreCount = reinforcementCard ? roundSize - 1 : roundSize;

  // Key pacing rule: take up to ~65% level-1 cards so mastery advances every round from Round 2+
  const maxLevel1Slots = Math.max(1, Math.ceil(targetCoreCount * 0.65));
  const pickedLevel1 = orderedLevel1.slice(0, maxLevel1Slots);
  const remainingSlots = Math.max(0, targetCoreCount - pickedLevel1.length);
  const pickedLevel0 = sortedLevel0.slice(0, remainingSlots);

  // If fewer level-0 cards remain, fill remaining slots with more level-1 cards
  const extraLevel1 =
    pickedLevel1.length + pickedLevel0.length < targetCoreCount
      ? orderedLevel1.slice(
          pickedLevel1.length,
          pickedLevel1.length + (targetCoreCount - pickedLevel1.length - pickedLevel0.length)
        )
      : [];

  const coreCards = [...pickedLevel1, ...extraLevel1, ...pickedLevel0];
  const finalCoreCards = options.shuffle ? shuffleArray(coreCards) : coreCards;

  const questions = finalCoreCards.map((card) => {
    const level = progressMap[card.id]?.level ?? 0;
    return generateQuestionForCard(card, allCards, level, options, mode, false);
  });

  if (reinforcementCard) {
    const rq = generateQuestionForCard(reinforcementCard, allCards, 1, options, mode, true);
    const pos = Math.floor(Math.random() * (questions.length + 1));
    questions.splice(pos, 0, rq);
  }

  return questions;
}

export function createStudySession(
  set: FlashcardSet,
  options: StudyOptions,
  mode: StudyMode,
  memory: Record<string, CardMemory> = {}
): StudySession {
  const eligible = getEligibleCards(set, options, mode, memory);
  const progressMap: Record<string, CardProgress> = {};

  for (const card of eligible) {
    progressMap[card.id] = {
      cardId: card.id,
      level: 0,
      attempts: 0,
      mistakes: 0,
    };
  }

  const queue = buildRoundQueue(
    eligible,
    set.cards,
    progressMap,
    options,
    mode,
    set.id,
    memory,
    1
  );

  return {
    setId: set.id,
    mode,
    roundNumber: 1,
    phase: queue.length === 0 ? 'completed' : 'studying',
    progressMap,
    queue,
    currentIndex: 0,
    roundHistory: [],
    totalQuestionsAnswered: 0,
    activeCardIds: eligible.map((c) => c.id),
    elapsedMs: 0,
    questionTimingsMs: [],
    savedAt: Date.now(),
  };
}

export function submitQuestionAnswer(
  session: StudySession,
  set: FlashcardSet,
  options: StudyOptions,
  isCorrect: boolean,
  userAnswer?: string,
  durationMs?: number
): StudySession {
  const currentQuestion = session.queue[session.currentIndex];
  if (!currentQuestion) return session;

  const cardId = currentQuestion.card.id;
  const prevProgress = session.progressMap[cardId] ?? {
    cardId,
    level: 0 as const,
    attempts: 0,
    mistakes: 0,
  };

  let nextLevel: 0 | 1 | 2;
  if (isCorrect) {
    if (session.mode === 'write' || session.mode === 'spell') {
      nextLevel = 2;
    } else if (currentQuestion.isReinforcement && prevProgress.level === 2) {
      nextLevel = 2;
    } else {
      nextLevel = prevProgress.level === 0 ? 1 : 2;
    }
  } else {
    nextLevel = 0;
  }

  const updatedProgress: Record<string, CardProgress> = {
    ...session.progressMap,
    [cardId]: {
      ...prevProgress,
      level: nextLevel,
      attempts: prevProgress.attempts + 1,
      mistakes: prevProgress.mistakes + (isCorrect ? 0 : 1),
      lastResult: isCorrect ? 'correct' : 'incorrect',
    },
  };

  const updatedQueue = [...session.queue];

  if (!isCorrect) {
    const alreadyPendingAhead = updatedQueue
      .slice(session.currentIndex + 1)
      .some((q) => q.card.id === cardId);

    if (!alreadyPendingAhead) {
      const retryQuestion = generateQuestionForCard(
        currentQuestion.card,
        set.cards,
        0,
        options,
        session.mode,
        false
      );
      const insertAt = Math.min(updatedQueue.length, session.currentIndex + 3);
      updatedQueue.splice(insertAt, 0, retryQuestion);
    }
  }

  const nextIndex = session.currentIndex + 1;
  const roundHistory = [
    ...session.roundHistory,
    {
      cardId,
      questionType: currentQuestion.type,
      isCorrect,
      userAnswer,
      durationMs,
    },
  ];

  const allMastered = session.activeCardIds.every((id) => updatedProgress[id]?.level === 2);

  let nextPhase = session.phase;
  if (nextIndex >= updatedQueue.length) {
    nextPhase = allMastered ? 'completed' : 'round_summary';
  }

  const timings =
    typeof durationMs === 'number' && durationMs > 300
      ? [...session.questionTimingsMs.slice(-24), Math.min(durationMs, 35000)]
      : session.questionTimingsMs;

  return {
    ...session,
    progressMap: updatedProgress,
    queue: updatedQueue,
    currentIndex: nextIndex,
    roundHistory,
    totalQuestionsAnswered: session.totalQuestionsAnswered + 1,
    phase: nextPhase,
    questionTimingsMs: timings,
    savedAt: Date.now(),
  };
}

export function startNextRound(
  session: StudySession,
  set: FlashcardSet,
  options: StudyOptions,
  memory: Record<string, CardMemory> = {}
): StudySession {
  const eligible = set.cards.filter((c) => session.activeCardIds.includes(c.id));
  const nextRound = session.roundNumber + 1;
  const queue = buildRoundQueue(
    eligible,
    set.cards,
    session.progressMap,
    options,
    session.mode,
    set.id,
    memory,
    nextRound
  );

  if (queue.length === 0) {
    return {
      ...session,
      phase: 'completed',
      savedAt: Date.now(),
    };
  }

  return {
    ...session,
    roundNumber: nextRound,
    phase: 'studying',
    queue,
    currentIndex: 0,
    roundHistory: [],
    savedAt: Date.now(),
  };
}

export function getSessionStats(session: StudySession) {
  const total = session.activeCardIds.length;
  let mastered = 0;
  let familiar = 0;
  let remaining = 0;
  let remainingPasses = 0;

  for (const id of session.activeCardIds) {
    const lvl = session.progressMap[id]?.level ?? 0;
    if (lvl === 2) {
      mastered++;
    } else if (lvl === 1) {
      familiar++;
      remainingPasses += 1;
    } else {
      remaining++;
      remainingPasses += session.mode === 'write' || session.mode === 'spell' ? 1 : 2;
    }
  }

  const avgMs =
    session.questionTimingsMs.length > 0
      ? session.questionTimingsMs.reduce((a, b) => a + b, 0) / session.questionTimingsMs.length
      : 6500;

  const estimatedRemainingMs = Math.round(remainingPasses * avgMs);

  return {
    total,
    mastered,
    familiar,
    remaining,
    remainingPasses,
    estimatedRemainingMs,
    percentMastered: total > 0 ? Math.round((mastered / total) * 100) : 0,
  };
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
