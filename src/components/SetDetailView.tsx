import React, { useState } from 'react';
import {
  ArrowLeft,
  Brain,
  Ear,
  Edit3,
  Gamepad2,
  History,
  Keyboard,
  RotateCcw,
  Settings,
  Share2,
  Star,
  Volume2,
} from 'lucide-react';
import { CardMemory, Flashcard, FlashcardSet, StudyMode, StudySession, UiLanguage } from '../types';
import { getSessionStats } from '../engine/learnEngine';
import { memoryKey } from '../utils/storage';
import { speakText } from '../utils/speech';
import { t } from '../i18n/translations';

interface SetDetailViewProps {
  set: FlashcardSet;
  memory: Record<string, CardMemory>;
  savedSession: StudySession | null;
  uiLanguage: UiLanguage;
  ttsEnabled: boolean;
  onBack: () => void;
  onStartMode: (mode: StudyMode, resume?: boolean) => void;
  onEditSet: () => void;
  onShareSet: () => void;
  onOpenSetOptions: () => void;
  onToggleStar: (cardId: string) => void;
}

type FilterTab = 'all' | 'mastered' | 'learning' | 'new' | 'starred';

type MasteryStatus = 'new' | 'learning' | 'known' | 'mastered';

function getCardKnowledge(
  card: Flashcard,
  setId: string,
  memory: Record<string, CardMemory>,
  savedSession: StudySession | null
): { status: MasteryStatus; percent: number; lapses: number } {
  const rec = memory[memoryKey(setId, card.id)];
  const sessionLevel = savedSession?.progressMap[card.id]?.level ?? 0;
  const sessionMistakes = savedSession?.progressMap[card.id]?.mistakes ?? 0;
  const lapses = (rec?.lapses ?? 0) + sessionMistakes;

  const streak = rec?.streak ?? 0;
  if (streak >= 3 || (sessionLevel === 2 && streak >= 1)) {
    return { status: 'mastered', percent: 100, lapses };
  }
  if (streak === 2 || sessionLevel === 2) {
    return { status: 'known', percent: 75, lapses };
  }
  if (streak === 1 || sessionLevel === 1 || lapses > 0) {
    return { status: 'learning', percent: streak === 1 || sessionLevel === 1 ? 45 : 20, lapses };
  }
  return { status: 'new', percent: 0, lapses };
}

