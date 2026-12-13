import React from 'react';
import {
  X,
  RotateCcw,
  Volume2,
  Shuffle,
  Star,
  Image as ImageIcon,
  Sliders,
  ArrowUp,
  ArrowDown,
  Globe,
  Layers,
  Brain,
} from 'lucide-react';
import {
  AccentColor,
  AnswerDirection,
  GradingStrictness,
  StudyOptions,
  TaskType,
  UiLanguage,
} from '../types';
import { t, UI_LANGUAGE_OPTIONS } from '../i18n/translations';

const ACCENT_SWATCHES: { id: AccentColor; color: string; label: string }[] = [
  { id: 'indigo', color: '#4255ff', label: 'Indigo' },
  { id: 'emerald', color: '#10b981', label: 'Emerald' },
  { id: 'violet', color: '#8b5cf6', label: 'Violet' },
  { id: 'amber', color: '#f59e0b', label: 'Amber' },
  { id: 'rose', color: '#f43f5e', label: 'Rose' },
  { id: 'cyan', color: '#06b6d4', label: 'Cyan' },
];

interface OptionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  options: StudyOptions;
  onChange: (next: StudyOptions) => void;
  onRestartSession: () => void;
  starredCount: number;
  setContext?: {
    setTitle: string;
    followGlobal: boolean;
    onToggleFollowGlobal: (follow: boolean) => void;
  };
}

