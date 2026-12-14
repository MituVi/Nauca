import React, { useEffect, useState } from 'react';
import { Bug, RefreshCw, Volume2, X } from 'lucide-react';
import {
  isSpeechSupported,
  scoreVoice,
  selectBestVoice,
  speakText,
  SUPPORTED_LANGUAGES,
} from '../utils/speech';

interface DevInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  appVersion: string;
}

const SAMPLE_TEXT: Record<string, string> = {
  'en-US': 'Hello, this is a voice test.',
  'en-GB': 'Hello, this is a voice test.',
  'pl-PL': 'Cześć, to jest test głosu.',
  'de-DE': 'Hallo, das ist ein Sprachtest.',
  'es-ES': 'Hola, esta es una prueba de voz.',
  'fr-FR': 'Bonjour, ceci est un test vocal.',
  'it-IT': 'Ciao, questo è un test vocale.',
  'pt-PT': 'Olá, este é um teste de voz.',
  'uk-UA': 'Привіт, це тест голосу.',
  'ja-JP': 'こんにちは、音声テストです。',
  'ko-KR': '안녕하세요, 음성 테스트입니다.',
};

export const DevInfoModal: React.FC<DevInfoModalProps> = ({
  isOpen,
  onClose,
  appVersion,
}) => {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const refreshVoices = () => {
    if (!isSpeechSupported()) {
      setVoices([]);
      return;
    }
    setVoices(window.speechSynthesis.getVoices());
  };

  useEffect(() => {
    if (!isOpen) return;
    refreshVoices();
    if (!isSpeechSupported()) return;
    const synth = window.speechSynthesis;
    synth.addEventListener?.('voiceschanged', refreshVoices);
    return () => synth.removeEventListener?.('voiceschanged', refreshVoices);
  }, [isOpen]);

  if (!isOpen) return null;

  const langs = SUPPORTED_LANGUAGES.filter((l) => l.code !== 'auto');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel animate-in"
        style={{ maxWidth: 660 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Bug size={20} color="var(--badge-text)" />
            <h2 style={{ margin: 0, fontSize: '1.08rem' }}>
              Informacje dla dewelopera (v{appVersion})
            </h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 16 }}>
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div>
              <strong>Wersja:</strong> v{appVersion}
            </div>
            <div>
              <strong>Web Speech API:</strong>{' '}
              {isSpeechSupported() ? 'obsługiwane' : 'brak wsparcia'} (głosy: {voices.length})
            </div>
            <div style={{ wordBreak: 'break-all' }}>
              <strong>User-Agent:</strong> {typeof navigator !== 'undefined' ? navigator.userAgent : '-'}
            </div>
          </div>

          {/* Selected voice per language */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <strong style={{ fontSize: '0.9rem' }}>Wybrany głos dla języków</strong>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                onClick={refreshVoices}
              >
                <RefreshCw size={13} /> Odśwież
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {langs.map((l) => {
                const chosen = selectBestVoice(voices, l.code);
                const score = chosen ? scoreVoice(chosen, l.code) : -1;
                return (
                  <div
                    key={l.code}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '7px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.8rem',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>
                        {l.label} <span style={{ color: 'var(--text-muted)' }}>({l.code})</span>
                      </div>
                      <div
                        style={{
                          color: chosen ? 'var(--text-secondary)' : 'var(--error)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {chosen
                          ? `${chosen.name} [${chosen.lang}, ${chosen.localService ? 'local' : 'online'}, score: ${score}]`
                          : 'Brak pasującego głosu (fallback systemowy)'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '5px 8px', flexShrink: 0 }}
                      onClick={() => speakText(SAMPLE_TEXT[l.code] ?? 'Test', l.code)}
                      title="Testuj głos"
                    >
                      <Volume2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* All available voices */}
          <div>
            <strong style={{ fontSize: '0.9rem', display: 'block', marginBottom: 8 }}>
              Wszystkie dostępne głosy ({voices.length})
            </strong>
            <div
              style={{
                maxHeight: 220,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {voices.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Brak głosów zwróconych przez przeglądarkę.
                </div>
              ) : (
                voices.map((v, idx) => (
                  <div
                    key={`${v.name}-${v.lang}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '5px 8px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.76rem',
                    }}
                  >
                    <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <strong>{v.name}</strong>{' '}
                      <span style={{ color: 'var(--text-muted)' }}>
                        ({v.lang} • {v.localService ? 'local' : 'online'}
                        {v.default ? ' • default' : ''})
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '4px 7px', flexShrink: 0 }}
                      onClick={() => speakText(SAMPLE_TEXT[v.lang] ?? 'Hello, test 1 2 3.', v.lang)}
                      title="Testuj"
                    >
                      <Volume2 size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
