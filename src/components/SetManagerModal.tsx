import React, { useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Star,
  Upload,
  Save,
  Image as ImageIcon,
  ArrowLeftRight,
  Copy,
  Check,
  Download,
} from 'lucide-react';
import { Flashcard, FlashcardSet, UiLanguage } from '../types';
import { parseImportText } from '../utils/textParser';
import { SUPPORTED_LANGUAGES } from '../utils/speech';
import { downloadJsonFile } from '../utils/storage';
import { t } from '../i18n/translations';

interface SetManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSet?: FlashcardSet | null;
  onSave: (set: FlashcardSet) => void;
  uiLanguage: UiLanguage;
}

export const SetManagerModal: React.FC<SetManagerModalProps> = ({
  isOpen,
  onClose,
  initialSet,
  onSave,
  uiLanguage,
}) => {
  const [title, setTitle] = useState(initialSet?.title ?? '');
  const [description, setDescription] = useState(initialSet?.description ?? '');
  const [termLang, setTermLang] = useState(initialSet?.termLang ?? 'auto');
  const [definitionLang, setDefinitionLang] = useState(initialSet?.definitionLang ?? 'auto');
  const [isPrivate, setIsPrivate] = useState(Boolean(initialSet?.isPrivate));
  const [copied, setCopied] = useState(false);
  const [cards, setCards] = useState<Flashcard[]>(
    initialSet?.cards.length
      ? initialSet.cards
      : [
          { id: `c-${Date.now()}-1`, term: '', definition: '', starred: false },
          { id: `c-${Date.now()}-2`, term: '', definition: '', starred: false },
        ]
  );

  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [termSep, setTermSep] = useState('\\t');
  const [cardSep, setCardSep] = useState('\\n');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const lang = uiLanguage;
  const parsedDrafts = parseImportText(importText, termSep, cardSep);

  const handleAddCard = () => {
    setCards((prev) => [
      ...prev,
      {
        id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        term: '',
        definition: '',
        starred: false,
      },
    ]);
  };

  const handleUpdateCard = (id: string, patch: Partial<Flashcard>) => {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleRemoveCard = (id: string) => {
    setCards((prev) => prev.filter((c) => c.id !== id));
  };

  const handleApplyImport = () => {
    if (parsedDrafts.length === 0) return;
    const importedCards: Flashcard[] = parsedDrafts.map((d, i) => ({
      id: `imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      term: d.term,
      definition: d.definition,
      starred: false,
    }));

    setCards((prev) => {
      const nonEmpty = prev.filter((c) => c.term.trim() || c.definition.trim());
      return [...nonEmpty, ...importedCards];
    });
    setImportText('');
    setShowImport(false);
  };

  const handleSave = () => {
    const validCards = cards.filter((c) => c.term.trim() && c.definition.trim());
    if (!title.trim()) {
      setError(t(lang, 'errTitleRequired'));
      return;
    }
    if (validCards.length < 2) {
      setError(t(lang, 'errTwoCardsRequired'));
      return;
    }

    const now = Date.now();
    const saved: FlashcardSet = {
      id: initialSet?.id ?? `set-${now}`,
      title: title.trim(),
      description: description.trim() || `${validCards.length} ${t(lang, 'cardsCount')}`,
      termLang: termLang === 'auto' ? undefined : termLang,
      definitionLang: definitionLang === 'auto' ? undefined : definitionLang,
      isPrivate,
      cards: validCards.map((c) => ({
        ...c,
        term: c.term.trim(),
        definition: c.definition.trim(),
        imageUrl: c.imageUrl?.trim() || undefined,
      })),
      createdAt: initialSet?.createdAt ?? now,
      updatedAt: now,
    };

    onSave(saved);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel animate-in"
        style={{ maxWidth: 780 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
            {initialSet ? t(lang, 'editSetTitle') : t(lang, 'newSetTitle')}
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="feedback-banner incorrect" style={{ marginTop: 0 }}>
              <span style={{ fontWeight: 600, color: 'var(--error)' }}>{error}</span>
            </div>
          )}

          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  marginBottom: 6,
                }}
              >
                {t(lang, 'setTitleLabel')}
              </label>
              <input
                className="field-input"
                placeholder={t(lang, 'setTitlePlaceholder')}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setError('');
                }}
              />
            </div>
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  marginBottom: 6,
                }}
              >
                {t(lang, 'setDescLabel')}
              </label>
              <input
                className="field-input"
                placeholder={t(lang, 'setDescPlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="two-col-grid" style={{ gap: 12 }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                  }}
                >
                  {t(lang, 'termLangLabel')}
                </label>
                <select
                  className="field-select"
                  value={termLang}
                  onChange={(e) => setTermLang(e.target.value)}
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                  }}
                >
                  {t(lang, 'defLangLabel')}
                </label>
                <select
                  className="field-select"
                  value={definitionLang}
                  onChange={(e) => setDefinitionLang(e.target.value)}
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                style={{ accentColor: '#4255ff' }}
              />
              <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>{t(lang, 'privateSetLabel')}</span>
            </label>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              {t(lang, 'parenthesesTip')}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setCards((prev) =>
                    prev.map((c) => ({ ...c, term: c.definition, definition: c.term }))
                  );
                  setTermLang(definitionLang);
                  setDefinitionLang(termLang);
                }}
              >
                <ArrowLeftRight size={15} /> {t(lang, 'swapSides')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const text = cards
                    .filter((c) => c.term.trim() && c.definition.trim())
                    .map((c) => `${c.term.trim()}\t${c.definition.trim()}`)
                    .join('\n');
                  if (text && navigator.clipboard) {
                    navigator.clipboard
                      .writeText(text)
                      .then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      })
                      .catch(() => {});
                  }
                }}
              >
                {copied ? <Check size={15} color="var(--success)" /> : <Copy size={15} />}
                {copied ? t(lang, 'copied') : t(lang, 'copyAsText')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const validCards = cards.filter((c) => c.term.trim() && c.definition.trim());
                  if (validCards.length === 0) return;
                  const payload = {
                    format: 'nauca-export-v1',
                    exportedAt: new Date().toISOString(),
                    sets: [
                      {
                        id: initialSet?.id ?? `set-${Date.now()}`,
                        title: title.trim() || 'Set',
                        description: description.trim(),
                        termLang: termLang === 'auto' ? undefined : termLang,
                        definitionLang: definitionLang === 'auto' ? undefined : definitionLang,
                        cards: validCards,
                        createdAt: initialSet?.createdAt ?? Date.now(),
                        updatedAt: Date.now(),
                      },
                    ],
                  };
                  downloadJsonFile(
                    `nauca-${(title.trim() || 'set').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`,
                    payload
                  );
                }}
              >
                <Download size={15} /> JSON
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowImport((v) => !v)}
              >
                <Upload size={16} /> {showImport ? t(lang, 'hideImport') : t(lang, 'importFromText')}
              </button>
            </div>
          </div>

          {showImport && (
            <div
              style={{
                padding: 16,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-card)',
                border: '1px solid var(--accent-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                {t(lang, 'bulkImportTitle')}
              </div>
              <textarea
                className="field-textarea"
                rows={5}
                placeholder={'resilient (przymiotnik)\todporny; elastyczny\nto foster\twspierać; pielęgnować'}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <label
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {t(lang, 'termSepLabel')}
                  <select
                    className="field-select"
                    style={{ width: 130 }}
                    value={termSep}
                    onChange={(e) => setTermSep(e.target.value)}
                  >
                    <option value="\t">{t(lang, 'sepTab')}</option>
                    <option value=" - ">{t(lang, 'sepDash')}</option>
                    <option value=";">{t(lang, 'sepSemi')}</option>
                    <option value=",">{t(lang, 'sepComma')}</option>
                    <option value=":">{t(lang, 'sepColon')}</option>
                  </select>
                </label>
                <label
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {t(lang, 'cardSepLabel')}
                  <select
                    className="field-select"
                    style={{ width: 130 }}
                    value={cardSep}
                    onChange={(e) => setCardSep(e.target.value)}
                  >
                    <option value="\n">{t(lang, 'sepNewline')}</option>
                    <option value=";">{t(lang, 'sepSemi')}</option>
                  </select>
                </label>
                <span style={{ fontSize: '0.82rem', color: '#a8b1ff', fontWeight: 600 }}>
                  {t(lang, 'recognizedCards', { count: parsedDrafts.length })}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ marginLeft: 'auto' }}
                  disabled={parsedDrafts.length === 0}
                  onClick={handleApplyImport}
                >
                  {t(lang, 'addCardsBtn', { count: parsedDrafts.length })}
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {cards.map((card, index) => (
              <div
                key={card.id}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: 12,
                  display: 'grid',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                    {t(lang, 'cardLabel', { num: index + 1 })}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className={`btn-icon ${card.starred ? 'active' : ''}`}
                      style={{ width: 30, height: 30 }}
                      onClick={() => handleUpdateCard(card.id, { starred: !card.starred })}
                    >
                      <Star size={14} fill={card.starred ? '#ffcd1f' : 'none'} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 30, height: 30, color: 'var(--error)' }}
                      onClick={() => handleRemoveCard(card.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="two-col-grid">
                  <input
                    className="field-input"
                    placeholder={t(lang, 'termInputPlaceholder')}
                    value={card.term}
                    onChange={(e) => handleUpdateCard(card.id, { term: e.target.value })}
                  />
                  <input
                    className="field-input"
                    placeholder={t(lang, 'defInputPlaceholder')}
                    value={card.definition}
                    onChange={(e) => handleUpdateCard(card.id, { definition: e.target.value })}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <ImageIcon size={14} color="var(--text-muted)" />
                  <input
                    className="field-input"
                    style={{ fontSize: '0.82rem', padding: '6px 10px' }}
                    placeholder={t(lang, 'imageUrlPlaceholder')}
                    value={card.imageUrl ?? ''}
                    onChange={(e) => handleUpdateCard(card.id, { imageUrl: e.target.value })}
                  />
                </div>
              </div>
            ))}

            <button type="button" className="btn btn-secondary" onClick={handleAddCard}>
              <Plus size={16} /> {t(lang, 'addAnotherCard')}
            </button>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t(lang, 'cancelLabel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            <Save size={16} />{' '}
            {t(lang, 'saveSetBtn', {
              count: cards.filter((c) => c.term.trim() && c.definition.trim()).length,
            })}
          </button>
        </div>
      </div>
    </div>
  );
};
