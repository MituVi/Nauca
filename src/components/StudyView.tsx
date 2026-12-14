import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Brain,
  CheckCircle2,
  Clock,
  Ear,
  Gamepad2,
  History,
  Keyboard,
  Layers,
  RotateCcw,
  Settings,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  FlashcardSet,
  StudyMode,
  StudyOptions,
  StudySession,
} from '../types';
import {
  formatDuration,
  getSessionStats,
  startNextRound,
  submitQuestionAnswer,
} from '../engine/learnEngine';
import { validateWrittenAnswer } from '../utils/answerValidator';
import { playCorrectSound, playIncorrectSound, playRoundCompleteSound } from '../utils/sound';
import { speakText, stopSpeech } from '../utils/speech';
import { t } from '../i18n/translations';

interface StudyViewProps {
  set: FlashcardSet;
  session: StudySession;
  options: StudyOptions;
  onUpdateSession: (next: StudySession) => void;
  onRecordAnswer: (cardId: string, isCorrect: boolean, durationMs: number) => void;
  onChangeMode: (mode: StudyMode) => void;
  onToggleStar: (cardId: string) => void;
  onOpenOptions: () => void;
  onToggleSound: () => void;
  onRestart: (starredOnlyOverride?: boolean) => void;
  onBackToLibrary: () => void;
  onOpenDiploma: (elapsedMs: number, accuracyPercent: number) => void;
}