export const OptionsModal: React.FC<OptionsModalProps> = ({
  isOpen,
  onClose,
  options,
  onChange,
  onRestartSession,
  starredCount,
  setContext,
}) => {
  if (!isOpen) return null;

  const lang = options.uiLanguage;

  const toggleTask = (key: TaskType) => {
    const nextEnabled = {
      ...options.enabledTasks,
      [key]: !options.enabledTasks[key],
    };
    if (!Object.values(nextEnabled).some(Boolean)) return;
    onChange({
      ...options,
      enabledTasks: nextEnabled,
    });
  };

  const moveTask = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= options.taskOrder.length) return;
    const nextOrder = [...options.taskOrder];
    [nextOrder[index], nextOrder[target]] = [nextOrder[target], nextOrder[index]];
    onChange({
      ...options,
      taskOrder: nextOrder,
    });
  };

  const taskMeta: Record<TaskType, { label: string; desc: string }> = {
    choice: { label: t(lang, 'typeChoice'), desc: t(lang, 'choiceDesc') },
    written: { label: t(lang, 'typeWritten'), desc: t(lang, 'writtenDesc') },
    flashcard: { label: t(lang, 'typeFlashcard'), desc: t(lang, 'flashcardDesc') },
  };

  const setDirection = (answerDirection: AnswerDirection) => {
    onChange({ ...options, answerDirection });
  };

  const setStrictness = (gradingStrictness: GradingStrictness) => {
    onChange({ ...options, gradingStrictness });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sliders size={20} color="#a8b1ff" />
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>{t(lang, 'optionsTitle')}</h2>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Per-Set Settings Scope */}
          {setContext && (
            <section
              style={{
                padding: 12,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--accent-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--badge-text)' }}>
                {t(lang, 'perSetSettingsTitle')}: {setContext.setTitle}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn ${setContext.followGlobal ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ fontSize: '0.82rem', padding: '7px 12px' }}
                  onClick={() => setContext.onToggleFollowGlobal(true)}
                >
                  {t(lang, 'followGlobalSettings')}
                </button>
                <button
                  type="button"
                  className={`btn ${!setContext.followGlobal ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ fontSize: '0.82rem', padding: '7px 12px' }}
                  onClick={() => setContext.onToggleFollowGlobal(false)}
                >
                  {t(lang, 'customSetSettings')}
                </button>
              </div>
            </section>
          )}

          {/* UI Language & Appearance */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
              {t(lang, 'appearanceSection')}
            </h3>

            <div className="toggle-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <Globe size={16} color="var(--badge-text)" /> {t(lang, 'uiLanguageLabel')}
              </div>
              <select
                className="field-select"
                style={{ width: 170 }}
                value={options.uiLanguage}
                onChange={(e) => onChange({ ...options, uiLanguage: e.target.value as UiLanguage })}
              >
                {UI_LANGUAGE_OPTIONS.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.flag} - {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="toggle-row">
              <span style={{ fontWeight: 600 }}>{t(lang, 'themeLabel')}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${options.theme === 'dark' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '6px 12px', fontSize: '0.84rem' }}
                  onClick={() => onChange({ ...options, theme: 'dark' })}
                >
                  {t(lang, 'themeDark')}
                </button>
                <button
                  type="button"
                  className={`btn ${options.theme === 'light' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '6px 12px', fontSize: '0.84rem' }}
                  onClick={() => onChange({ ...options, theme: 'light' })}
                >
                  {t(lang, 'themeLight')}
                </button>
              </div>
            </div>

            <div className="toggle-row">
              <span style={{ fontWeight: 600 }}>{t(lang, 'accentLabel')}</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {ACCENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    aria-label={sw.label}
                    title={sw.label}
                    onClick={() => onChange({ ...options, accentColor: sw.id })}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: '50%',
                      background: sw.color,
                      border:
                        options.accentColor === sw.id
                          ? '3px solid var(--text-primary)'
                          : '2px solid transparent',
                      boxShadow: options.accentColor === sw.id ? '0 0 0 2px var(--accent-soft)' : 'none',
                    }}
                  />
                ))}
              </div>
            </div>
          </section>

          {/* Ogólne */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
              {t(lang, 'generalSection')}
            </h3>

            <div className="toggle-row">
              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Shuffle size={16} color="#a8b1ff" /> {t(lang, 'shuffleLabel')}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={options.shuffle}
                className={`switch ${options.shuffle ? 'on' : ''}`}
                onClick={() => onChange({ ...options, shuffle: !options.shuffle })}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Star size={16} color="#ffcd1f" /> {t(lang, 'starredOnlyLabel')}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {starredCount} {t(lang, 'starredCount')}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={options.starredOnly}
                disabled={starredCount === 0 && !options.starredOnly}
                className={`switch ${options.starredOnly ? 'on' : ''}`}
                onClick={() => onChange({ ...options, starredOnly: !options.starredOnly })}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            <div className="toggle-row">
              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Volume2 size={16} color="#23b26d" /> {t(lang, 'soundEffectsLabel')}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={options.soundEffects}
                className={`switch ${options.soundEffects ? 'on' : ''}`}
                onClick={() => onChange({ ...options, soundEffects: !options.soundEffects })}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            <div className="toggle-row">
              <div style={{ fontWeight: 600 }}>{t(lang, 'ttsLabel')}</div>
              <button
                type="button"
                role="switch"
                aria-checked={options.ttsEnabled}
                className={`switch ${options.ttsEnabled ? 'on' : ''}`}
                onClick={() => onChange({ ...options, ttsEnabled: !options.ttsEnabled })}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            {options.ttsEnabled && (
              <>
                <div className="toggle-row" style={{ paddingLeft: 16 }}>
                  <div style={{ fontWeight: 500, fontSize: '0.9rem' }}>{t(lang, 'ttsAutoQuestion')}</div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={options.ttsAutoPlay}
                    className={`switch ${options.ttsAutoPlay ? 'on' : ''}`}
                    onClick={() => onChange({ ...options, ttsAutoPlay: !options.ttsAutoPlay })}
                  >
                    <span className="switch-thumb" />
                  </button>
                </div>
                <div className="toggle-row" style={{ paddingLeft: 16 }}>
                  <div style={{ fontWeight: 500, fontSize: '0.9rem' }}>{t(lang, 'ttsAutoAnswer')}</div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={options.ttsAutoPlayAnswer}
                    className={`switch ${options.ttsAutoPlayAnswer ? 'on' : ''}`}
                    onClick={() =>
                      onChange({ ...options, ttsAutoPlayAnswer: !options.ttsAutoPlayAnswer })
                    }
                  >
                    <span className="switch-thumb" />
                  </button>
                </div>
              </>
            )}

            <div className="toggle-row">
              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Brain size={16} color="#a8b1ff" /> {t(lang, 'reinforcementLabel')}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={options.includeProblemReinforcement}
                className={`switch ${options.includeProblemReinforcement ? 'on' : ''}`}
                onClick={() =>
                  onChange({
                    ...options,
                    includeProblemReinforcement: !options.includeProblemReinforcement,
                  })
                }
              >
                <span className="switch-thumb" />
              </button>
            </div>

            <div className="toggle-row">
              <div style={{ fontWeight: 600 }}>{t(lang, 'roundSizeLabel')}</div>
              <select
                className="field-select"
                style={{ width: 96 }}
                value={options.roundSize}
                onChange={(e) => onChange({ ...options, roundSize: Number(e.target.value) })}
              >
                <option value={5}>5</option>
                <option value={7}>7</option>
                <option value={10}>10</option>
                <option value={15}>15</option>
              </select>
            </div>
          </section>

          {/* Task Types & Reorderable Progression */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
              {t(lang, 'taskOrderSection')}
            </h3>

            <div className="toggle-row" style={{ marginBottom: 8 }}>
              <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{t(lang, 'randomTaskOrderLabel')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={options.randomTaskOrder}
                className={`switch ${options.randomTaskOrder ? 'on' : ''}`}
                onClick={() => onChange({ ...options, randomTaskOrder: !options.randomTaskOrder })}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {options.taskOrder.map((taskKey, idx) => {
                const enabled = options.enabledTasks[taskKey];
                const meta = taskMeta[taskKey];
                return (
                  <div
                    key={taskKey}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-card)',
                      border: `1px solid ${enabled ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => toggleTask(taskKey)}
                        style={{ accentColor: '#4255ff' }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                          {!options.randomTaskOrder ? `${idx + 1}. ` : ''}
                          {meta.label}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{meta.desc}</div>
                      </div>
                    </label>

                    {!options.randomTaskOrder && (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="btn-icon"
                          style={{ width: 28, height: 28 }}
                          disabled={idx === 0}
                          onClick={() => moveTask(idx, -1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          style={{ width: 28, height: 28 }}
                          disabled={idx === options.taskOrder.length - 1}
                          onClick={() => moveTask(idx, 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Multiple Meanings Support */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Layers size={14} /> {t(lang, 'multiplicitySection')}
            </h3>
            <div className="toggle-row">
              <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{t(lang, 'multiplicityToggle')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={options.multipleMeanings}
                className={`switch ${options.multipleMeanings ? 'on' : ''}`}
                onClick={() => onChange({ ...options, multipleMeanings: !options.multipleMeanings })}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            {options.multipleMeanings && (
              <div style={{ marginTop: 8, paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {t(lang, 'multiplicityChoiceLabel')}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn ${options.multipleMeaningsChoiceMode === 'single_meaning' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ fontSize: '0.82rem', padding: '7px 12px' }}
                    onClick={() =>
                      onChange({ ...options, multipleMeaningsChoiceMode: 'single_meaning' })
                    }
                  >
                    {t(lang, 'multiplicitySingle')}
                  </button>
                  <button
                    type="button"
                    className={`btn ${options.multipleMeaningsChoiceMode === 'all_meanings' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ fontSize: '0.82rem', padding: '7px 12px' }}
                    onClick={() =>
                      onChange({ ...options, multipleMeaningsChoiceMode: 'all_meanings' })
                    }
                  >
                    {t(lang, 'multiplicityAll')}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Answer Direction */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
              {t(lang, 'answerDirectionSection')}
            </h3>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {[
                { value: 'definition' as const, label: t(lang, 'dirDefinition') },
                { value: 'term' as const, label: t(lang, 'dirTerm') },
                { value: 'both' as const, label: t(lang, 'dirBoth') },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn ${options.answerDirection === opt.value ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setDirection(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          {/* Images */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <ImageIcon size={14} /> {t(lang, 'imagesSection')}
            </h3>
            <div className="toggle-row">
              <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>{t(lang, 'imagesPrompt')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={options.showImagesInPrompt}
                className={`switch ${options.showImagesInPrompt ? 'on' : ''}`}
                onClick={() => onChange({ ...options, showImagesInPrompt: !options.showImagesInPrompt })}
              >
                <span className="switch-thumb" />
              </button>
            </div>
            <div className="toggle-row">
              <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>{t(lang, 'imagesOptions')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={options.showImagesInOptions}
                className={`switch ${options.showImagesInOptions ? 'on' : ''}`}
                onClick={() => onChange({ ...options, showImagesInOptions: !options.showImagesInOptions })}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </section>

          {/* Grading */}
          <section>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
              {t(lang, 'gradingSection')}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                {
                  value: 'strict' as const,
                  title: t(lang, 'strictLabel'),
                  desc: t(lang, 'strictDesc'),
                },
                {
                  value: 'moderate' as const,
                  title: t(lang, 'moderateLabel'),
                  desc: t(lang, 'moderateDesc'),
                },
                {
                  value: 'loose' as const,
                  title: t(lang, 'looseLabel'),
                  desc: t(lang, 'looseDesc'),
                },
              ].map((item) => (
                <label
                  key={item.value}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-card)',
                    border: `1px solid ${options.gradingStrictness === item.value ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="gradingStrictness"
                    checked={options.gradingStrictness === item.value}
                    onChange={() => setStrictness(item.value)}
                    style={{ marginTop: 3, accentColor: '#4255ff' }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{item.title}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <label
              style={{
                marginTop: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '12px',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(255, 114, 91, 0.08)',
                border: '1px solid rgba(255, 114, 91, 0.3)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={options.retypeOnMistake}
                onChange={() => onChange({ ...options, retypeOnMistake: !options.retypeOnMistake })}
                style={{ accentColor: '#ff725b' }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{t(lang, 'retypeCheckbox')}</div>
              </div>
            </label>
          </section>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-danger-outline"
            onClick={() => {
              onRestartSession();
              onClose();
            }}
          >
            <RotateCcw size={16} /> {t(lang, 'restartSessionModal')}
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t(lang, 'applyAndReturn')}
          </button>
        </div>
      </div>
    </div>
  );
};