export const SetDetailView: React.FC<SetDetailViewProps> = ({
  set,
  memory,
  savedSession,
  uiLanguage,
  ttsEnabled,
  onBack,
  onStartMode,
  onEditSet,
  onShareSet,
  onOpenSetOptions,
  onToggleStar,
}) => {
  const [filter, setFilter] = useState<FilterTab>('all');
  const lang = uiLanguage;
  const savedStats = savedSession ? getSessionStats(savedSession) : null;

  const enriched = set.cards.map((card) => ({
    card,
    knowledge: getCardKnowledge(card, set.id, memory, savedSession),
  }));

  const counts = {
    all: enriched.length,
    mastered: enriched.filter((x) => x.knowledge.status === 'mastered' || x.knowledge.status === 'known').length,
    learning: enriched.filter((x) => x.knowledge.status === 'learning').length,
    new: enriched.filter((x) => x.knowledge.status === 'new').length,
    starred: enriched.filter((x) => x.card.starred).length,
  };

  const filtered = enriched.filter(({ card, knowledge }) => {
    if (filter === 'mastered') return knowledge.status === 'mastered' || knowledge.status === 'known';
    if (filter === 'learning') return knowledge.status === 'learning';
    if (filter === 'new') return knowledge.status === 'new';
    if (filter === 'starred') return card.starred;
    return true;
  });

  const statusBadge = (status: MasteryStatus) => {
    switch (status) {
      case 'mastered':
        return <span className="badge badge-success">{t(lang, 'knowledgeMastered')}</span>;
      case 'known':
        return <span className="badge badge-success">{t(lang, 'knowledgeKnown')}</span>;
      case 'learning':
        return <span className="badge badge-warning">{t(lang, 'knowledgeLearning')}</span>;
      default:
        return <span className="badge">{t(lang, 'knowledgeNew')}</span>;
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" className="btn-icon" onClick={onBack} title={t(lang, 'backToSets')}>
              <ArrowLeft size={18} />
            </button>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{set.title}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {t(lang, 'setOverviewTitle')} • {set.cards.length} {t(lang, 'cardsCount')}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={onOpenSetOptions}>
              <Settings size={15} /> {t(lang, 'setOptionsBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onShareSet}>
              <Share2 size={15} /> {t(lang, 'shareSetBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onEditSet}>
              <Edit3 size={15} /> {t(lang, 'editSet')}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container library-container">
        {/* Launch Actions Card */}
        <div className="study-card animate-in" style={{ marginBottom: 24 }}>
          <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>{set.description}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {savedSession && savedStats ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onStartMode('learn', true)}
                >
                  <Brain size={16} /> {t(lang, 'resumeBtn')} ({t(lang, 'round')} {savedSession.roundNumber} • {savedStats.percentMastered}%)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  title={t(lang, 'resetSessionBtn')}
                  onClick={() => onStartMode('learn', false)}
                >
                  <RotateCcw size={15} /> {t(lang, 'resetSessionBtn')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onStartMode('learn', false)}
              >
                <Brain size={16} /> {t(lang, 'learnBtn')}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => onStartMode('write')}>
              <Keyboard size={15} /> {t(lang, 'writeBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onStartMode('spell')}>
              <Ear size={15} /> {t(lang, 'spellBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onStartMode('review')}>
              <History size={15} /> {t(lang, 'reviewBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onStartMode('game')}>
              <Gamepad2 size={15} /> {t(lang, 'playBtn')}
            </button>
          </div>
        </div>

        {/* Filter Tabs */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {(
            [
              ['all', `${t(lang, 'filterAll')} (${counts.all})`],
              ['mastered', `${t(lang, 'filterMastered')} (${counts.mastered})`],
              ['learning', `${t(lang, 'filterLearning')} (${counts.learning})`],
              ['new', `${t(lang, 'filterNew')} (${counts.new})`],
              ['starred', `${t(lang, 'filterStarred')} (${counts.starred})`],
            ] as [FilterTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn ${filter === key ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '7px 14px', fontSize: '0.84rem' }}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Cards List with Knowledge Level */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(({ card, knowledge }) => (
            <div
              key={card.id}
              className="detail-card-row"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                {ttsEnabled && (
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 30, height: 30, flexShrink: 0 }}
                    onClick={() => speakText(card.term, set.termLang)}
                  >
                    <Volume2 size={14} />
                  </button>
                )}
                <div style={{ fontWeight: 700, wordBreak: 'break-word' }}>{card.term}</div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                {ttsEnabled && (
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 30, height: 30, flexShrink: 0 }}
                    onClick={() => speakText(card.definition, set.definitionLang)}
                  >
                    <Volume2 size={14} />
                  </button>
                )}
                <div style={{ color: 'var(--text-secondary)', wordBreak: 'break-word' }}>
                  {card.definition}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {knowledge.lapses > 0 && (
                      <span className="badge badge-error">
                        {t(lang, 'mistakesCountLabel', { count: knowledge.lapses })}
                      </span>
                    )}
                    {statusBadge(knowledge.status)}
                  </div>
                  <div className="progress-track" style={{ width: 96, height: 5 }}>
                    <div
                      className="progress-fill-mastered"
                      style={{ width: `${knowledge.percent}%` }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className={`btn-icon ${card.starred ? 'active' : ''}`}
                  style={{ width: 34, height: 34 }}
                  onClick={() => onToggleStar(card.id)}
                >
                  <Star size={15} fill={card.starred ? '#ffcd1f' : 'none'} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
};