export const StudyView: React.FC<StudyViewProps> = ({
  set,
  session,
  options,
  onUpdateSession,
  onRecordAnswer,
  onChangeMode,
  onToggleStar,
  onOpenOptions,
  onToggleSound,
  onRestart,
  onBackToLibrary,
  onOpenDiploma,
}) => {
  const lang = options.uiLanguage;
  const currentQuestion = session.queue[session.currentIndex];
  const stats = getSessionStats(session);

  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [writtenInput, setWrittenInput] = useState('');
  const [retypeInput, setRetypeInput] = useState('');
  const [isFlipped, setIsFlipped] = useState(false);
  const [feedback, setFeedback] = useState<{
    submitted: boolean;
    isCorrect: boolean;
    isApproximate: boolean;
    message?: string;
    detailReason?: string;
    requiresRetype: boolean;
    retypeCompleted: boolean;
  } | null>(null);
  const [retypeError, setRetypeError] = useState(false);
  const [shake, setShake] = useState(false);

  const writtenRef = useRef<HTMLInputElement>(null);
  const retypeRef = useRef<HTMLInputElement>(null);
  const questionStartRef = useRef<number>(Date.now());
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeDx, setSwipeDx] = useState(0);

  // Live active timer while studying
  useEffect(() => {
    if (session.phase !== 'studying') return;
    const timer = window.setInterval(() => {
      const s = sessionRef.current;
      if (s.phase === 'studying') {
        onUpdateSession({ ...s, elapsedMs: s.elapsedMs + 1000 });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.phase]);

  // Reset per-question state when question changes
  useEffect(() => {
    setSelectedOptionIds([]);
    setWrittenInput('');
    setRetypeInput('');
    setIsFlipped(false);
    setFeedback(null);
    setRetypeError(false);
    setShake(false);
    questionStartRef.current = Date.now();

    if (currentQuestion) {
      if (
        options.ttsEnabled &&
        (options.ttsAutoPlay || currentQuestion.type === 'spell')
      ) {
        const ttsLang =
          currentQuestion.promptSide === 'term' ? set.termLang : set.definitionLang;
        speakText(currentQuestion.promptText, ttsLang);
      }
      if (currentQuestion.type === 'written' || currentQuestion.type === 'spell') {
        setTimeout(() => writtenRef.current?.focus(), 60);
      }
    }

    return () => {
      stopSpeech();
    };
  }, [currentQuestion?.id]);

  // Play round complete sound
  useEffect(() => {
    if ((session.phase === 'round_summary' || session.phase === 'completed') && options.soundEffects) {
      playRoundCompleteSound();
    }
  }, [session.phase, options.soundEffects]);

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 380);
  };

  const speakAnswerIfAuto = () => {
    if (!currentQuestion || !options.ttsEnabled || !options.ttsAutoPlayAnswer) return;
    const ttsLang =
      currentQuestion.answerSide === 'term' ? set.termLang : set.definitionLang;
    speakText(currentQuestion.expectedAnswer, ttsLang);
  };

  const advanceWithResult = (isCorrect: boolean, userAnswer?: string) => {
    if (!currentQuestion) return;
    const durationMs = Date.now() - questionStartRef.current;
    onRecordAnswer(currentQuestion.card.id, isCorrect, durationMs);
    const nextSession = submitQuestionAnswer(
      session,
      set,
      options,
      isCorrect,
      userAnswer,
      durationMs
    );
    onUpdateSession(nextSession);
  };

  const handleChoiceSelect = (optionId: string) => {
    if (!currentQuestion || feedback?.submitted) return;
    const chosen = currentQuestion.options?.find((o) => o.id === optionId);
    if (!chosen) return;

    setSelectedOptionIds([optionId]);
    const isCorrect = chosen.isCorrect;

    if (options.soundEffects) {
      isCorrect ? playCorrectSound() : playIncorrectSound();
    }
    if (!isCorrect) triggerShake();

    setFeedback({
      submitted: true,
      isCorrect,
      isApproximate: false,
      message: isCorrect ? t(lang, 'correctFeedback') : t(lang, 'incorrectFeedback'),
      requiresRetype: false,
      retypeCompleted: true,
    });
    speakAnswerIfAuto();
  };

  const handleWrittenSubmit = (e?: React.FormEvent, skipAsUnknown = false) => {
    e?.preventDefault();
    if (!currentQuestion || feedback?.submitted) return;

    const result = skipAsUnknown
      ? { isCorrect: false, reason: t(lang, 'incorrectFeedback') }
      : validateWrittenAnswer(
          writtenInput,
          currentQuestion.expectedAnswer,
          options.gradingStrictness,
          options.multipleMeanings
        );

    if (options.soundEffects) {
      result.isCorrect ? playCorrectSound() : playIncorrectSound();
    }
    if (!result.isCorrect) triggerShake();

    const needsRetype = !result.isCorrect && options.retypeOnMistake;
    const isApprox = result.isCorrect && result.matchQuality === 'approximate';
    const approxReasonMap: Record<string, string> = {
      diacritics: t(lang, 'approxReasonDiacritics'),
      typo: t(lang, 'approxReasonTypo'),
      partial: t(lang, 'approxReasonPartial'),
      loose: t(lang, 'approxReasonLoose'),
      keywords: t(lang, 'approxReasonKeywords'),
    };

    setFeedback({
      submitted: true,
      isCorrect: result.isCorrect,
      isApproximate: isApprox,
      message: result.isCorrect
        ? isApprox
          ? t(lang, 'approximateFeedback')
          : t(lang, 'correctFeedback')
        : t(lang, 'incorrectFeedback'),
      detailReason: isApprox && result.reasonKey ? approxReasonMap[result.reasonKey] : undefined,
      requiresRetype: needsRetype,
      retypeCompleted: !needsRetype,
    });
    setRetypeError(false);

    speakAnswerIfAuto();

    if (needsRetype) {
      setTimeout(() => retypeRef.current?.focus(), 60);
    }
  };

  const handleOverrideCorrect = () => {
    if (!currentQuestion || !feedback?.submitted || feedback.isCorrect) return;
    if (options.soundEffects) playCorrectSound();
    advanceWithResult(true, writtenInput || undefined);
  };

  const handleRetypeChange = (val: string) => {
    setRetypeInput(val);
    if (retypeError) setRetypeError(false);
  };

  const handleRetypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!currentQuestion || !feedback?.requiresRetype || feedback.retypeCompleted) return;
    const check = validateWrittenAnswer(
      retypeInput,
      currentQuestion.expectedAnswer,
      options.gradingStrictness === 'loose' ? 'moderate' : options.gradingStrictness,
      options.multipleMeanings
    );
    if (check.isCorrect) {
      setRetypeError(false);
      if (options.soundEffects) playCorrectSound();
      setFeedback((prev) => (prev ? { ...prev, retypeCompleted: true } : prev));
      retypeRef.current?.blur();
    } else {
      setRetypeError(true);
      if (options.soundEffects) playIncorrectSound();
      triggerShake();
      retypeRef.current?.focus();
    }
  };

  const handleContinue = () => {
    if (!feedback) return;
    if (feedback.requiresRetype && !feedback.retypeCompleted) return;
    advanceWithResult(feedback.isCorrect, writtenInput || undefined);
  };

  const flipFlashcard = () => {
    setIsFlipped((prev) => {
      const next = !prev;
      if (next) speakAnswerIfAuto();
      return next;
    });
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (session.phase === 'round_summary') {
        if (e.key === 'Enter') {
          e.preventDefault();
          onUpdateSession(startNextRound(session, set, options));
        }
        return;
      }

      if (session.phase !== 'studying' || !currentQuestion) return;

      const activeTag = document.activeElement?.tagName.toLowerCase();
      const isTyping = activeTag === 'input' || activeTag === 'textarea';

      if (feedback?.submitted) {
        if (
          (e.key === 'Enter' || (!isTyping && e.key === 'ArrowRight')) &&
          (!feedback.requiresRetype || feedback.retypeCompleted)
        ) {
          e.preventDefault();
          handleContinue();
          return;
        }
      }

      if (!isTyping && (e.key === 'r' || e.key === 'R') && options.ttsEnabled) {
        e.preventDefault();
        const showAnswer = currentQuestion.type === 'flashcard' && isFlipped;
        const textToSpeak = showAnswer ? currentQuestion.expectedAnswer : currentQuestion.promptText;
        const side = showAnswer ? currentQuestion.answerSide : currentQuestion.promptSide;
        speakText(textToSpeak, side === 'term' ? set.termLang : set.definitionLang);
        return;
      }

      if (!isTyping && (e.key === 'a' || e.key === 'A') && options.ttsEnabled) {
        e.preventDefault();
        const side = currentQuestion.answerSide;
        speakText(currentQuestion.expectedAnswer, side === 'term' ? set.termLang : set.definitionLang);
        return;
      }

      if (!isTyping && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        onToggleStar(currentQuestion.card.id);
        return;
      }

      if (currentQuestion.type === 'choice' && !isTyping && !feedback?.submitted) {
        const idx = ['1', '2', '3', '4'].indexOf(e.key);
        if (idx !== -1 && currentQuestion.options?.[idx]) {
          e.preventDefault();
          handleChoiceSelect(currentQuestion.options[idx].id);
        }
      }

      if (currentQuestion.type === 'flashcard' && !isTyping) {
        if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          flipFlashcard();
        } else if (isFlipped && e.key === 'ArrowLeft') {
          e.preventDefault();
          if (options.soundEffects) playIncorrectSound();
          advanceWithResult(false);
        } else if (isFlipped && e.key === 'ArrowRight') {
          e.preventDefault();
          if (options.soundEffects) playCorrectSound();
          advanceWithResult(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const currentCard = currentQuestion
    ? set.cards.find((c) => c.id === currentQuestion.card.id) ?? currentQuestion.card
    : null;

  const questionTypeLabel: Record<string, string> = {
    choice: t(lang, 'typeChoice'),
    written: t(lang, 'typeWritten'),
    flashcard: t(lang, 'typeFlashcard'),
    spell: t(lang, 'typeSpell'),
  };

  const modeLabel: Record<StudyMode, string> = {
    learn: t(lang, 'modeLearn'),
    write: t(lang, 'modeWrite'),
    spell: t(lang, 'modeSpell'),
    review: t(lang, 'modeReview'),
    game: t(lang, 'modeGame'),
  };

  const starredCount = set.cards.filter((c) => c.starred).length;

  const totalAnsweredInSession = Object.values(session.progressMap).reduce(
    (sum, p) => sum + p.attempts,
    0
  );
  const totalMistakesInSession = Object.values(session.progressMap).reduce(
    (sum, p) => sum + p.mistakes,
    0
  );
  const sessionAccuracy =
    totalAnsweredInSession > 0
      ? Math.max(
          0,
          Math.round(((totalAnsweredInSession - totalMistakesInSession) / totalAnsweredInSession) * 100)
        )
      : 100;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn-icon" onClick={onBackToLibrary} title={t(lang, 'backToSets')}>
              <ArrowLeft size={18} />
            </button>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.98rem', lineHeight: 1.2 }}>{set.title}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span>
                  {t(lang, 'round')} {session.roundNumber} •{' '}
                  {t(lang, 'masteredOf', {
                    mastered: stats.mastered,
                    total: stats.total,
                    percent: stats.percentMastered,
                  })}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#a8b1ff' }}>
                  <Clock size={12} /> {formatDuration(session.elapsedMs)}
                  {session.phase === 'studying' && stats.remainingPasses > 0 && (
                    <> • {t(lang, 'etaRemaining')}: ~{formatDuration(stats.estimatedRemainingMs)}</>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Sub-mode switcher */}
          <div className="mode-tabs" role="tablist">
            <button
              type="button"
              className={`mode-tab ${session.mode === 'learn' ? 'active' : ''}`}
              onClick={() => onChangeMode('learn')}
            >
              <Brain size={15} /> {t(lang, 'modeLearn')}
            </button>
            <button
              type="button"
              className={`mode-tab ${session.mode === 'write' ? 'active' : ''}`}
              onClick={() => onChangeMode('write')}
            >
              <Keyboard size={15} /> {t(lang, 'modeWrite')}
            </button>
            <button
              type="button"
              className={`mode-tab ${session.mode === 'spell' ? 'active' : ''}`}
              onClick={() => onChangeMode('spell')}
            >
              <Ear size={15} /> {t(lang, 'modeSpell')}
            </button>
            <button
              type="button"
              className={`mode-tab ${session.mode === 'review' ? 'active' : ''}`}
              onClick={() => onChangeMode('review')}
            >
              <History size={15} /> {t(lang, 'modeReview')}
            </button>
            <button
              type="button"
              className={`mode-tab ${session.mode === 'game' ? 'active' : ''}`}
              onClick={() => onChangeMode('game')}
            >
              <Gamepad2 size={15} /> {t(lang, 'modeGame')}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn-icon" onClick={onToggleSound}>
              {options.soundEffects ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onOpenOptions} aria-label={t(lang, 'studyOptions')}>
              <Settings size={16} /> <span className="hide-on-mobile">{t(lang, 'studyOptions')}</span>
            </button>
          </div>
        </div>

        <div style={{ maxWidth: 1120, margin: '10px auto 0' }}>
          <div className="progress-track">
            <div
              className="progress-fill-mastered"
              style={{ width: `${stats.total ? (stats.mastered / stats.total) * 100 : 0}%` }}
            />
            <div
              className="progress-fill-familiar"
              style={{ width: `${stats.total ? (stats.familiar / stats.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      </header>

      <main className="main-container">
        {session.phase === 'studying' && currentQuestion && currentCard && (
          <>
            <div
              key={currentQuestion.id}
              className={`study-card animate-in ${shake ? 'animate-shake' : ''} ${
                feedback?.submitted
                  ? feedback.isCorrect
                    ? feedback.isApproximate
                      ? 'state-approximate'
                      : 'state-correct'
                    : 'state-incorrect'
                  : ''
              }`}
            >
              <div className="card-meta-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="badge">{questionTypeLabel[currentQuestion.type]}</span>
                  {currentQuestion.isReinforcement && (
                    <span className="badge badge-warning">{t(lang, 'reinforcementBadge')}</span>
                  )}
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t(lang, 'questionOf', {
                      current: Math.min(session.currentIndex + 1, session.queue.length),
                      total: session.queue.length,
                    })}
                  </span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
                    {[0, 1].map((step) => {
                      const lvl = session.progressMap[currentCard.id]?.level ?? 0;
                      const filled = lvl > step;
                      return (
                        <span
                          key={step}
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: filled ? 'var(--success)' : 'var(--border-subtle)',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {options.ttsEnabled && (
                    <button
                      type="button"
                      className="btn-icon"
                      title={t(lang, 'listenBtn')}
                      onClick={() => {
                        const ttsLang =
                          currentQuestion.promptSide === 'term' ? set.termLang : set.definitionLang;
                        speakText(currentQuestion.promptText, ttsLang);
                      }}
                    >
                      <Volume2 size={17} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn-icon ${currentCard.starred ? 'active' : ''}`}
                    onClick={() => onToggleStar(currentCard.id)}
                  >
                    <Star size={17} fill={currentCard.starred ? '#ffcd1f' : 'none'} />
                  </button>
                </div>
              </div>

              {/* Prompt */}
              {currentQuestion.type === 'spell' ? (
                <div
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 20,
                    marginBottom: 24,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 16,
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 6 }}>
                      {t(lang, 'spellPrompt')}
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 600, color: '#a8b1ff' }}>
                      {currentCard.definition}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => speakText(currentQuestion.promptText, set.termLang, 0.98)}
                    >
                      <Volume2 size={17} /> {t(lang, 'playAudio')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => speakText(currentQuestion.promptText, set.termLang, 0.65)}
                    >
                      {t(lang, 'playSlow')}
                    </button>
                  </div>
                </div>
              ) : currentQuestion.type !== 'flashcard' ? (
                <div className="prompt-section">
                  <div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 8 }}>
                      {currentQuestion.promptSide === 'term' ? t(lang, 'termLabel') : t(lang, 'definitionLabel')}
                    </div>
                    <p className="prompt-text">{currentQuestion.promptText}</p>
                    {currentQuestion.promptHints.length > 0 && (
                      <span className="prompt-hint">
                        {t(lang, 'hintPrefix')}: {currentQuestion.promptHints.join(', ')}
                      </span>
                    )}
                  </div>
                  {currentQuestion.promptImageUrl && (
                    <img
                      src={currentQuestion.promptImageUrl}
                      alt={currentQuestion.promptText}
                      className="prompt-image"
                    />
                  )}
                </div>
              ) : null}

              {/* Choice (1 of 4) */}
              {currentQuestion.type === 'choice' && currentQuestion.options && (
                <div className="options-grid">
                  {currentQuestion.options.map((opt, idx) => {
                    const isSelected = selectedOptionIds.includes(opt.id);
                    let stateClass = '';
                    if (feedback?.submitted) {
                      if (opt.isCorrect) stateClass = 'correct';
                      else if (isSelected && !opt.isCorrect) stateClass = 'incorrect';
                    } else if (isSelected) {
                      stateClass = 'selected';
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(feedback?.submitted)}
                        className={`option-btn ${stateClass}`}
                        onClick={() => handleChoiceSelect(opt.id)}
                      >
                        <span className="option-key">{idx + 1}</span>
                        {opt.imageUrl && <img src={opt.imageUrl} alt="" className="option-thumb" />}
                        <span style={{ flex: 1 }}>{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Written / Spell */}
              {(currentQuestion.type === 'written' || currentQuestion.type === 'spell') && (
                <form onSubmit={(e) => handleWrittenSubmit(e, false)}>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 8, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <span>
                      {t(lang, 'typeAnswerLabel')} (
                      {currentQuestion.answerSide === 'definition'
                        ? t(lang, 'definitionLabel')
                        : t(lang, 'termLabel')}
                      ):
                    </span>
                    {options.multipleMeanings && currentQuestion.expectedMeanings.length > 1 && (
                      <span style={{ color: '#a8b1ff', fontSize: '0.78rem' }}>
                        {t(lang, 'multipleAcceptedHint', {
                          count: currentQuestion.expectedMeanings.length,
                        })}
                      </span>
                    )}
                  </div>
                  <input
                    ref={writtenRef}
                    type="text"
                    className={`written-input ${
                      feedback?.submitted
                        ? feedback.isCorrect
                          ? feedback.isApproximate
                            ? 'approximate'
                            : 'correct'
                          : 'incorrect'
                        : ''
                    }`}
                    placeholder={t(lang, 'typeAnswerPlaceholder')}
                    value={writtenInput}
                    disabled={Boolean(feedback?.submitted)}
                    onChange={(e) => setWrittenInput(e.target.value)}
                  />

                  {currentQuestion.expectedHints.length > 0 && !feedback?.submitted && (
                    <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {t(lang, 'hintPrefix')}: ({currentQuestion.expectedHints.join(', ')})
                    </div>
                  )}

                  {!feedback?.submitted && (
                    <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => handleWrittenSubmit(undefined, true)}
                      >
                        {t(lang, 'dontKnow')}
                      </button>
                      <button type="submit" className="btn btn-primary">
                        {t(lang, 'checkAnswer')}
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* Classic Flashcard */}
              {currentQuestion.type === 'flashcard' && (
                <div>
                  <div
                    className="flashcard-flip-box"
                    onClick={() => {
                      if (Math.abs(swipeDx) < 8) flipFlashcard();
                    }}
                    onTouchStart={(e) => {
                      const touch = e.touches[0];
                      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
                      setSwipeDx(0);
                    }}
                    onTouchMove={(e) => {
                      if (!touchStartRef.current || !isFlipped) return;
                      const touch = e.touches[0];
                      const dx = touch.clientX - touchStartRef.current.x;
                      const dy = touch.clientY - touchStartRef.current.y;
                      if (Math.abs(dx) > Math.abs(dy)) {
                        setSwipeDx(dx);
                      }
                    }}
                    onTouchEnd={() => {
                      if (isFlipped && Math.abs(swipeDx) > 65) {
                        const isKnown = swipeDx > 0;
                        if (options.soundEffects) {
                          isKnown ? playCorrectSound() : playIncorrectSound();
                        }
                        setSwipeDx(0);
                        touchStartRef.current = null;
                        advanceWithResult(isKnown);
                        return;
                      }
                      setSwipeDx(0);
                      touchStartRef.current = null;
                    }}
                    style={{
                      transform: swipeDx !== 0 ? `translateX(${swipeDx}px) rotate(${swipeDx * 0.04}deg)` : undefined,
                      borderColor:
                        swipeDx > 40
                          ? 'var(--success)'
                          : swipeDx < -40
                            ? 'var(--error)'
                            : undefined,
                      transition: swipeDx === 0 ? 'transform 0.2s ease, border-color 0.2s ease' : 'none',
                    }}
                  >
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10 }}>
                      {isFlipped ? t(lang, 'flashcardFlipBack') : t(lang, 'flashcardFlipFront')}
                    </div>

                    {isFlipped ? (
                      options.multipleMeanings && currentQuestion.expectedMeanings.length > 1 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                          {currentQuestion.expectedMeanings.map((m, i) => (
                            <span key={i} className="badge" style={{ fontSize: '1rem', padding: '6px 14px' }}>
                              {m}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>
                          {currentQuestion.expectedAnswer}
                        </div>
                      )
                    ) : (
                      <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>
                        {currentQuestion.promptText}
                      </div>
                    )}

                    {options.ttsEnabled && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ marginTop: 12, fontSize: '0.82rem' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          const textToSpeak = isFlipped
                            ? currentQuestion.expectedAnswer
                            : currentQuestion.promptText;
                          const side = isFlipped
                            ? currentQuestion.answerSide
                            : currentQuestion.promptSide;
                          speakText(textToSpeak, side === 'term' ? set.termLang : set.definitionLang);
                        }}
                      >
                        <Volume2 size={15} /> {t(lang, 'listenBtn')}
                      </button>
                    )}

                    {!isFlipped && currentQuestion.promptImageUrl && (
                      <img
                        src={currentQuestion.promptImageUrl}
                        alt=""
                        className="prompt-image"
                        style={{ marginTop: 14 }}
                      />
                    )}
                  </div>

                  {isFlipped && (
                    <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        style={{ padding: '14px 16px' }}
                        onClick={() => {
                          if (options.soundEffects) playIncorrectSound();
                          advanceWithResult(false);
                        }}
                      >
                        <XCircle size={18} /> {t(lang, 'stillLearning')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-success"
                        style={{ padding: '14px 16px' }}
                        onClick={() => {
                          if (options.soundEffects) playCorrectSound();
                          advanceWithResult(true);
                        }}
                      >
                        <CheckCircle2 size={18} /> {t(lang, 'knowIt')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Feedback Banner */}
              {feedback?.submitted && (
                <div
                  className={`feedback-banner ${
                    feedback.isCorrect
                      ? feedback.isApproximate
                        ? 'approximate'
                        : 'correct'
                      : 'incorrect'
                  } animate-in`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {feedback.isCorrect ? (
                        feedback.isApproximate ? (
                          <AlertTriangle size={22} color="var(--warning)" />
                        ) : (
                          <CheckCircle2 size={22} color="var(--success)" />
                        )
                      ) : (
                        <XCircle size={22} color="var(--error)" />
                      )}
                      <div>
                        <div
                          style={{
                            fontWeight: 700,
                            color: feedback.isCorrect
                              ? feedback.isApproximate
                                ? 'var(--warning)'
                                : 'var(--success)'
                              : 'var(--error)',
                          }}
                        >
                          {feedback.message}
                        </div>
                        {feedback.detailReason && (
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            {feedback.detailReason}
                          </div>
                        )}
                        <div style={{ fontSize: '0.92rem', marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span>
                            {feedback.isCorrect && !feedback.isApproximate
                              ? `${t(lang, 'answerLabel')}: `
                              : `${t(lang, 'correctAnswerLabel')}: `}
                            <strong>{currentQuestion.expectedAnswer}</strong>
                          </span>
                          {options.ttsEnabled && (
                            <button
                              type="button"
                              className="btn-icon"
                              style={{ width: 28, height: 28 }}
                              title={t(lang, 'listenAnswerBtn')}
                              onClick={() => {
                                const ttsLang =
                                  currentQuestion.answerSide === 'term'
                                    ? set.termLang
                                    : set.definitionLang;
                                speakText(currentQuestion.expectedAnswer, ttsLang);
                              }}
                            >
                              <Volume2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {!feedback.isCorrect &&
                        (currentQuestion.type === 'written' || currentQuestion.type === 'spell') && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={handleOverrideCorrect}
                          >
                            <CheckCircle2 size={15} color="var(--success)" /> {t(lang, 'iWasRight')}
                          </button>
                        )}
                      {(!feedback.requiresRetype || feedback.retypeCompleted) && (
                        <button type="button" className="btn btn-primary" onClick={handleContinue}>
                          {t(lang, 'continueEnter')} <ArrowRight size={16} />
                        </button>
                      )}
                    </div>
                  </div>

                  {feedback.requiresRetype && !feedback.retypeCompleted && (
                    <form onSubmit={handleRetypeSubmit} style={{ marginTop: 8 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--warning)', marginBottom: 6 }}>
                        {t(lang, 'retypePrompt', { answer: currentQuestion.expectedCleanAnswer })}
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <input
                          ref={retypeRef}
                          type="text"
                          className={`written-input ${retypeError ? 'incorrect' : ''}`}
                          style={{ flex: 1, minWidth: 200 }}
                          placeholder={currentQuestion.expectedCleanAnswer}
                          value={retypeInput}
                          onChange={(e) => handleRetypeChange(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowRight') e.stopPropagation();
                          }}
                        />
                        <button type="submit" className="btn btn-primary" style={{ flexShrink: 0 }}>
                          {t(lang, 'checkAnswer')}
                        </button>
                      </div>
                      {retypeError && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--error)', marginTop: 6, fontWeight: 600 }}>
                          {t(lang, 'retypeMismatchHint')}
                        </div>
                      )}
                    </form>
                  )}
                </div>
              )}
            </div>

            <div className="shortcuts-bar">{t(lang, 'shortcutsHint')}</div>
          </>
        )}

        {/* Round Summary */}
        {session.phase === 'round_summary' && (
          <div className="study-card animate-in">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
              <div>
                <span className="badge badge-success" style={{ marginBottom: 8 }}>
                  {t(lang, 'roundCompletedBadge', { round: session.roundNumber })}
                </span>
                <h2 style={{ margin: 0, fontSize: '1.5rem' }}>{t(lang, 'roundSummaryTitle')}</h2>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onUpdateSession(startNextRound(session, set, options))}
              >
                {t(lang, 'continueNextRound', { next: session.roundNumber + 1 })} <ArrowRight size={16} />
              </button>
            </div>

            <div style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                <span>
                  {t(lang, 'setProgress')}: <strong>{stats.percentMastered}%</strong>
                  {session.roundHistory.length > 0 && (
                    <>
                      {' '}• {t(lang, 'roundAccuracy')}:{' '}
                      <strong>
                        {Math.round(
                          (session.roundHistory.filter((h) => h.isCorrect).length /
                            session.roundHistory.length) *
                            100
                        )}
                        %
                      </strong>
                    </>
                  )}
                </span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {t(lang, 'masteredShort')}: {stats.mastered} • {t(lang, 'inProgressShort')}:{' '}
                  {stats.familiar} • {t(lang, 'remainingShort')}: {stats.remaining}
                </span>
              </div>
              <div className="progress-track" style={{ height: 12 }}>
                <div
                  className="progress-fill-mastered"
                  style={{ width: `${stats.total ? (stats.mastered / stats.total) * 100 : 0}%` }}
                />
                <div
                  className="progress-fill-familiar"
                  style={{ width: `${stats.total ? (stats.familiar / stats.total) * 100 : 0}%` }}
                />
              </div>
            </div>

            <h3 style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
              {t(lang, 'cardsInRound')}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from(new Set(session.roundHistory.map((h) => h.cardId))).map((cardId) => {
                const card = set.cards.find((c) => c.id === cardId);
                if (!card) return null;
                const progress = session.progressMap[cardId];
                const hadMistake = session.roundHistory.some(
                  (h) => h.cardId === cardId && !h.isCorrect
                );

                return (
                  <div
                    key={cardId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '12px 14px',
                      background: 'var(--bg-surface)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>{card.term}</div>
                      <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                        {card.definition}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {options.ttsEnabled && (
                        <button
                          type="button"
                          className="btn-icon"
                          style={{ width: 32, height: 32 }}
                          onClick={() => speakText(card.term, set.termLang)}
                        >
                          <Volume2 size={14} />
                        </button>
                      )}
                      {progress?.level === 2 ? (
                        <span className="badge badge-success">{t(lang, 'masteredTag')}</span>
                      ) : hadMistake ? (
                        <span className="badge badge-error">{t(lang, 'repeatTag')}</span>
                      ) : (
                        <span className="badge">{t(lang, 'familiarTag')}</span>
                      )}
                      <button
                        type="button"
                        className={`btn-icon ${card.starred ? 'active' : ''}`}
                        style={{ width: 32, height: 32 }}
                        onClick={() => onToggleStar(card.id)}
                      >
                        <Star size={15} fill={card.starred ? '#ffcd1f' : 'none'} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Completed */}
        {session.phase === 'completed' && (
          <div className="study-card animate-in" style={{ textAlign: 'center', padding: '44px 28px' }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: '50%',
                background: 'var(--success-bg)',
                border: '2px solid var(--success)',
                display: 'grid',
                placeItems: 'center',
                margin: '0 auto 18px',
              }}
            >
              <Sparkles size={32} color="var(--success)" />
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.75rem' }}>{t(lang, 'completedTitle')}</h2>
            <p style={{ color: 'var(--text-secondary)', maxWidth: 500, margin: '0 auto 24px' }}>
              {t(lang, 'completedDesc', {
                total: stats.total,
                mode: modeLabel[session.mode],
                time: formatDuration(session.elapsedMs),
              })}
            </p>

            <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onOpenDiploma(session.elapsedMs, sessionAccuracy)}
              >
                <Award size={16} /> {t(lang, 'openDiploma')}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => onRestart(false)}>
                <RotateCcw size={16} /> {t(lang, 'restartFromScratch')}
              </button>
              {starredCount > 0 && (
                <button type="button" className="btn btn-secondary" onClick={() => onRestart(true)}>
                  <Star size={16} color="#ffcd1f" fill="#ffcd1f" />{' '}
                  {t(lang, 'starredOnlyBtn', { count: starredCount })}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={onBackToLibrary}>
                <Layers size={16} /> {t(lang, 'backToSets')}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
